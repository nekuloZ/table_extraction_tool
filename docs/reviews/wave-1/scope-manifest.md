# Wave 1 Scope Manifest

冻结日期：2026-08-12<br>
状态：`delivery_slices_frozen`（实际顺序见 `delivery-slice-manifest.md`）

## 目标

系统性审查排班与主播管理的事实源、状态机、事务、外部副作用和前端投影，使后续数据单只消费一个明确、可靠的排班契约。Discovery 只冻结范围和验证方式，不修改业务行为。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## Entry points

- `src/routes/schedules.js`
- `frontend/dashboard/src/router.jsx`（dependency check only）
- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/views/StreamersView.jsx`

## W1.a：排班/主播事实源、事务、锁定与历史引用

### Domain

- `src/domain/schedule-parser.js`
- `src/domain/schedule-lock.js`
- `src/services/schedule-core.js`

### Services

- `src/services/schedule-service.js`

### Repositories and schema

- `src/db/repositories/schedule-repository.js`
- `src/db/repositories/transaction.js`（dependency check only；不得新建局部事务包装器）
- `src/db/migrations.js`（仅核对排班、主播、房间和修订相关 migration；发现 schema 变更需求后再登记修改原因）

### Downstream dependency checks

- `src/services/live-data-sheet-service.js`
- `src/services/qianchuan-data-sheet-service.js`

只确认排班新增、修正、删除、导入和复制向下游发布的契约；数据单内部生命周期属于 Wave 2，不在 W1.a 修改。

### Tests

- `test/schedule-lock.test.js`
- `test/schedule-parser.test.js`
- `test/schedule-repository.test.js`
- `test/schedule-service.test.js`
- `test/schedules-route.test.js`
- `test/streamers-lib.test.js`

### Documents

- `docs/modules/schedule.md`
- `docs/modules/streamers.md`
- `docs/api-contract.md`
- `docs/data-contract.md`
- `docs/testing.md`
- `docs/reviews/wave-1/*`

## W1.b：中控值班、导出、飞书副作用与失败隔离

### Domain and services

- `src/domain/control-shift.js`
- `src/services/control-shift-service.js`
- `src/services/schedule-export.js`
- `src/services/schedule-formatters.js`
- `src/services/schedule-share.js`
- `src/services/lark-openapi-service.js`
- `src/services/schedule-service.js`（dependency check；如需修改，先回 W1.a 冻结共享后端切片）

### UI

- `frontend/dashboard/src/schedule/components/ControlShiftEditor.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleExportDialog.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleLarkSettingsDialog.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleShareDialog.jsx`
- `frontend/dashboard/src/schedule/hooks/useScheduleExport.js`
- `frontend/dashboard/src/schedule/hooks/useScheduleShare.js`
- `frontend/dashboard/src/schedule/hooks/useScheduleRoomSettings.js`
- `frontend/dashboard/src/schedule/lib/control-shifts.js`

### Tests

- `test/control-shift-service.test.js`
- `test/schedule-export.test.js`
- `test/lark-openapi-service.test.js`
- `test/schedule-service.test.js`（累计契约回归）
- `test/schedules-route.test.js`（累计契约回归）
- `test/schedule-frontend-contract.test.js`（相关 UI 契约）

## W1.c：排班时间轴与编辑交互状态机

### UI orchestration

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleHelpDialog.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleMonthGrid.jsx`
- `frontend/dashboard/src/schedule/components/ShiftEditor.jsx`
- `frontend/dashboard/src/schedule/components/ShiftEditorSections.jsx`
- `frontend/dashboard/src/schedule/components/TimelineCards.jsx`
- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- `frontend/dashboard/src/schedule/hooks/useScheduleActions.js`
- `frontend/dashboard/src/schedule/hooks/useScheduleKeyboardShortcuts.js`
- `frontend/dashboard/src/schedule/hooks/useSchedules.js`
- `frontend/dashboard/src/schedule/hooks/useTimelinePointerSession.js`

### Pure interaction rules

- `frontend/dashboard/src/lib/timeline.js`
- `frontend/dashboard/src/schedule/lib/keyboard-shortcuts.js`
- `frontend/dashboard/src/schedule/lib/month-calendar.js`
- `frontend/dashboard/src/schedule/lib/pointer-session.js`
- `frontend/dashboard/src/schedule/lib/requestSequence.js`
- `frontend/dashboard/src/schedule/lib/timeline-interactions.js`
- `frontend/dashboard/src/schedule/lib/timeline-rendering.js`

### Tests

- `test/schedule-frontend-contract.test.js`
- `test/schedule-keyboard.test.js`
- `test/schedule-live-workflow-frontend-contract.test.js`
- `test/schedule-month-calendar.test.js`
- `test/schedule-pointer-session.test.js`
- `test/schedule-timeline.test.js`
- `test/schedule-timeline-interactions.test.js`
- `test/schedule-timeline-rendering.test.js`

## W1.d：主播管理前端投影与归档交互

### UI

- `frontend/dashboard/src/views/StreamersView.jsx`
- `frontend/dashboard/src/streamers/components/StreamerControls.jsx`
- `frontend/dashboard/src/streamers/components/StreamerCreateForm.jsx`
- `frontend/dashboard/src/streamers/components/StreamerEditDrawer.jsx`
- `frontend/dashboard/src/streamers/components/StreamerRosterList.jsx`
- `frontend/dashboard/src/streamers/components/StreamerStatusBadges.jsx`
- `frontend/dashboard/src/streamers/hooks/useStreamerDraft.js`
- `frontend/dashboard/src/streamers/lib/roster.js`
- `frontend/dashboard/src/streamers/lib/viewPreference.js`
- `frontend/dashboard/src/lib/streamer-status.js`
- `frontend/dashboard/src/lib/streamers.js`

### Tests

- `test/streamer-roster.test.js`
- `test/streamers-frontend-contract.test.js`
- `test/streamers-lib.test.js`
- `test/schedule-service.test.js`（主播 API 累计契约回归）
- `test/schedules-route.test.js`（主播 API 累计契约回归）

## Shared infrastructure dependency checks

- `frontend/dashboard/src/api.js`：只确认统一错误投影，不在 Wave 1 重构共享 client。
- `src/app.js`：只确认 route 装配。
- `src/collaboration/notifier.js` 及相关事件模块：只确认通知不绕过排班状态机；完整审查属于 Wave 8。
- `design.md`：W1.c/W1.d 的浏览器验收遵守 loading、empty、error、success、响应式和可访问性约束。

## Explicitly excluded

- `frontend/dashboard/src/views/StreamerDetailView.jsx` 及主播经营指标：属于 Wave 6。
- 直播数据单和千川数据单内部状态机、字段、SQL 与 UI：属于 Wave 2。
- 浏览器会话代理、插件和采集终端：属于 Wave 3。
- 截图、OCR、R2、Capture Lab 与 Live Monitor：属于 Wave 4。
- 千川计划、直播评论及已延期模块：保持各自 Wave 或 deferred 状态。
- 严格生产级权限审计、SLO、告警平台、容量规划和运维体系。
- 生产部署、真实生产数据库写入和未经脱敏的账号/Token/payload。

## Scope change rule

发现新文件时，必须先在 `decision-log.md` 登记发现入口、所属子波次、是否触碰共享大文件和 Gate 影响。未经登记不得静默扩大范围。纯 dependency check 文件默认只读；需要修改时必须重新冻结对应 Delivery Slice。
