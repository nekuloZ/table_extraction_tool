# 同行采集：可靠性与模块化改造计划

日期：2026-08-08  
状态：评审中，架构决策已确认  
范围：同行采集 v2 的任务闭环，以及四个超职责文件的渐进拆分。

## 目标与约束

目标是让后续新增来源、字段、会话和采集规则时改动面小，同时保证：

1. 同一采集会话不串登录态、不重复执行；不同独立会话可并行。
2. 终端已经回传的采集结果不会因为资料库投影失败而永久丢失。
3. 每次同行采集只有一条正式执行链，任务、证据和资料库结果可以追溯到同一 run。
4. 大文件按稳定业务边界拆开，不改变现有 Electron、浏览器扩展和 PostgreSQL 的发布方式。

本次明确不以生产级审计、长期证据留存、独立队列基础设施、真实第三方平台 E2E 为前置条件。它们不应阻塞当前可靠性和开发体验。

## 已确认的架构决策

| 决策 | 选择 | 原因 |
|---|---|---|
| 资料库投影恢复 | 同库持久化状态 + 可重入修复 | 不新增外部队列，也能覆盖重启、超时和重复上报。 |
| 并发边界 | `collection_session_id` | 同一 Profile 串行，独立 Profile 并行。 |
| 旧插件入口 | 移除直采 | 消除第二套写入和状态来源。 |
| `background.js` | MV3 经典脚本模块 | 复用 `importScripts`，不引入 bundler。 |
| `content-script.js` | 按页面适配器拆分 | Buyin、罗盘、千川和直播大屏不共享页面协议。 |
| collector runtime | 三个组合模块 + façade | 状态归属明确，不引入事件总线。 |
| repository | 按持久化实体拆分 | 不改变 service 调用边界。 |
| 测试 | 行为单测 + 本地 PostgreSQL 验证 | 覆盖状态机与并发，不依赖第三方平台。 |
| 投影修复调度 | 有界扫描 + 局部索引 + 冷却 | 负载受控，无新基础设施。 |

## 目标数据流

```text
Web: 创建手动/定时 run
          |
          v
PostgreSQL: queued run
          |
          |  每个 collection_session 一条执行通道
          v
Collector runtime: sessionWork[sessionId]
          |
          v
独立 Browser Profile -> Extension 页面适配器 -> 结果回传
          |
          v
completeCollectionRun (事务内写 result + projection_status=pending)
          |
          +--> finalizeProjection(runId, leaseToken)
                    | success                 | transient failure / crash
                    v                         v
              projection=succeeded       failed/pending + retry_after
                    |                         |
                    +-------- scheduler bounded repair --------+
```

同一 `collection_session_id` 内的采集、身份查询和会话验证互斥；不同会话的执行通道互不阻塞。

## 第一阶段：先修正行为

### 1. 统一同行采集入口

涉及：`extensions/qianchuan-material-capture/popup.html`、`popup.js`、`background.js`、扩展合同测试。

- 移除“同行手动采集”卡片、输入框和 `COMPETITOR_MANUAL_CAPTURE` 点击监听。
- 将历史 `COMPETITOR_MANUAL_CAPTURE` 纳入迁移消息集合，统一返回“请在工作台采集管理中发起任务”。
- 保留工作台的 `POST /targets/:id/manual-runs` 作为唯一手动补抓方式。
- 在第二阶段提取模块时删除不再可达的 CDP 直采、旧本地同行排程和直导入辅助函数；删除前以调用搜索和测试确认没有其它功能依赖。

验收：扩展无法直接创建或导入同行资料；从工作台创建的手动 run 仍能被终端领取。

### 2. 让 run 完成与资料库投影可恢复

涉及：`src/db/migrations.js`、`src/db/repositories/competitor-collection-repository.js`、`src/services/competitor-collection-service.js`、`src/services/competitor-collection-scheduler.js`、`src/routes/competitor-collection.js`、`frontend/dashboard/src/competitors/collection/RunEvidencePanel.jsx`、`collectionModel.js`。

#### 状态与租约

`completeCollectionRun` 必须在保存结果快照的同一事务内写入 `projection_status='pending'`。为避免多个 scheduler/重复请求对同一 run 并发导入，增加轻量投影租约字段：

