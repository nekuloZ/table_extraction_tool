# 同行采集目标架构与迁移设计

更新日期：2026-07-25  
状态：已确认，待工程评审  
范围：抖店同行采集、浏览器会话、采集终端、插件、调度、工作台与同行分析数据投影。

## 1. 结论

同行采集收敛为一个清晰的两平面系统：服务端负责控制与事实记录，本机负责浏览器执行。浏览器只保留两类独立 Profile：**巨量**和**抖店**；账号连接与页面能力必须在 Profile 内分层表达，不能再把“账号、容器、页面”当成同一个概念。

```text
控制面（服务端）                              边缘执行面（采集电脑）
账号、目标、计划、run、证据、健康、审计          独立容器、抖店登录态、串行执行器、页面动作
                 │                                          │
                 └──────── 设备能力协商 + 受控任务协议 ───────┘
```

本设计的核心决策：

1. 清退同行采集的 v1 `source` 执行链路；v1 仅保留历史可读与迁移/清理能力。
2. “无数据”是成功完成的业务结果，不再伪装为采集失败。
3. 会话绑定校验平台真实登录身份的本地哈希，不信任内部账号 ID 推导的伪指纹。
4. Web 写操作使用最小内部权限边界；设备执行权限仍由设备凭据与容器归属控制。
5. 工作台使用单一聚合读模型和自适应轮询。
6. 代码按命令、读模型、投影、执行器和 adapter 分层，不引入微服务。
7. 自动测试覆盖状态机与跨端协议，发布后使用真实 Buyin/Compass 冒烟。
8. 12:00 是业务数据基准和排队起点，不再把 12:15 设为所有任务的硬失败线。
9. 每个 run 有持久化事件时间线与少量业务指标。
10. 服务端、代理、插件按 capability 灰度发布。
11. 保持“抖店优先、adapter 可扩展”，不提前建设多平台中心。
12. 采集 UI 拆为今日调度台、同行目标配置和运行证据三个工作面。
13. 巨量百应、巨量千川是巨量 Profile 内的账号连接；精选联盟、电商罗盘是抖店 Profile 内的页面能力，不创建第三个“电商罗盘 Profile”。

## 2. 领域模型与职责边界

```text
CompetitorTarget
  = 要持续观察的同行
  = douyinAccountId + displayName + targetKind + 行业层级 + accessAccount + collectionSession

CollectionSession
  = 某台采集电脑中一个抖店 Profile 保存的抖店登录态
  = 只表达“能否执行”，不表达某条任务的结果

CollectionRun
  = 一次计划或手动采集的不可变业务事实
  = 只表达“这次发生了什么”，不直接定义会话健康

PlatformAdapter
  = 根据 targetKind 执行平台页面路径并返回受控 Outcome
```

### 2.1 Profile、账号连接与页面能力

```text
巨量 Profile（一个共享独立浏览器会话）
  ├─ 巨量百应账号连接 → 直播数据采集
  └─ 巨量千川账号连接 → 千川投放/素材数据采集

抖店 Profile（一个独立浏览器会话，唯一抖店登录态）
  ├─ 精选联盟页面能力 → 达人同行采集
  └─ 电商罗盘页面能力 → 企业同行采集
```

- `profileScope=giant` 只允许巨量百应、巨量千川数据连接；它们可以共用一个巨量 Profile。
- `profileScope=doudian` 只允许抖店同行采集会话；精选联盟与电商罗盘共享同一抖店登录态，不能绑定成普通直播数据连接。
- `pageRoute` 是 task/run 的页面能力：`selected_alliance` 或 `ecommerce_compass`。历史 `buyin` / `compass` 仅在边界兼容，禁止用于新任务。
- “电商罗盘无权限”只影响企业同行任务；“精选联盟无权限”只影响达人同行任务；只有基础抖店登录页确认失效，才会使整个抖店会话进入 `needs_login`。

