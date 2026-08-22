# 直播运营工作台统一前端设计 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 按 `design.md` 与 `design-preview-v5.html`，把 9 个生产模块统一为完整的 Light / Dark 暖白账本设计，同时保留现有表格、时间轴、数据单、截图和证据能力。

**Architecture:** 先把现有 `ed-*` 色值改成 CSS variable 驱动的语义 token，并在 React 挂载前初始化主题，使已有 Tailwind 类自动支持 Light / Dark。汇总层以现有 `AccountSummary` 为基础新增薄层 `SummaryBoard`；复杂表格继续使用 `DataTable`，只扩展可访问性、异常定位和返回上下文，不复制业务计算或表格引擎。

**Tech Stack:** React 18、React Router 6、Tailwind CSS 3、Tremor、lucide-react、Vite、Node `node:test`、Playwright 视觉验收。

---

## 实施纪律与边界

- 实施前读取 `design.md`、`docs/frontend-component-reuse.md` 和本计划。
- 使用 `@test-driven-development`：每个任务先写失败测试，再做最小实现。
- 完成前使用 `@verification-before-completion`，不得只凭代码判断视觉完成。
- 当前 worktree 已有用户改动；每次提交只暂存本任务文件，不得清理、覆盖或回退无关改动。
- 不修改 API、数据库 schema、数据口径、OCR、排班、素材采集、设备授权或实时事件协议。
- 不删除现有 `DataTable`、`TimelineGrid`、`SheetList`、`SheetDetail`、素材父子表、截图入口和设备双表。
- 同行模块只合并“达人库表 + 场景分析表”；字段和行操作必须迁入合并表。
- 不提交 `frontend/dashboard/dist`、`dist-demo`、截图或 Playwright 临时产物。
- 每个任务完成后运行目标测试并提交，避免把 9 个模块堆成一个不可回退提交。

### Task 1: 建立 Light / Dark 主题基础

**Files:**
- Create: `frontend/dashboard/public/theme-init.js`
- Create: `frontend/dashboard/src/lib/theme.js`
- Create: `frontend/dashboard/src/hooks/useTheme.js`
- Create: `test/frontend-theme-contract.test.js`
- Modify: `frontend/dashboard/index.html:1-23`
- Modify: `frontend/dashboard/src/main.jsx:1-9`
- Modify: `frontend/dashboard/src/styles.css:1-82`
- Modify: `frontend/dashboard/tailwind.config.js:1-106`

**Step 1: 写主题合同失败测试**

创建 `test/frontend-theme-contract.test.js`，至少断言：

```javascript
test("主题在 React 挂载前初始化并提供完整语义 token", () => {
  assert.match(indexHtml, /theme-init\.js/);
  assert.match(themeInit, /prefers-color-scheme/);
  assert.match(themeInit, /localStorage/);
  assert.match(styles, /:root/);
  assert.match(styles, /\.dark/);
  assert.match(styles, /--ed-metric-surface/);
  assert.match(tailwind, /var\(--ed-background\)/);
  assert.match(tailwind, /var\(--ed-danger\)/);
});
```

**Step 2: 运行测试确认失败**

Run: `node --test test/frontend-theme-contract.test.js`

Expected: FAIL，提示主题初始化文件或 Dark token 不存在。

**Step 3: 实现主题解析和无闪烁初始化**

- `theme-init.js` 同步读取 `live-workbench.theme`；合法保存值优先，否则读取 `prefers-color-scheme`。
- 在 body 绘制前设置 `html.dark`、`data-theme` 和 `window.__LIVE_WORKBENCH_THEME__`。
- `theme.js` 导出 `getTheme`、`setTheme`、`toggleTheme`、`subscribeToSystemTheme`；只允许 `light` / `dark`。
- `useTheme.js` 负责 React 状态和系统主题监听；用户保存过选择后不再被系统变化覆盖。
- `main.jsx` 在创建 React root 前校验并同步已应用主题。
- `styles.css` 写入设计合同中的 Light / Dark token；所有值保存为支持 Tailwind alpha 的 RGB 通道。
- Tailwind `ed.*` 颜色改为 `rgb(var(--token) / <alpha-value>)`，新增 `metric-surface`、`success-soft`、`warning-soft`、`danger-soft`、`info-soft` 和 focus token。
- 保留现有 Google Fonts 与系统 fallback；一级金额字体只由 `font-display` 工具类使用。

