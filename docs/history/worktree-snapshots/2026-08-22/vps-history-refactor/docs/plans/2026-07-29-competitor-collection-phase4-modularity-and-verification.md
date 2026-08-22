# 同行采集目标架构 — 阶段 4 实施计划（模块边界与验证）

更新日期：2026-07-29  
状态：实施中（A、B、C2、D1-D4、E2、E4 已落地；E1、E3、E5 与其余拆分待继续）  
依据：[目标架构](../designs/competitor-collection-target-architecture.md)、[As-Built 对账](2026-07-29-competitor-collection-as-built-reconciliation.md)

## 阶段目标

在不改变单体部署、一个抖店独立会话和当前 v2 协议主版本的前提下，建立可测试的 adapter 边界、可靠的租约恢复和可审计的 capability 覆盖。阶段 4 不物理删除 v1；只切断其触发面，为阶段 5 清退创造可证明条件。

## 已确认的工程决策

1. 先删除插件的 v1 启动注册与 tab 触发面，服务端只保留历史只读/迁移能力；物理删除留给 phase 5。
2. 插件保持经典 MV3 service worker：`background.js` 用固定顺序 `importScripts` 加载 `collection/`，只访问一个 `globalThis.CompetitorCollection` 门面；不迁移全插件到 ES module。
3. capability 复用既有 browser-session heartbeat。每分钟更新 `lastSeenAt`，版本/能力字段只在变化时写入。
4. `CollectionSession` 的共享健康以 Buyin 身份页为准；Compass 登录/权限/页面问题是企业 run 的 adapter Outcome，不得把整个会话置为 `needs_login`。
5. 结果形状只有一个：成功永远返回 `resultSnapshot`，`records/no_data` 用 `snapshotState` 表达；失败永远是受控 failure。
6. 不新增消息队列、独立 worker 或多服务。投影拆成同步注入式协作对象，run 完成事实仍先落库。

## 实施任务

### A. v1 触发面隔离

- [x] A1 从插件启动、安装和 tab complete 监听中移除 `registerCollectorSourcesForCurrentContext()`、`runCollectorTaskForTab()` 及其 v1 client 调用。
- [x] A2 删除 v1 相关的源码正则测试，替换为“插件不再调用 v1 source 注册/领取”行为契约。
- [x] A3 保留历史 run/read API 与本地迁移/清理入口；不得在本阶段删除数据库历史或破坏旧记录读取。

### B. 插件 adapter 门面

- [~] B1 新增 `extensions/qianchuan-material-capture/collection/`：已添加最小 outcome helper；binding/adapter/dispatcher 拆分待继续。
- [~] B2 `background.js` 已以固定 `importScripts` 加载单一 `globalThis.CompetitorCollection` outcome 门面；绑定、验证、分派的拆分待继续。
- [x] B3 新增 `normalizeAdapterOutcome()`：`records` 和 `no_data` 都映射为 `resultSnapshot`；删除分派层对 `noDataSnapshot` 的遗漏。
- [x] B4 新增 `normalizeAdapterFailure()`：本机代理/网络/登录/DOM/未知异常映射到领域受控 code；未知错误上报 `ADAPTER_UNCLASSIFIED_FAILURE`，禁止最外层一律写 `PARSE_FAILED`。
- [ ] B5 验证任务明确指定 Buyin 基准页；Compass adapter 的阻塞/权限异常只回写当前 run。

### C. 服务端和 runtime 职责收口

- [ ] C1 提取 `collectionProjection` 注入式协作对象；`completeRun()` 保留授权、状态转换、事实写入和事件协调，投影状态由协作对象独立写入。
- [x] C2 在 repository 的领取事务前原子回收过期 `claimed/running` 租约：未超过 SLA 的恢复为 `retrying`，超过 SLA 的计划任务标记 `missed`；清空旧 claim、执行器和进度。
- [ ] C3 继续使用本地 pending-report 落盘与幂等 claim token；回传网络故障不得占住 `activeCollectionTask`。
- [ ] C4 runtime 拆出 session dispatcher、report store 等边界，但不改变现有 HTTP/Native Host 对外协议。

### D. Capability 与 dashboard 容量