```text
pending / failed --claim--> processing --import ok--> succeeded
       ^                 |                  |
       |                 +--crash/timeout---+
       +---- import fail: failed + retry_after

skipped_no_data / skipped_no_profile --terminal--> 不进入 repair
```

- 先定义状态转移表和 SQL 谓词：仅 `run.status='succeeded'` 且已固化可导入快照的 `pending`、到期的 `failed` 或过期的 `processing` 行可 repair；`skipped_no_data` 与 `skipped_no_profile` 是终态，不进入自动或手动重试。
- `collection-run-repository` 提供 `claimNextRepairableProjection({ limit, now })`，以该资格谓词和事务内 `FOR UPDATE SKIP LOCKED` 写入 lease token 与 expiry。
- 投影语义明确为“至少一次执行 + 资料库 upsert 幂等”，而非不可实现的 exactly-once：lease token 只保护投影状态与事件的条件写入，不假定它能阻止过期 worker 继续调用导入。
- `finalizeProjection` 按 run 已固化的目标快照生成导入 payload；仅当前 lease token 可写 `succeeded`/失败状态和事件，失败写 `failed`、`projection_error`、`projection_retry_after`。profile 已成功但 sessions 导入失败时，重放必须安全地补齐 sessions。
- `completeRun` 在初次成功和幂等重报两条路径都尝试 `finalizeProjection`，并在结束前重新读取 run，避免 API 返回过期的 `projectionStatus`。
- scheduler 为整个 tick 设置实例内 `inFlight` 防重入；在原定时对账后以固定批次、固定并行度和单 tick 总耗时上限执行修复。修复错误只影响该 run，不能阻塞后续定时建单。
- 提供 `POST /runs/:id/retry-projection`。仅允许符合上述 repair 资格、但未投影完成的 run 进入立即重试；`RunEvidencePanel` 只在 `failed` 时展示该操作及明确反馈。
- 增加 partial index 覆盖 repair 候选条件和重试时间，扫描上限固定，避免历史 run 全表扫描。

验收：在 run 成功后模拟导入异常、服务重启、租约过期 worker 或重复 complete；资料库最终收敛到一次等价的幂等投影。覆盖 profile 导入成功、sessions 导入失败后重放恢复；跳过态不被 repair 扫描或手动重试；repair 耗时超过调度间隔时不会启动同实例重叠 tick；失败 run 可在界面立即重试或由 scheduler 受控恢复。

### 3. 将执行并发从设备级下沉到会话级

涉及：`src/db/repositories/competitor-collection-repository.js`、`desktop/collector/collector-runtime.js`、`desktop/collector/collection-execution-coordinator.js`、相关单元测试。

- `claimNextCollectionRun` 的 advisory lock 和 active-run 查询改按 `collection_session_id` 限定；保留 `FOR UPDATE SKIP LOCKED` 和 run claim token。
- collector runtime 把 `activeCollectionTask`、`activeIdentityLookupTask`、`activeCollectionValidation` 改为以 session 为 key 的工作映射。每个会话只有一个 `collect | identity_lookup | validation` 工作单元，并通过统一的 `activeWork { kind, runId?, startedAt, ... }` 读模型供状态序列化和 UI 使用。
- `poll` 遍历所有空闲会话并以 `Promise.allSettled` 分派，不再在第一个领取成功后停止；单个会话故障只记录自身状态，不能阻塞其它会话。
- `flushPendingCollectionReports` 同样按 `collection_session_id` 独立重放：某一会话的回报失败只保留其本地 outbox 条目并在下轮重试，不能作为全局领取闸门；其余会话仍可 flush 与 claim。
- 任务完成、失败和超时必须只清理自己的 session key；终端状态序列化展示每个会话的实际 `activeWork`，包括身份查询。

验收：同一会话的两个 run 不会同时打开；两个不同会话均可在一个 poll 周期领取、打开并上报；身份查询中的会话不会显示为空闲；一条任务或一条 pending report 回报失败不会停止另一会话。

### 4. 统一文档和前端语义

涉及：`docs/data-contract.md`、`docs/modules/competitor-collection.md`、`docs/deployment.md`、`collectionModel.js`、前端合同测试。

- 将仍描述“12:15 后一律 missed”的文档与 UI 文案更新为现行会话级 `execution_sla_at` 语义。
- 明确“run succeeded”与“资料库投影 succeeded”是两个可见状态，前端不得把投影失败描述成没有实际重试能力的提示。