**Step 4: 运行主题测试和构建**

Run: `node --test test/frontend-theme-contract.test.js`

Expected: PASS，0 failed。

Run: `npm run build:dashboard`

Expected: Vite build 成功，exit code 0。

**Step 5: 提交**

```bash
git add frontend/dashboard/public/theme-init.js frontend/dashboard/index.html frontend/dashboard/src/main.jsx frontend/dashboard/src/lib/theme.js frontend/dashboard/src/hooks/useTheme.js frontend/dashboard/src/styles.css frontend/dashboard/tailwind.config.js test/frontend-theme-contract.test.js
git commit -m "feat(frontend): add complete light and dark theme tokens"
```

### Task 2: 统一工作台外壳、主题开关和响应式导航

**Files:**
- Modify: `frontend/dashboard/src/components/Layout.jsx:1-52`
- Modify: `frontend/dashboard/src/components/Sidebar.jsx:1-199`
- Modify: `frontend/dashboard/src/styles.css`
- Modify: `test/frontend-theme-contract.test.js`
- Modify: `test/comparison-frontend-contract.test.js:827-834`

**Step 1: 扩展失败测试**

断言 Sidebar 使用 `Sun` / `Moon` 图标、按钮具有 `aria-label` / tooltip、移动端抽屉保留、平板默认 64px、用户选择写入本地状态，并存在“跳到主内容”入口。

**Step 2: 运行测试确认失败**

Run: `node --test test/frontend-theme-contract.test.js test/comparison-frontend-contract.test.js`

Expected: FAIL，缺少主题按钮、skip link 或平板默认收窄合同。

**Step 3: 实现外壳**

- `Layout` 调用 `useTheme`，把 theme 和 toggle 传给 Sidebar。
- Sidebar 底部增加 44px 主题图标按钮；收窄态仍显示 tooltip 和可访问名称。
- 移动抽屉实现焦点进入、Escape 关闭、关闭后返回菜单按钮、打开时锁定背景滚动。
- `main` 增加稳定 id，顶部提供视觉隐藏的 skip link。
- `768-1023px` 首次默认 64px；`>=1024px` 恢复用户保存状态；`<768px` 继续使用抽屉。
- active nav 同时使用边框/背景/文字，不只靠颜色；所有 hover 有 focus 等价状态。
- 不改变路由列表和 Demo 模式隐藏逻辑。

**Step 4: 验证**

Run: `node --test test/frontend-theme-contract.test.js test/comparison-frontend-contract.test.js`

Expected: PASS，0 failed。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/components/Layout.jsx frontend/dashboard/src/components/Sidebar.jsx frontend/dashboard/src/styles.css test/frontend-theme-contract.test.js test/comparison-frontend-contract.test.js
git commit -m "feat(frontend): unify responsive workbench shell"
```

### Task 3: 新增 SummaryBoard 并演进 AccountSummary

**Files:**
- Create: `frontend/dashboard/src/comparison/components/SummaryBoard.jsx`
- Modify: `frontend/dashboard/src/comparison/components/AccountSummary.jsx:1-101`
- Modify: `test/comparison-frontend-contract.test.js:184-204,502-539`
- Modify: `docs/frontend-component-reuse.md`

**Step 1: 写失败合同**

增加断言：`SummaryBoard` 存在、内部复用 `AccountSummary`、支持 overall + segments、一级金额使用 `font-display`、内部 metric tile 无独立阴影，且 `KpiCards` 不被三个汇总页面引用。

建议 API：

```jsx
<SummaryBoard
  title="整体汇总"
  description="当前范围下先看整体，再看账号拆分"
  context="水泵直播间 · 2 场"
  overall={<AccountSummary variant="overall" />}
  segments={[
    <AccountSummary key="large" variant="segment" />,
    <AccountSummary key="small" variant="segment" />,
  ]}
