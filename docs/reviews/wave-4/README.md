# Wave 4 架构级评审

状态：`daily_ledger_eng_reviewed_verified_not_released`（已实施并完成定向测试、构建与真实 API 范围复验；未提交、未部署）

## 审查目标

Wave 4 审查浏览器会话代理、页面插件与采集终端的共享能力；新增切片 Wave 4.a 只审查 `/competitors` 中“同行分析”的前端职责边界。

## 当前入口

- Wave 4 共享能力：`src/routes/browser-session-containers.js`、浏览器会话 service/domain/repository、`scripts/browser-session-*`、`desktop/collector/*`、浏览器扩展及共享控制器。
- Wave 4.a：`frontend/dashboard/src/competitors/analysis/CompetitorAnalysisWorkspace.jsx`、`competitorAnalysisTable.jsx`、`competitorTableModel.js` 与共享 `DataTable`。

## 硬边界

Wave 4.a 的当前工作面是“近 7/30 天观察范围 → 范围级综合数据 → 最近开播日父行 → 日级/单场证据”。父行同日多场先汇总，再与前一上海自然日比较；只有成交人数和成交/小时连续 3 个可比日双升才可筛为“持续变强”。本切片不修改 `activeTab === "collection"` 的 `CompetitorCollectionManagement`，不修改平台类目、同行目标、会话、运行记录、采集终端、插件、后端 API、数据模型、指标事实源或采集状态机。

完整范围、证据与门禁见：

- [范围清单](scope-manifest.md)
- [基线证据](baseline-evidence.md)
- [门禁清单](gate-manifest.md)
- [前端升级前置](frontend-upgrade-preflight.md)
- [延后待办](TODOS.md)
- [前端升级预览](frontend-upgrade-preview.html)（历史静态预览，不是当前实现验收依据）
