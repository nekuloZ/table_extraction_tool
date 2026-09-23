# 前端组件复用清单

更新日期：2026-08-22

本文档记录“直播运营工作台”里已经验证过、后续应优先复用的前端组件。目标是避免每个模块重新手写表格、筛选器、指标卡和状态展示。

## 1. 使用原则

- 先查本清单，再写新组件。
- 页面只做数据加载、状态编排和业务列配置。
- 排序、固定列、列设置、展开行、滚动容器、异常锚点等通用交互，优先进入共享组件。
- 新组件只有在已有组件无法表达当前需求时才新增；新增后必须补到本清单。
- 复用组件时不要混用数据口径。组件可复用，指标含义仍必须由业务模块显式配置。

## 2. 成熟组件

### 主播历史更正（2026-09-24，本地，未部署）

- `streamers/components/StreamerHistoryCorrection.jsx` 是原 `StreamerEditDrawer` 内的展示组件，不含网络、认证或保存逻辑，不另建表单。
- `history-correction.js` 生成稳定段 ID 的最小 patch、前后差异和显式逐字段核对；值与基准版本成对固定，不自动调整相邻日期。
- 继续复用现有 lifecycle writer、员工恢复检查、请求备份与回执后读回。未知结果仅展示不可变原请求，不从当前值伪造保存前值。
- 现有字段行无法表达合作段/阶段两层差异，因此只在本模块增加薄展示层；不把人事规则提为通用全局编辑框架。

### `DataSheetDomainTabs`

路径：`frontend/dashboard/src/sheets/DataSheetDomainTabs.jsx`

适用场景：

- 直播数据单与千川数据单之间的域切换。
- 保留 `date`、`room` 和当前场次的 `liveSheetId`；切换后优先定位同一直播场次的另一域数据单。
- 旧 `sheetId`、`candidateId` 只用于兼容既有详情深链，不再作为跨域写入 URL 的主键。

边界：

- 只负责路由入口与活动态，不读取、合并或转换两类数据单的指标；`sheetDomainContext` 负责精确匹配、房间回退和空态判断。
- 两个领域的列表、详情、版本和确认流程继续各自独立。

### `DataTable`

路径：`frontend/dashboard/src/comparison/components/DataTable.jsx`

适用场景：

- 数据对比、素材表现、同行场景分析等经营数据表。
- 需要固定关键列、横向滚动、列设置、拖拽调序、排序。
- 需要父行汇总 + 子行证据明细。
- 需要异常锚点或异常字段标红。

已有能力：

- `columns` 配置字段、宽度、对齐、格式化、是否固定、是否隐藏。
- `tableId` 将列顺序、隐藏列、固定列保存到 `localStorage`。
- `getSubRows` 支持父子行展开。
- `expandedRowKeys` / `onExpandedRowKeysChange` 支持外部控制展开状态。
- `getRowClassName` 支持业务行样式。
- `getCellClassName` 支持异常字段标红。
- `maxHeight` 支持表头固定和表格内部滚动。
- `title` 支持表头公式说明。
- `truncate: false` 支持头像、标签、链接等复合单元格。

使用要求：

- 新增复杂数据表默认用 `DataTable`。
- 业务页面负责把原始数据转换成 `rows` 和 `detailRows`。
- 表格列标题要短，公式和口径放到 `title` 或文档，不在单元格里堆长文案。
- 不要在页面内手写另一套列设置、固定列、展开行、异常锚点。

不适用场景：

- 简单 2-3 列配置列表。
- 表单型列表，例如排班时间轴、截图池、工具面板。
- 高度定制的可视化编辑器。

### `SummaryBoard`

路径：`frontend/dashboard/src/comparison/components/SummaryBoard.jsx`

适用场景：

- 汇总页面的语义分区，承载一个 `overall` 汇总节点和可选的 `segments` 分组。

已有能力：

- 只负责渲染 `section`、标题说明、范围 `context`、`overall` 和分组网格。
- `overall` 与 `segments` 接收调用方已经构造好的 `AccountSummary` React node，不计算指标、不 clone 注入 props。
- `segments` 为空或非数组时安全省略分组 grid，不抛错。
- `segments` 使用 `React.Children.toArray` 保留稳定 key 语义；分组节点直接成为 grid 子项。

边界：

- 页面负责数据加载、指标公式和 `AccountSummary` props；`SummaryBoard` 不复制 metrics formula。
- `SummaryBoard` 是页面分区，不再套一层卡片；卡片视觉由承载的汇总组件负责。
- 不用于排班、截图池、表单编辑器和普通列表；这些工作面保持各自的紧凑布局。

### `AccountSummary`

