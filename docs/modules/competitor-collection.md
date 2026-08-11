# 同行定时采集

更新日期：2026-08-10

## 模块边界

本模块负责“同行目标、抖店同行采集会话和采集任务”的服务端编排。独立浏览器会话是唯一登录态事实：终端管理本机 Profile 与登录确认，服务端管理目标、品类、任务和结果，插件只在指定容器中执行 DOM 页面操作。

- 达人号固定从 `buyin`（抖音电商精选联盟）按抖音号查询。脚本必须按“搜索区就绪 → 输入值稳定 → 发起搜索 → 结果稳定”顺序执行，不能用固定短延迟读取上一轮榜单；短暂“暂无数据”必须继续等待。若等待期后仍没有可确认的对应达人，定时任务以 `SEARCH_RESULT_EMPTY_UNCONFIRMED` 留证并退避，存在实际候选但不能唯一确认时才以 `TARGET_IDENTITY_UNCONFIRMED` 终止；两者都不按同名店铺兜底采集。
- 企业号固定从 `compass`（商家视角抖音罗盘）按店铺名查询；必须配置与“市场 - 达人榜单”显示完全一致的账号名。罗盘搜索框不支持纯数字抖音号。当前会话的抖店店铺决定罗盘的一、二级类目范围；在该范围内搜不到该店铺是 `CATEGORY_SCOPE_MISMATCH`，表示应换同一、二级类目的抖店会话，不是登录失效也不自动重试。
- 同行目标只保留两个分类字段：一个已确认的平台类目叶子路径，以及一个可选“实际品类”（人工填写，存储兼容字段为 `analysisSegment`）。不再使用“行业 / 一级品类 / 细分品类”三个自由文本字段。精选联盟 `daren-square` 的完整目录是服务端全局缓存，不随抖店会话重复采集；电商罗盘 `rank-talent` 的当前店铺可用叶子类目才是每个会话独有事实。Web 只可选择两者交集中的叶子类目。
- 每个独立容器登录抖店后，由采集终端登记为“同行采集会话”，随后由同行目标选择。访问账号不再是运行时模型，不参与新建、会话选择或任务创建。
- 新同行采集会话必须是无既有页面连接的独立容器。Buyin、罗盘、千川和直播实时连接都不是同行会话来源，不能被复用。
- Web 不选择 Buyin/罗盘来源：达人号由系统路由到 `buyin`，企业号由系统路由到 `compass`。
- 本模块不保存 Cookie、密码、token 或浏览器 profile 路径；登录态只保留在采集电脑的浏览器容器中。

## 任务生命周期

```text
每分钟 + 服务启动补账
  -> 12:00 scheduled queued（12:15 后补建仍正常入队）
  -> collector claim（会话级串行）
  -> claimed
  -> dispatched / running
  -> succeeded | retrying | failed | login_required | missed
```

- 定时任务按 `watchTargetId + businessDate` 幂等创建；服务启动或每分钟补账不会产生重复任务。
- 上海时间 12:00 创建当天缺失任务；12:15 后补建的任务仍会进入所属会话队列。每条每日任务按会话队位与近期平均执行耗时计算 `execution_sla_at`，只有超过自身时限仍未完成才标记 `missed`，当天不再自动补抓。跨 SLA 时只冻结在 SLA 当刻仍有效的 `claimToken`，允许该终端一次迟到终态回传；早已失效或重领后的 token 一律拒绝。
- 手动补抓使用独立的 5 分钟 `claim_deadline_at`，不受每日 SLA 影响；同一目标活动手动任务唯一。领取租约第一次过期自动重排一次并刷新等待截止，第二次租约过期或等待截止均以 `TERMINAL_OFFLINE + failed` 收敛。
- 每个运行记录使用 `executorDeviceId + claimExpiresAt + claimToken` 作为领取租约和围栏。完成/失败会写服务端私有的终态回传收据：相同终态幂等，不同终态为 `TERMINAL_REPORT_CONFLICT`，旧 token 为 `STALE_CLAIM_TOKEN`。`dispatched` 是唯一将 `claimed` 迁移为 `running` 的进度阶段。
- 同一同行采集会话串行领取；不同会话可以并行。手动任务在同一目标仍有活动手动任务时返回冲突。
- `run.status=succeeded` 表示页面结果和最小证据已固化；`projection_status=succeeded` 才表示资料库投影完成。投影失败时原始证据仍保留，可在工作台执行“重试入库”，不会重新打开第三方页面。
- `login_required` 只暂停同一同行采集会话的待领取任务，不影响其他抖店账号或会话。
- 独立容器删除成功后，Native Host 先把 `pendingRetire` 写入本机，再请求服务端退役会话。请求携带 `expectedContainerId`：容器一致时会话进入 `unbound`，`queued / claimed / running / retrying` 任务统一暂停为 `paused_for_login + SESSION_CONTAINER_RETIRED` 并释放 claim；容器已重绑时返回 `STALE_CONTAINER_EVENT`，不会影响新容器。
- 容器重建后由用户显式重新选择新的终端已确认会话；不按账号名称、页面身份或历史访问账号自动重绑。真实登录页证据才可把会话改为 `needs_login`；权限、DOM 与网络异常只保留为本机诊断，不改写共享会话状态。
- 删除同行目标为软删除，只取消其尚未领取的任务，已有运行记录保留审计。
- 运行审计保留 24 个月；最小页面证据保留 90 天，单条最多 `256 KiB`。

