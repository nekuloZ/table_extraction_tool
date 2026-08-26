# 直播对比：账号周期表现的密度与基准透明化实施计划

## 状态

- **设计与工程评审：已确认；本 worktree 已实施并完成本地验证，未部署。**
- **适用页面：** 生产 `/live-comparison`，仅 `直播数据` 与 `千川数据` 的现有展示层。
- **基线版本：** 已上线 `v1.1.223`（`8b63d14`）。
- **实施范围：** 11 个既有文件；不新增组件、服务、测试框架或数据接口。
- **前置计划：** `2026-08-23-live-comparison-preview-parity-implementation.md` 已完成并保留为上线基线；本计划只描述其后的展示细化，不回写历史实施记录。

## 目标与边界

在不改变已确认页面阅读顺序的前提下，优化选中账号的“周期表现”：

```text
范围与来源
  -> 整体汇总（最高层级）
  -> 选中账号 · 周期表现（紧凑、可独立阅读）
  -> 账号经营对比
  -> 完整指标
  -> 连续直播链 / 单场数据 / 链内主播时段对比
```

用户在账号周期卡中必须一眼看清：本期是什么、实际比较的是哪段时间、变化是否可比；选择账号后必须知道周期卡已更新，但页面不得静默跳转。

### 不在本阶段实施

- 不改变直播数据单与千川数据单的来源隔离、指标公式、服务端聚合或接口路径。
- 不重做整体汇总、账号对比表、完整指标表、连续直播链、单场数据或链内主播时段对比。
- 不新增跨业务通用卡片、不复制 `DataTable`，也不把宽表改成卡片列表。
- 不自动滚动、复位表格位置、改变 URL 日期语义或自动部署。

## 已确认设计决策

| 决策 | 结论 | 实施约束 |
| --- | --- | --- |
| D3 | 标题区双段范围 | 账号卡独立展示“本期”与“对比”，不依赖用户回到整体汇总寻找基准。 |
| D4 | 账号独立比较状态 | 账号 `available` 正常展示变化；账号无基准时说明“该账号无可比基准 · 仅展示本期”并隐藏全部变化；整体 `partial` 不降低一个实际可比账号。 |
| D5 | 显式、非打断式选择反馈 | 行被选中后保留滚动位置，显示已更新状态与“查看周期表现”明确入口；不自动跳转。 |
| D6 | 账号卡采用紧凑账本规格 | 整体汇总保留最大视觉权重；账号卡降低格高与主金额尺寸，取消随 viewport 变化的字号。 |
| D7 | 演进 `AccountSummary` | 新增窄范围结构化 `scope` 展示合同，保留 `caption` 兼容；不新建重复的周期卡组件。 |
| D8 | 响应式与可访问性完整覆盖 | 窄屏范围不截断、指标对单列；选择状态可由键盘与屏幕阅读器获知，显式入口满足 44px 触控高度。 |
| D9 | 使用真实日期范围 | 可比时展示实际本期和服务端 `data.baseline`；仅服务端范围无效时使用 `baselineRange` 兼容回退，并标注“前一等长周期”；单日自动简写，自定义区间显示完整起止日期。 |

## 展示与状态合同

### 账号周期卡范围说明

`comparisonPresentationState` 必须输出结构化范围，JSX 不得自行拼接日期、比较状态或兜底文案。可比范围以服务端 `data.baseline` 的有效起止日期为准；仅当服务端范围缺失或无效、且账号可比时，才使用已解析的 `baselineRange` 兼容回退。账号不可比时绝不因回退而伪造比较期。

| 状态 | 账号卡范围说明 | 变化值 |
| --- | --- | --- |
| `available` | `本期 2026/08/10—08/16 · 3 条直播链 · 实际直播 12.0 小时｜对比 2026/08/03—08/09 · 前一等长周期` | 显示相对该账号基准期的 delta。 |
| `missing_baseline` / 无账号基准 | `本期 …｜该账号无可比基准 · 仅展示本期` | 所有主指标与次级指标均不显示 delta，绝不伪造 `0`。 |
| 整体 `partial`，当前账号 `available` | 仍按 `available` 展示账号实际基准期。整体卡继续说明“基准期部分可用”。 | 显示该账号真实 delta。 |
| 无有效账号汇总 | `当前范围暂无账号汇总`，保留整体汇总与下方空态。 | 不渲染虚构账号或空 delta。 |