验收：接口、文档、健康摘要和页面文案对任务超时与投影失败的解释一致。

## 第二阶段：无行为变化的模块化

所有拆分必须在第一阶段行为测试变绿后进行。每一次提取都先补模块边界测试，再移动代码；禁止和新增业务规则混在同一提交。扩展后台和内容脚本按两个独立任务推进，不在同一变更中同时调整两边的加载时序。

### 5. 浏览器扩展后台按业务域拆分

入口 `background.js` 仅保留依赖装载、Chrome 生命周期注册和消息分派。每个新经典脚本使用 IIFE 并仅挂接显式 `globalThis` namespace；在移动业务代码前，先固定 dispatcher 注册合同与 `importScripts` 装载顺序测试，避免隐式全局和初始化时序回归。

| 新模块 | 职责 |
|---|---|
| `collector-task-runner.js` | v2 任务分派、页面执行、终端 bootstrap。 |
| `capture-job-queue.js` | 通用串行截图/素材采集队列。 |
| `browser-session-controller.js` | 本机浏览器会话、配对与心跳。 |
| `capture-lab-controller.js` | 素材采集配置、定时与页面运行。 |
| `live-dashboard-controller.js` | 直播大屏自动提交与清理。 |

### 6. 内容脚本按页面适配器拆分

保留 `content-script.js` 作为页面识别、消息分发和共享诊断入口；适配器以 IIFE 注册到显式 `globalThis` namespace，并按 manifest 的显式装载顺序注册下列适配器。移动 DOM 逻辑前先补 adapter 注册合同测试：

| 新模块 | 页面协议 |
|---|---|
| `competitor-buyin-adapter.js` | Buyin 搜索、达人详情、目录采集。 |
| `competitor-compass-adapter.js` | 罗盘榜单、企业号候选、类目能力。 |
| `capture-lab-adapter.js` | 千川素材与截图采集。 |
| `live-dashboard-adapter.js` | 直播大屏页面状态与提交辅助。 |

适配器只能暴露页面领域 API，不能读写其它站点的 DOM 状态。共享等待/诊断工具若确有两个以上调用方，再抽为小型纯函数模块。

### 7. Collector runtime 拆为组合模块

| 新模块 | 职责 |
|---|---|
| `terminal-session-controller.js` | 本地 registry、会话投影、登录/验证/退役。 |
| `collection-dispatcher.js` | 会话级工作映射、claim、浏览器启动、超时。 |
| `collection-report-outbox.js` | 完成/失败回报的本地持久化和重放。 |

`collector-runtime.js` 保留 factory façade、依赖注入、`start/stop/getStatus` 与轮询编排。模块通过一个显式 runtime context 协作，不引入 EventEmitter。

### 8. Repository 按持久化实体拆分

先移除无调用方的 `registerOrRebindCollectionSession`。随后由原 `createCompetitorCollectionRepository` 组合内部模块并保持原公共接口：

| 新模块 | 职责 |
|---|---|
| `collection-session-repository.js` | 会话投影、验证、目录与能力。 |
| `watch-target-repository.js` | 同行目标与软删除。 |
| `collection-run-repository.js` | run、claim、SLA、投影、事件、读模型。 |
| `identity-lookup-repository.js` | 企业号候选查询生命周期。 |

共享 SQL 片段与 transaction helper 保持 repository 私有，service 不直接持有 SQL。

## 测试计划

测试框架为 Node 内置 `node:test`；常规命令为 `npm test`，数据库验证为 `npm run verify:competitor-collection:postgres`。

```text
SERVER + DB                                         TERMINAL + EXTENSION
completeRun                                         poll(session A, session B)
├─ no_data -> skipped_no_data [★★★]                 ├─ same session blocks second work [★★★]
├─ import ok -> succeeded [★★★]                     ├─ distinct sessions dispatch together [★★★]
├─ import fail -> failed/retry_after [★★★]          ├─ timeout clears only own session [★★★]
├─ duplicate complete -> repair [★★★]               └─ one failure leaves other working [★★★]
├─ expired lease -> reclaimed [★★★]
└─ explicit retry -> final status [★★★]             popup legacy action
                                                     ├─ message rejected [★★★]
                                                     └─ no direct-capture UI/listener [★★]
```

具体要求：

