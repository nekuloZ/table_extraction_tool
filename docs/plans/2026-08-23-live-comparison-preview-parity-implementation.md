# 直播对比预览保真修复 Implementation Plan

## 状态

- **工程评审结论：ENG CLEARED**
- **实施前提：** 本文件是本阶段唯一的执行计划。
- **历史基线：** `2026-08-23-live-comparison-frontend-code-quality-upgrade.md` 仅记录已落地的链区职责整理，不再作为本阶段待办。

## 目标与边界

将 `/live-comparison` 恢复到已确认预览的阅读顺序和交互：

```text
范围与来源
  -> 整体汇总与变化
  -> 已选账号周期表现
  -> 账号主表
  -> 账号完整指标
  -> 连续直播链 / 单场数据 / 链内主播时段对比
```

本阶段保留已有页面、真实 API、日期语义、连续直播链组件和数据模型；不迁入静态 HTML，不重算指标，不新增跨业务通用组件。

### 唯一的范围例外：直播数据单的原生消耗指标

用户已确认：直播页的成交、消耗、ROI、千次成本均只能来自 **直播数据单**；千川页的指标只能来自 **千川数据单**。因此需要把直播数据单已有的 `qianchuanSpend`、`paymentRoi`、`netRevenueRoi`、`costPerThousandExposure`、`hourlySpend` 恢复到 `source=live` 的比较响应。

- 不读取 `source=qianchuan` 来填充直播页。
- 不新增 endpoint、数据库迁移、指标公式或跨来源合并。
- 后端仅在现有 `GET /api/live-comparison/chains?source=live` 响应中追加已存在于直播数据单的字段；这是向后兼容的响应扩展。
- 比率和每小时指标只由整个周期的基础总量与实际直播时长计算，前端只显示服务端结果。

## 已确认决策

| 决策 | 结论 | 实施含义 |
| --- | --- | --- |
| D1 | 新建后继计划，旧计划保留为基线 | 不重复创建现有 `workspaceModel` 和三个链组件。 |
| D2 | 默认选中账号表第一个有效汇总账号 | 首屏立即显示周期表现和完整指标；无汇总时进入部分数据态。 |
| D3 | 直播指标只来自直播数据单 | 恢复 native live-sheet spend/ROI/cost 字段，不跨读千川数据单。 |
| D4 | 新建纯 `comparisonPresentationState` | 指标组合、默认选择、变化基准只定义一次。 |
| D5 | 账号与链路指标 tab 独立 | 新增 `accountMetricGroupId`、`chainMetricGroupId`；兼容旧 `groupId`。 |
| CEO D3/D4 | `ComparisonAnalysisSurface` + presentation state | `ComparisonApp` 继续只拥有路由、请求、范围和页面 shell。 |
| CEO D5/D6 | 共用主题结构 + 语义/截图验收 | 深色只改 token，不再覆盖页面几何；固定 comparison 验收矩阵。 |
| CEO D7/D8/D9 | 发布门禁、链空态、审计竞态 | 维持已实现的有效选择/空链/审计保护，并补回归验证。 |

## 架构与状态流

```text
ComparisonApp
  ├─ URL、日期范围、来源、请求生命周期、错误/刷新
  └─ ComparisonAnalysisSurface
       ├─ comparisonPresentationState(data, viewState)
       │    ├─ overall summary
       │    ├─ effective account selection
       │    ├─ period delta card
       │    └─ account full-metric groups
       ├─ SummaryBoard / AccountSummary（上区）
       └─ LiveComparisonWorkspace（下区）
            ├─ AccountComparisonTable
            ├─ AccountFullMetricTable
            └─ existing ChainSelectionPanel / ChainMetricMatrix / ChainEvidencePanel
```

```text
response + persisted viewState
  -> presentation derives effective account synchronously
  -> explicit user account/tab selection is persisted
  -> invalid or absent account falls back to first valid summary row

response + selectedChainIds
  -> existing workspaceModel filters invalid chains synchronously
  -> chain empty: account regions remain, chain detail regions disappear
```

## 实施顺序

### Task 1：恢复直播数据单的原生消耗字段

**Files**