## 服务边界

- `src/routes/competitor-collection.js`：HTTP 请求适配。
- `src/services/competitor-collection-service.js`：会话、身份查询、目标、任务、投影与维护操作的业务编排；不承担 DTO 翻译。
- `src/services/competitor-collection-presentation.js`：会话/任务/目标/身份查询 DTO、恢复状态、重试时间和健康摘要的唯一翻译层。
- `src/services/competitor-collection-read-model.js`：在单个数据库快照中组成当前目标账本；历史任务和事件不混入账本。
- `src/services/competitor-collection-scheduler.js`：服务启动和每分钟执行上海时间补账。
- `src/db/repositories/competitor-collection-repository.js`：会话、目标、任务仓储的兼容 facade。
- `src/db/repositories/collection-run-event-repository.js`：运行事件的追加与 cursor 查询，和任务状态写入分离。

## 采集终端边界（P0-B）

- `desktop/collector/collector-runtime.js` 是本机 Profile、会话凭据、服务器领取和浏览器启动的装配入口；它复用 `BrowserSessionAgent` 的既有容器与本机身份文件。
- `collector-runtime-storage.js`、`collector-runtime-bridge.js`、`collector-runtime-recovery.js`、`collector-runtime-polling.js` 分别负责本机持久化、127.0.0.1 bridge、终态回传恢复与轮询次序；不得在 runtime 中再复制这些规则。
- Electron 只有“抖店会话”列表：创建、登录、确认可采集类目、打开、可选重命名和删除。登录确认成功后，由用户点击“确认可采集类目”；终端只在全局目录缺失时先初始化一次精选联盟目录，随后打开罗盘读取当前店铺叶子类目。它不展示任务队列、远端登记、回收、租约或浏览器技术细节，也不直接写 Profile 或处理网页 DOM。
- runtime 只在 `127.0.0.1:17892` 提供桥接。Native Host 原样转发扩展请求，桥接响应绝不返回 `deviceCredential`。终端启动即用实际 `isolated` 容器清单对账；已在本机消失的已登记会话补写 retire tombstone。Profile 本机删除成功后会话立即从终端列表移除，远端退役在后台重试；本机删除失败才留在列表供用户重试。
- runtime 每次轮询会向服务端发送已登记会话的安装实例心跳，仅包含 `installationId`；这让空闲会话仍能反映采集电脑在线，且不会上传 `deviceCredential`、Cookie 或登录态。
- 扩展不创建、删除、命名或绑定同行会话。它只在终端指定的确认批次内回传 `ready_page`、`login_page` 或 `unknown` 页面证据；确认类目时按终端指定页面读取白名单快照。只有真实登录页可令终端投影 `needs_login`，权限、DOM 与网络异常只保留为本机未确认诊断。
- 运行时启动时使用 `collector-runtime.lock` 拒绝第二个控制者；同一浏览器 Profile 被占用时终端显示可重试错误。

## 页面适配器验证

企业号采集使用已验证的商家视角罗盘“市场 - 达人榜单”DOM：按配置的店铺名搜索并从 `排名 / 账号 / 品牌 / 机构` 表头对应的 `aurora-table` 行精确定位，再点击“查看详情”。详情页由平台跳转至同一独立会话内的精选联盟达人主页，插件选择“场景分析”并复用 Buyin 的表格与分页解析器。搜索框出现“暂无数据”或列表没有精确店铺名时，任务以 `CATEGORY_SCOPE_MISMATCH` 失败并说明当前会话类目范围不匹配；这不改变共享会话的登录状态。

## 发布门禁

除单元测试外，发布前还应在隔离 PostgreSQL 中执行一次真实迁移和状态机门禁：

```powershell
# 推荐：自动创建并清理无数据卷的本机 PostgreSQL gate
npm run verify:competitor-collection:postgres:local

# 已有本地 gate 数据库时，使用显式连接串入口
$env:POSTGRES_GATE_URL = "postgresql://<user>:<password>@127.0.0.1:<port>/table_extraction_gate"
npm run verify:competitor-collection:postgres
```

- 脚本只接受 `localhost` / `127.0.0.1` 的 `table_extraction_gate*` 数据库，拒绝生产地址或普通库名。
- 它会执行全量迁移，并验证“手动双击去重 → 手动截止 / 二次租约收敛 → scheduled SLA 的迟到回传 → 重领后的旧 token 拒绝 → 12:00 定时建任务 → 容器退役暂停任务 → unbound 重绑恢复”这条真实 SQL 路径。
- 门禁库必须是可丢弃的隔离实例；禁止用生产数据库执行。

## 新功能添加指南

1. 新增抓取字段时，优先放入 `resultSnapshot`，并先补数据契约和采集端版本协商。
2. 新来源类型需要同时更新目标输入校验、数据库约束、容器 URL 校验与采集端 DOM 契约。
3. 不要将实时直播数据容器复用于同行查询；两者的调度和失败状态必须保持隔离。