- `competitor-collection-service.test.js`：投影成功、失败冷却、重复完成恢复、旧 lease、无资料/无数据跳过、显式重试。
- `competitor-collection-repository.test.js`：同会话互斥、跨会话可同时 claim、投影租约 SQL、候选索引条件与 bounded limit。
- `collector-runtime.test.js`：两独立 session 的并行分派、同 session 的 collect/identity/validation 互斥、错误和超时隔离。
- `competitor-collection-extension.test.js`：旧直采消息拒绝，popup 不再存在直采 UI/监听，manifest 的适配器装载顺序正确。
- `competitor-collection-frontend.test.js`：投影失败时只有有效的“重试入库”动作；成功、等待、失败三种反馈可区分。
- `scripts/verify-competitor-collection-postgres.js`：真实 PostgreSQL 中验证两会话 claim 与投影 lease/reclaim，作为关键集成测试。
- 第二阶段每个模块提取需保留原行为测试；对纯 helper 增加单元测试，不能只以源码正则存在性断言替代行为测试。

不加入真实 Buyin/罗盘自动化 E2E。第三方登录态和 DOM 变动会使 CI 不稳定；上线前保留人工 smoke：两个独立会话各跑一个手动补抓，确认证据、投影和时间线。

## 失败模式与处理

| 场景 | 处理 | 自动化验证 |
|---|---|---|
| 结果保存后服务崩溃 | `pending` run 被 scheduler 或重复请求重新领取投影 | service + PostgreSQL 集成测试 |
| 投影 worker 卡死 | lease 到期后另一个 tick 回收 | repository + PostgreSQL 集成测试 |
| 同一 Profile 收到两个任务 | 会话级工作映射与 claim 条件阻止第二个执行 | runtime + repository 测试 |
| 一个会话浏览器启动失败 | 只清理该 session 工作项，另一会话继续 | runtime 测试 |
| 历史插件发直采消息 | 统一迁移错误，不触发浏览器或资料库写入 | extension 合同测试 |
| 模块提取漏装载 | manifest/`importScripts` 顺序测试和启动 smoke | extension 测试 |

没有测试、没有错误处理且对用户静默的关键路径不允许合并。

## 并行实施策略

| 步骤 | 模块 | 依赖 |
|---|---|---|
| A1 投影状态机与修复 | `src/db/`、`src/services/`、`src/routes/` | — |
| A2 会话级并发 | `desktop/collector/`、run claim repository | — |
| A3 移除旧直采 | `extensions/qianchuan-material-capture/` | — |
| A4 统一文档与前端投影动作 | `docs/`、`frontend/dashboard/` | A1 |
| B1 后台与内容脚本拆分 | `extensions/qianchuan-material-capture/` | A3 + 第一阶段回归通过 |
| B2 runtime façade 拆分 | `desktop/collector/` | A2 + 第一阶段回归通过 |
| B3 repository 拆分 | `src/db/repositories/` | A1 + 第一阶段回归通过 |

```text
Lane 1: A1 -> A4 -> B3
Lane 2: A2 -> B2
Lane 3: A3 -> B1

先并行 A1 + A2 + A3；合并并跑完整回归；随后启动 B1 + B2 + B3。
```

冲突提醒：A1 与 A2 都触及 run repository，需顺序合并或由同一实现者协调；A3 与 B1 共享扩展后台文件，必须顺序执行。

## 不在本次范围

- 24 个月审计、90 天以上证据保留策略和完整运维告警体系：不影响当前任务正确性，单独评估。
- 真实第三方页面 E2E：改为上线前人工 smoke，避免把不稳定平台 DOM 写入 CI。
- `popup.js` 的通用拆分：先移除旧同行入口；只有剩余职责仍不可维护时再按浏览器会话/素材采集拆。
- `migrations.js` 的历史迁移拆分：迁移序列文件长是时间累积，不在本次机械拆分。
- 罗盘“同查询结果未变化即超时”的身份查询问题：确认存在风险，但不与本次三项核心可靠性改造混做；需单独排期并补浏览器行为测试。

## What already exists

