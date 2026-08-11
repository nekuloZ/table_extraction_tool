# 同行采集完整架构审查与改进计划

更新日期：2026-08-10
状态：实现、全量回归与本机自动 PostgreSQL gate 均已完成

## 1. 目标与范围

目标是让同行采集在页面偶发延迟、终端重启、网络回传中断、同名账号和任务历史增长后，仍能给出可靠且可恢复的业务结论；同时降低后续开发改动一个环节时误伤其它环节的概率。

本轮覆盖：

1. 身份匹配与同行目标管理。
2. Electron 采集终端、浏览器会话代理与插件接入。
3. Buyin / 罗盘页面采集、详情解析与结果回传。
4. PostgreSQL 持久化、资料库投影、工作台读模型与运行反馈。
5. 测试、性能与职责边界。

不在本轮实现范围：网络级认证、HTTPS、集中日志/告警、灾备与严格生产运维审计。已有本机 bridge 仅监听 `127.0.0.1`，但不应把它误认为网络级安全边界。

## 2. 当前链路与应保持的边界

```text
工作台目标/运行记录
  -> competitor-collection route/service/repository
  -> PostgreSQL: target / session / run / event / identity lookup
  -> 终端 poll + 独立浏览器容器
  -> Native Host + MV3 插件 task runner
  -> Buyin / Compass 页面 adapter
  -> 终端 durable outbox
  -> run 完成 -> 资料库 projection -> 工作台读模型
```

- 服务端拥有目标、会话投影、任务状态机、领取凭据与结果投影状态。
- 终端拥有本机容器、设备凭据、执行租约和本机回传队列。
- 插件只在终端指定容器中执行页面操作，不能管理会话或伪造登录结论。
- 页面适配器只能产生有明确身份和完整性语义的结构化结果。

## 3. 已确认发现与决策

| ID | 等级 | 发现 | 已确认的处理 |
| --- | --- | --- | --- |
| D1 | P1 | 企业号身份查询的 complete/fail 仅接受 `claimed`，响应丢失或终端重启会让会话长期占用。 | 服务端按同一领取凭据幂等确认；终端使用持久化 outbox 重放身份查询结果。 |
| D2 | P1 | 企业号执行时仍可能按名称回退匹配榜单行。 | 已确认企业号必须只按 `canonicalPlatformUid` 精确匹配；名称只用于候选查询。 |
| D3 | P1 | 达人号数值检索曾允许名称、单元格等任意文本包含即命中。 | 数值身份字段必须精确相等；仅允许“完全同名且唯一”的第二次辅助查询。 |
| D4 | P2 | 身份查询只在终端领取时过期；前端停止轮询后会保留 `queued` 并禁用重试。 | 服务端按数据库时间收敛过期状态；前端显示可重试的过期结论。 |
| D5 | P1 | 普通采集先尝试网络回传、失败后才落盘；网络和磁盘连续失败时，重启会丢结果。 | 所有终态回传改为 write-ahead outbox：先原子落盘，再发送，确认后删除。 |
| D6 | P2 | `collector-runtime.js` 同时管理持久化、bridge、轮询恢复、兼容链路和装配。 | 拆为 storage、bridge、polling/recovery；runtime 仅负责依赖装配和公开入口。 |
| D7 | P1 | 历史表点击下一页后未变化或达到页数上限时，适配器仍报告完整成功。 | 只有自然末页才是完整；超时/上限变为 `history_incomplete` 的明确可重试结论。 |
| D8 | P2 | 服务端对 `resultSnapshot` 只检查非空 profile，页面 DOM 漂移可被当作成功投影。 | 终端先校验、服务端复核最小版本化结果契约；违约上报 `PARSE_CONTRACT_VIOLATION`。 |
| D9 | P2 | 管理页并发拼接四个接口且仅加载最近 50 个 run，当前目标状态会互相矛盾或丢失历史结论。 | `/dashboard` 成为同 revision 的当前目标账本；历史 run/event 按目标分页读取。 |
| D10 | P2 | service、run repository、管理页容器和 collection model 跨越多个变化方向。 | 按会话/身份/任务投影/维护查询及账本/抽屉/证据拆分，保持对外 API 与页面行为。 |

### 代码证据

