# 统一前端设计纠偏实施计划

> 更新日期：2026-07-14  
> 状态：Design complete，尚未开始实现，尚未部署  
> 分支：`codex/vps-history-refactor`  
> 视觉基线：`design.md` 中确认的 V5 工作台方案  
> 前置计划：`docs/plans/2026-07-13-unified-frontend-design-implementation.md`

## 1. 结论

本轮不是重做九个模块，而是纠正实现与 V5 预览之间的整体设计偏差，同时保留现有功能、数据字段、表格与已经对齐的页面。

纠偏重点只有三类：

1. 把主播、千川素材、同行对比从“指标卡/配置卡优先”改回“核心任务与表格优先”。
2. 统一 Tremor 与自定义控件的语义、颜色、状态和反馈，消除默认亮蓝色泄漏。
3. 用自动化检查加九模块人工对照图作为上线硬门槛，避免再次出现预览和实现整体气质不一致。

表格具体列宽、列顺序和 4-12px 的局部间距允许基于真实数据调整，不作为阻塞项；信息层级、主题风格、控件语义、首屏任务面和核心表格位置必须与 V5 一致。

## 2. 当前审计结果

| 模块 | 当前对齐度 | 本轮处理 |
|---|---:|---|
| 直播排班 `/schedule` | 部分对齐 | 修正亮蓝控件、反馈状态和工具栏语义，保留时间轴 |
| 主播管理 `/streamers` | 明显偏离 | 去除首屏 KPI 卡墙，桌面表格优先，移动端实体卡优先 |
| 直播数据 `/live-data` | 部分对齐 | 修正控件主题和状态表达，保留现有表格与 Sheet 详情 |
| 千川数据 `/qianchuan-data` | 部分对齐 | 修正控件主题和状态表达，保留现有数据流程 |
| 千川素材 `/qianchuan-materials` | 明显偏离 | 七项指标压成单条汇总带，素材表格提前 |
| 数据对比 `/live-comparison` | 基本对齐 | 只做回归保护，不重构整体结构 |
| 单场详情 `/live-comparison/session/:sheetId` | 基本对齐 | 只做回归保护，不重构整体结构 |
| 同行对比 `/competitors` | 明显偏离 | 合并同行表格优先，导入/采集配置进入任务抽屉 |
| 设备授权 `/browser-sessions` | 基本对齐 | 只做回归保护，不重构整体结构 |

## 3. 已确认设计决策

| ID | 决策 | 实施约束 |
|---|---|---|
| `IA-CORR-01A` | 任务优先的信息层级 | 主播默认表格；素材为汇总带后接表格；同行为筛选后接合并表格 |
| `STATE-CORR-01A` | 状态在受影响区域内持续呈现 | Toast 只用于瞬时成功；刷新失败时保留上一次成功数据并标记陈旧 |
| `JOURNEY-CORR-01A` | 只记住用户明确选择的稳定模式 | 筛选沿用 URL/页面状态；抽屉、弹窗和采集配置默认关闭 |
| `SLOP-CORR-01A` | 删除卡片化装饰 | 素材只保留一条扁平汇总带；主播计数进入筛选；不做独立圆角指标格 |
| `SYSTEM-CORR-01A` | 建立轻量语义控件层 | 统一按钮语义并重映射 Tremor token，不允许默认亮蓝泄漏 |
| `RESP-CORR-01A` | 主播采用自适应双视图 | 桌面默认表格，移动端默认实体卡，两端偏好分别记忆 |
| `OPS-CORR-01A` | 同行导入与采集配置进入任务面板 | 桌面右侧抽屉，移动端全宽面板；操作时仍保留表格上下文 |
| `QA-CORR-01A` | 自动化与人工九模块对照均为上线硬门槛 | 未通过 V5 对照签字，不部署 |

未解决设计决策：0。延期设计决策：0。TODO 候选：0。

## 4. What Already Exists

以下能力已经存在，本轮直接复用，不另造第二套：