/>
```

**Step 2: 运行测试确认失败**

Run: `node --test test/comparison-frontend-contract.test.js`

Expected: FAIL，`SummaryBoard.jsx` 不存在。

**Step 3: 最小实现**

- `SummaryBoard` 只组织标题、description、context、overall 和 segments，不计算任何指标。
- `AccountSummary` 保持现有 props 兼容；新增 `segment`、`session`、`device` 视觉 variant。
- overall / segment 的字段顺序一致；0 场显示 0 与 `-`，不隐藏分组。
- 一级金额使用 `font-display`；斜杠单独使用无衬线 muted 样式；次级指标用 `font-mono`。
- metric tile 使用 `bg-ed-metric-surface`，不增加卡片阴影或二次边框。
- 更新组件复用文档，登记 SummaryBoard；标记 KpiCards 不再用于对比、单场和设备汇总。

**Step 4: 验证**

Run: `node --test test/comparison-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/comparison/components/SummaryBoard.jsx frontend/dashboard/src/comparison/components/AccountSummary.jsx test/comparison-frontend-contract.test.js docs/frontend-component-reuse.md
git commit -m "feat(comparison): add reusable summary board"
```

### Task 4: 加固 DataTable 可访问性和异常定位

**Files:**
- Create: `frontend/dashboard/src/comparison/navigationState.js`
- Create: `test/comparison-navigation-state.test.js`
- Modify: `frontend/dashboard/src/comparison/components/DataTable.jsx:207-687`
- Modify: `test/comparison-frontend-contract.test.js:213-254,630-653`

**Step 1: 写失败测试**

覆盖：

- 排序表头提供 `aria-sort`。
- 横向滚动容器 `tabIndex="0"` 且有 `aria-label`。
- 展开按钮提供 `aria-expanded` / `aria-controls`。
- 异常锚点是 button；点击时展开父行、定位第一条异常子行并调用可选 `onAnomalyActivate`。
- navigationState 能序列化/恢复 source、room、sort、expanded keys 和 scrollTop。

**Step 2: 运行测试确认失败**

Run: `node --test test/comparison-navigation-state.test.js test/comparison-frontend-contract.test.js`

Expected: FAIL，缺少 navigationState 或 ARIA 合同。

**Step 3: 实现最小能力**

- 保留 `DataTable` 现有列设置、localStorage key、拖拽、固定列和子行 API。
- 给每个父/子行稳定 `data-row-key` 和可聚焦目标。
- 异常锚点点击时只展开并定位，不直接导航；Enter / Space 行为一致。
- 添加 `onAnomalyActivate({ row, firstAnomalyRow, rowKey })` 可选回调，不把业务路由写进 DataTable。
- 列设置 popover 增加对话语义、Escape 关闭和焦点返回。
- navigationState 只处理 UI 上下文，不缓存业务数据。

**Step 4: 验证**

Run: `node --test test/comparison-navigation-state.test.js test/comparison-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/comparison/navigationState.js frontend/dashboard/src/comparison/components/DataTable.jsx test/comparison-navigation-state.test.js test/comparison-frontend-contract.test.js
git commit -m "feat(table): add accessible anomaly navigation"
```

### Task 5: 重构 /live-comparison 首屏和后台刷新

**Files:**
- Modify: `frontend/dashboard/src/comparison/App.jsx:1-308`
- Modify: `frontend/dashboard/src/comparison/views/CombinedComparisonView.jsx:155-341`
- Modify: `frontend/dashboard/src/comparison/views/QianchuanComparisonView.jsx`
- Modify: `frontend/dashboard/src/comparison/components/SessionDetailLink.jsx`
- Modify: `test/comparison-frontend-contract.test.js`

**Step 1: 写失败测试**

断言顺序为“数据来源 / DateRangeFilter → SummaryBoard → DataTable”，CombinedComparisonView 不引用 KpiCards；刷新拆分 `initialLoading` 与 `refreshing`；有旧数据时刷新失败不清空内容；source 写入 URL；打开单场时写入 returnState。

**Step 2: 运行测试确认失败**

Run: `node --test test/comparison-frontend-contract.test.js`

Expected: FAIL，旧 App 仍以单一 loading 控制整页骨架。

**Step 3: 实现首屏结构**

- 保持直播与千川来源独立加载、独立 cache key、独立可见性。
- 将 source 加入 URL query，使刷新、分享和返回都能恢复。
- 首次无数据时显示范围、汇总和表格结构骨架；已有数据时只显示局部刷新状态。
- 刷新成功时原子替换同一来源的汇总/表格并更新时间；失败时保留旧数据和展开状态。
- CombinedComparisonView 用 SummaryBoard 渲染整个直播间、大号、小号。
- 紧接 SummaryBoard 渲染现有 DataTable、排名/异常和证据入口；删除重复的介绍卡片与 KpiCards。
- 打开 SessionDetailLink 时传递 source、room、sort、expanded keys、scrollTop 和 search。
- 空范围保留 DateRangeFilter，显示“调整范围”，不把 0 当成有数据。

**Step 4: 验证**

Run: `node --test test/comparison-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/comparison/App.jsx frontend/dashboard/src/comparison/views/CombinedComparisonView.jsx frontend/dashboard/src/comparison/views/QianchuanComparisonView.jsx frontend/dashboard/src/comparison/components/SessionDetailLink.jsx test/comparison-frontend-contract.test.js
git commit -m "feat(comparison): implement summary-first comparison workflow"
```

### Task 6: 统一单场详情并接入已有证据

**Files:**
- Modify: `frontend/dashboard/src/comparison/views/SessionDetailView.jsx:1-247`
- Modify: `frontend/dashboard/src/comparison/App.jsx`
- Reuse: `frontend/dashboard/src/live-data/components/ImageDialog.jsx`
- Modify: `test/comparison-frontend-contract.test.js:618-755`

**Step 1: 写失败测试**

断言单场页使用 SummaryBoard session variant、显示异常/partial 区、使用 `currentSnapshotId` 和 ImageDialog、保留直播与千川指标、素材缺失显示 partial，而不是伪造素材表；返回按钮恢复 returnState。

**Step 2: 运行测试确认失败**

Run: `node --test test/comparison-frontend-contract.test.js`

Expected: FAIL，当前页面仍是普通 MetricSection 卡片堆叠。

**Step 3: 实现证据页面**

- 从 liveSheet / qianchuanSheet 组装单场一级金额和同序次级指标；不改变 metric 读取优先级。
- 顶部先显示场次身份、账号、时段和复核状态，再显示单场 SummaryBoard。
- 保留现有直播指标、千川指标和关联单号；统一为账本面板，不删除字段。
- 当 `currentSnapshotId` 存在时展示真实缩略图并复用 ImageDialog；不存在时显示带下一步的 partial。
- `materialSheets` 当前为空时明确显示“素材数据未接入本 loader”，提供现有素材模块入口，不新增 API。
- 每个证据模块独立 error / partial；素材失败不能隐藏直播或截图。
- 返回时用 location.state 恢复 source、筛选、展开行和滚动位置；直接打开详情时回退到 URL query。

**Step 4: 验证**

Run: `node --test test/comparison-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/comparison/views/SessionDetailView.jsx frontend/dashboard/src/comparison/App.jsx test/comparison-frontend-contract.test.js
git commit -m "feat(comparison): unify session evidence detail"
```

### Task 7: 将同行达人库和场景分析合并为一个 DataTable

**Files:**
- Create: `frontend/dashboard/src/competitors/competitorTableModel.js`
- Create: `test/competitors-frontend-contract.test.js`
- Modify: `frontend/dashboard/src/views/CompetitorsView.jsx:2012-2356`
- Reuse: `frontend/dashboard/src/comparison/components/DataTable.jsx`

**Step 1: 写失败测试**

断言：

```javascript
test("同行达人和场景证据只使用一个父子 DataTable", () => {
  assert.match(view, /tableId="competitor-analysis"/);
  assert.match(view, /getSubRows/);
  assert.match(view, /商品标签/);
  assert.match(view, /单场证据/);
  assert.doesNotMatch(view, /tableId="competitor-scene-analysis"/);
});
```

模型测试必须验证父行保留 uid、抖音号、标签、粉丝、完整度和操作；子行保留场次、曝光、观看、成交、转化率、缺字段和重采入口。

**Step 2: 运行测试确认失败**

Run: `node --test test/competitors-frontend-contract.test.js`

Expected: FAIL，当前仍有手写达人表/卡片区与单独场景表。

**Step 3: 实现合并表**

- 把 profiles + competitorGroups 转换为唯一 parent rows；session detailRows 挂在对应达人父行。
- 标签只保留为表格上方筛选条，不再单独占一张达人库表。
- 合并列：达人、抖音号、商品标签、完整状态、场景/成交、曝光、观看、转化率、粉丝、操作。
- 原达人导入、打开、重采、打标签、删除等操作迁入父行操作列；现有确认和 disabled 状态保持。
- 展开全部/折叠全部继续控制 DataTable。
- loading/empty/error/success/partial 使用设计合同文案；已有数据在重采失败时不消失。
- 删除重复的手写 table 和重复场景 section，只保留一个 DataTable；不删除字段和业务 action。

**Step 4: 验证**

Run: `node --test test/competitors-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/competitors/competitorTableModel.js frontend/dashboard/src/views/CompetitorsView.jsx test/competitors-frontend-contract.test.js
git commit -m "feat(competitors): merge profile and scene tables"
```

### Task 8: 设备授权使用设备汇总并保留双表

**Files:**
- Modify: `frontend/dashboard/src/views/BrowserSessionsView.jsx:104-405`
- Modify: `test/browser-sessions-frontend-contract.test.js`
- Reuse: `frontend/dashboard/src/comparison/components/SummaryBoard.jsx`
- Reuse: `frontend/dashboard/src/comparison/components/AccountSummary.jsx`

**Step 1: 写失败测试**

断言 BrowserSessionsView 使用 SummaryBoard；仍同时包含 `browser-session-devices` 和 `browser-session-connections`；授权、在线、连接和租约字段仍存在；刷新保留旧 rows。

**Step 2: 运行测试确认失败**

Run: `node --test test/browser-sessions-frontend-contract.test.js`

Expected: FAIL，当前仍使用五个 SummaryCell 指标卡。

**Step 3: 实现**

- 用 device variant 替换 SummaryCell 网格，主值显示“设备数 / 连接数”，次级指标显示已授权/待授权、在线/离线、活跃/过期租约、最近刷新。
- 两个 DataTable 保持分开，tableId、columns、授权操作和 maxHeight 不变。
- loading 仅用于首次无数据；后台 refresh 保留 devices / connections，失败显示最近成功时间。
- 授权/撤销后汇总和对应行同时更新；危险操作保持确认与可访问名称。
- 替换红/黄/绿硬编码浅色类为语义 token，验证 Dark。

**Step 4: 验证**

Run: `node --test test/browser-sessions-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/views/BrowserSessionsView.jsx test/browser-sessions-frontend-contract.test.js
git commit -m "feat(browser-sessions): add unified device summary"
```

### Task 9: 统一排班与主播管理，不改变领域工作流

**Files:**
- Modify: `frontend/dashboard/src/views/ScheduleView.jsx:22-424`
- Modify: `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`
- Modify: `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- Modify: `frontend/dashboard/src/views/StreamersView.jsx:47-406`
- Modify: `frontend/dashboard/src/streamers/components/StreamerRosterList.jsx`
- Modify: `frontend/dashboard/src/streamers/components/StreamerEditDrawer.jsx`
- Modify: `test/schedule-frontend-contract.test.js`
- Modify: `test/streamers-frontend-contract.test.js`

