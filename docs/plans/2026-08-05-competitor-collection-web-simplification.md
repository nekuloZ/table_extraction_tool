# 同行采集 Web 收敛方案

**状态：** 已实施；平台类目能力模型已由 [2026-08-06 同行采集平台类目归属重构方案](2026-08-06-competitor-platform-category-redesign.md) 替代。
**日期：** 2026-08-05
**范围：** `/competitors` 的“同行采集管理”Web UI、前端读模型和它消费的会话状态契约。
**前置方案：** [终端抖店会话 UX 收敛方案](2026-08-05-terminal-doudian-session-ux-simplification.md)。

## 一句话目标

Web 不再管理浏览器会话或解释插件页面；它只配置同行目标、选择服务端投影的可用会话、发布补抓任务并查看运行结果。

```text
采集终端：创建会话 → 登录抖店 → 自动确认 → 服务端投影
Web 工作台：配置同行/平台类目 → 选择可用会话 → 发布任务 → 查看结果
浏览器插件：提供登录页证据、执行页面采集（无会话管理 UI）
```

## 问题与现状

当前 `CompetitorCollectionManagement` 已消费目标、任务、会话和 dashboard 读模型，但仍保留旧的“插件绑定会话”用户流；`CompetitorsView` 的分析抽屉仍可直接检测插件、打开 Buyin 并根据当前页判断登录。这让一个终端已确认可用的会话，仍可能被 Web 误报为“需登录”。

本方案以终端的最新登录确认作为唯一登录事实；Web 的职责是消费投影，不是再次判断或修复登录。

## 角色与不可变边界

| 模块 | 唯一负责 | 不得负责 |
| --- | --- | --- |
| 采集终端 | 创建、打开、删除本机抖店独立会话；自动确认真实登录状态 | 目标、品类、任务队列、结果 |
| 浏览器插件 | 向终端返回页面登录证据；执行领取到的采集任务 | 创建、绑定、命名或删除会话 |
| 服务端 | 保存目标/品类/会话投影；按匹配会话派发任务；保存结果和事件 | 判断本机页面是否登录 |
| Web 工作台 | 管理目标与平台类目；选择可用会话；发布补抓；阅读任务结果 | 管理 Profile、登录、插件验证、会话重绑 |

## 信息架构（Pass 1：4/10 → 9/10）

默认进入“同行目标”，而非调度台；自动任务只在发生异常时占据注意力。

```text
同行采集管理                                      [添加同行]
状态：2 个目标可执行 · 1 项需处理（仅异常时展开）

├─ 同行目标（默认）
│  ├─ 目标账本：同行、行业/品类、会话、最新结果、操作
│  ├─ 行内展开：最近运行证据
│  └─ 右侧抽屉：添加/编辑目标、选择会话
└─ 运行记录
   ├─ 今日异常与会话队列
   └─ 任务记录与事件时间线
```

若只能显示三件事：当前是否需要处理、同行目标账本、唯一主操作“添加同行”。会话不再构成 Web 的独立工作面或管理列表。

**已决定：** 1A，默认“同行目标”；状态摘要只在顶端提供环境感知。

## 交互与状态（Pass 2：5/10 → 9/10）

| 功能 | 加载 | 空态 | 错误 | 成功 | 部分可用 |
| --- | --- | --- | --- | --- | --- |
| 同行目标 | 账本骨架 | “还没有同行” + “添加同行” | 目标读取失败，可重试 | 显示目标账本 | 保留已读目标并标记更新时间 |
| 会话选择 | 下拉禁用，显示读取中 | “先在采集终端添加并登录抖店” | “暂时无法读取终端状态”，不得写成需登录 | 只列终端已确认登录、可用的会话 | 已有目标保留最后确认时间，但不可用于新配置 |
| 运行记录 | 任务行骨架 | “尚无采集记录” | 仅本区域重试 | 显示任务、队列、证据 | 单条任务失败不能覆盖会话当前可用状态 |
| 登录恢复 | 无阻塞 loading | 不适用 | “暂时无法确认”，提供刷新 | “请在 DESKTOP-xxx 的采集终端重新登录” | 登录完成后刷新本页确认；旧失败留在运行记录 |