- 全局壳层、侧边栏和主题入口：`frontend/dashboard/src/components/Layout.jsx`、`Sidebar.jsx`、`src/styles.css`。
- 排班时间轴与完整操作：`ScheduleToolbar.jsx`、`TimelineGrid.jsx`、相关 dialogs 和 hooks。
- 主播筛选、名册、创建和编辑流程：`StreamerControls.jsx`、`StreamerRosterList.jsx`、`StreamerCreateForm.jsx`、`StreamerEditDrawer.jsx`。
- 直播数据和千川数据 Sheet 详情：两个 `SheetDetail.jsx` 及各自 model。
- 千川素材分析、图表、素材表和明细表：`QianchuanMaterialsControls.jsx`、`QianchuanMaterialsChart.jsx`、`QianchuanMaterialsTables.jsx`。
- 同行数据模型和现有字段/动作：`CompetitorsView.jsx`、`competitorTableModel.js`。
- 已对齐的数据对比、单场详情、设备授权页面及其 DataTable。
- 已有 frontend contract tests、demo fixtures、主题切换和 dashboard build 流程。
- 根项目已包含 `puppeteer-core`，视觉验证脚本优先复用，不增加浏览器自动化依赖。

## 5. NOT in Scope

本轮明确不做：

1. 不修改后端 API、数据库结构、抓取逻辑和业务计算口径。
2. 不删除现有表格、字段、筛选条件、导入、导出、采集或授权能力。
3. 不重做已经基本对齐的数据对比、单场详情和设备授权页面。
4. 不引入新的通用组件库、重型 Design System 或新的状态管理框架。
5. 不为未来需求预留额外 dashboard、图表或 KPI 卡。
6. 不在人工视觉验收前部署生产环境。

## 6. 全局设计合同

### 6.1 首屏与信息顺序

以 `1600x1000` 视口为基准：

- 应用标题与页头总高度不超过 `112px`。
- 页面筛选和操作区总高度不超过 `144px`。
- 核心工作面顶部必须在 `y <= 360px` 出现。
- 核心工作面之前最多有一个带边框的工具面板。
- 页面顺序统一为：标题/范围说明 -> 筛选与主操作 -> 核心任务面 -> 次级分析或配置。
- 主播、千川素材、同行对比不得在核心表格前出现独立 KPI 卡行。

### 6.2 控件语义

- `primary`：每个可见任务区最多一个，使用深色实底。
- `secondary`：浅底描边，承载刷新、导出、列设置等次级动作。
- `ghost/icon`：仅用于低频工具动作，图标按钮必须有 tooltip 和可访问名称。
- `danger`：只用于破坏性动作；警告和异常状态不借用 primary 样式。
- 日期范围、状态筛选、视图切换统一使用语义适配层，业务页面不再直接拼接 Tremor 默认色。
- Light/Dark 均不得出现未定义的高饱和亮蓝按钮、焦点环或选中态。

### 6.3 卡片、边界与阴影

- 页面分区使用无框布局或全宽带，不把每个指标包装成卡片。
- 卡片仅用于独立重复实体、弹窗、抽屉和确实需要边界的工具。
- 卡片圆角不超过 `8px`，常规工作面不使用漂浮阴影。
- 不允许 card inside card；表格外壳只保留一层边界。

### 6.4 状态反馈

- Loading：在将被替换的工作面内显示骨架或进度，不让页面结构跳变。
- First-load error：在工作面内显示错误原因与重试动作。
- Refresh error：保留上一次成功数据，显示“数据可能已过期”和重试，不清空表格。
- System empty：说明系统尚无数据，并给出唯一可执行的下一步。
- Filter empty：保留筛选器，说明当前条件无结果并提供清空筛选。
- Partial：成功内容继续展示，失败来源在对应区域标记，不把整页降级为错误页。
- Success：只有导入、保存、导出等瞬时完成事件使用 Toast；持续状态留在页面内。

## 7. 模块目标

### 7.1 直播排班

- 保留现有时间轴、拖拽、导入、导出、分享、飞书设置和帮助流程。
- 工具栏只保留一个视觉主操作；其余动作按 secondary/icon 层级呈现。
- 选择、拖拽、导出和同步反馈进入时间轴或工具栏对应区域。
- 不改变排班数据结构和 TimelineGrid 的核心交互。

### 7.2 主播管理