路径：`frontend/dashboard/src/comparison/components/AccountSummary.jsx`

适用场景：

- 整体、账号拆分、单场和设备等单个汇总分组。

已有能力：

- 兼容 `account`、`caption`、`primaryLabel`、`primaryValue`、`metrics` props；可选 `scope` 只渲染调用方已派生的本期 / 对比文本，`headingId` 用于把卡片标题与外层可聚焦区域关联；`primaryInMetrics` 只供高密度账号周期卡将已有主指标 pair 放入 `metrics` 网格。
- `variant` 支持 `overall`、`segment`、`session`、`device`、`account`，未知值回退 `account`。
- 一级金额使用 `font-display`，调用方传入的 React node 原样承载；次级数字使用 `font-mono`。
- 指标 tile 使用 `bg-ed-metric-surface`，不增加独立 border 或 shadow；指标顺序和 0 值由调用方数据原样决定。

边界：

- 组件只负责单个汇总分组的布局与展示，不解析日期、比较可用性或排序指标；`scope` 缺失时保留旧 `caption` 行为；`primaryInMetrics` 只改变呈现位置，不改变指标顺序、字段含义或比较值。
- 复杂对比、排序、固定列、展开证据和异常定位交给 `DataTable`。
- 不把多账号对比或明细宽表压成指标卡；需要逐列比较时直接使用 `DataTable`。

补充：`KpiCards` 文件保留，但不再用于 `CombinedComparisonView`、`SessionDetailView` 和 `BrowserSessionsView` 三个汇总页面。

### `DateRangeFilter`

路径：`frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`

适用场景：

- 数据对比、主播详情、素材数据等按时间范围统计的页面。
- 需要“实时、近1天、近7天、自定义、更多”这类统一时间入口。

使用要求：

- 新增时间筛选器优先复用它。
- 不要在页面里重新手写一套按钮顺序和统计时间文案。
- 如果业务需要新增时间范围，先扩展组件能力，再同步测试。

### `KpiCards`

路径：`frontend/dashboard/src/comparison/components/KpiCards.jsx`

适用场景：

- 页面顶部 3-6 个核心指标总览。
- 指标来自同一口径、同一筛选范围。

使用要求：

- 卡片只展示关键值，不在卡片里解释复杂规则。
- 指标来源不一致时必须在页面或字段配置里标清，不要混在同一组卡片里。

### `MaterialsLedgerStrip`

路径：`frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsControls.jsx`

适用场景：

- 素材主页面需要在筛选后快速扫描同一口径的累计消耗、成交、ROI 和资产完整度。
- 需要保持一条平面经营账本，而不是新增一排独立指标卡。

使用要求：

- 主页面七个关键指标使用 ledger；素材详情仍复用 `MetricCell`。
- ledger 只负责展示，指标计算、顺序和文案由页面传入。
- 不在每个指标上增加独立 border、shadow 或交互。

### `CompetitorTaskDrawer`

路径：`frontend/dashboard/src/competitors/CompetitorTaskDrawer.jsx`

适用场景：

- 同行导入、插件状态、定时计划和批量采集等低频任务配置。
- 排班的账号管理、发送配置等低频配置；时间轴仍保持为首屏工作面。
- 主页面需要保持父子 `DataTable` 为首屏核心工作面。

使用要求：

- 抽屉只负责 Dialog、overlay、响应式宽度和焦点生命周期。
- Wave 4.a 后该抽屉不再由 `/competitors` 调用；同行分析的读取与展示由 `competitors/analysis/` 承担，采集管理继续由 `CompetitorCollectionManagement` 承担。此组件保留仅作历史兼容，删除须另开清理切片。
- 内容通过 `children` 复用原操作区；不要在抽屉内复制请求或业务状态。

### 主播 desktop / mobile 视图偏好

路径：`frontend/dashboard/src/streamers/lib/viewPreference.js`

使用要求：

- desktop 默认表格，mobile 默认花名册卡片，使用两个独立偏好 key。
- resize 只读取目标视口偏好，只有用户点击视图切换时才写入当前 key。
- storage 读取和写入失败时使用默认值，不能阻断页面切换。

### `CoverageText`

路径：`frontend/dashboard/src/comparison/components/CoverageText.jsx`

适用场景：

- 日期范围、时段覆盖、账号覆盖等“摘要 + title 详情”的字段。
- 表格列空间有限但需要保留完整信息。

### `SessionDetailLink`

路径：`frontend/dashboard/src/comparison/components/SessionDetailLink.jsx`

适用场景：

- 从汇总表跳到单场详情。
- 父行汇总、子行单场证据的详情入口。