会话投影不可读或暂时无法确认时，Web 显示中性状态与最后确认时间；既有目标不被改写成“需登录”，但该会话不可作为新目标候选。

**已决定：** 2A，保护“暂时无法确认”与最近确认时间，不把未知状态降级为登录失效。

## 用户旅程（Pass 3：6/10 → 9/10）

| 步骤 | 用户动作 | 用户感受 | 页面支持 |
| --- | --- | --- | --- |
| 1 | 打开采集管理 | 快速知道是否要处理 | 顶部一行健康摘要 |
| 2 | 添加同行 | 知道下一步 | 填抖音号、类型、行业/品类，选可用会话 |
| 3 | 发布配置 | 对结果可追踪 | 目标行显示计划、最新结果、发布补抓 |
| 4 | 发现异常 | 不被技术状态淹没 | 区分目标任务异常与指定电脑会话异常 |
| 5 | 会话需登录 | 清楚去哪里修 | 明确指定 `DESKTOP-xxx` 的采集终端 |
| 6 | 终端完成登录 | 有恢复闭环 | 点击“我已处理，刷新状态”，看到可用投影 |

Web 不提供虚假的跨电脑“打开终端”承诺；恢复抽屉只显示具体电脑、终端动作和刷新入口。

**已决定：** 3A，终端处理后回 Web 刷新状态。

## 视觉与交互语言（Pass 4：4/10 → 9/10）

本页是业务 App UI：暖白、紧凑、高密度、一个主账本；不使用 Dashboard 卡片拼图、会话卡网格或常驻检查器。

- 同行目标页：健康摘要仅在异常或状态过期时占高度；目标表是页面主体。
- 运行记录页：按运行和证据组织，不把会话做成管理对象。
- 目标详情：点击行展开最少的最近证据；仅添加/编辑打开右侧抽屉。
- 手动动作改名为“发布补抓”，明确它只创建服务端任务，不直接操作浏览器。

**已决定：** 4A，账本优先、行内证据、编辑使用抽屉；7A，保留并更名“发布补抓”。

## 设计系统与已有能力（Pass 5：7/10 → 10/10）

### What already exists

- [design.md](../../design.md) 的暖白 token、细边框、紧凑布局和业务账本规范。
- `DataTable`：排序、固定列、行展开。
- `StatusPill`：文字化状态，而非纯颜色。
- `CompetitorTaskDrawer`：目标添加/编辑与恢复说明。
- `EmptyPanel`、`PrimaryButton`、`SecondaryButton`、`collectionUi`。
- 服务端既有 `/dashboard`、`/targets`、`/sessions`、`/runs`、`/events` 接口；本轮不需要新的会话管理 API。

只新增本页局部 `SessionAvailabilityNotice`（或等价局部展示函数），用于把服务端会话投影翻译为用户语言；不得抽成跨平台的全局会话面板。

**已决定：** 5A，局部组合既有组件，避免为不同平台会话建立虚假通用抽象。

## 响应式与无障碍（Pass 6：5/10 → 9/10）

| 宽度 | 目标账本 | 抽屉 | 运行记录 |
| --- | --- | --- | --- |
| ≥1024px | 完整列与固定目标列 | 右侧抽屉 | 目标任务账本与可展开事件 |
| 768–1023px | 横向滚动，固定首列 | 右侧抽屉 | 横向滚动表格，不改卡片 |
| <768px | 保留 `<table>` 语义和横向滚动，首列固定 | 全屏抽屉 | 同样保留表格，避免卡片化 |

- 所有状态包含文字且正文对比度至少 4.5:1、正文至少 16px。
- 可点击操作至少 44px；表格排序、行展开和菜单均有键盘操作与 ARIA 状态。
- 抽屉打开后焦点进入标题/首字段，`Esc` 关闭；保存成功后焦点回到对应目标行。