**Step 1: 增加失败合同**

- Schedule 仍引用 TimelineGrid、拖拽、跨夜、复制、分享和导入。
- Streamers 仍保留桌面表格与档案卡片能力。
- 两页使用语义 token、完整 focus、Light / Dark；空状态提供明确主操作。
- 移动排班保留横向时间轴和固定时间刻度，不改成普通列表。

**Step 2: 运行测试确认失败**

Run: `node --test test/schedule-frontend-contract.test.js test/streamers-frontend-contract.test.js`

Expected: 新主题/状态断言 FAIL，既有行为断言仍 PASS。

**Step 3: 最小视觉迁移**

- 统一页面标题、工具栏、状态 banner、空状态和 primary action 层级。
- 替换硬编码 white/slate/amber/red 类为 ed semantic token。
- TimelineGrid 保持尺寸和交互，只调整画布、网格、当前时间导线、班次语义色和 Dark 对比。
- StreamerRosterList 保留表格/卡片切换；长名称截断并提供 title，编辑抽屉处理焦点与 Escape。
- 不改 schedule hooks、pointer session、roster model 或 API。

**Step 4: 验证**

Run: `node --test test/schedule-frontend-contract.test.js test/streamers-frontend-contract.test.js test/schedule-keyboard.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/views/ScheduleView.jsx frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx frontend/dashboard/src/schedule/components/TimelineGrid.jsx frontend/dashboard/src/views/StreamersView.jsx frontend/dashboard/src/streamers/components/StreamerRosterList.jsx frontend/dashboard/src/streamers/components/StreamerEditDrawer.jsx test/schedule-frontend-contract.test.js test/streamers-frontend-contract.test.js
git commit -m "feat(frontend): unify schedule and streamer surfaces"
```