- 桌面首屏顺序：标题 -> 搜索/状态/视图与创建 -> 主播表格。
- 不显示 SummaryTile/KPI 卡行；总数、合作中、暂停等计数进入筛选标签。
- 桌面默认表格，移动端默认实体卡；用户手动切换后分别记忆桌面和移动端偏好。
- 创建和编辑继续使用现有 form/drawer；关闭后焦点返回触发按钮或对应行。
- 表格和卡片都保留现有身份、状态、账号与操作信息，不因换视图减字段。

### 7.3 直播数据与千川数据

- 保留当前 Sheet 列表、详情、截图证据、指标和表格流程。
- 修正日期、刷新、导出和分页控件的颜色与层级。
- 加载、无数据、首次错误、刷新错误和部分数据状态放在对应表格/详情区域。
- 切换 Sheet 后保留页面层级，不用 Toast 代替持续错误状态。

### 7.4 千川素材

- 首屏顺序：标题 -> 时间/账号筛选 -> 单条七指标汇总带 -> 素材表格。
- 七项现有指标全部保留，但压缩为一个连续、扁平、可扫描的 ledger strip。
- 汇总带无独立图标、无七个圆角小卡、无阴影。
- 图表和判断信息移动到素材表格之后，作为次级分析。
- 复用现有素材表和明细表，列与业务动作不得删减。

### 7.5 同行对比

- 首屏顺序：标题 -> 范围/同行筛选与刷新 -> 合并后的父子同行 DataTable。
- 原有两个同行表格合并为一个可展开/分组的 DataTable，保留原字段和操作。
- 导入、插件、出价、排期、批量采集等配置进入任务抽屉。
- 桌面为右侧抽屉，移动端为全宽任务面板；打开后表格仍保留上下文。
- 抽屉默认关闭，关闭后焦点返回原触发器；未保存离开沿用现有确认策略。

### 7.6 回归保护模块

- 数据对比继续使用确认的“整体汇总替代指标卡”结构。
- 同行/账号比较继续采用一个合并表格，不重新拆分。
- 单场详情继续保持左侧汇总与右侧原始证据结构。
- 设备授权继续保持汇总后接两个 DataTable 的工作台结构。
- 只修复共享 token 或控件变化造成的回归，不主动重构。

## 8. 响应式与可访问性

| 场景 | 要求 |
|---|---|
| Desktop `1600x1000` | 核心表格/时间轴 `y <= 360px`；同行抽屉从右侧进入 |
| Laptop `1366x768` | 页面不出现整体横向滚动；工具栏可换行但不得遮挡标题或表格 |
| Mobile `390x844` | 主播默认实体卡；同行任务面板全宽；核心操作保持可见 |
| Narrow mobile `360x800` | 长名称可换行或截断并提供完整名称；按钮文案不溢出 |
| DataTable | 素材和同行保留横向滚动，固定首个识别列，不把宽表强行卡片化 |
| Keyboard | 所有按钮、筛选、行操作、抽屉和弹窗可按 Tab 到达，焦点顺序符合视觉顺序 |
| Focus | 使用主题化可见焦点环，不依赖颜色单独表达状态 |
| Zoom | `200%` 缩放不遮挡、重叠或丢失主操作 |
| Touch | 移动端点击目标至少 `44x44px`，横向表格滚动不阻断纵向页面滚动 |
| Motion | 抽屉和状态切换遵循 `prefers-reduced-motion` |

## 9. 实施任务

### Task 0：冻结基线并先写失败合同

**新增**

- `test/frontend-design-correction-contract.test.js`
- `scripts/verify-frontend-design.js`

**工作**

1. 把八项确认决策转成可测试合同：禁止独立 KPI 行、禁止默认蓝色 token、首屏核心工作面位置、任务抽屉默认关闭。
2. 只在缺少稳定定位时添加 `data-ui`/`data-state`，不使用易碎的文本或 CSS 层级选择器。
3. 视觉脚本复用 `puppeteer-core` 和本机 Chrome；截图写入 `.tmp/design-correction/`，不提交仓库。
4. 先证明合同会在当前偏离页面上失败，再开始实现。

**验证**

```powershell
node --test test/frontend-theme-contract.test.js test/frontend-design-correction-contract.test.js
npm --prefix frontend/dashboard run demo:build
```

### Task 1：建立轻量语义控件层

**修改**

- `frontend/dashboard/tailwind.config.js`
- `frontend/dashboard/src/styles.css`
- `frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`
- `frontend/dashboard/src/streamers/components/StreamerControls.jsx`