- [x] D1 扩展既有 `/api/browser-sessions/heartbeat` 的 payload/持久化：记录 `agentVersion`、`pluginVersion`、`protocolVersion`、capabilities、`lastSeenAt`；仅 capability 变化时更新版本字段。
- [x] D2 建立最低 capability 判定：已绑定会话心跳缺失/版本不足显示 `needs_upgrade`，不能领取；同一 protocol v2 内允许按 capability 渐进发布。
- [x] D3 新增队列摘要查询：每会话返回 `queuedCount`、next run、ETA 和前 20 条明细；详情使用 cursor，不向 dashboard 返回无界队列。
- [x] D4 为 dashboard revision 的四个全局时间聚合添加精确 DESC 索引，并用 PostgreSQL `EXPLAIN`/迁移契约确认不扫描全表。

### E. 测试与发布验证

- [ ] E1 adapter Node 契约测试：records、no_data、登录阻塞、本机代理断连、未知错误；使用 fake `chrome/client/tab` 真正执行门面。
- [x] E2 MV3 加载/打包契约：`manifest`、固定 `importScripts` 顺序、门面暴露、Browser Session Agent 包内所有 `collection/` 文件和版本一致。
- [ ] E3 进程内系统测试：真实 route/service/repository fake + runtime + 插件门面 fake，覆盖 records、no_data、needs_login、executor_unavailable、stale claim，并断言事件、投影和 dashboard revision。
- [x] E4 capability/迁移门禁：缺心跳/低版本不可领取；达最低版本可领取；`v1` 启动注册与 tab 触发不存在。
- [ ] E5 发布后真实冒烟：同一已登录独立会话分别完成 Buyin 达人、Compass 企业、Buyin `no_data`；验证 run、证据、投影和页面原位刷新。

## 失败模式与防护

| 失败模式 | 防护 | 验证 |
|---|---|---|
| 插件冷启动漏加载 module | 固定 `importScripts` 顺序与单一门面 | E2 |
| 平台无数据被当失败或丢快照 | 统一 `resultSnapshot` | E1、E3 |
| Native Host/网络短暂断连被标解析失败 | 集中 failure normalizer | E1、E3 |
| Agent 崩溃后任务永久 claimed | 服务端原子租约回收 | C2、E3 |
| Compass 异常暂停 Buyin 队列 | Buyin 基准验证、Compass run-only outcome | E1、E3 |
| 空闲旧端未升级 | heartbeat capability census | D1、E4 |
| 大队列让 dashboard 轮询膨胀 | 有界摘要、cursor、revision 索引 | D3、D4 |

## 发布顺序

1. 先部署兼容服务端 schema、索引、heartbeat 读写和 capability 展示，默认不强制删除 v1。
2. 发布 Agent 包和内置插件，验证 capability census 与三条真实平台冒烟。
3. 开启所有会话的 v2-only 触发面，记录 v1 调用计数与版本覆盖。
4. 进入 phase 5 前，连续 14 天满足清退门槛。

## 不在本阶段范围

- 不删除 `/v1/sources`、runtime source 数据结构或 v1 历史数据。
- 不做多电脑自动并行、备用会话自动切换、通用爬虫 DSL、消息队列或微服务。
- 不改当前三个工作面的视觉设计；UI 改动另走设计评审。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 | CLEAR | 12 项架构决策已确认 |
| Codex Review | 独立第二意见 | 计划盲点挑战 | 1 | PARTIAL | 本机 Codex CLI 认证失败；独立只读审查补充 2 项并已纳入 |
| Eng Review | `/plan-eng-review` | Architecture & tests | 1 | CLEAR | 14 项问题，全部明确选择并写入 phase 4/5 |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | PENDING | phase 4 不改视觉；实施前如改工作面再执行 |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | NOT RUN | 当前不需要 |

**CROSS-MODEL:** 独立审查补充了租约回收与平台验证来源；均已进入 C2、B5、E3。协议主版本与页面路由两项经代码复核后不构成额外变更。

**VERDICT:** CEO + ENG CLEARED — 可按 phase 4 → phase 5 顺序实施。

NO UNRESOLVED DECISIONS
