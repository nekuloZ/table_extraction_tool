# Wave 2 Scope Manifest

冻结日期：2026-08-13  
状态：`delivery_complete_deployed_1.1.171`

发布验证：初始 Delivery 已部署 `1.1.163`（commit `5c104e1`）；后续范围内 P0 修复已部署 `1.1.171`（release commit `0bc6351`）。两次发布均只包含本 manifest 的 Wave 2 范围，未纳入素材、评论、浏览器会话或排班/主播的并行改动。

## 目标

审查并稳定直播数据单、千川数据单及其共享生命周期的状态、事实源、并发写入、依赖重算和前端投影。Discovery 只记录事实、问题与 Gate，不修改业务行为。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## Entry points

- `src/app.js`（路由装配，dependency check）
- `server.js`（服务/适配器组合，dependency check）
- `src/routes/live-data-sheets.js`
- `src/routes/qianchuan-data-sheets.js`
- `frontend/dashboard/src/views/LiveDataView.jsx`
- `frontend/dashboard/src/views/QianchuanDataView.jsx`

## Domain and shared workflow

- `src/services/sheet-workflow.js`
- `src/domain/live-data-sheet-metrics.js`
- `src/domain/qianchuan-sheet-metrics.js`
- `src/domain/qianchuan-metric-definitions.js`
- `src/domain/actual-live-segments.js`

## Services

- `src/services/live-data-sheet-service.js`
- `src/services/qianchuan-data-sheet-service.js`
- `src/services/sheet-auto-upload-service.js`（输入依赖检查）
- `src/services/sheet-snapshot-versions.js`（输入版本依赖检查）
- `src/services/qianchuan-dashboard-import-service.js`（数据单结构化输入依赖检查）
- `src/services/snapshot-service.js`（截图/OCR 输入依赖检查）

## Repositories and schema

- `src/db/repositories/live-data-sheet-repository.js`
- `src/db/repositories/qianchuan-data-sheet-repository.js`
- `src/db/repositories/live-actual-segment-repository.js`
- `src/db/repositories/qianchuan-dashboard-capture-repository.js`（结构化输入证据依赖检查）
- `src/db/repositories/transaction.js`（唯一事务入口，dependency check）
- `src/db/migrations.js` 的 `LIVE_DATA_SHEET_MIGRATIONS`、`QIANCHUAN_DATA_MIGRATIONS` 与 revision 迁移组

## UI and frontend models

- `frontend/dashboard/src/live-data/hooks/useSheets.js`
- `frontend/dashboard/src/qianchuan-data/hooks/useSheets.js`
- `frontend/dashboard/src/hooks/useSheetWeek.js`
- `frontend/dashboard/src/hooks/useSheetNavigation.js`
- `frontend/dashboard/src/components/SheetWeekGrid.jsx`
- `frontend/dashboard/src/lib/sheet-week.js`
- `frontend/dashboard/src/live-data/components/{SheetList,SheetDetail,ContextDialog,ActualSegmentDialog,NotStartedDialog,MetricEditor,ReadonlyMetrics,SnapshotSelector,UploadZone,SheetFormDialog}.jsx`
- `frontend/dashboard/src/qianchuan-data/components/{SheetList,SheetDetail,ContextDialog,MetricEditor,ReadonlyMetrics,QianchuanDashboardEvidence}.jsx`
- `frontend/dashboard/src/live-data/lib/{sheets,metricEditorModel,sheetDetailModel,sheetOperationGuard}.js`
- `frontend/dashboard/src/qianchuan-data/lib/{metrics,sheetDetailModel,dashboardEvidence}.js`

## Tests and documents

- `test/sheet-workflow.test.js`
- `test/live-data-sheet-{metrics,service}.test.js`
- `test/live-data-sheets-{route,frontend-model}.test.js`
- `test/qianchuan-{sheet-metrics,data-sheet-repository,data-sheet-service,data-sheets-route,sheet-detail-model}.test.js`
- `test/{sheet-detail-model,sheet-operation-guard,sheet-week,sheet-week-frontend-contract,sheet-navigation-contract}.test.js`
- `docs/modules/{sheet-lifecycle,live-data,qianchuan-data}.md`
- `docs/{data-contract,api-contract,testing}.md`
- `docs/reviews/wave-2/*`

## Explicitly excluded

- `src/db/repositories/qianchuan-material-repository.js`、`src/domain/qianchuan-materials.js`、`src/services/qianchuan-material-import.js` 与所有千川素材页面/组件/素材采集插件：`deferred_pending_development`。
- 直播模块素材数据、评论分析、快捷回复：`deferred_pending_development`。
- 浏览器会话、插件生命周期、截图采集运行时：属于 Wave 3 / Wave 4；这里只验证输入契约是否被数据单正确消费。
- 千川数据对比、主播详情、素材分析：仅作为读取方依赖检查，不修改公式或页面。
- 生产数据库、真实账号、生产飞书、部署。

## Scope change rule

新增文件先登记其入口、所属职责、是否触及用户明确延期模块及 Gate 影响；不得因 `qianchuan-data` 的通知 topic 或结构化导入而静默扩大到千川素材业务。