**已决定：** 6A，窄屏保持业务账本与横向滚动，编辑抽屉全屏。

## 关键业务决策（Pass 7）

| 决策 | 已选方案 | 结果 |
| --- | --- | --- |
| 手动补抓 | 7A：保留并改名“发布补抓” | Web 创建服务端任务，终端领取执行 |
| 会话选择 | 已替代 | 现改为只列“登录与类目能力均确认”的会话；平台类目由精选联盟目录与罗盘店铺范围交集提供 |
| 会话删除后 | 9A：目标保留并暂停，要求选择新会话 | 不自动迁移，不丢失目标与历史配置 |
| 默认排序 | 10A：目标按需处理优先、最近采集倒序；运行记录按今日最新事件倒序 | 异常可见，同时保留时间脉络 |

## 契约调整

### Web 只读消费的会话投影

```text
ready        → 已登录，可用；可被新目标选择
needs_login  → 需在指定电脑的采集终端重新登录
offline      → 指定终端离线；显示上次确认时间
unknown/读取失败 → 暂时无法确认；不推断登录失效
unbound/缺失 → 已有目标暂停，编辑后选择新会话
```

服务端必须在目标会话缺失时返回可区分的 `session_missing`/`unbound` 读模型，而非要求客户端用“重新绑定”猜测。Web 不调用会话注册、验证、退役或插件页面状态 API。

### 必须删除的旧语义

- “在插件中绑定为同行采集会话”。
- “在插件账号会话中设为抖店采集会话”。
- “重新绑定会话”“在插件中重新验证”。
- 分析抽屉中的 `buyinLoggedIn`、当前页登录判断、检测插件、打开 Buyin、插件直采入口。
- 访问账号/浏览器 Profile/当前页面作为 Web 用户操作或登录判断。

## 不在本次范围

- 终端的创建、登录、确认、删除 UI：已由终端收敛方案覆盖。
- 浏览器插件的 DOM 采集和登录证据实现：只要求保持既有终端契约。
- 会话品类能力模型：已由 v3 的 `competitor_collection_session_capabilities` 实施；它是会话确认投影，不恢复访问账号或 Web 会话管理。
- `/competitors` 数据分析账本视觉重做：本轮只处理“同行采集管理”。
- 跨电脑远程启动 Electron、迁移 Cookie 或浏览器 Profile：不可靠且越过本机登录态边界。

## Implementation Tasks

Synthesized from this review's findings. Each task derives from a reviewed decision. Run with Codex; checkbox as you ship.

- [x] **T1 (P1, human: ~2h / CC: ~15min)** — `CompetitorsView` — 移除分析抽屉的插件直连采集与当前页登录判断
  - Surfaced by: Pass 1 / Pass 3 — Web 与终端同时判断登录，形成相互矛盾的状态源。
  - Files: `frontend/dashboard/src/views/CompetitorsView.jsx`, `test/competitors-frontend-contract.test.js`
  - Verify: `node --test test/competitors-frontend-contract.test.js`
- [x] **T2 (P1, human: ~3h / CC: ~25min)** — 采集管理信息架构 — 将三个工作面收敛为“同行目标（默认）/运行记录”
  - Surfaced by: Pass 1 / Pass 4 — 当前调度、会话、证据卡片并列，缺少唯一主账本。
  - Files: `frontend/dashboard/src/competitors/collection/CompetitorCollectionManagement.jsx`, `TodayDispatchBoard.jsx`, `RunEvidencePanel.jsx`, `test/competitor-collection-frontend.test.js`
  - Verify: `npm --prefix frontend/dashboard run build`；桌面与 768px/375px 人工检查。