### Task 10: 统一直播数据单与千川数据单

**Files:**
- Modify: `frontend/dashboard/src/views/LiveDataView.jsx:27-247`
- Modify: `frontend/dashboard/src/views/QianchuanDataView.jsx:16-200`
- Modify: `frontend/dashboard/src/live-data/components/SheetList.jsx`
- Modify: `frontend/dashboard/src/live-data/components/SheetDetail.jsx`
- Modify: `frontend/dashboard/src/live-data/components/MetricEditor.jsx`
- Modify: `frontend/dashboard/src/qianchuan-data/components/SheetList.jsx`
- Modify: `frontend/dashboard/src/qianchuan-data/components/SheetDetail.jsx`
- Modify: `frontend/dashboard/src/qianchuan-data/components/MetricEditor.jsx`
- Modify: `test/frontend-contract.test.js`
- Modify: `test/live-data-sheets-frontend-model.test.js`
- Modify: `test/qianchuan-sheet-detail-model.test.js`

**Step 1: 增加失败合同**

断言两页继续使用左 SheetList + 右 SheetDetail，保留 screenshot/OCR/MetricEditor/confirm；首次 loading、后台 refreshing、empty、error、partial 使用不同文案和 DOM 标记；直播与千川口径标题不可混用。

**Step 2: 运行测试确认失败**

