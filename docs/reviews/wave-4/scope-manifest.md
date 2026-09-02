# Wave 4 范围清单

状态：`deployed_1.1.253_visual_remediation_pending`（`1.1.253` 已部署；本轮为同行分析视觉契约补修，未产生新的发布）

## Wave 4.a：同行分析界面重构

### In scope

- `/competitors` 的 `activeTab === "analysis"` 视图结构、读取编排、展示状态和键盘访问；Tab 往返不得改变同行采集管理的行为。
- 分析概览、**实际品类**筛选、排序、待处理提示、父子证据表、单达人展开状态和账号备注入口。
- 仅为分析服务的 `useCompetitorAnalysisData`、`competitorAnalysisTable`、`competitorTableModel`、Demo 场景、浏览器验收和前端契约测试。
- 复用既有 `DataTable`；不新建另一套表格框架。
- `DataTable` 仅以显式 `presentation="operating-ledger"` 接入同行运营账本视觉；未接入 profile 的既有调用保持默认展示。

### 分类读取合同

- `profiles` 与 `sessions` 是证据主读取；`collection/targets` 只提供已确认 `analysisSegment` 的归属。
- 首次 targets 读取失败：显示“分类暂不可读”，禁用实际品类与“只看待分类”；不得把所有达人计为真实待分类。
- 已有成功 targets 快照后的读取失败：保留最近一次分类，明确标记“分类为最近快照”，筛选继续可用。
- 同一父行的名称待修、缺字段、缺达人详情页和待补详情必须并列展示所有适用原因。

### Out of scope

- `CompetitorCollectionManagement` 及 collection read model、目标/会话/运行记录 UI 和业务规则。
- 平台类目筛选或编辑；分析页只按实际品类读取，不修改采集号的平台类目。
- 采集状态机、终端、浏览器插件、登录态、指标公式、产品标题搜索和采集事实写入。

## Wave 4.b：账号备注最小持久化切片

- 仅 `competitor_profiles.account_note`、既有 repository/service/route 的 `PATCH /api/competitors/profiles/:uid/note` 和分析页备注弹窗。
- 备注最多 500 字、可清空，只原位更新当前达人行；不参与实际品类、完整率、指标计算或自动判断。
- 迁移验收必须验证列存在、`NOT NULL`、空字符串默认值以及真实 repository 写入、读取、清空。

## 性能发布门槛与延后项

- 当前真实设计快照是 11 位达人、582 场直播；分析页默认只展开一位达人，但展开该达人时仍展示其完整历史，不做隐式截断。
- 发布前需记录当前真实 API 的响应字节数、浏览器加载/解析/渲染耗时，并在隔离数据库对现有读取 SQL 执行 `EXPLAIN (ANALYZE, BUFFERS)`；这些实测数据不得用 Demo 伪造。
- 若实测超出已记录预算，再单独评审两项 TODO：分析专用 session projection（排除 `rawRow`）或全局 session timeline 索引；本 Wave 不预建接口、索引或缓存。

## 验收门禁

1. 前端契约：分类首次不可读、最近分类快照、全量待处理原因、证据 `aria-controls`、备注显示名和单展开。
2. 浏览器：Tab 的 `ArrowLeft/Right`、`Home/End`、筛选、10 列单场证据、备注取消/失败重试/成功、读取与备注竞态；移动端主要操作至少 `44x44px`。
3. 数据库：隔离 PostgreSQL migration replay gate 覆盖 `account_note` 的 schema 与真实读写。
4. 构建：`git diff --check`、定向测试、`npm run build:dashboard`；生产部署不在本切片内。

## 2026-08-31 日级运营账本校正（当前优先）

- 当前 In scope 是近 7/30 天观察范围、范围级综合数据、最近开播日父行、前一上海自然日环比、按日展开证据和“持续变强”筛选。旧文档中“分析概览/场次累计”的描述不得覆盖父行当天口径。
- 同一达人同日多场必须先聚合；父行和子表使用同名经营指标。无昨日基线、缺指标、频次驱动、回落和分化不可伪造成增长。
- “持续变强”仅指最近开播日向前连续 3 个可比日，成交人数和成交/小时同时提升。
- 分析页只按 `analysisSegment` 实际品类筛选；平台类目、产品标题搜索和采集管理流程继续不在范围内。
- 趋势折线图已列入 [TODOS.md](TODOS.md)，但不属于本轮实现，不替代父子 `DataTable`。

## 2026-08-31 工程评审实施与复验

以下项均已实施并复验；它们不扩大既有 Wave 4.a 前端范围：

- [x] **日环比范围收敛：** 对比源仅保留所选近 7/30 天与所选首日前一上海自然日；不再从全量历史会话重建。
- [x] **排序解耦：** 日环比对比源不依赖父表 `sceneSort`，表头排序不得触发无关的对比重算。
- [x] **口径清理：** 删除未调用的周期环比导出，当前模型只保留已确认的“每日与前一自然日比较”口径。
- [x] **回归测试：** 扩展纯模型窗口测试，证明首日前一日基线被保留、更早历史被排除；并锁住排序解耦。

复验：`node --test test/competitors-frontend-contract.test.js` 22/22 通过；完整 `npm test` 1199/1199 通过；`npm run build:dashboard` 通过；`git diff --check` 无空白错误。真实 API 的 592 场历史中，近 7 天显示窗口为 73 场、日环比源为 81 场，近 30 天分别为 345 场与 359 场。