| 现有能力 | 本计划如何复用 |
|---|---|
| `competitor_collection_runs`、claim token、`FOR UPDATE SKIP LOCKED` | 扩展为会话级 claim 与投影 lease，不新建队列。 |
| `projection_status`、`projection_error`、run events | 扩展为真实可恢复状态，而不是另建审计表。 |
| collector 本地 pending report outbox | 保持终端到服务端回报可靠；服务端投影恢复在其后补足。 |
| 每分钟 collection scheduler | 在同一 tick 加有界修复，不新建 worker。 |
| MV3 `importScripts` 和内容脚本序列 | 用于渐进模块化，不改扩展构建/安装流程。 |
| Electron collector 安装包 | 无发布物变化。 |

## Implementation Tasks

- [ ] **T1 (P1, human: ~4h / CC: ~20min)** — run projection — 实现带 lease、冷却与显式重试的可恢复投影状态机。
  - Surfaced by: Architecture D2、Performance D10、Outside Review D12–D14。
  - Files: `src/db/`、`src/services/`、`src/routes/`、`frontend/dashboard/src/competitors/collection/`。
  - Verify: `npm test` 与 `npm run verify:competitor-collection:postgres`，包含 profile 成功、sessions 失败后的幂等重放故障注入。
- [ ] **T2 (P1, human: ~4h / CC: ~20min)** — collector concurrency — 将任务领取和终端工作状态收敛为每会话一条执行通道。
  - Surfaced by: Architecture D3、Outside Review D11、D15。
  - Files: `src/db/repositories/`、`desktop/collector/`、`test/`。
  - Verify: 同会话互斥、跨会话并行，以及单会话 pending report 回报失败不阻塞其它会话的单元与 PostgreSQL 测试。
- [x] **T3 (P1, human: ~2h / CC: ~10min)** — extension entrypoint — 移除插件旧同行直采并保持工作台补抓可用。
  - Surfaced by: Architecture D4。
  - Files: `extensions/qianchuan-material-capture/`、`test/competitor-collection-extension.test.js`。
  - Verify: 扩展合同测试及人工工作台补抓 smoke。
- [x] **T4 (P2, human: ~2h / CC: ~10min)** — contract alignment — 对齐 SLA、投影与可操作重试的文档及前端语义。
  - Surfaced by: 第一阶段跨层一致性检查。
  - Files: `docs/`、`frontend/dashboard/src/competitors/collection/`、`test/`。
  - Verify: 前端模型测试、接口合同测试、文档审阅。
- [x] **T5 (P2, human: ~0.75d / CC: ~15min)** — background module split — 已固定 dispatcher 注册合同，并用经典脚本拆分后台。
  - Surfaced by: Code Quality D5、Outside Review D16。
  - Files: `extensions/qianchuan-material-capture/background.js`、后台模块、`test/`。
  - Verify: 后台 dispatcher 合同、`importScripts` 装载顺序测试与本机启动 smoke。
- [x] **T6 (P2, human: ~0.75d / CC: ~15min)** — content adapter split — 已固定 adapter 注册合同，并按页面拆分内容脚本。
  - Surfaced by: Code Quality D6、Outside Review D16。
  - Files: `extensions/qianchuan-material-capture/content-script.js`、内容适配器、`manifest.json`、`test/`。
  - Verify: adapter 注册合同、manifest 装载顺序测试与 Buyin/Compass smoke。
- [x] **T7 (P2, human: ~1d / CC: ~20min)** — collector runtime split — 已拆出会话、分派和 outbox 模块，并保留 façade。
  - Surfaced by: Code Quality D7。
  - Files: `desktop/collector/`、`test/collector-runtime.test.js`。
  - Verify: collector runtime 全量测试。
- [x] **T8 (P2, human: ~1d / CC: ~20min)** — repository split — 已删除旧重绑路径，并按持久化实体拆分 repository。
  - Surfaced by: Code Quality D8。
  - Files: `src/db/repositories/`、`test/competitor-collection-repository.test.js`。
  - Verify: repository 单元测试和 PostgreSQL 验证。
  - Progress (2026-08-10): 公开 façade 已保留，代码已拆为会话、目标、运行记录、身份查询四个 repository；`npm test` 与本机 `table_extraction_gate` PostgreSQL gate 均已通过。

## GSTACK REVIEW REPORT

### Runs

| Surface | Runs | Status | Findings |
|---|---:|---|---|
| Engineering architecture / code quality / tests / performance | 1 | reviewed | 10 项直接影响可靠性与可开发性的决策，均已确定。 |
| Independent technical voice | 1 | reviewed | 6 项实质风险，均已逐项采纳并写入计划。 |
| CEO / product / design / DevEx specialists | 0 | not invoked | 本轮是工程计划审查，未扩展为产品、设计或运维审计。 |