- Modify: `src/domain/comparison/source-metric-contracts.js`
- Modify: `frontend/dashboard/src/comparison/comparisonMetricSchema.js`
- Modify: `test/comparison-source-contracts.test.js`
- Modify: `test/live-comparison-chains-service.test.js`
- Modify: `test/comparison-chains-frontend-model.test.js`

**Implementation**

1. 将 `qianchuanSpend` 纳入直播来源的 additive base metrics；移除它和直播数据单派生的 `paymentRoi`、`netRevenueRoi`、`costPerThousandExposure`、`hourlySpend` 的排除规则。
2. 在 `deriveLiveMetrics` 中，以直播数据单聚合的 `liveRevenue`、`netRevenue`、`qianchuanSpend`、`exposureCount` 和实际 `durationMinutes` 重新计算双 ROI、千次曝光成本和每小时消耗。
3. 扩展前端 live metric meta/group，使数值按 currency、ratio 和每小时口径格式化；不在浏览器计算或补零。
4. 修改“直播来源排除千川字段”的旧测试。新测试必须证明：只读取 live repository 的直播数据单，且 current/baseline 的房间与账号汇总均得到服务端计算的 native live-sheet 指标。

**Verify**

```powershell
node --test test\comparison-source-contracts.test.js test\live-comparison-chains-service.test.js test\comparison-chains-frontend-model.test.js
```

### Task 2：建立纯展示状态并拆开 tab 状态机

**Files**

- Create: `frontend/dashboard/src/comparison/comparisonPresentationState.js`
- Modify: `frontend/dashboard/src/comparison/comparisonViewState.js`
- Modify: `frontend/dashboard/src/comparison/components/LiveComparisonWorkspace.jsx`
- Create: `test/comparison-presentation-state.test.js`
- Modify: `test/comparison-view-state.test.js`

**Implementation**

1. `comparisonPresentationState` 只接受已规范化的 `data` 与 `viewState`，输出整体汇总、有效账号、周期基准、卡片指标对和完整指标字段；不访问 React、DOM、URL 或 API。
2. 默认账号为 `summary.accountTotals` 中第一个有效 `accountId`，以账号表顺序为准。缓存账号仍有效时优先使用；无有效汇总时返回明确 partial presentation，不伪造账号。
3. `comparisonViewState` 使用 `accountMetricGroupId` 和 `chainMetricGroupId`。旧 `groupId` 只作为内存恢复兼容值迁入 `chainMetricGroupId`，新写入不再耦合两个区域。
4. 保持 `workspaceModel` 的有效链选择、四条上限和审计 context 事实来源不变。

**Verify**

```powershell
node --test test\comparison-presentation-state.test.js test\comparison-view-state.test.js test\comparison-workspace-model.test.js
```

### Task 3：以薄组合层恢复预览阅读顺序

**Files**

- Create: `frontend/dashboard/src/comparison/components/ComparisonAnalysisSurface.jsx`
- Create: `frontend/dashboard/src/comparison/components/AccountFullMetricTable.jsx`
- Modify: `frontend/dashboard/src/comparison/App.jsx`
- Modify: `frontend/dashboard/src/comparison/components/LiveComparisonWorkspace.jsx`
- Modify: `frontend/dashboard/src/comparison/components/AccountComparisonTable.jsx`
- Modify: `test/comparison-frontend-contract.test.js`

**Implementation**

1. `ComparisonAnalysisSurface` 只编排上区的 `SummaryBoard`、选中账号周期表现和下区 workspace；不承接请求、URL 或链路选择逻辑。
2. 上区展示房间级整体汇总和相对等长基准变化。基准缺失时保留本期值，变化显示“基准不可用”，绝不显示零变化。
3. 下区按“账号主表 → 完整指标 → 连续直播链”排列。账号主表仍复用 `DataTable`；点击行仅更新账号状态。
4. `AccountFullMetricTable` 是 comparison 专属组件，复用 `DataTable` 展示当前账号的完整字段并由 `accountMetricGroupId` 控制。不得创建跨业务万能表格。
5. 单场数据和链内主播时段对比只读取 `chainMetricGroupId`；链区现有空态、有效选择和 audit context guard 不回退。

**Verify**

```powershell
node --test test\comparison-frontend-contract.test.js test\comparison-presentation-state.test.js
npm run build:dashboard
```