- [x] **T3 (P1, human: ~3h / CC: ~20min)** — 会话投影与验证契约 — 只消费终端投影；未知状态不等于登录失效；验证只接受带 `ready_page` / `login_page` 证据的明确结论
  - Surfaced by: Pass 2、Eng 9A — 会话读取/确认失败不得被误报为“需登录”；旧 `access_restricted` 不得写入远端登录状态。
  - Files: `frontend/dashboard/src/competitors/collection/collectionModel.js`, `CompetitorCollectionManagement.jsx`, `src/domain/competitor-collection.js`, `src/services/competitor-collection-service.js`, `desktop/collector/collector-runtime.js`, `test/competitor-collection-frontend.test.js`, `test/competitor-collection-service.test.js`, `test/collector-runtime.test.js`
  - Verify: `ready_page → ready`、`login_page → needs_login`、`unknown/access_restricted → 本机未确认且远端不降级`、`offline`、读取失败、`unbound`；服务端拒绝缺失或不匹配页面证据的验证请求。
- [x] **T4 (P1, human: ~3h / CC: ~20min)** — 删除旧访问账号运行链路与目标恢复 — 品类只归同行目标；新目标只选择终端已确认可用会话；删除会话后暂停目标并重新选择
  - Surfaced by: Pass 7、Eng 8A、Eng 14A — 不恢复访问账号或伪造会话品类能力；不自动迁移目标；活动任务存在时不得重选会话。
  - Files: `src/routes/competitor-collection.js`, `src/domain/competitor-collection.js`, `src/services/competitor-collection-service.js`, `src/db/repositories/competitor-collection-repository.js`, `frontend/dashboard/src/competitors/collection/collectionModel.js`, `CompetitorCollectionManagement.jsx`, `test/competitor-collection-*.test.js`, `test/collector-runtime.test.js`
  - Verify: 无 `accessAccountId` 的新会话和目标可创建定时/手动任务；会话删除后目标暂停并可重选；活动任务存在时重选返回 `409`；旧注册、重绑和访问账号 API 返回 `404`。
- [x] **T5 (P2, human: ~90min / CC: ~10min)** — 补抓与运行证据 — 将“立即采集”统一为“发布补抓”，以任务账本呈现状态与证据
  - Surfaced by: Pass 3 / Pass 7（7A、10A）— 需要避免 Web 直接操控浏览器的暗示。
  - Files: `CompetitorCollectionManagement.jsx`, `TodayDispatchBoard.jsx`, `RunEvidencePanel.jsx`, `collectionModel.js`, `test/competitor-collection-frontend.test.js`
  - Verify: 创建补抓后显示“已发布，等待终端领取”；运行记录按今日最新事件排序。
- [x] **T6 (P2, human: ~90min / CC: ~10min)** — 账本可访问性与窄屏体验 — 固定首列、全屏编辑抽屉、键盘焦点与 ARIA 状态
  - Surfaced by: Pass 6 — 高密度账本不能在窄屏退化为卡片，操作焦点必须可恢复。
  - Files: `CompetitorCollectionManagement.jsx`, `collectionUi.jsx`, `comparison/components/DataTable.jsx`, related frontend tests
  - Verify: 375px/768px/1024px 人工检查；Tab、Enter/Space、Esc 与屏幕阅读器标签检查。
- [ ] **T7 (P1, human: ~2h / CC: ~15min)** — 发布回归门禁 — 重写 PostgreSQL 生命周期门禁，并验证最新安装包内插件版本与真实 Electron＋插件＋Web 联调
  - Surfaced by: Eng 11A、12A — 旧测试仍依赖访问账号/重绑；历史上发生过源码与已安装插件版本漂移。
  - Files: `scripts/verify-competitor-collection-postgres.js`, `test/competitor-collection-*.test.js`, `test/collector-runtime.test.js`, `test/browser-session-agent-package.test.js`, `test/collector-package.test.js`, release checklist documentation
  - Verify: `npm test`；隔离 PostgreSQL 门禁；构建后比对 `dist/browser-session-agent/extension/manifest.json`；以最新 Electron 和内置插件完成“创建会话→登录→Web 可用→发布补抓→刷新结果”的真实验收。
  - Progress (2026-08-05): `npm test` 947/947、安装包版本核对、前端设计 smoke gate 已通过；PostgreSQL 门禁已改写为新生命周期，待提供本机 `POSTGRES_GATE_URL` 后执行；真实 Electron＋插件＋Web 的人工闭环验收待发布后执行，步骤见 `docs/browser-session-agent-deployment.md`。