| 层 | 拥有 | 禁止拥有 |
|---|---|---|
| Web | 目标配置、今日判断、证据查看、手动补抓请求 | Cookie、容器路径、浏览器直接控制 |
| CollectionCommandService | 配置校验、任务创建/领取/完成、状态转换、权限 | 页面 DOM、平台 URL 细节 |
| CollectionReadModel | 今日队列、健康摘要、预计完成、事件时间线 | 修改状态 |
| CollectionProjection | 将成功采集结果投影到同行分析/达人数据 | 改写 run 成功事实 |
| Runtime | 会话生命周期、串行调度、超时、可靠回传 | 业务规则、页面 DOM 解析 |
| 插件 | 绑定真实身份、页面动作、adapter 执行 | 本地排程、直接维护服务端状态 |
| Adapter | Buyin 或 Compass 页面流程与受控 Outcome | 选择会话、创建任务 |

### 2.2 Adapter 路由

```text
creator
  → SelectedAllianceAdapter (`selected_alliance`)
  → 抖音号搜索 → 详情 → 场景/直播历史表

enterprise
  → EcommerceCompassAdapter (`ecommerce_compass`)
  → 按配置账号名定位达人榜单 → 查看详情 → 取得 Buyin UID
  → BuyinEvidenceAdapter
  → 场景分析/直播历史表
```

`pageRoute` 只是一条 run 的历史执行事实，不是会话选择器；前端不得选择精选联盟或电商罗盘。Runtime 必须以 task 指定的 `Profile + pageRoute` 打开页面，禁止根据当前标签页猜测。

## 3. 状态机

### 3.1 会话健康状态

```text
unbound ──插件完成绑定──▶ ready
ready ──设备离线──▶ offline
ready ──独立验证确认登录失效──▶ needs_login
ready ──运维停用──▶ disabled

offline / needs_login ──真实登录验证成功──▶ ready
disabled ──显式启用并验证──▶ ready
```

约束：

- 只有绑定容器所属的、已授权设备能上报验证结果。
- 只有真实登录验证成功才能恢复 `ready`；单条 run 的页面错误不得直接改写共享会话。
- `ACCESS_RESTRICTED`、`ROUTE_UNAVAILABLE`、`PARSE_FAILED` 是页面能力或 run 结果，不是会话身份本身；尤其不能由电商罗盘缺权限把抖店会话改为 `needs_login`。
- 会话转换必须新增 `assertSessionTransition`；禁止 repository、route、runtime 分别手写状态条件。

### 3.2 任务状态与结果语义

```text
scheduled/manual → queued → claimed → running
                                  ├─ completed(records) ──▶ succeeded
                                  ├─ completed(no_data) ──▶ succeeded
                                  ├─ retryable failure ──▶ retrying → claimed
                                  ├─ auth required ──▶ login_required
                                  ├─ non-retryable failure ──▶ failed
                                  └─ SLA 到期 ──▶ missed

queued/retrying ──会话验证失效──▶ paused_for_login
queued/retrying ──目标删除──▶ cancelled
```

`succeeded` 代表一次流程正确完成；结果内容通过 `outcome` 与 `snapshot_state` 区分。

| outcome | snapshot_state | 用户含义 | 自动重试 |
|---|---|---|---|
| `completed` | `records` | 已取得可用证据 | 否 |
| `completed` | `no_data` | 平台正常响应，但未找到目标或暂无数据 | 否 |
| `blocked` | `auth_required` / `needs_upgrade` | 需要登录、授权或升级 | 否 |
| `failed` | `route_unavailable` / `parse_failed` | 路由或页面结构异常 | 按错误目录 |
| `retryable` | `executor_unavailable` / `network_timeout` | 本机或网络暂时不可用 | 是 |

所有 adapter 只能返回受控 code；不识别的 code 显式归入 `adapter_unclassified_failure`，禁止静默回退为 `PARSE_FAILED`。

## 4. 关键数据流

### 4.1 正常采集

```text
Target 配置
  → 12:00 创建当日 run（businessDate 固定）
  → Session 队列领取一条 run（claimToken + SLA）
  → Runtime 打开独立容器的受控 URL
  → 插件 Adapter 执行并回传 Outcome
  → 服务端原子完成 run + 写事件
  → Projection 投影同行分析数据
  → ReadModel revision 增加，工作台原位刷新
```

### 4.2 空、缺失与错误路径