### Task 4：收敛主题结构与范围控件布局

**Files**

- Modify: `frontend/dashboard/src/styles.css`
- Modify only if required for semantic hooks: `frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`

**Implementation**

1. 保留现有 range 类型、纯日期自定义范围、校验和 URL 参数，只调整 comparison 区域的容器与布局 class。
2. 将 `.comparison-*` 的结构、间距、网格和响应式规则放在共用层；`html.dark` 只覆盖颜色、阴影、边框等 token，不能再改变控件排序或页面几何。
3. 以已确认静态预览为层级和密度基准，优化现有页面，不迁入静态 HTML 或伪造数值。
4. 桌面保持上区账本式层级，移动端按同一顺序单列折叠；不通过横向滚动隐藏关键指标。

### Task 5：固化状态、视觉与发布门禁

**Files**

- Modify: `frontend/dashboard/src/demo/scenarioState.js`（仅在新的展示状态需要 fixture 时）
- Modify: `scripts/verify-frontend-design.js`
- Modify: `test/demo-scenario-state.test.js`
- Modify: `test/frontend-design-runner-contract.test.js`
- Modify: `test/comparison-frontend-contract.test.js`

**Acceptance matrix**

| 场景 | 必须证明 |
| --- | --- |
| 默认 success | 首屏显示整体汇总、默认账号周期表现、账号表、完整指标和链区。 |
| 自定义日期范围 | 显示起止日期、实际直播时长和等长基准；不显示单日文案。 |
| invalid / stale account | 同一 render 即回退到账号表首个有效汇总账号。 |
| baseline missing / partial | 本期值保留，delta 不伪造为零。 |
| comparison-chains-empty | 账号表与完整指标仍在；链区空态；无单场和主播时段明细。 |
| 审计 A→B 竞态 | A 晚到不能覆盖 B；卸载后不写状态。 |
| tab isolation | 账号完整指标 tab 不改变链路矩阵 tab，反之亦然。 |
| Light / Dark × desktop / mobile | 结构一致，输出 comparison 专用截图供预览验收。 |

**Verify**

```powershell
node --test test\comparison-source-contracts.test.js test\live-comparison-chains-service.test.js test\comparison-chains-frontend-model.test.js test\comparison-presentation-state.test.js test\comparison-view-state.test.js test\comparison-workspace-model.test.js test\comparison-frontend-contract.test.js test\demo-scenario-state.test.js test\frontend-design-runner-contract.test.js
npm run build:dashboard
npm run verify:frontend-design:smoke
npm run verify:frontend-design
npm test
```

发布前必须审阅 comparison 的 Light/Dark 截图。发布后实际访问 `/live-comparison`，核对来源、范围、默认账号、tab 隔离、链空态与主题，并保留截图；任何一项失败均回滚上一个已验证版本。

## 不在本阶段实施

- 不跨读或合并直播与千川数据单。
- 不新建 endpoint、数据库迁移、指标公式或缓存层。
- 不迁入 `design-preview-analysis-workbench.html` 的静态 DOM 或演示数据。
- 不重做连续直播链、单场数据、主播时段对比的领域逻辑。
- 不改主播对比页、公共 `DataTable` 行为、URL 日期参数语义或接口路径。
- 不自动提交、合并、部署或覆盖当前工作树中的用户改动。

## 工程评审记录

| 领域 | 结论 |
| --- | --- |
| 架构 | 新组合层只编排既有区域；展示派生集中为纯函数。 |
| 数据来源 | D3 后，live native metrics 由 server 聚合并随现有响应返回；没有跨来源请求。 |
| 状态机 | 默认账号、失效回退、账号/链 tab 隔离、链空态和审计竞态均有明确 owner。 |
| 性能 | 沿用现有约 22 链 demo；只允许局部 `useMemo`，不提前引入缓存、虚拟化或全局 memo。 |
| 测试 | 当前基线 33/33 通过，但其中一项明确断言旧的 live-field 排除；Task 1 将按 D3 替换该契约。 |
| 发布 | 自动状态/截图验收加线上页面核验，失败回滚到上一个已验证版本。 |

**VERDICT：ENG CLEARED。按 Task 1 → Task 5 串行实施。**