单日只显示单个日期；自定义或多日范围始终显示起止日期。范围说明在桌面可以同行，在窄屏可自然换行，但不得用 `truncate` 隐藏比较对象。

### 账号选择反馈

```text
账号经营对比（当前滚动位置）
  -> 点击 / Enter / Space 选择一行
  -> 行高亮保持；aria-live 宣告“已选择 <账号>，周期表现已更新”
  -> 用户可点击“查看周期表现”
  -> 平滑定位到上方账号周期卡，并将其标题获得焦点
```

“查看周期表现”是用户主动操作才会执行的定位；刷新、筛选、行选择均不得自动滚动或丢失表格比较上下文。

## 视觉规格

`/live-comparison` 继续遵守 `design.md` 的暖白运营账本、平面指标格、有限圆角和 token 主题。不能用新阴影、嵌套卡片、渐变或装饰图标掩盖信息问题。

| 区域 | 整体汇总 | 账号周期表现 |
| --- | --- | --- |
| 信息优先级 | 页面最高，现有层级保持 | 第二层，可扫读但明显更紧凑 |
| 卡头 | 保持既有整体汇总规格 | 基准最小高度约 38px；标题 14px；范围文本 11–12px，非胶囊化的语义文本组 |
| 一级金额区 | 保持现有整体规格 | 不保留横跨整行的一级金额区；账号卡使用 4 × 2 指标矩阵，成交 / 净成交作为跨 2 格的主指标 pair，固定 24px serif 数字 |
| 指标格 | 保持现有账本格 | 最小高度约 64px；标签 11px；数值 14px 等宽字体；不加独立阴影或圆角 |
| 分隔与状态 | 使用既有 `--cmp-line` 和语义 token | `success` / `danger` 只补充文字与箭头，范围可比性不能只用颜色表达 |

### 响应式

| 视口 | 周期范围 | 指标格 | 表格与操作 |
| --- | --- | --- | --- |
| ≥1280px | 本期、对比期在同一范围组内优先同行显示 | 三列指标对，两行 | 保持账号首列固定与宽表横向滚动能力。 |
| 768–1279px | 范围组允许两行，不截断日期 | 两列指标对 | 账号行仍可点击、Enter / Space 激活。 |
| <768px | 标题、范围组按内容换行；本期与对比分行可读 | 每个指标对单列，保留一格两指标的配对 | 表格保留横向滚动与固定账号列；“查看周期表现”触控高度不少于 44px。 |

Light / Dark 只由现有语义 token 切换，两个主题都要验证范围文本、状态文本和 focus ring 的可读性。

## 组件与状态职责

| 层 | 责任 | 不负责 |
| --- | --- | --- |
| `comparisonPresentationState.js` | 以当前账号、账号 availability、当前范围、服务端 baseline 与兼容回退派生结构化 `scope`、可否显示变化和可访问状态文案 | 请求、React state、DOM、日期/指标重算。 |
| `ComparisonAnalysisSurface.jsx` | 持有账号周期卡锚点；把展示模型、仅用户触发的播报和显式定位回调连接起来 | 复制表格、计算数据口径。 |
| `AccountSummary.jsx` | 新增可选 `scope` 与 `headingId` 语义 prop；`scope` 缺失时完整保留旧 `caption` 行为 | 解析范围、判断 availability、管理焦点。 |
| `AccountComparisonTable.jsx` | 展示当前选中账号、仅由用户激活写入的 `aria-live` 更新状态和明确的“查看周期表现”动作 | 控制页面自动滚动或派生比较状态。 |
| `styles.css` | 保持 `overall` 与 `account` 的独立尺寸层级、响应式、reduced-motion 与主题 token | 业务数据或跨来源补值。 |

## 实施任务

### T1（P1）— 派生账号级范围与比较状态

**Files**

- Modify: `frontend/dashboard/src/comparison/comparisonPresentationState.js`
- Modify: `frontend/dashboard/src/comparison/components/ComparisonAnalysisSurface.jsx`
- Modify: `test/comparison-presentation-state.test.js`
- Modify: `test/comparison-frontend-contract.test.js`

**Implementation**