## TODOS.md updates

本次没有新增延后 TODO。所有发现都直接形成 T1–T7；继续拆分只会让“终端拥有登录态、Web 管理业务”的收敛失焦。

## Completion Summary

```text
+====================================================================+
|         DESIGN PLAN REVIEW — COMPLETION SUMMARY                    |
+====================================================================+
| System Audit         | design.md 已读取；Web UI 范围明确            |
| Step 0               | 5/10；聚焦 Web 同行采集状态与职责边界        |
| Pass 1  (Info Arch)  | 4/10 → 9/10                                 |
| Pass 2  (States)     | 5/10 → 9/10                                 |
| Pass 3  (Journey)    | 6/10 → 9/10                                 |
| Pass 4  (AI Slop)    | 4/10 → 9/10                                 |
| Pass 5  (Design Sys) | 7/10 → 10/10                                |
| Pass 6  (Responsive) | 5/10 → 9/10                                 |
| Pass 7  (Decisions)  | 4 项已解决，0 项延后                         |
+--------------------------------------------------------------------+
| NOT in scope         | 已写入（5 项）                               |
| What already exists  | 已写入                                       |
| TODOS.md updates     | 0 项；全部转为实施任务                       |
| Approved Mockups     | 0；本环境没有设计图生成工具                   |
| Decisions made       | 10 项                                        |
| Decisions deferred   | 0                                            |
| Overall design score | 5/10 → 9/10                                  |
+====================================================================+
```

计划已具备设计实施条件；实施前必须对 T1–T7 运行新的 `/plan-eng-review`，验证前端收敛不会破坏终端、插件和服务端既有契约。

## Engineering Review Completion

```text
+====================================================================+
|           ENGINEERING PLAN REVIEW — COMPLETION SUMMARY             |
+====================================================================+
| Scope Challenge      | 所有 T1–T6 保留，按 T3 → T1/T2 → T4/T5 → T6 |
| Architecture Review  | 4 项：投影、首次补抓、旧写入口、兼容策略       |
| Code Quality Review  | 3 项：组件拆分、去访问账号、验证证据契约       |
| Test Review          | 覆盖图与本机测试计划已生成，2 项门禁            |
| Performance Review   | 1 项：活动任务期间禁止会话重选                  |
+--------------------------------------------------------------------+
| Failure modes closed | 旧账号建单、误报需登录、旧写入口、旧任务写回   |
| NOT in scope         | 已更新，未引入会话品类能力模型                  |
| TODOS.md updates     | 0；全部并入 T1–T7                               |
| Outside voice        | Codex CLI 空响应，未形成可采纳结论               |
| Parallelization      | T3/T4 先行；T1/T2 与 T7 可并行；T5/T6 依赖 T2    |
| Lake Score           | 10/10：所有完整性建议均已采纳                    |
+====================================================================+
```

测试计划：`~/.gstack/projects/nekuloZ-table_extraction_tool/nekulo-codex-wave-d-identity-workbench-eng-review-test-plan-20260805-135000.md`。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | 未运行 |
| Codex Review | `/codex review` | Independent 2nd opinion | 1 | CLEAN | 前次终端方案 7 项问题已解决 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 2 | CLEAN (PLAN) | 当前 Web 收敛方案：10 项问题均已决定并进入 T1–T7 |
| Design Review | `/plan-design-review` | UI/UX gaps | 2 | CLEAN | score: 5/10 → 9/10，10 项决策 |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | 未运行 |

**CODEX:** 已获授权执行外部只读检查，但本机 Codex CLI 空响应，未形成独立结论。

**VERDICT:** ENG CLEARED — 可以按 T3 → T1/T2 → T4/T5 → T6 → T7 实施；发布前必须完成 T7 的真实 Electron＋插件＋Web 验收。

NO UNRESOLVED DECISIONS