### Independent technical voice (verbatim)

1. 高：会话并行改造遗漏了“待重报结果”的全局闸门。`poll()` 在 `flushPendingCollectionReports()` 任一失败后直接返回，所有会话都停止领取新任务（`desktop/collector/collector-runtime.js:1983-1986`）；而 flush 是跨会话遍历，单条失败即 `allReported=false`（`:1144-1168`）。计划 §3 只改 active task 映射与 claim，未要求把 outbox 改为按 session 隔离/非阻塞，无法满足“一个会话失败不停止另一会话”。

2. 高：投影租约无法天然保证“只导入一次”。外部副作用 `competitorService.importPayload()` 会先 `upsertProfile`、再 `upsertSessions`，且没有共享事务（`src/services/competitor-service.js:102-110`）。租约 A 过期后 B 可重领；A 若在过期后继续执行，会在 token 校验前重复或部分执行导入。计划 §2 应明确采用“至少一次 + 资料库 upsert 幂等”，并要求 lease token 只保护状态/事件落库；补一项“profile 成功、sessions 失败、重放恢复”的故障注入测试。否则“最终一次幂等资料库投影”的验收表述不可实现。

3. 高：§2 未定义可投影 run 的严格资格与跳过态。现有成功路径会产生 `skipped_no_data` / `skipped_no_profile`（`src/services/competitor-collection-service.js:1014-1017`），而计划只说 repair 领取 `pending`、`failed`、过期 `processing`，没有规定 `status='succeeded'`、profile payload 存在、以及跳过态永不重试。`POST /runs/:id/retry-projection` 的“成功但未完成”也会把 `pending/processing/failed/skipped` 混在一起。应先定出状态转移表和 SQL 谓词，再设计 partial index/UI 动作；否则可能对不可投影 run 反复修复或暴露无效重试。

4. 中高：scheduler 现在允许异步 tick 重叠（`src/services/competitor-collection-scheduler.js:15-24`）。将可能很慢的投影修复塞入同一 tick 后，同进程也会并发多轮扫描/导入；DB lease 能防止状态覆盖，但不能消除重复外部导入。计划 §2/§211 应增加单进程 `inFlight` 防重入或明确有界 repair 的超时/并行度；测试应覆盖 repair 耗时超过 interval。

5. 中：§3 的状态展示验收不完整。当前每个 session 只展示 collection `activeTask` 和 validation；identity lookup 只在全局 `activeTasks` 数组，未挂回会话（`desktop/collector/collector-runtime.js:778-800`）。迁移为 session 工作映射时需定义一个 session 内 `activeWork {kind,...}` 读模型，否则身份查询仍会在 UI 中看似空闲，违背“展示每会话实际活动任务”。

6. 中：§5–6 将两个 6k 行扩展入口同时拆为 9 个模块，但未指定兼容边界：现有 manifest 已先加载多个 bridge 脚本、最后才加载 `content-script.js`（`extensions/qianchuan-material-capture/manifest.json:74-95`），后台也依赖 `importScripts` 的全局加载顺序（`background.js:1-11`）。仅靠“适配器按 manifest 顺序注册”不足以防止消息处理、全局符号和初始化时序回归。建议把 B1 拆为后台与 content adapter 两个独立任务；每个新经典脚本用 IIFE/显式 `globalThis` namespace，并先固定 dispatcher/adapter 注册合同测试。

### Resolutions

- D11=A：pending report outbox 按 `collection_session_id` 隔离；回报失败不阻塞其它会话。
- D12=A：投影采用至少一次执行与 upsert 幂等；补部分成功后的重放测试。
- D13=A：以状态转移表和 SQL 谓词限制 repair；`skipped_*` 是终态。
- D14=A：scheduler 使用 `inFlight` 防重入，并限制 repair 批次、并行度和耗时。
- D15=A：所有会话工作统一通过 `activeWork` 读模型展示。
- D16=A：后台与内容脚本拆成独立任务；使用 IIFE、显式命名空间和注册合同测试。

## VERDICT

两阶段计划可以进入实现：先完成可靠性闭环及行为测试，再按独立边界拆分模块。未引入新的产品能力、生产审计系统或运维基础设施。

NO UNRESOLVED DECISIONS
