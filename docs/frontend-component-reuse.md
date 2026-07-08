# 前端组件复用清单

更新日期：2026-07-07

本文档记录“直播运营工作台”里已经验证过、后续应优先复用的前端组件。目标是避免每个模块重新手写表格、筛选器、指标卡和状态展示。

## 1. 使用原则

- 先查本清单，再写新组件。
- 页面只做数据加载、状态编排和业务列配置。
- 排序、固定列、列设置、展开行、滚动容器、异常锚点等通用交互，优先进入共享组件。
- 新组件只有在已有组件无法表达当前需求时才新增；新增后必须补到本清单。
- 复用组件时不要混用数据口径。组件可复用，指标含义仍必须由业务模块显式配置。

## 2. 成熟组件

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
