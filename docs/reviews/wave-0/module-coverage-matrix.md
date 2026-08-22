# 模块文档覆盖矩阵

更新日期：2026-08-11<br>
证据级别：`code_confirmed` 仅表示文件和入口存在；状态、事务和不变量仍须在所属 Wave 冷读确认。

| Wave | 模块 | stable_doc | 文档状态 | 代码证据 | 测试证据 | unknowns / revalidate_at_wave_close |
| --- | --- | --- | --- | --- | --- | --- |
| W1 | 排班与中控 | `docs/modules/schedule.md` | existing，需修订 | `src/routes/schedules.js`、`schedule-service.js`、`control-shift-service.js` | `schedule-*.test.js`、`control-shift-service.test.js` | 已纳入 W1；W1 关闭时确认归属与锁定规则。 |
| W1 | 主播管理 | `docs/modules/streamers.md` | existing | `src/routes/schedules.js`、`schedule-repository.js`、`StreamersView.jsx` | `streamer-roster.test.js`、`streamers-frontend-contract.test.js` | 改名、删除、历史引用与归档语义待 W1 确认。 |
| W2 | 直播数据单 | `docs/modules/live-data.md` | existing，revalidate | `live-data-sheets.js`、`live-data-sheet-service.js`、`LiveDataView.jsx` | `live-data-sheet-*.test.js`、`sheet-workflow.test.js` | 多段实际直播与状态转移表待 W2 确认。 |
| W2 | 千川数据单 | `docs/modules/qianchuan-data.md` | existing，revalidate | `qianchuan-data-sheets.js`、`qianchuan-data-sheet-service.js`、`QianchuanDataView.jsx` | `qianchuan-data-sheet-*.test.js`、`qianchuan-sheet-*.test.js` | 与直播数据单共享/差异生命周期待 W2 确认。 |
| W2 | 数据单共享生命周期 | `docs/modules/sheet-lifecycle.md` | created（0.b.2），W2 revalidate | `sheet-workflow.js`、两个数据单 service | `sheet-workflow.test.js`、两个数据单 service test | 生产历史状态回放待 W2/W0.c 确认。 |
| W3 | 浏览器会话代理、插件与终端 | `docs/modules/browser-session-and-terminal.md` | created（0.b.2），W3 revalidate | `browser-session-containers.js`、`browser-session-container-service.js`、`BrowserSessionsView.jsx`、插件入口、`collector-runtime.js` | `browser-session-*.test.js`、`collector-*.test.js` | N/N-1 协议、租约与迟到事件待 W3 确认。 |
| W4 | 截图、OCR、R2、自动上传 | `docs/modules/capture-and-snapshots.md` | reviewed（0.b.3.2），W4 revalidate | `snapshots.js`、`capture.js`、`capture-lab.js`、`live-monitor.js`、`sheet-auto-upload-service.js` | `snapshot-*.test.js`、`capture-*.test.js`、`extract-snapshot.test.js`、`live-monitoring.test.js` | 已区分截图、注册执行器和 Capture Lab；运行状态与数据单事实隔离待 W4 确认。 |
| deferred | 千川素材 | `docs/modules/qianchuan-materials.md` | `deferred_pending_development`（D-W0-002） | `qianchuan-materials.js`、`qianchuan-material-*.js`、`capture-service.js`、`QianchuanMaterialsView.jsx` | `qianchuan-material*.test.js`、`capture-service.test.js` | 0.b.3.2 文档仅为源码快照；开发完成后重建独立 Delivery Slice，再审查批次、tab、窗口、幂等与真实页面采集。 |
| W5 | 千川计划 | `docs/modules/qianchuan-plans.md` | created（0.b.3.1），W5 revalidate | `qianchuan-plans.js`、`qianchuan-plan-service.js`、`qianchuan-plan.js`、`qianchuan-plan-repository.js`、`QianchuanPlansView.jsx` | `qianchuan-plans.test.js` | 已纳入 W5，保持为独立 Delivery Slice。 |
| W6 | 数据对比与主播详情 | `docs/modules/live-comparison.md`、`docs/modules/qianchuan-comparison.md` | existing，revalidate | `live-comparison.js`、`live-comparison-*.js`、`ComparisonView.jsx`、`StreamerDetailView.jsx` | `comparison-*.test.js`、`live-comparison-*.test.js` | 指标唯一所有者与 partial 投影待 W6 确认。 |
| W7 | 直播评论 | `docs/modules/live-comment-capture.md` | reviewed（0.b.3.2），W7 revalidate | 插件评论采集、本机 store、导出入口 | `live-comment-*.test.js`、`live-comment-store.test.js` | 已记录与评论分析的手工文件边界；cursor、到达时间和存储清理语义待 W7 确认。 |
| deferred | 评论分析与快捷回复 | `docs/modules/comment-analysis-and-quick-replies.md` | `deferred_pending_development`（D-W0-002） | `CommentAnalysisView.jsx`、`quick-replies.js`、`quick-reply-service.js` | `comment-analysis-*.test.js`、`quick-replies-route.test.js` | 0.b.3.1 文档仅为源码快照；开发完成后重建独立 Delivery Slice，再审查原始评论边界、回滚和回复动作。 |
| W8 | 协作事件与审计 | `docs/modules/collaboration-and-audit.md` | created（0.b.3.1），W8 revalidate | `collaboration-events.js`、`src/realtime/collaboration-events.js`、`src/collaboration/notifier.js`、`collaboration-audit-repository.js` | `collaboration-realtime.test.js` | 已纳入 W8，验证为横切投影而非第二业务状态机。 |
| W8 | 数据库与迁移 | `docs/modules/database-and-migrations.md` | created（0.b.2），W8 revalidate | `src/db/index.js`、`migrations.js`、`transaction.js`、`postgres-gate-harness.js` | `db-shape.test.js`、`migration-groups.test.js`、`migrate.test.js`、`postgres-gate-harness.test.js` | W0.c 已验证通用 runner 与最小历史 schema replay；实际改动 migration 仍须在所属 Wave 运行自身 fixture。 |
| W8 | 前端基础能力 | `docs/modules/frontend-foundation.md` | created（0.b.2），W8 revalidate | `frontend/dashboard/src/api.js`、`App.jsx`、`DataTable.jsx` | 前端契约测试和 dashboard build | 共享状态、API client、主题与导航边界待 W8 确认。 |
| excluded | 同行采集 | `docs/modules/competitor-collection.md` | existing | `competitor-collection.js`、scheduler、collector | `competitor-collection-*.test.js` | 不重复完整 review；仅在 W3/W8 做共享契约依赖检查。 |

## 已处理与待交付项

- `AGENTS.md`、`docs/api-ports-and-agent-integration.md`、`docs/architecture.md` 与 `docs/testing.md` 的已确认漂移已由 0.b.1 校正。
- 浏览器会话与终端、共享数据单生命周期、数据库与 migration、前端基础能力文档已由 0.b.2 新建；千川计划、协作事件与审计文档已由 0.b.3.1 新建；既有采集模块文档已由 0.b.3.2 以源码边界修订。千川素材、评论分析与快捷回复文档保留为源码快照，按 D-W0-002 延期，不计入业务 Review 完成度。
- W0.c 已交付通用本机 PostgreSQL runner、生产 URL hard-fail、一次性容器清理和最小历史 schema replay smoke。N/N-1 的具体历史 migration fixture 仍由每个修改 migration 的业务 Wave 提供，不能由本次最小 fixture 代替。