### `SheetNavigationControls`

路径：`frontend/dashboard/src/components/SheetNavigationControls.jsx`

适用场景：

- 直播数据、千川数据等按当天时段逐条处理的数据单详情。

已有能力：

- 显示当前序号，并提供上一条、下一条按钮。
- 配合 `useSheetNavigation` 支持 `Alt + ↑` / `Alt + ↓`；输入框、下拉框、编辑区和弹窗内不会触发切换。
- 按钮提供 disabled、focus ring、`aria-keyshortcuts` 与快捷键提示。

使用要求：

- 页面将当前日期、直播间与列表筛选范围内的数据单交给 hook；快捷切换和“下一条待处理”都不得跳出运营正在处理的范围。
- 新增相同“逐条处理”工作面时优先复用，避免再实现一套全局键盘监听。

### `SheetWorkbenchFrame`

路径：`frontend/dashboard/src/components/SheetWorkbenchFrame.jsx`

适用场景：

- 直播数据和千川数据的“范围控制 → 完整性 → 列表/详情”双栏工作面。

使用要求：

- 只提供页面骨架和插槽；领域的指标、来源、写操作和状态推导继续留在各自模块。

### `SheetWorkbenchView`

路径：`frontend/dashboard/src/components/SheetWorkbenchView.jsx`

适用场景：

- 直播数据、千川数据共用的页头范围控制、通知点、短暂 toast、域切换和房间 tab 工作面。

使用要求：

- 页面传入 `header`、`notices`、`roomNavigation`、`content` 四类 props；数据请求、领域写操作和列表/详情插槽仍由领域页面持有。
- 需要行动的状态进入通知点或列表钉底条；成功/失败等瞬态反馈只作为自动消失的 toast，不能再新增常驻横幅。

### `TransientToast`

路径：`frontend/dashboard/src/components/TransientToast.jsx`

适用场景：

- 导出、刷新、确认、重置、同步等不会改变后续操作入口的短暂结果反馈。

使用要求：

- 传入稳定的 `toast` 状态对象；默认成功/提示 3.5 秒、错误 5 秒。
- 需要用户后续处理的状态不得使用它，应进入通知点、列表钉底条或领域内的明确恢复面板。
- 不向该组件传入 `domain`、API endpoint 或跨领域 metric 值。

### `DataCompletenessIndex`

路径：`frontend/dashboard/src/components/DataCompletenessIndex.jsx`

适用场景：

- 日数据单列表前，展示服务端确认的待输入、待采用、待确认、等待前序与待归属事实。

已有能力：

- 单行账本索引、移动端最小 44px 触控目标、`aria-pressed` 筛选状态和中性“无待办”提示。

使用要求：

- 调用方必须提供领域自己的只读 view model 与筛选回调；未知状态只能显示“完整性暂不可用”，不可渲染为零。
- 点击只改变本页筛选或展开未归属队列，不能触发任何写入。

### `SheetStatusPresentation`

路径：`frontend/dashboard/src/components/SheetStatusPresentation.jsx`

适用场景：

- 直播与千川数据单的单条状态标签。

使用要求：

- 统一将 `pending` 呈现为“等待插件输入”；仍由各领域传入自己的 tone map。
- 只负责单标签显示，不承载完整性计数、候选或业务指标。

### `FallbackCorrectionPanel`

路径：`frontend/dashboard/src/sheets/FallbackCorrectionPanel.jsx`

适用场景：

- 当前数据单仍需输入、候选采用或完成前补齐时的按需兜底操作。

使用要求：

- 先选“有截图，OCR 补录”或“无截图，人工核算”；两条路径都只创建候选。
- 已完成且无待办的数据单不显示该组件；状态资格由 `fallbackEligibility` 纯函数决定。

## 3. 新页面开发检查

新增或改造页面前，先回答：

1. 这个页面有没有表格？如果有，为什么不能用 `DataTable`？
2. 这个页面有没有时间筛选？如果有，为什么不能用 `DateRangeFilter`？
3. 这个页面有没有顶部指标卡？如果有，是否能用 `KpiCards`？
4. 这个页面有没有“摘要 + 详情”的长字段？如果有，是否能用 `CoverageText`？
5. 这个页面是否需要跳转单场？如果有，是否能用 `SessionDetailLink`？

如果答案是“不能复用”，在代码提交说明或模块文档里写清楚原因。

## 4. 新增组件登记模板

新增可复用组件后，在本文件补充：

```md
### `ComponentName`

路径：`frontend/dashboard/src/...`

适用场景：

- ...

已有能力：

- ...

使用要求：

- ...

不适用场景：

- ...
```