1. 将当前账号的 `available` / 无基准状态归一到纯展示模型；全局 `comparisonAvailability.partial` 不替代账号级 availability。
2. 输出含 `current`、`comparison`、`status` 与 `showChange` 的 `scope`；有效 `data.baseline` 优先于 `baselineRange`，后者只在账号可比且服务端范围缺失或无效时回退；缺失基准时不输出 comparison 或任何 delta。
3. 将整体和账号卡都改为只消费展示模型的 scope，不在 JSX 中重复拼接日期或比较规则。
4. 为服务端优先、兼容回退、账号无基准（即使存在回退范围）和整体 partial/账号 available 写纯模型断言。

**Verify**

```powershell
node --test test\comparison-presentation-state.test.js test\comparison-frontend-contract.test.js
```

### T2（P1）— 演进共享汇总卡标题区

**Files**

- Modify: `frontend/dashboard/src/comparison/components/AccountSummary.jsx`
- Modify: `frontend/dashboard/src/styles.css`
- Modify: `docs/frontend-component-reuse.md`
- Modify: `test/comparison-frontend-contract.test.js`

**Implementation**

1. 添加可选的结构化 `scope` 与 `headingId` prop；优先渲染 scope，未提供时保持 `caption` 的既有文本、title 和截断行为。
2. 账号卡的 scope 使用普通语义文本和分隔，而不是新的状态胶囊；范围信息在窄屏取消截断。
3. 只在 `account` 周期变体应用紧凑账本尺寸：38px 卡头基准、4 × 2 指标矩阵、64px 常规指标格、成交 / 净成交跨 2 格且最小高 78px、24px serif 主金额、14px 次级数值、11px 标签；不保留横跨整行的主指标区，也不修改 `summaryLayout.js` 的共享尺寸合同。
4. 不改变整体汇总尺寸、指标顺序、金融字段字体规则或任何指标公式。

**Verify**

```powershell
npm run build:dashboard
node --test test\comparison-frontend-contract.test.js test\frontend-theme-contract.test.js
```

### T3（P2）— 补齐显式账号选择反馈

**Files**

- Modify: `frontend/dashboard/src/comparison/components/ComparisonAnalysisSurface.jsx`
- Modify: `frontend/dashboard/src/comparison/components/AccountComparisonTable.jsx`
- Modify: `test/comparison-frontend-contract.test.js`

**Implementation**

1. 维持现有行高亮与 `DataTable` 的鼠标、Enter、Space 激活能力。
2. 只有 `DataTable` 的行用户激活回调才能在 `ComparisonAnalysisSurface` 写入“已选择 <账号>，周期表现已更新”的本地 `aria-live` 文案；默认选择、缓存恢复、刷新、日期切换和失效回退只能更新视觉状态，不能播报。
3. 账号卡外层 section 使用 `aria-labelledby` 与 `tabIndex={-1}`；“查看周期表现”按钮通过受控回调、`scrollIntoView` 和 `focus({ preventScroll: true })` 显式定位；遵从 `prefers-reduced-motion`，不在行选择、刷新或日期切换时自动滚动。

**Verify**

```powershell
node --test test\comparison-frontend-contract.test.js
```

### T4（P1）— 固化窄屏、主题与状态验收

**Files**

- Modify: `frontend/dashboard/src/styles.css`
- Modify: `frontend/dashboard/src/demo/handlers.js`
- Modify: `frontend/dashboard/src/demo/fixtures/comparisonChains.js`
- Modify: `scripts/verify-frontend-design.js`
- Modify: `test/comparison-frontend-contract.test.js`

**Implementation**

1. 为 ≥1280px、768–1279px、<768px 写明范围组、指标格和操作的布局规则；移动端每个指标对单列，宽表仍可横向滚动。
2. 让 demo handler 将请求的自定义开始/结束日期传入 comparison fixture；fixture 以该真实本期生成前一等长对比期，避免固定日期使截图伪绿。
3. 覆盖可比、账号无基准、整体部分可比、单日、自定义日期范围、切换账号的状态；主值保留，变化不可用时不造零。
4. 在 Light / Dark × desktop / mobile 中检查范围文本、选中行、状态文本、focus ring 与 44px 触控入口；浏览器脚本还必须断言默认/行选择不滚动、仅主动入口滚动聚焦、live announcement 时机，以及卡内实际自定义本期/对比期文本。

**Verify**

```powershell
npm run verify:frontend-design:smoke
npm run verify:frontend-design
npm run test:serial
```

## 验收清单