```text
没有 ready 会话        → 拒绝创建目标/手动 run，保留草稿并显示唯一恢复入口
没有可领取任务          → Runtime 空返回，不打开页面
平台搜索暂无数据        → succeeded + completed/no_data + 可读说明
插件未接入              → 重开一次执行环境 → retrying 或 executor_unavailable
基础抖店登录失效        → run=login_required → 独立验证 → session=needs_login → 队列暂停
精选联盟/电商罗盘无权限 → 对应 run=blocked/route_unavailable，抖店会话保持 ready
结果回传网络失败        → Runtime 本地可靠落盘 → 重放同一 claimToken → 幂等确认
投影同行分析失败        → run 保持成功，projection=failed 并生成待处理事件，禁止只写 console.error
```

### 4.3 身份绑定

```text
独立容器中完成抖店登录
  → 插件从受控页面读取稳定账号展示标识或账号 ID
  → 本地标准化并加盐哈希
  → 仅上传 hash + verifiedAt + 受控诊断
  → 服务端与 accessAccount 的期待 hash 比较
  → 匹配才登记 collectionSession
```

不上传 Cookie、Token、密码、页面 HTML 或 Profile 路径。

## 5. 数据与 API 调整

### 5.1 持久化补充

```text
competitor_collection_runs
  + outcome
  + projection_status
  + queue_entered_at
  + execution_sla_at

competitor_collection_run_events
  id, run_id, event_type, occurred_at,
  target_id, collection_session_id, device_id,
  adapter, outcome, error_code, payload(redacted)
```

事件只追加，run 行保存当前摘要。所有敏感字段必须脱敏；不得记录 Cookie、设备凭据、页面全文或 Profile 路径。

### 5.2 工作台读模型

新增聚合端点，例如 `GET /api/competitors/collection/dashboard`：

```text
revision, computedAt, businessDate, schedule,
queueBySession, targets, attention, sessions, recentEvents
```

规则：

- 页面可见且有活动任务、在日常执行 SLA 内或存在恢复中会话：5–15 秒刷新。
- 无活动任务：低频刷新或用户主动刷新。
- 目标、会话卡、健康摘要与时间线读取同一 revision，禁止浏览器端拼装出彼此矛盾的状态。
- 列表必须分页；`runs` 历史与事件时间线使用 cursor，而非无限加载。

### 5.3 权限

| 操作 | 权限 |
|---|---|
| 查看 dashboard、目标、证据 | 内部只读权限 |
| 新建/修改目标、账号、手动补抓、删除 | 内部运营权限 |
| 证据过期清理、功能灰度、能力覆盖 | 运维权限或 scheduler 凭据 |
| 会话登记、验证、领取、回传、退役 | 已授权设备凭据 + 容器归属 + 协议版本 |

## 6. 模块落位

```text
src/domain/competitor-collection/
  state-machine.js
  outcome-catalog.js
  schedule-policy.js

src/services/
  competitor-collection-command-service.js
  competitor-collection-read-model.js
  competitor-collection-projection-service.js

desktop/collector/
  collection-session-executor.js
  collection-task-dispatcher.js
  collection-report-store.js

extensions/qianchuan-material-capture/collection/
  binding.js
  buyin-adapter.js
  compass-adapter.js
  dispatcher.js
```

保留单体部署与既有浏览器代理协议；仅拆职责，禁止借机引入通用爬虫 DSL、消息队列平台或多服务部署。

## 7. 容量与调度

12:00 是 run 的 `businessDate` 与计划创建时间，不是所有会话必须在 12:15 前完成的硬截止。

```text
12:00 建立全量计划任务
  → 每个 collectionSession 串行领取
  → 每个会话根据队列长度、近期耗时和 execution SLA 计算预计完成时间
  → 工作台显示“排队中 / 第 N 位 / 预计完成”
  → 超过该会话 SLA 才标记 missed
```

不同采集电脑可并行；同一电脑继续使用数据库设备锁串行，避免浏览器和平台互相干扰。达到容量阈值后，优先增加已验证的采集电脑/会话，而不是重新引入同机并行。

## 8. 工作台信息架构