Run: `node --test test/frontend-contract.test.js test/live-data-sheets-frontend-model.test.js test/qianchuan-sheet-detail-model.test.js`

Expected: 新状态/主题断言 FAIL。

**Step 3: 实现**

- 保留现有 useSheets、model 和 API；只拆分 initial loading 与 background refreshing。
- 左侧列表保持进度、状态筛选和时段排序；右侧保留截图、SnapshotSelector、OCR、指标校正、接播和确认。
- 千川字段继续明确标注千川，不复用直播金额文案。
- 统一 surface、field、status、focus 和 Dark token；图片和截图不套主题滤镜。
- 移动端先列表后详情，保留选中 sheet 和返回列表入口；确认按钮可触达。
- 上传/确认失败保留输入和当前截图，成功同步列表状态与进度。

**Step 4: 验证**

Run: `node --test test/frontend-contract.test.js test/live-data-sheets-frontend-model.test.js test/qianchuan-sheet-detail-model.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/views/LiveDataView.jsx frontend/dashboard/src/views/QianchuanDataView.jsx frontend/dashboard/src/live-data/components/SheetList.jsx frontend/dashboard/src/live-data/components/SheetDetail.jsx frontend/dashboard/src/live-data/components/MetricEditor.jsx frontend/dashboard/src/qianchuan-data/components/SheetList.jsx frontend/dashboard/src/qianchuan-data/components/SheetDetail.jsx frontend/dashboard/src/qianchuan-data/components/MetricEditor.jsx test/frontend-contract.test.js test/live-data-sheets-frontend-model.test.js test/qianchuan-sheet-detail-model.test.js
git commit -m "feat(frontend): unify live and qianchuan sheet workflows"
```