- [ ] 账号周期卡在无需查看整体汇总的情况下，能读出本期、比较期、比较规则与直播链 / 实际时长。
- [ ] 自定义范围显示实际基准起止日期，不简写为歧义的“较上期”。
- [ ] 基准缺失的账号保留本期值、明确说明不可比，并且不显示零变化。
- [ ] 一个账号可比时，即使整体为 `partial`，该账号仍显示真实变化。
- [ ] 选择账号不自动滚动；用户激活“查看周期表现”后才定位且焦点可追踪。
- [ ] 整体汇总仍是最大层级；账号卡在桌面更紧凑，标签与次级数值符合可读字号。
- [ ] 手机范围文本不截断、指标对单列；宽表和固定账号列仍可用。
- [ ] Light / Dark、桌面 / 移动、成功 / 无基准 / 自定义范围均通过截图和契约验收。

## What already exists

- `AccountSummary`、`SummaryBoard`、`ComparisonAnalysisSurface` 已形成展示组合层，且不会计算业务指标。
- `comparisonPresentationState` 已集中有效账号和指标对；本轮只扩展账号级 comparison scope。
- `DataTable` 已提供行高亮、Enter / Space 激活、focus ring、固定首列和横向滚动。
- `DateRangeFilter`、`resolveComparisonBaseline` 和当前 `baselineRange` 已提供统一的日期范围语义。
- `design.md` 已定义账本式高密度、字体分工、范围可见、无静默跳转、Light / Dark 与移动端约束。

## NOT in scope

- 跨来源指标、后端 aggregation、历史数据修复：本轮没有口径或模型问题。
- 连续直播链、单场数据、主播时段对比：当前结构被保留，不与周期卡视觉细化耦合。
- 账号表列、排序、固定列或列设置：仅补选择后的反馈，不改变成熟 `DataTable` 行为。
- 视觉探索 mockup：本机 gstack designer 未配置，本计划以已上线页面和既有设计契约为基线；实施后必须用真实截图验收。

## TODOS.md

无延期设计债务。本轮涉及的状态、移动端和可访问性均纳入 T1–T4，不新建 `TODOS.md` 条目。

## Implementation Tasks

Synthesized from this design review. Run with Codex; checkbox as you ship.

- [x] **T1 (P1, human: ~45min / Codex: ~15min)** — `comparisonPresentationState` — 派生账号级本期、比较期与不可比 scope
  - Surfaced by: Pass 1 / Pass 2 / D3-D4 — 账号周期卡缺少实际基准，且全局 partial 不能覆盖账号可比性。
  - Files: `frontend/dashboard/src/comparison/comparisonPresentationState.js`, `frontend/dashboard/src/comparison/components/ComparisonAnalysisSurface.jsx`, `test/comparison-presentation-state.test.js`, `test/comparison-frontend-contract.test.js`
  - Verify: `node --test test\comparison-presentation-state.test.js test\comparison-frontend-contract.test.js`
- [x] **T2 (P1, human: ~45min / Codex: ~15min)** — `AccountSummary` — 在现有汇总卡中渲染结构化范围并保留 caption 兼容
  - Surfaced by: Pass 5 / D7 — 不新增重复周期卡，范围语义有单一展示 owner。
  - Files: `frontend/dashboard/src/comparison/components/AccountSummary.jsx`, `frontend/dashboard/src/styles.css`, `docs/frontend-component-reuse.md`, `test/comparison-frontend-contract.test.js`
  - Verify: `npm run build:dashboard`
- [x] **T3 (P2, human: ~30min / Codex: ~10min)** — `ComparisonAnalysisSurface` + `AccountComparisonTable` — 提供非打断式选中反馈与显式定位
  - Surfaced by: Pass 3 / D5 — 选择账号后不应静默跳转，也必须可查看已更新卡片。
  - Files: `frontend/dashboard/src/comparison/components/ComparisonAnalysisSurface.jsx`, `frontend/dashboard/src/comparison/components/AccountComparisonTable.jsx`, `test/comparison-frontend-contract.test.js`
  - Verify: `node --test test\comparison-frontend-contract.test.js`
- [x] **T4 (P1, human: ~45min / Codex: ~15min)** — comparison CSS + visual runner — 固化紧凑密度、窄屏和主题状态验收
  - Surfaced by: Pass 4 / Pass 6 / D6-D8 — 账号卡需与整体区分层级，且范围、焦点和触控操作在所有视口可读可用。
  - Files: `frontend/dashboard/src/styles.css`, `frontend/dashboard/src/demo/handlers.js`, `frontend/dashboard/src/demo/fixtures/comparisonChains.js`, `scripts/verify-frontend-design.js`, `test/comparison-frontend-contract.test.js`
  - Verify: `npm run verify:frontend-design && npm run test:serial`