```text
同行采集
├─ 今日调度台
│  ├─ 今日完成、no_data、阻塞、队列与预计完成
│  ├─ 按“需处理”优先的目标表
│  └─ 主操作：处理异常 / 添加同行
├─ 同行目标配置
│  ├─ 目标及行业、一级品类、细分品类
│  ├─ 访问账号与负责会话
│  └─ 主操作：新增、编辑、停用目标
└─ 运行证据
   ├─ 某目标的 run 事件时间线
   ├─ records / no_data / blocked 的业务结果
   └─ 主操作：查看证据 / 手动补抓
```

会话在工作台只显示：账号、采集电脑、可执行性、下次验证和唯一恢复动作。登录、绑定、升级和容器操作在插件/浏览器会话管理中完成。

## 9. 发布与回滚

### 9.1 灰度顺序

1. 部署仅新增字段、表、索引和兼容读写的服务端版本；功能 gate 默认关闭。
2. 发布并安装新 Browser Session Agent 和内置插件；上报 agent、插件与协议 capability。
3. 选一台采集电脑和一个会话开启新模型。
4. 完成达人、企业、`no_data` 三条真实平台冒烟。
5. 扩展到全部会话；v1 执行入口保持关闭。
6. 迁移观察期结束后删除 v1 `source` 任务领取、tab 监听和本地配置写入，只保留历史只读/清理工具。

### 9.2 回滚

- 使用 feature gate 停止新流程投递，保留已有 run 可读。
- 数据库迁移必须增量且向后兼容；不依赖破坏性 schema 回滚。
- capability 不匹配时显示“需升级/需降级”，禁止静默使用旧协议。
- 服务端 release 回滚继续沿用现有 release manifest 与数据库备份流程。

## 10. 测试与验收

| 层级 | 必测内容 |
|---|---|
| Unit | run/session 状态机、受控 Outcome、真实身份 hash、SLA 计算、权限 |
| Repository | 幂等领取、设备串行、分页、事件追加、projection 状态、迁移兼容 |
| System | 服务端 → runtime → 插件桥接 → 回传 → dashboard revision 的完整链路 |
| Contract | Buyin/Compass fixture DOM、`records/no_data/blocked/failed` 结果契约 |
| 发布后冒烟 | 已登录独立会话下达人、企业、`no_data` 各一条 |

上线门禁还必须验证：v1 `source` 无法领取同行任务；旧插件/代理被明确拒绝；会话账号身份不匹配不能绑定；队列超过一个任务时预计完成与实际状态一致。

## 11. 观测与运维

工作台和运维面板至少展示：

- 每日成功率、`no_data` 比率、阻塞率、重试率。
- 每会话队列长度、平均等待、平均执行耗时与预计完成。
- 按 adapter、错误码、插件/代理版本聚合的失败趋势。
- run 事件时间线，能还原领取、打开页面、插件接入、采集、回传、投影的全过程。

当出现以下情况应告警或置顶：某会话连续登录阻塞、adapter 失败率突升、插件版本落后、队列预计超过 SLA、projection 连续失败。

## 12. 分阶段实施顺序

1. **领域与安全基础**：v1 执行路径禁用、受控 Outcome、真实账号身份 hash、最小 Web 写权限。
2. **执行与容量基础**：会话状态机、SLA 队列、事件时间线、投影状态与 capability gate。
3. **读模型与工作台**：dashboard 聚合读模型、今日调度台、目标配置、运行证据。
4. **模块拆分与测试**：runtime/插件 adapter 拆分、系统测试、真实平台冒烟、发布清单。
5. **迁移完成**：删除 v1 执行代码，保留历史读取与迁移审计；评估多电脑并行。

## 13. 原则校验

- **KISS**：一个会话模型、一套 run 状态机、一个 dashboard 读模型。
- **YAGNI**：不做多平台中心、通用爬虫 DSL、完整 RBAC 或实时长连接平台。
- **DRY**：错误码、状态迁移、SLA、adapter Outcome 只在领域层定义一次。
- **SRP / SOLID**：服务端管业务事实，runtime 管执行，插件管页面，adapter 管平台差异。