### Task 11: 统一素材模块并保留宽表与 30 分钟明细

**Files:**
- Modify: `frontend/dashboard/src/views/QianchuanMaterialsView.jsx:52-881`
- Modify: `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsControls.jsx`
- Modify: `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsTables.jsx`
- Modify: `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsChart.jsx`
- Modify: `test/qianchuan-materials-frontend-contract.test.js`

**Step 1: 增加失败合同**

断言 AssetTable / AssetDetailTable 仍通过 DataTable 展示，固定资产列、父子 30 分钟行、异常标记、列设置和详情路由保留；Light / Dark 使用语义 token；empty 提供抓取/导入操作。

**Step 2: 运行测试确认失败**

Run: `node --test test/qianchuan-materials-frontend-contract.test.js`

Expected: 新主题和状态断言 FAIL，现有表格能力断言 PASS。

**Step 3: 实现**

- 不改 materials analytics、window 或 API；仅迁移页面壳、控件、表格和图表 token。
- 保留宽表 min-width、固定资产列、父行汇总、30 分钟子行、排序和列设置。
- 图表轴线、legend、tooltip、empty 和 series 使用 Light / Dark token；不新增图表类型。
- partial 显示缺失 30 分钟明细数量，父行继续可见并可重采。
- 移动端保持横向滚动与首列固定，不改成删字段卡片。

**Step 4: 验证**

Run: `node --test test/qianchuan-materials-frontend-contract.test.js`

Expected: PASS。

Run: `npm run build:dashboard`

Expected: PASS。

**Step 5: 提交**

```bash
git add frontend/dashboard/src/views/QianchuanMaterialsView.jsx frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsControls.jsx frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsTables.jsx frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsChart.jsx test/qianchuan-materials-frontend-contract.test.js
git commit -m "feat(materials): unify wide-table visual system"
```

### Task 12: 全模块回归、双主题视觉 QA 与文档收尾

**Files:**
- Modify: `docs/frontend-component-reuse.md`
- Modify: `docs/testing.md`
- Modify: `test/frontend-theme-contract.test.js`
- Modify: relevant frontend contract tests only when verification reveals a missing regression guard
- Do not modify: `design-preview-v5.html` unless the accepted design itself changed

**Step 1: 运行全部自动化测试**

Run: `npm test`

Expected: build 成功；所有 Node tests PASS；0 failed。

若失败，只修复本轮引入问题；不要借机修改无关后端或用户已有改动。

**Step 2: 启动 Demo 视觉环境**

Run:

```powershell
npm --prefix frontend/dashboard run demo:dev -- --host 127.0.0.1 --port 27920
```

Expected: Vite 提供 `http://127.0.0.1:27920`，保持进程运行直到视觉 QA 完成。

**Step 3: 用 @playwright 完成 54 张成功态截图矩阵**

路由：

1. `/schedule`
2. `/streamers`
3. `/live-data`
4. `/qianchuan-data`
5. `/qianchuan-materials`
6. `/live-comparison`
7. `/live-comparison/session/1`
8. `/competitors`
9. `/browser-sessions`

视口：

- 1440 x 1000
- 900 x 1000
- 390 x 844

主题：

- Light
- Dark

每个组合检查：

- 页面不是空白，真实业务工作面在首屏出现。
- 无文字、按钮、状态、侧栏和表格重叠。
- SummaryBoard 顺序、金额字体、0 / `-` 语义正确。
- 表格保留固定列、横向滚动、展开和列设置。
- Dark 下没有白块、黑字、不可读 tooltip、错误图表或透明遮罩。
- 移动端主操作可触达，抽屉和弹窗不超出视口。
- 截图输出到临时目录，不提交仓库。

**Step 4: 用网络拦截验证状态**

使用 Playwright route mock，至少覆盖：

- `/live-comparison`：首次 loading、empty、refresh error with stale data。
- 单场详情：无截图、无千川、无素材 partial。
- `/competitors`：空达人、采集失败、缺字段父行。
- `/browser-sessions`：无设备、无连接、授权失败。
- 数据单：OCR 失败但用户输入保留。
- 两套主题各验证一次 error / partial 对比度。

Expected: 状态符合 `design.md`，没有静默清空或伪造 0。

**Step 5: 键盘与可访问性抽查**

- Tab 经过 skip link、导航、筛选、主操作、表头排序、异常锚点和行操作。
- Enter / Space 可展开；Escape 关闭列设置、抽屉、弹窗。
- 焦点在关闭后返回触发点；单场返回后恢复原表上下文。
- 检查 `aria-sort`、`aria-expanded`、`aria-busy` 和 live region。
- Light / Dark 正文达到 4.5:1，UI 边界与大字达到 3:1。

**Step 6: 更新文档**

- `docs/frontend-component-reuse.md` 写明 SummaryBoard、AccountSummary、DataTable 的职责与不适用场景。
- `docs/testing.md` 增加主题、三档视口、9 路由和状态矩阵。
- 明确 KpiCards 未删除但不再用于三个汇总页面。
- 不修改 API / 数据合同，因为本轮没有口径变化。

**Step 7: 最终回归**

Run: `npm test`

Expected: PASS，0 failed。

Run: `git diff --check`

Expected: 无 whitespace error；仅允许现有 CRLF 提示。

Run: `git status --short`

Expected: 只出现本轮计划内文件和用户原有改动；不得出现 dist、截图或缓存。

**Step 8: 提交**

```bash
git add docs/frontend-component-reuse.md docs/testing.md test/frontend-theme-contract.test.js
git commit -m "docs(frontend): finalize unified design verification"
```

## 完成定义

- 9 个模块均使用统一 Light / Dark 语义 token。
- `/live-comparison` 首屏顺序符合 IA-01，SummaryBoard 取代 KpiCards。
- 同行达人与场景分析只有一个父子 DataTable，原字段和操作完整。
- 设备授权继续保留设备表和连接表。
- 排班、主播、数据单、素材宽表和原始证据能力未被删减。
- 首次加载与后台刷新不同；旧数据不会在 refresh error 时消失。
- 异常锚点先展开定位，单场返回恢复原筛选和表格上下文。
- 桌面、平板、移动端及 Light / Dark 均通过视觉与键盘验收。
- `npm test`、`npm run build:dashboard`、`git diff --check` 全部通过。
- 未部署生产；部署需另按 `docs/deployment.md` 执行。