- D1：`desktop/collector/collection-dispatcher.js:525-565` 在服务端回执成功前才释放身份查询工作；`src/services/competitor-collection-service.js:706-733` 将重复或过期回执转成 409。
- D2：`extensions/qianchuan-material-capture/compass-competitor-page-adapter.js:189-217` 先比对 UID、再按名称回退并取首项。
- D3：`extensions/qianchuan-material-capture/buyin-candidate-page-adapter.js:156-227` 曾将任意单元格包含关键词纳入匹配；`buyin-capture-coordinator.js:25-74` 负责唯一候选决策。
- D4：`src/db/repositories/identity-lookup-repository.js` 仅在领取路径收敛过期任务；`CompetitorCollectionManagement.jsx:268-285,712` 在前端轮询预算结束后不再提供过期恢复状态。
- D5：`desktop/collector/collection-report-outbox.js:173-241` 在网络回传失败后才尝试持久化，并会先清除 active work。
- D6：`desktop/collector/collector-runtime.js:709-1660` 同时持有本机文件状态、HTTP bridge、终端 outbox、超时恢复与轮询装配。
- D7：`extensions/qianchuan-material-capture/buyin-profile-page-adapter.js:401-440` 将下一页未变化和页数上限都作为普通 `break` 返回。
- D8：`src/services/competitor-collection-service.js:1123-1204` 只以 `snapshotState` 和非空 profile 判断完成/投影资格；`hasProjectionPayload` 位于 `:373-376`。
- D9：`CompetitorCollectionManagement.jsx:117-152` 并发读取四个接口；`collection-run-repository.js:246-253` 限制当前历史为 50 条；已有 read model 的设计说明在 `competitor-collection-read-model.js:35-116`。
- D10：`competitor-collection-service.js:663-1351`、`collection-run-repository.js:231-901` 和前端两个 700+ 行文件分别聚合多个独立变化方向。

## 4. 实施顺序

### 阶段 A：先封住错误数据与结果丢失

1. 定义 `CollectionResultSnapshot` 最小契约：版本、来源路由、目标稳定身份、`records/no_data`、历史完整性和字段长度上限。
2. 页面 adapter 产出 `history.completeness` 与 `stopReason`；非自然末页改为 `history_incomplete`，由 scheduled run 走既有退避、manual run 给出明确失败。
3. 在终端将 collection 与 identity lookup 的终态结果先写入统一 outbox；服务端确认后才移除。
4. 服务端以 `(deviceId, collectionSessionId, claimToken, terminal outcome)` 保证同终态幂等；不同终态维持 `TERMINAL_REPORT_CONFLICT`。
5. 服务端复核结果契约，禁止错误 route、无身份 records、带 profile 的 no_data 进入 projection。

验收：断网、响应丢失、终端重启、磁盘写入失败、重复 complete/fail 都不会产生重复入库或静默丢结果。

### 阶段 B：收紧身份与恢复语义

1. 以 `canonicalPlatformUid` 区分企业号候选查询和执行匹配；历史缺 UID 目标要求人工重新确认，不做静默名称回退。
2. 达人号只读取明确身份字段的精确数值；第二次名称查询必须完全一致且只有一项。
3. `GET identity-lookups/:id` 或统一的过期收敛逻辑必须用数据库时间标记 `queued/claimed` 的过期任务。
4. 前端显示 queued、claimed、expired、failed、succeeded/no-candidate 等可操作状态，超时后立即允许创建新查询。

验收：同名企业号、相似数值、页面任意文本包含数值都不能选错目标；终端离线两分钟及查询 TTL 到期后用户可直接重试。

### 阶段 C：统一工作台事实

1. 扩展 dashboard read model：返回完整目标账本所需的目标配置、每目标最新 run、会话、排队位置、健康与 `revision`。
2. 读模型在同一数据库快照内读取相关表，避免 revision 只是时间戳而数据来自不同事实点。
3. 管理页只用 dashboard 刷新当前状态；运行证据抽屉通过 `targetId + cursor` 分页读取历史 runs/events。
4. 所有 projection 状态维持独立于 run execution status，`projectionStatus=failed` 只显示“重试入库”。

验收：超过 50 条历史记录时每个目标仍展示自身最新结论；刷新中状态切换不会把旧 session 与新 run 拼成一行。

### 阶段 D：最小职责拆分