**新增**

- `frontend/dashboard/src/components/WorkbenchButton.jsx`

**工作**

1. 定义 `primary`、`secondary`、`ghost/icon`、`danger` 的最小适配接口。
2. 全局重映射 Tremor 交互 token，覆盖 Light/Dark、hover、disabled、focus 和 selected。
3. 先迁移日期范围、主播状态与各页面高频按钮；只有出现真实重复时再抽取其他 control style。
4. 保留现有 API 和事件处理，不让视觉适配层承载业务状态。

### Task 2：修正排班、直播数据和千川数据

**修改**

- `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`
- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- `frontend/dashboard/src/views/LiveDataView.jsx`
- `frontend/dashboard/src/live-data/components/SheetDetail.jsx`
- `frontend/dashboard/src/views/QianchuanDataView.jsx`
- `frontend/dashboard/src/qianchuan-data/components/SheetDetail.jsx`

**工作**

1. 统一工具栏主次动作和控件主题，移除亮蓝默认态。
2. 把 loading/empty/error/stale/partial 状态放回时间轴、Sheet 列表或详情工作面。
3. 刷新失败保留旧数据；截图、表格、分页和 footer 继续复用现有实现。
4. 不改变 TimelineGrid 和 Sheet 业务流程。

**验证**

```powershell
node --test test/schedule-frontend-contract.test.js test/frontend-contract.test.js test/qianchuan-sheet-detail-model.test.js
```

### Task 3：主播改为任务优先布局

**修改**

- `frontend/dashboard/src/views/StreamersView.jsx`
- `frontend/dashboard/src/streamers/components/StreamerControls.jsx`
- `frontend/dashboard/src/streamers/components/StreamerRosterList.jsx`
- `frontend/dashboard/src/streamers/components/StreamerStatusBadges.jsx`

**工作**

1. 删除首屏 SummaryTile/KPI 行，把计数并入筛选标签。
2. 桌面以表格为默认核心工作面；移动端复用/调整实体卡展示。
3. 分别持久化桌面和移动端的显式视图偏好，断点变化不互相覆盖。
4. 保留创建、编辑和详情流程，补齐抽屉关闭后的焦点恢复。

**验证**

```powershell
node --test test/streamers-frontend-contract.test.js test/streamers-lib.test.js
```

### Task 4：千川素材改为汇总带后接表格

**新增**

- `frontend/dashboard/src/qianchuan-data/components/MaterialsLedgerStrip.jsx`

**修改**

- `frontend/dashboard/src/views/QianchuanMaterialsView.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsControls.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsTables.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsChart.jsx`

**工作**

1. 将七项指标组合成单层、无阴影、可横向扫描的 ledger strip。
2. 把素材表格移动到汇总带之后，图表和判断区移动到表格之后。
3. 保留全部指标、素材字段、明细入口和空值表达。
4. 移除无任务价值的图标和独立圆角指标格。

**验证**

```powershell
node --test test/qianchuan-materials-frontend-contract.test.js test/qianchuan-materials.test.js
```

### Task 5：同行改为合并表格与任务抽屉

**新增**

- `frontend/dashboard/src/competitors/CompetitorTaskDrawer.jsx`

**修改**

- `frontend/dashboard/src/views/CompetitorsView.jsx`
- `frontend/dashboard/src/competitors/competitorTableModel.js`

**工作**

1. 合并原有两个同行表格，父子关系使用分组或展开行表达。
2. 表格位于筛选之后并进入首屏；所有现有列和行级动作继续存在。
3. 将导入、插件、出价、排期和批量采集配置迁入同一个任务抽屉。
4. 桌面右侧抽屉、移动端全宽面板；默认关闭并恢复触发器焦点。
5. 配置失败只影响抽屉，刷新失败保留同行表格的上一次成功数据。

**验证**

```powershell
node --test test/competitors-frontend-contract.test.js test/competitor-runner-contract.test.js
```

### Task 6：跨模块状态、响应式与可访问性收口

**修改范围**

- 上述六个纠偏模块及必要的共享样式/壳层文件。

**工作**

