# 共享基础设施审查账本

更新日期：2026-08-11

| component | first_full_review_wave | prior_peer_evidence | later_mode | review_owner | 当前结论 |
| --- | --- | --- | --- | --- | --- |
| `withTransaction` 与数据库连接 | W0 / W8 | `src/db/repositories/transaction.js`、`test/db-shape.test.js` | W1-W5 dependency_check，W8 convergence_check | Codex | 唯一事务入口已存在，真实事务行为待通用 PostgreSQL gate。 |
| migration runner 与 groups | W0 / W8 | `src/db/migrations.js`、migration tests | W1-W5 dependency_check，W8 convergence_check | Codex | 需由 W0.c 建立历史升级 replay 基础设施。 |
| HTTP 错误和参数 validation | W0 / W8 | `src/app.js`、routes、`api-contract.md` | W1-W7 dependency_check | Codex | 入口已找到，错误语义一致性待 W8。 |
| Dashboard API、导航、状态组件与 DataTable | W0 / W8 | `frontend/dashboard/src/api.js`、`App.jsx`、`DataTable.jsx` | W1-W7 dependency_check | Codex | 共享入口已找到，职责边界待 W8。 |
| 插件/Native Host/终端消息与版本 | W3 | 插件入口、`collector-runtime.js`、browser-session docs | W4/W5/W7 dependency_check，W8 convergence_check | Codex | 必须建立 N/N-1 协议兼容矩阵。 |
| OCR、R2 与证据链 | W4 | `src/ocr/tencent.js`、`src/storage/r2.js` | W2/W5 dependency_check | Codex | 输入原子性与恢复待 W4。 |
| 飞书发送 | W1 | `lark-openapi-service.js`、schedule service | W8 dependency_check | Codex | 失败隔离待 W1。 |
| 协作事件与审计 | W8 | realtime/collaboration modules、`collaboration-realtime.test.js` | W1-W7 dependency_check，W8 convergence_check | Codex | 已纳入 W8，验证其不绕过既有业务状态机。 |
