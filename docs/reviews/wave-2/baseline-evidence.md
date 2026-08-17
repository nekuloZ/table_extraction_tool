# Wave 2 Discovery 基线证据

更新日期：2026-08-13

## 文档基线

- `docs/modules/sheet-lifecycle.md` 已描述两类数据单的共享状态、接播、`expectedRevision`、排班孤儿与页面入口。
- `docs/modules/live-data.md` 与 `docs/modules/qianchuan-data.md` 已描述各自输入、指标口径、接播和重置边界。
- `docs/data-contract.md` 仍是直播、千川指标公式与字段所有权的唯一口径入口。

## 实际代码映射

| 层 | 直播 | 千川 | 共享/关系 |
| --- | --- | --- | --- |
| 事实源 | `schedule_entries` → `live_data_sheets` | `live_data_sheets`（实际分段时）或 `schedule_entries` → `qianchuan_data_sheets` | `schedule_entry_id`；实际分段以 `live_data_sheet_id` 一对一关联 |
| 状态/重算 | `live-data-sheet-service.js` | `qianchuan-data-sheet-service.js` | `sheet-workflow.js` |
| 事务性实际分段 | `live-actual-segment-repository.js` | 同一事务同步关联千川单 | `withTransaction` |
| HTTP | `/api/live-data-sheets` | `/api/qianchuan-data-sheets` | route 只负责输入适配与通知 |
| 页面 | `LiveDataView` + `useSheets` | `QianchuanDataView` + `useQianchuanSheets` | `useSheetWeek`、周视图/状态模型 |

核心文件行数：`sheet-workflow.js` 788、`live-data-sheet-service.js` 805、`qianchuan-data-sheet-service.js` 659、两套 repository 分别 564/464、两套页面分别 559/494。

## 离线基线

2026-08-13 在当前 worktree 运行以下命令，结果 **122/122 通过**：

```powershell
node --test test\sheet-workflow.test.js test\live-data-sheet-metrics.test.js test\live-data-sheet-service.test.js test\live-data-sheets-route.test.js test\live-data-sheets-frontend-model.test.js test\sheet-detail-model.test.js test\sheet-operation-guard.test.js test\sheet-week.test.js test\sheet-week-frontend-contract.test.js test\qianchuan-sheet-metrics.test.js test\qianchuan-data-sheet-repository.test.js test\qianchuan-data-sheet-service.test.js test\qianchuan-data-sheets-route.test.js test\qianchuan-sheet-detail-model.test.js
```

该结果只证明既有 fixture 行为，不能证明 PostgreSQL 下的并发、事务回滚、迟到识别或真实截图/结构化输入行为。