1. 完成首次加载、系统空、筛选空、首次错误、陈旧刷新错误、部分成功六类状态。
2. 验证桌面、笔记本、移动端和窄屏，不允许控件文字溢出或页面级横向滚动。
3. 完成键盘路径、可见焦点、ARIA 名称、dialog/drawer 语义、焦点锁定与恢复。
4. 回归数据对比、单场详情和设备授权，防止共享 token 改动破坏现有 V5 风格。

**验证**

```powershell
node --test test/comparison-frontend-contract.test.js test/browser-sessions-frontend-contract.test.js
npm run build:dashboard
```

### Task 7：自动化与人工视觉验收硬门槛

**成功态矩阵**

- 九个模块。
- 四个视口：`1600x1000`、`1366x768`、`390x844`、`360x800`。
- 两个主题：Light、Dark。
- 共 `9 x 4 x 2 = 72` 张成功态截图。

**纠偏状态矩阵**

- 六个纠偏模块分别覆盖：loading、system empty、filter empty、first-load error、stale refresh error、partial success。
- 状态截图可优先覆盖桌面 Light 和移动端 Dark；若布局分支不同则补齐对应视口。

**自动检查**

- 核心工作面在 `1600x1000` 下 `y <= 360px`。
- 页面无整体横向溢出；DataTable 自身可以横向滚动。
- computed style 中无未授权亮蓝按钮、焦点环或选中态。
- 长主播名、长直播间名、长素材名和长错误文案不重叠。
- `200%` zoom、键盘导航、drawer/dialog 焦点与 console error 通过。

**人工检查**

1. 生成九模块当前实现与 V5 预览的并排 contact sheet。
2. 逐页确认主题气质、层级、首屏任务面、卡片密度、主次动作和状态表达。
3. 表格列宽、局部间距和真实数据造成的小差异不阻塞；整体设计不一致必须返工。
4. 用户明确确认后才允许进入部署任务。

**验证**

```powershell
node scripts/verify-frontend-design.js
npm --prefix frontend/dashboard run demo:build
npm test
```

### Task 8：文档签字与部署

**修改**

- `design.md`
- `docs/frontend-component-reuse.md`

**工作**

1. 把最终语义控件、三页任务优先结构、状态合同和响应式策略写回设计合同。
2. 记录复用组件和禁止再次出现的实现模式，避免并行页面重新长出 KPI 卡墙。
3. 保存人工验收结论和 contact sheet 路径。
4. 仅在 Task 7 全部通过并获得确认后执行现有 `scripts/deploy.sh`。
5. 部署后检查 health、九模块 Smoke、Light/Dark 和关键表格；失败时按现有发布流程回滚。

## 10. 完成定义

满足以下全部条件才算完成：

- 九模块整体主题、控件和信息层级与 V5 一致。
- 主播、千川素材、同行对比的核心表格进入首屏，且不再被 KPI/配置卡墙挤压。
- 所有现有表格、字段、筛选和业务操作仍可使用。
- 六类状态均在正确区域呈现，刷新失败保留旧数据。
- 桌面与移动端布局、键盘、焦点、缩放和长文本检查通过。
- frontend contracts、dashboard build、完整 `npm test` 全部通过。
- 72 张成功态截图与纠偏状态截图完成，九模块 contact sheet 获人工确认。
- 未经人工确认不得部署；部署后 health 和九模块 Smoke 通过。

## 11. 设计评审完成摘要

| 评审项 | 评审前 | 评审后 |
|---|---:|---:|
| Information Architecture | 6/10 | 10/10 |
| Interaction States | 7/10 | 10/10 |
| User Journey | 8/10 | 10/10 |
| AI Slop Risk | 5/10 | 10/10 |
| Design System | 6/10 | 10/10 |
| Responsive / Accessibility | 7/10 | 10/10 |
| Pass 7 决策收口 | 2 个待定 | 0 个待定 |
| Overall | 6/10 | 10/10 |

- System Audit：完成，九模块已与 V5 预览逐项对照。
- Step 0：完成，保留项、纠偏项和边界已明确。
- 已做决策：8。
- 延期决策：0。
- 未解决问题：0。
- NOT in scope：6 项。
- What already exists：已列出并纳入复用策略。
- TODO proposed：0；当前设计债务全部留在本计划内解决。

Plan is design-complete. Run `/design-review` after implementation for visual QA.