## Engineering Test Coverage Plan

```text
CODE PATHS                                                USER FLOWS
[+] comparisonPresentationState.js                        [+] /live-comparison
  |- [PLANNED ★★★] server baseline wins                     |- [PLANNED ★★★ → E2E] default account renders without announcement
  |- [PLANNED ★★★] valid compatibility fallback             |- [PLANNED ★★★ → E2E] row click preserves scroll and announces selection
  |- [PLANNED ★★★] missing account baseline hides delta     |- [PLANNED ★★★ → E2E] explicit action scrolls then focuses period section
  `- [PLANNED ★★★] overall partial/account available        `- [PLANNED ★★★ → E2E] custom range renders actual current and baseline dates

[+] ComparisonAnalysisSurface + AccountSummary             [+] Accessibility and responsive states
  |- [PLANNED ★★] scope is presentation-owned               |- [PLANNED ★★★] no announcement on restore/refresh/fallback
  |- [PLANNED ★★] heading id and labelled focus target      |- [PLANNED ★★★] reduced motion does not request smooth scrolling
  `- [PLANNED ★★] no inline range fallback                  `- [PLANNED ★★] mobile range is untruncated; action is at least 44px

[+] demo handler + comparison fixture
  `- [PLANNED ★★★ → E2E] request custom start/end derives an equal-length prior baseline

COVERAGE TARGET: 12/12 paths planned (100%)
QUALITY TARGET: ★★★ 9 | ★★ 3 | ★ 0
```

**Test ownership**

- `test/comparison-presentation-state.test.js` — pure range authority, fallback, availability and no-delta branches.
- `test/comparison-frontend-contract.test.js` — component wiring, semantic ids, user-only announcement ownership, no duplicate card, responsive/reduced-motion source contract.
- `scripts/verify-frontend-design.js` — real demo-browser interaction and focus assertions for `/live-comparison` in both smoke and full runs; no new runner or test framework.

## Design Review Summary

| 项目 | 评审前 | 决策后 |
| --- | ---: | ---: |
| 信息架构 | 7/10 | 10/10 |
| 交互状态 | 6/10 | 10/10 |
| 用户旅程 | 7/10 | 10/10 |
| 视觉密度与模板化风险 | 8/10 | 10/10 |
| 设计系统对齐 | 7/10 | 10/10 |
| 响应式与可访问性 | 7/10 | 10/10 |
| 未决设计 | 1 项 | 0 项 |
| **整体** | **6/10** | **10/10（待真实截图验收）** |

**已确认：** D3–D9。

**未决：** 无。
**设计 mockup：** 0 个；原因是本机 gstack designer 未配置，不能用静态预览替代真实实现验收。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Codex Review | `/codex review` | Independent 2nd opinion | 0 | — | — |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR (SCOPE_REDUCED) | 6 issues decisioned, 0 critical gaps; bounded to 11 files. |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR (FULL) | score: 6/10 → 10/10, 7 decisions |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |
| Outside Voice | Independent plan challenge | Logic and feasibility gaps | 1 | ADVISORY COMPLETE | 3 findings; range authority and interaction gates folded, custom-range fixture expansion confirmed. |

- **VERDICT:** DESIGN + ENG CLEARED — implementation completed locally; release verification remains a later, separate step.

## Implementation Result (2026-08-24)

- All 11 approved files were implemented within scope; the existing `output/` directory only contains generated verification artifacts and was not cleaned or otherwise repurposed.
- The selected A density layout replaces the account-period standalone primary band with a 4 × 2 matrix: the成交 / 净成交 pair spans two cells, followed by the six existing paired metric groups. Overall summary, formulas, source isolation and comparison scope are unchanged.
- After the A selection, local checks passed: targeted contract and presentation tests (10/10), dashboard production build, and frontend smoke (26/26), including the DOM assertion for one matrix primary tile, zero legacy primary bands and seven metric tiles.
- The earlier full visual verification (125/125) and serial suite (1164/1164) predate this selected A layout; rerun them before any release gate.
- The worktree remains uncommitted and has not been deployed. Production release needs a separate explicit authorization and live acceptance check.

NO UNRESOLVED DECISIONS