1. `collector-runtime.js`：抽出 storage、local bridge 和 polling/recovery；保留 `createCollectorRuntime()` 兼容入口。
2. `competitor-collection-service.js`：组装 session、identity lookup、watch target、run/projection 和 maintenance service，保留 router 调用形状。
3. `collection-run-repository.js`：拆为 query、run command、projection/maintenance、event repository；facade 继续提供当前 repository 方法。
4. 前端：拆出 `CollectionTargetLedger`、`CollectionTargetDrawer`、`CollectionEvidenceSurface`；model 分成 target/session、run/projection、presentation helpers。

拆分必须先由行为测试锁定，不改变 API、SQL schema 或用户路径；不引入新的通用框架或消息队列。

## 5. 必需测试矩阵

| 领域 | 新增/调整验证 |
| --- | --- |
| D1/D5 | 完成请求已被服务端写入但响应丢失；重复 complete/fail；identity/collection outbox 重启重放；模拟 outbox 写失败时不得释放唯一可恢复证据。 |
| D2/D3 | 企业号同名多候选、目标 UID 不在当前结果、达人号精确 ID、名称唯一辅助、相似数字/任意单元格文本不得命中。 |
| D4 | 使用受控数据库时间验证 queued/claimed 过期；前端轮询结束后的 expired UI 与重试解锁。 |
| D7 | 首页即末页、多页自然结束、下一页未刷新、到达页数上限、scheduled retry 与 manual explicit failure。 |
| D8 | source route 不符、缺稳定身份、非空 no_data、非法字段/超限 payload 均不能 projection；合法 records/no_data 仍兼容。 |
| D9 | 多目标超过 50 条历史、状态在刷新中切换、dashboard snapshot 一致性、run/event cursor 分页。 |
| D6/D10 | 所有新模块直接单测，facade/import contract 测试确保公开入口不变。 |
| 数据库 | `npm run verify:competitor-collection:postgres` 在本机可丢弃 gate 数据库运行真实迁移与领取/投影/截止状态机门禁。 |
| 终端人工验收 | 真实终端分别执行达人号、企业号手动补抓；模拟终端重启/网络恢复；在 12:00 定时任务后核对队列、SLA、资料库投影与时间线。 |

每阶段至少运行：

```powershell
node --test test\competitor-collection-*.test.js test\collector-runtime.test.js test\collector-page-capture-controller.test.js test\competitor-page-message-controller.test.js test\compass-competitor-page-adapter.test.js test\terminal-session-registry.test.js test\collector-system-info.test.js test\background-module-contract.test.js
npm run build:dashboard
npm run verify:competitor-collection:postgres
```

最终发布前再执行 `npm test`，并按 `docs/deployment.md` 的终端、扩展、服务端顺序做人工回归。

## 6. 性能与可维护性结论

- 当前的“每会话一个 active work、不同会话可并行”方向正确，应保留；outbox 重放也须按会话顺序，不能让旧回传阻塞其它容器。
- 现有任务领取、SLA、投影修复已使用有界批次和专用索引；本轮不引入队列产品或全局轮询重构。
- dashboard 统一读模型可减少前端重复请求与最近 50 条历史误判；历史明细按 cursor 分页，避免一次拉取全量 run/event。
- 20 页上限可以作为页面保护，但不能被解释为“完整采集”；完整性必须显式表达。
- 重构只提取已有职责，不改变所有权，也不以抽象层替代当前清晰的领域规则。

## 7. 文档同步

实现时必须同步更新：

- `docs/modules/competitor-collection.md`：将旧的名称回退/错误码描述改为确认后的 UID 与 `history_incomplete` 语义。
- `docs/api-contract.md`：补充 dashboard、历史 cursor、identity expiry、结果契约与终端结果幂等语义。
- `docs/testing.md`：增加同行采集模块级命令和上述故障注入测试矩阵。

## 8. 审查基线

实现完成后，`npm test` 与 `npm run verify:competitor-collection:postgres:local` 均通过。后者会使用 Docker 自动创建无数据卷、随机本机端口的一次性 `table_extraction_gate` 数据库，验证结束后自动删除；显式连接串入口仍只接受 `localhost` / `127.0.0.1` 的 `table_extraction_gate*` 可丢弃数据库。
