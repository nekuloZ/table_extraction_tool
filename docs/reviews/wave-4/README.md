# Wave 4 架构级评审

状态：`design_rework_required`

## 审查目标

Wave 4 审查浏览器会话代理、页面插件与采集终端的共享能力；新增切片 Wave 4.a 只审查 `/competitors` 中“同行分析”的前端职责边界。

## 当前入口

- Wave 4 共享能力：`src/routes/browser-session-containers.js`、浏览器会话 service/domain/repository、`scripts/browser-session-*`、`desktop/collector/*`、浏览器扩展及共享控制器。
- Wave 4.a：`frontend/dashboard/src/views/CompetitorsView.jsx` 的 `activeTab === "analysis"`，以及其已使用的 `frontend/dashboard/src/competitors/competitorTableModel.js`、`PlatformCategoryCascade.jsx` 与 `DataTable`。

## 硬边界

Wave 4.a 不修改 `activeTab === "collection"` 的 `CompetitorCollectionManagement`，不修改同行目标、会话、运行记录、采集终端、插件、后端 API、数据模型、指标口径或采集状态机。

完整范围、证据与门禁见：

- [范围清单](scope-manifest.md)
- [基线证据](baseline-evidence.md)
- [门禁清单](gate-manifest.md)
- [前端升级前置](frontend-upgrade-preflight.md)
- [前端升级预览](frontend-upgrade-preview.html)
