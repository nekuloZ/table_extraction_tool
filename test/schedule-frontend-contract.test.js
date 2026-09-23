const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "ScheduleView.jsx"
);
const timelineGridFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "TimelineGrid.jsx"
);
const timelineCardsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "TimelineCards.jsx"
);
const shiftEditorFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ShiftEditor.jsx"
);
const shiftEditorSectionsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ShiftEditorSections.jsx"
);
const scheduleToolbarFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleToolbar.jsx"
);
const scheduleExportDialogFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleExportDialog.jsx"
);
const scheduleHelpDialogFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleHelpDialog.jsx"
);
const scheduleShareDialogFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleShareDialog.jsx"
);
const scheduleShareRecordsDrawerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleShareRecordsDrawer.jsx"
);
const scheduleLarkSettingsDialogFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleLarkSettingsDialog.jsx"
);
const pendingMessageBubbleFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "PendingMessageBubble.jsx"
);
const layoutFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "Layout.jsx"
);
const useSchedulesFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useSchedules.js"
);
const useScheduleRoomSettingsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleRoomSettings.js"
);
const useScheduleReadinessFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleReadiness.js"
);
const keyboardShortcutsHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleKeyboardShortcuts.js"
);
const scheduleExportHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleExport.js"
);
const scheduleActionsHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleActions.js"
);
const scheduleShareHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleShare.js"
);
const timelinePointerSessionHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useTimelinePointerSession.js"
);
const keyboardShortcutsLibFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "keyboard-shortcuts.js"
);
const timelineLibFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "lib",
  "timeline.js"
);
const timelineInteractionsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "timeline-interactions.js"
);
const timelineRenderingFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "timeline-rendering.js"
);
const controlShiftEditorFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ControlShiftEditor.jsx"
);
const controlShiftsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "control-shifts.js"
);
const pointerSessionFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "pointer-session.js"
);
const apiFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "api.js"
);
const scheduleAccountsDrawerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "components",
  "ScheduleAccountsDrawer.jsx"
);
const scheduleConfigurationHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleConfiguration.js"
);

const view = fs.readFileSync(viewFile, "utf8");
const timelineGrid = fs.readFileSync(timelineGridFile, "utf8");
const timelineCards = fs.readFileSync(timelineCardsFile, "utf8");
const shiftEditor = fs.readFileSync(shiftEditorFile, "utf8");
const shiftEditorSections = fs.readFileSync(shiftEditorSectionsFile, "utf8");
const controlShiftEditor = fs.readFileSync(controlShiftEditorFile, "utf8");
const scheduleToolbar = fs.readFileSync(scheduleToolbarFile, "utf8");
const scheduleExportDialog = fs.readFileSync(
  scheduleExportDialogFile,
  "utf8"
);
const scheduleHelpDialog = fs.readFileSync(scheduleHelpDialogFile, "utf8");
const scheduleShareDialog = fs.readFileSync(scheduleShareDialogFile, "utf8");
const scheduleShareRecordsDrawer = fs.readFileSync(
  scheduleShareRecordsDrawerFile,
  "utf8"
);
const scheduleLarkSettingsDialog = fs.readFileSync(
  scheduleLarkSettingsDialogFile,
  "utf8"
);
const pendingMessageBubble = fs.readFileSync(pendingMessageBubbleFile, "utf8");
const layout = fs.readFileSync(layoutFile, "utf8");
const useSchedules = fs.readFileSync(useSchedulesFile, "utf8");
const keyboardShortcutsHook = fs.readFileSync(keyboardShortcutsHookFile, "utf8");
const scheduleActionsHook = fs.readFileSync(scheduleActionsHookFile, "utf8");
const scheduleShareHook = fs.readFileSync(scheduleShareHookFile, "utf8");
const scheduleRoomSettingsHook = fs.readFileSync(
  useScheduleRoomSettingsFile,
  "utf8"
);
const scheduleReadinessHook = fs.readFileSync(
  useScheduleReadinessFile,
  "utf8"
);
const timelinePointerSessionHook = fs.readFileSync(
  timelinePointerSessionHookFile,
  "utf8"
);
const keyboardShortcutsLib = fs.readFileSync(keyboardShortcutsLibFile, "utf8");
const timelineLib = fs.readFileSync(timelineLibFile, "utf8");
const timelineInteractions = fs.readFileSync(timelineInteractionsFile, "utf8");
const timelineRendering = fs.readFileSync(timelineRenderingFile, "utf8");
const controlShifts = fs.readFileSync(controlShiftsFile, "utf8");
const pointerSession = fs.readFileSync(pointerSessionFile, "utf8");
const apiClient = fs.readFileSync(apiFile, "utf8");
const scheduleAccountsDrawer = fs.readFileSync(scheduleAccountsDrawerFile, "utf8");
const scheduleConfigurationHook = fs.readFileSync(
  scheduleConfigurationHookFile,
  "utf8"
);
const scheduleVisualUi = [
  view,
  timelineGrid,
  timelineCards,
  shiftEditor,
  shiftEditorSections,
  scheduleToolbar,
  scheduleExportDialog,
  scheduleHelpDialog,
  scheduleShareDialog,
  scheduleLarkSettingsDialog,
].join("\n");


test("排班页面展示直播间标签、周一至周日七列和轻量编辑面板", () => {
  assert.doesNotMatch(view, /复制上周/);
  assert.match(view, /ScheduleToolbar/);
  assert.match(scheduleToolbar, /操作说明/);
  assert.match(timelineGrid, /周一/);
  assert.match(timelineGrid, /周二/);
  assert.match(timelineGrid, /周三/);
  assert.match(timelineGrid, /周四/);
  assert.match(timelineGrid, /周五/);
  assert.match(timelineGrid, /周六/);
  assert.match(timelineGrid, /周日/);
  assert.match(view, /room/);
  assert.match(view, /setActiveRoom/);
  assert.match(shiftEditor, /ShiftEditor/);
  assert.match(scheduleToolbar, /上一周/);
  assert.match(scheduleToolbar, /下一周/);
  assert.doesNotMatch(view, /schedule-table/);
  assert.match(timelineLib, /splitEntryForWeek/);
  assert.match(timelineGrid, /roomName/);
});

test("新增班次跟随当前直播间标签，不占用排班范围工具栏", () => {
  assert.match(view, /aria-label="新增当前直播间班次"/);
  assert.match(view, /roomName: activeRoom/);
  assert.match(view, /新增班次/);
  assert.doesNotMatch(scheduleToolbar, /新增班次/);
  assert.doesNotMatch(scheduleToolbar, /onOpenNew/);
});

test("直播间标签支持拖放保存独立展示顺序", () => {
  assert.match(view, /draggable=\{!disabled\}/);
  assert.match(view, /GripVertical/);
  assert.match(view, /reorderRoomsBySlot/);
  assert.match(useSchedules, /\/api\/schedules\/rooms\/order/);
  assert.match(useSchedules, /reorderRooms/);
});

test("排班范围、操作工具和周范围信息各自清晰表达", () => {
  assert.match(scheduleToolbar, /aria-label="排班范围"/);
  assert.match(scheduleToolbar, /aria-label="排班工具"/);
  assert.match(scheduleToolbar, /定位日期/);
  assert.match(scheduleToolbar, /定位到所在周的日期/);
  assert.match(view, /formatScheduleRange/);
  assert.match(view, /个班次/);
  const roomTab = view.slice(view.indexOf("function RoomTab"));
  assert.doesNotMatch(roomTab, /slotIndex/);
  assert.doesNotMatch(scheduleShareDialog, /slotIndex/);
});

test("排班时间轴统一为拖动、框选多选和选中态", () => {
  assert.match(timelineGrid, /onPointerDown/);
  assert.match(timelineGrid, /useTimelinePointerSession/);
  assert.match(timelineGrid, /beginPointerSession/);
  assert.doesNotMatch(timelineGrid, /window\.addEventListener\("pointermove"/);
  assert.doesNotMatch(timelineGrid, /window\.addEventListener\("pointerup"/);
  assert.match(timelinePointerSessionHook, /startPointerSession/);
  assert.match(timelinePointerSessionHook, /clearPointerSession/);
  assert.match(pointerSession, /addEventListener\("pointermove"/);
  assert.match(pointerSession, /addEventListener\("pointerup"/);
  assert.match(pointerSession, /removeEventListener\("pointermove"/);
  assert.match(pointerSession, /removeEventListener\("pointerup"/);
  assert.match(timelineGrid, /DRAG_THRESHOLD_PX/);
  assert.match(timelineGrid, /marquee/);
  assert.match(timelineGrid, /dragOffsetFromPointer/);
  assert.match(timelineGrid, /marqueePreviewFromPointer/);
  assert.match(timelineGrid, /collectIntersectingSegmentIds/);
  assert.match(timelineInteractions, /rectanglesIntersect/);
  assert.match(timelineInteractions, /collectIntersectingSegmentIds/);
  assert.match(timelineLib, /moveEntriesInWeek/);
  assert.doesNotMatch(view, /已选中 \{selectedIds\.size\} 条排班/);
  assert.doesNotMatch(view, /清除选择/);
  assert.match(timelineCards, /data-resize-handle="start"/);
  assert.match(timelineCards, /data-resize-handle="end"/);
  assert.match(timelineGrid, /onResizePointerDown/);
  assert.match(timelineGrid, /resizeEntryFromPointer/);
  assert.match(timelineCards, /ring-2 ring-ed-accent/);
  assert.match(timelineCards, /w-1 rounded-r bg-ed-accent/);
});

test("排班时间轴渲染预览和提示文案下沉到纯函数", () => {
  assert.match(timelineGrid, /buildDisplayedSegments/);
  assert.match(timelineGrid, /buildPastePreviewSegments/);
  assert.match(timelineGrid, /buildCurrentTimeGuide/);
  assert.match(timelineGrid, /formatTimelineGuideLabel/);
  assert.match(timelineRendering, /dateOffset/);
  assert.match(timelineRendering, /splitEntryForWeek/);
  assert.match(timelineRendering, /findDragGuideSegment/);
  assert.match(timelineRendering, /findResizeGuideSegment/);
  assert.match(timelineRendering, /formatDuration/);
  assert.match(timelineRendering, /shanghaiMinuteOfDay/);
});

test("双击空白按点击时点预填两小时草稿，Shift 拖动仍可自定义时长", () => {
  assert.doesNotMatch(view, /id="addEntryButton"/);
  assert.match(timelineGrid, /onDoubleClick/);
  assert.match(timelineGrid, /shiftKey/);
  assert.match(
    timelineGrid,
    /handleDayDoubleClick[\s\S]*?const startMinute = startMinuteAtPointer\(e\.clientY, e\.currentTarget\);[\s\S]*?onCreate\(\{\s*scheduleDate: date,\s*startMinute,\s*endMinute: startMinute \+ 120,\s*roomName: activeRoom,\s*\}\);/
  );
  assert.match(timelineGrid, /createPreview/);
  assert.match(timelineGrid, /type: "create"/);
  assert.match(scheduleHelpDialog, /双击空白：以该时点打开 2 小时草稿/);
});

test("窄屏轻点空白以对齐时点打开待确认的两小时草稿", () => {
  assert.match(timelineGrid, /isSingleDay && e\.pointerType === "touch"/);
  assert.match(timelineGrid, /type: "tap-create"/);
  assert.match(timelineGrid, /interaction\.type === "tap-create"/);
  assert.match(timelineGrid, /endMinute: interaction\.startMinute \+ 120/);
  assert.match(scheduleHelpDialog, /窄屏轻点空白/);
});

test("排班时间轴首次进入范围定位到首条班次前，并可返回全天或当前时间", () => {
  assert.match(timelineGrid, /positionedScopesRef/);
  assert.match(timelineGrid, /displayStartMinute/);
  assert.match(timelineGrid, /- 60/);
  assert.match(timelineGrid, /8 \* 60/);
  assert.match(timelineGrid, /scrollToTimelineMinute/);
  assert.match(timelineGrid, /gridRef\.current\.scrollTo/);
  assert.match(timelineGrid, /全天/);
  assert.match(timelineGrid, /现在/);
});

test("操作说明迁移到右上角帮助弹窗，不占用时间轴高度", () => {
  assert.match(scheduleToolbar, /HelpCircle/);
  assert.match(scheduleToolbar, /onOpenHelp/);
  assert.match(view, /helpOpen/);
  assert.match(view, /ScheduleHelpDialog/);
  assert.match(scheduleHelpDialog, /role="dialog"/);
  assert.match(scheduleHelpDialog, /排班操作说明/);
  assert.match(scheduleHelpDialog, /双击空白/);
  assert.match(scheduleHelpDialog, /Shift/);
  assert.match(scheduleHelpDialog, /拖动班次/);
  assert.match(scheduleHelpDialog, /框选多选/);
  assert.match(scheduleHelpDialog, /鼠标位置/);
  assert.match(scheduleHelpDialog, /后续时间块自动顺延/);
  assert.doesNotMatch(view, /排班操作说明/);
  assert.doesNotMatch(view, /双击空白/);
  assert.doesNotMatch(view, /timeline-help/);
  assert.doesNotMatch(view, /timeline-interaction-hint/);
});

test("排班快捷键支持三十分钟移动、复制、粘贴、撤回和 Delete 删除", () => {
  assert.match(view, /useScheduleActions/);
  assert.doesNotMatch(view, /useScheduleKeyboardShortcuts/);
  assert.match(scheduleActionsHook, /useScheduleKeyboardShortcuts/);
  assert.match(keyboardShortcutsHook, /document\.addEventListener\("keydown"/);
  assert.match(keyboardShortcutsHook, /resolveScheduleKeyboardAction/);
  assert.match(keyboardShortcutsLib, /INPUT/);
  assert.match(keyboardShortcutsLib, /TEXTAREA/);
  assert.match(keyboardShortcutsLib, /SELECT/);
  assert.match(keyboardShortcutsLib, /ArrowUp/);
  assert.match(keyboardShortcutsLib, /ArrowDown/);
  assert.match(scheduleActionsHook, /SCHEDULE_TIME_STEP_MINUTES/);
  assert.match(keyboardShortcutsLib, /Delete/);
  assert.match(keyboardShortcutsLib, /Backspace/);
  assert.match(keyboardShortcutsLib, /Escape/);
  assert.match(scheduleActionsHook, /handleDeleteSelected/);
  assert.match(scheduleActionsHook, /handleCopy/);
  assert.match(scheduleActionsHook, /handlePaste/);
  assert.match(scheduleActionsHook, /handleUndo/);
  assert.match(keyboardShortcutsLib, /ctrlKey/);
  assert.match(keyboardShortcutsLib, /metaKey/);
  assert.match(keyboardShortcutsHook, /onMoveSelected/);
});

test("单击班次只选中，双击班次打开编辑", () => {
  assert.match(timelineGrid, /toggleSelection: e\.ctrlKey \|\| e\.metaKey/);
  assert.match(timelineGrid, /onSelect\(new Set\(\[interaction\.segment\.id\]\)\)/);
  assert.match(timelineGrid, /onDoubleClick=\{onEdit\}/);
  assert.doesNotMatch(timelineGrid, /onEdit\(interaction\.segment\)/);
  assert.match(scheduleHelpDialog, /单击班次：选中时间块/);
  assert.match(scheduleHelpDialog, /双击班次：打开编辑面板/);
  assert.match(
    scheduleActionsHook,
    /setClipboardTemplate\(template\);[\s\S]*setSelectedIds\(new Set\(\)\);/
  );
  assert.match(
    scheduleActionsHook,
    /setClipboardTemplate\(null\);[\s\S]*setPasteAnchor\(null\);[\s\S]*setSelectedIds\(new Set\(\)\);/
  );
});

test("排班复制粘贴以鼠标位置、时间块预览和自动顺延完成", () => {
  assert.match(timelineLib, /createClipboardTemplate/);
  assert.match(timelineLib, /reflowCopiedEntries/);
  assert.match(timelineLib, /anchorOverlapsEntry/);
  assert.match(timelineLib, /reflowResizedEntry/);
  assert.match(view, /clipboardTemplate/);
  assert.match(view, /pasteAnchor/);
  assert.match(scheduleHelpDialog, /鼠标位置/);
  assert.match(scheduleHelpDialog, /后续时间块自动顺延/);
  assert.match(scheduleActionsHook, /api\.post\("\/api\/schedules\/operations"/);
  assert.match(scheduleActionsHook, /deletes: \(last\.created \|\| \[\]\)\.map/);
  assert.match(scheduleActionsHook, /updates: last\.before/);
  assert.doesNotMatch(view, /lockedAnchor/);
  assert.doesNotMatch(view, /pastePreview/);
  assert.doesNotMatch(view, /确认粘贴/);
  assert.doesNotMatch(view, /粘贴起点/);
  assert.doesNotMatch(view, /Enter 确认/);
  assert.match(timelineGrid, /TimeGuideLine/);
  assert.match(timelineGrid, /PreviewCard/);
  assert.match(timelineGrid, /onPasteAnchorChange/);
  assert.match(timelineGrid, /onDayContextMenu/);
  assert.match(timelineGrid, /右键粘贴/);
  assert.match(scheduleActionsHook, /handleContextPaste/);
  assert.match(view, /ClipboardPaste/);
  assert.match(view, /handleContextPaste/);
  assert.match(timelineCards, /顺延/);
  assert.match(timelineGrid, /dragGuideLabel/);
  assert.match(timelineGrid, /resizeGuideLabel/);
  assert.match(timelineGrid, /不能粘贴/);
  assert.match(timelineGrid, /tone="now"/);
  assert.match(view, /operationFeedback/);
  assert.match(scheduleActionsHook, /已移动/);
  assert.match(scheduleActionsHook, /已粘贴/);
  assert.doesNotMatch(view, /reflowCopiedEntries/);
  assert.doesNotMatch(view, /createClipboardTemplate/);
  assert.doesNotMatch(timelineGrid, /pasteTargetRef/);
});

test("排班页以发送配置汇总 record-first 发送，确认版本后只在记录抽屉处理重试和撤回", () => {
  assert.match(scheduleToolbar, /发送排班/);
  assert.match(scheduleToolbar, /发送记录/);
  assert.match(view, /新增班次/);
  assert.match(scheduleToolbar, /onOpenShare/);
  assert.match(scheduleToolbar, /onOpenShareRecords/);
  assert.match(view, /useScheduleShare/);
  assert.match(view, /openShareConfirm/);
  assert.match(view, /shareConfirmOpen/);
  assert.match(view, /shareDate/);
  assert.match(view, /setShareDate/);
  assert.match(scheduleShareHook, /tomorrowShanghaiDate/);
  assert.match(scheduleShareHook, /resetShareDate/);
  assert.match(scheduleShareHook, /shareDateTouched/);
  assert.match(scheduleShareHook, /setInterval/);
  assert.doesNotMatch(scheduleShareHook, /addDays\(selectedDate, 1\)/);
  assert.match(scheduleShareHook, /\/api\/schedule-shares\/readiness/);
  assert.match(scheduleShareHook, /\/api\/schedule-shares/);
  assert.match(scheduleShareHook, /requestId/);
  assert.match(scheduleShareHook, /sendConfigId/);
  assert.match(scheduleShareHook, /expectedConfigRevision/);
  assert.match(scheduleShareHook, /expectedRooms/);
  assert.doesNotMatch(scheduleShareHook, /target: \{ chatId \}/);
  assert.doesNotMatch(scheduleShareHook, /\/api\/schedules\/share-day/);
  assert.doesNotMatch(scheduleShareHook, /lastShare/);
  assert.doesNotMatch(scheduleShareHook, /window\.confirm/);
  assert.match(view, /onOpenShare=\{openShareConfirm\}/);
  assert.match(view, /ScheduleShareDialog/);
  assert.match(view, /ScheduleShareRecordsDrawer/);
  assert.match(view, /ScheduleLarkSettingsDialog/);
  assert.match(scheduleShareDialog, /role="dialog"/);
  assert.match(scheduleShareDialog, /发送排班到飞书/);
  assert.match(scheduleShareDialog, /确认发送/);
  assert.match(scheduleShareDialog, /发送日期/);
  assert.match(scheduleShareDialog, /选择发送排班日期/);
  assert.match(scheduleShareDialog, /发送配置/);
  assert.match(scheduleShareDialog, /发送群/);
  assert.match(scheduleShareDialog, /汇总直播间/);
  assert.match(scheduleShareDialog, /已脱敏/);
  assert.match(scheduleShareDialog, /排班条目/);
  assert.match(scheduleShareDialog, /当前版本/);
  assert.match(scheduleShareDialog, /固化不可变排班快照/);
  assert.match(scheduleLarkSettingsDialog, /直播间设置/);
  assert.match(scheduleLarkSettingsDialog, /可用直播账号/);
  assert.match(scheduleLarkSettingsDialog, /直播间的品/);
  assert.match(scheduleLarkSettingsDialog, /发送群请在“发送配置”维护/);
  assert.match(scheduleLarkSettingsDialog, /保存设置/);
  assert.match(scheduleToolbar, /直播间设置/);
  assert.match(scheduleToolbar, /账号管理/);
  assert.match(scheduleToolbar, /发送配置/);
  assert.match(scheduleRoomSettingsHook, /accountIds/);
  assert.match(scheduleRoomSettingsHook, /api.*schedules.*rooms/);
  assert.match(view, /ScheduleSendConfigsDrawer/);
  assert.match(view, /handleShareDaySchedule/);
  assert.match(view, /sharingSchedule/);
  assert.match(view, /focusedShareRecord/);
  assert.match(scheduleShareRecordsDrawer, /近 30 天/);
  assert.match(scheduleShareRecordsDrawer, /\/api\/schedule-shares\?/);
  assert.match(scheduleShareRecordsDrawer, /\/retry/);
  assert.match(scheduleShareRecordsDrawer, /\/revoke/);
  assert.match(scheduleShareRecordsDrawer, /确认发起撤回/);
  assert.match(scheduleShareRecordsDrawer, /confirmedMessagePresent/);
  assert.match(scheduleShareRecordsDrawer, /发送群已脱敏/);
  assert.match(scheduleRoomSettingsHook, /baseline\.current\.roomId/);
  assert.match(scheduleRoomSettingsHook, /roomSettingsDraft\(activeRoomRecord\)/);
  assert.match(scheduleShareDialog, /创建发送记录…/);
  assert.doesNotMatch(view, /onClick=\{handleShareDaySchedule\}/);
  assert.doesNotMatch(view, /setShareDate\(selectedDate\)/);
  assert.doesNotMatch(view, /发送排班到飞书/);
  assert.doesNotMatch(view, /撤回本次发送/);
  assert.doesNotMatch(view, /\/api\/schedules\/share-day/);
  assert.doesNotMatch(view, /新建直播间/);
  assert.doesNotMatch(view, /飞书调试覆盖/);
  assert.doesNotMatch(view, /localStorage/);
});

test("排班页支持按月份或自定义范围导出专业 Excel", () => {
  const scheduleExportHook = fs.readFileSync(scheduleExportHookFile, "utf8");

  assert.match(scheduleToolbar, /导出 Excel/);
  assert.match(scheduleToolbar, /Download/);
  assert.match(scheduleToolbar, /onOpenExport/);
  assert.match(view, /useScheduleExport/);
  assert.match(view, /exportOpen/);
  assert.match(view, /exportMode/);
  assert.match(view, /exportMonth/);
  assert.match(view, /exportStartDate/);
  assert.match(view, /exportEndDate/);
  assert.match(view, /exportRoomScope/);
  assert.match(view, /openExportDialog/);
  assert.match(view, /handleExportSchedule/);
  assert.match(view, /ScheduleExportDialog/);
  assert.match(scheduleExportHook, /export function useScheduleExport/);
  assert.match(scheduleExportHook, /URLSearchParams/);
  assert.match(scheduleExportHook, /api\.download/);
  assert.match(scheduleExportHook, /\/api\/schedules\/export/);
  assert.match(scheduleExportDialog, /role="dialog"/);
  assert.match(scheduleExportDialog, /导出排班 Excel/);
  assert.match(scheduleExportDialog, /生成包含排班总览、实际总览和明细的企业排班表/);
  assert.match(scheduleExportDialog, /指定月份/);
  assert.match(scheduleExportDialog, /自定义范围/);
  assert.match(scheduleExportDialog, /type="month"/);
  assert.match(scheduleExportDialog, /开始日期/);
  assert.match(scheduleExportDialog, /结束日期/);
  assert.match(scheduleExportDialog, /当前直播间/);
  assert.match(scheduleExportDialog, /全部直播间/);
  assert.match(scheduleExportDialog, /下载 Excel/);
  assert.match(scheduleExportHook, /saveBlob/);
  assert.doesNotMatch(view, /api\.download/);
  assert.doesNotMatch(view, /\/api\/schedules\/export/);
  assert.doesNotMatch(view, /导出排班 Excel/);
  assert.doesNotMatch(view, /schedule-export-month/);
  assert.match(apiClient, /download/);
  assert.match(apiClient, /filenameFromDisposition/);
  assert.match(apiClient, /response\.blob/);
  assert.match(apiClient, /content-disposition/);
});

test("短按班次选中，移动后拖动", () => {
  assert.match(timelineGrid, /DRAG_THRESHOLD_PX/);
  assert.match(timelineGrid, /interactionRef/);
  assert.match(timelineGrid, /onDoubleClick=\{onEdit\}/);
});

test("排班时间轴提供右键菜单、空状态和自适应单日移动端，并在宽屏填满可用工作区", () => {
  assert.match(timelineGrid, /onContextMenu/);
  assert.match(timelineGrid, /onSegmentContextMenu/);
  assert.match(timelineGrid, /当前范围还没有班次/);
  assert.match(timelineGrid, /min-w-\[960px\]/);
  assert.match(timelineGrid, /isSingleDay/);
  assert.match(timelineGrid, /min-w-full/);
  assert.match(timelineGrid, /overflow-y-auto/);
  assert.match(view, /overflow-x-auto/);
  assert.match(view, /overflow-y-clip/);
  assert.match(timelineGrid, /min-h-\[1080px\]/);
  assert.match(view, /lg:h-\[calc\(100dvh-2\.5rem\)\]/);
  assert.match(view, /lg:flex-1/);
  assert.match(timelineGrid, /lg:h-full/);
  assert.match(timelineGrid, /lg:max-h-none/);
  assert.doesNotMatch(view, /lg:min-h-\[1080px\]/);
  assert.doesNotMatch(timelineGrid, /overflow-x-auto/);
  assert.doesNotMatch(timelineGrid, /overflow-y-visible/);
  assert.doesNotMatch(timelineGrid, /overflow-x-auto/);
  assert.match(timelineGrid, /\[touch-action:pan-x_pan-y\]/);
  assert.doesNotMatch(timelineGrid, /\[touch-action:none\]/);
  assert.match(timelineGrid, /日排班时间轴/);
  assert.match(timelineGrid, /周排班时间轴/);
  assert.match(view, /useNarrowTimeline/);
  assert.match(view, /isNarrowTimeline \? \[selectedDate\] : weekDays/);
  assert.match(view, /contextMenu/);
  assert.match(view, /handleContextEdit/);
  assert.match(view, /handleContextCopy/);
  assert.match(view, /handleContextDelete/);
  assert.match(view, /handleContextPaste/);
  assert.match(scheduleActionsHook, /handleSegmentContextMenu/);
  assert.match(scheduleActionsHook, /handleDayContextMenu/);
  assert.match(scheduleActionsHook, /type: "paste"/);
  assert.match(scheduleActionsHook, /window\.innerWidth/);
  assert.match(scheduleActionsHook, /window\.addEventListener\("click"/);
  assert.match(scheduleHelpDialog, /右键班次：编辑、复制或删除/);
  assert.match(scheduleHelpDialog, /右键空白：粘贴复制的时间块/);
});

test("班次卡片不再显示单场中控，周视图集中展示日级中控交接", () => {
  assert.match(timelineGrid, /ShiftCard/);
  assert.doesNotMatch(timelineGrid, /formatOperatorSummary/);
  assert.match(timelineCards, /formatDuration/);
  assert.match(timelineCards, /accountName/);
  assert.doesNotMatch(timelineCards, /formatOperatorSummary/);
  assert.doesNotMatch(timelineCards, /中控 \$\{operatorText\}/);
  assert.match(timelineCards, /isCompact \? compactTitle : hostText/);
  assert.match(timelineCards, /originalTimeText/);
  assert.match(timelineCards, /displayTimeText/);
  assert.match(timelineCards, /接上日 ·/);
  assert.match(timelineLib, /originalStartMinute/);
  assert.match(timelineLib, /originalEndMinute/);
  assert.match(timelineGrid, /controlShifts/);
  assert.match(timelineGrid, /中控交接/);
  assert.match(controlShifts, /indexControlShifts/);
  assert.match(controlShifts, /earlyOperator/);
  assert.match(controlShifts, /lateOperator/);
  assert.match(controlShifts, /handoffMinute/);
  assert.match(controlShifts, /controlShiftMinuteLabel/);
  assert.match(controlShifts, /import \{ minuteLabel \} from "@\/lib\/date"/);
  assert.match(controlShifts, /次日/);
  assert.match(timelineGrid, /controlShiftMinuteLabel/);
  assert.match(view, /controlShiftError/);
  assert.match(view, /中控排班读取失败/);
  assert.match(timelineGrid, /onControlShiftEdit/);
  assert.match(timelineGrid, /人工调整/);
  assert.match(view, /ControlShiftEditor/);
  assert.match(controlShiftEditor, /调整中控班次/);
  assert.match(controlShiftEditor, /同步最新排班/);
  assert.match(controlShiftEditor, /已按最新排班重算开始、交接和结束时间/);
  assert.match(controlShiftEditor, /恢复自动/);
  assert.match(controlShiftEditor, /不会修改主播排班或实际数据单/);
  assert.match(useSchedules, /control-shifts\/\$\{encodeURIComponent\(date\)\}\/latest/);
  assert.match(view, /previewLatestControlShift/);
  assert.doesNotMatch(timelineGrid, /\}\s*relative`/);
});

test("排班使用统一直播间和主播字典，并移除整周复制入口", () => {
  assert.doesNotMatch(view, /复制上周/);
  assert.doesNotMatch(view, /copy-week/);
  assert.match(shiftEditor, /hostNames/);
  assert.match(useSchedules, /\/api\/schedules\/streamers/);
  assert.match(useSchedules, /\/api\/schedules\/control-shifts/);
  assert.doesNotMatch(useSchedules, /\/api\/schedules\/operators/);
  assert.match(useSchedules, /\/api\/schedules\/week/);
  assert.match(shiftEditor, /roomName/);
  assert.match(shiftEditor, /streamers/);
  assert.match(shiftEditor, /ShiftDateRoomSection/);
  assert.match(shiftEditor, /ShiftStreamerSection/);
  assert.doesNotMatch(shiftEditor, /CONTROL_OPERATOR_OPTIONS/);
});

test("排班编辑器按单主播、账号选项和跨日结束归属约束输入", () => {
  assert.match(shiftEditor, /ShiftTimeSection/);
  assert.match(shiftEditor, /ShiftAccountSection/);
  assert.match(shiftEditorSections, /主播（与直播间同品）/);
  assert.match(shiftEditor, /selectHost/);
  assert.match(shiftEditor, /filterScheduleStreamers/);
  assert.match(shiftEditor, /handleRoomChange/);
  assert.doesNotMatch(shiftEditorSections, /isStreamerInRoom/);
  assert.doesNotMatch(shiftEditorSections, /streamer\.isActive\s*&&/);
  assert.doesNotMatch(shiftEditor, /DEFAULT_ACCOUNT_OPTIONS/);
  assert.match(shiftEditor, /activeRoomAccountOptions/);
  assert.match(shiftEditorSections, /accountOptions\.map/);
  assert.doesNotMatch(shiftEditorSections, /自定义/);
  assert.match(shiftEditorSections, /结束归属/);
  assert.match(shiftEditorSections, /跨日班次/);
  assert.match(scheduleActionsHook, /setEditingShift\(original\)/);
  assert.doesNotMatch(view, /segment\.isFirstSegment/);
  assert.doesNotMatch(view, /segment\.isLastSegment/);
});

test("编辑排班以稳定身份提交，历史名称快照交由服务端派生", () => {
  assert.match(
    shiftEditor,
    /const selectHost = \(streamer\) => \{[\s\S]*?hostNames: \[streamer\.name\],[\s\S]*?streamerId: streamer\.id,[\s\S]*?hostNameSnapshot: streamer\.name/
  );
  assert.match(
    shiftEditor,
    /function scheduleMutationPayload\(form\) \{[\s\S]*?const \{ hostNameSnapshot, \.\.\.payload \} = form;[\s\S]*?return payload;/
  );
  assert.match(shiftEditor, /api\.put\(`\/api\/schedules\/\$\{form\.id\}`, payload\)/);
  assert.match(shiftEditorSections, /onSelectHost\(streamer\)/);
  assert.doesNotMatch(shiftEditorSections, /onSelectHost\(streamer\.name\)/);
});
test("排班编辑器移除单场中控输入，保留常用时长模板", () => {
  assert.doesNotMatch(shiftEditor, /operatorHandoff/);
  assert.doesNotMatch(shiftEditor, /handoffOperatorName/);
  assert.doesNotMatch(shiftEditorSections, /选择中控/);
  assert.doesNotMatch(shiftEditorSections, /分段接班/);
  assert.doesNotMatch(shiftEditorSections, /接班时间/);
  assert.doesNotMatch(shiftEditorSections, /接班中控/);
  assert.match(shiftEditor, /DURATION_TEMPLATES/);
  assert.match(shiftEditor, /1小时/);
  assert.match(shiftEditor, /2小时/);
  assert.match(shiftEditor, /2\.5小时/);
  assert.match(shiftEditor, /3小时/);
  assert.match(shiftEditor, /4小时/);
  assert.match(shiftEditor, /applyDurationTemplate/);
  assert.match(shiftEditorSections, /快速时长/);
  assert.match(shiftEditor, /validateShiftForm/);
  assert.match(shiftEditor, /hasValidationError/);
  assert.match(shiftEditor, /TIME_INPUT_STEP_SECONDS = 60/);
  assert.match(shiftEditor, /readTimeInputMinute/);
  assert.doesNotMatch(shiftEditor, /handoffSegments/);
  assert.doesNotMatch(shiftEditor, /addHandoff/);
  assert.doesNotMatch(shiftEditor, /SCHEDULE_TIME_STEP_MINUTES/);
  assert.doesNotMatch(shiftEditor, /snapMinute/);
});

test("排班编辑在右侧固定检查器中完成，并固定保留操作区", () => {
  assert.doesNotMatch(shiftEditor, /DialogPanel/);
  assert.match(shiftEditor, /justify-end/);
  assert.match(shiftEditor, /role="dialog"/);
  assert.match(shiftEditor, /aria-modal="true"/);
  assert.match(shiftEditor, /h-\[100dvh\]/);
  assert.match(shiftEditor, /overflow-y-auto/);
  assert.match(shiftEditor, /Escape/);
  assert.match(shiftEditor, /关闭排班编辑器/);
  assert.match(shiftEditorSections, /flex-col-reverse/);
});

test("排班检查器关闭或 Esc 时显式保护未保存草稿", () => {
  assert.match(shiftEditor, /draftFingerprint/);
  assert.match(shiftEditor, /isDirty/);
  assert.match(shiftEditor, /requestClose/);
  assert.match(shiftEditor, /leavePromptOpen/);
  assert.match(shiftEditor, /保存并关闭/);
  assert.match(shiftEditor, /放弃修改/);
  assert.match(shiftEditor, /继续编辑/);
  assert.match(shiftEditor, /event\.key !== "Escape"/);
});

test("排班并发冲突刷新后逐字段核对再保存", () => {
  assert.match(shiftEditor, /REVISION_CONFLICT/);
  assert.match(shiftEditor, /shiftConflictFields/);
  assert.match(shiftEditor, /refreshConflictReview/);
  assert.match(shiftEditor, /保留我的修改/);
  assert.match(shiftEditor, /采用最新值/);
  assert.match(shiftEditor, /unresolvedConflictCount/);
  assert.match(view, /entries=\{entries\}/);
});

test("排班时段重叠在检查器中即时阻止保存并高亮时间线", () => {
  assert.match(shiftEditor, /overlappingEntries/);
  assert.match(shiftEditor, /SCHEDULE_OVERLAP/);
  assert.match(shiftEditor, /时段与当前直播间的已有排班重叠/);
  assert.match(shiftEditor, /onConflictEntryIdsChange/);
  assert.match(timelineGrid, /conflictEntryIds/);
  assert.match(timelineCards, /isTimeConflict/);
  assert.match(view, /setConflictEntryIds/);
});

test("直播间可用账号与发送配置使用独立入口", () => {
  assert.match(scheduleLarkSettingsDialog, /账号身份在账号管理中维护/);
  assert.match(scheduleLarkSettingsDialog, /发送群请在“发送配置”维护/);
  assert.match(view, /activeRoomHasAccounts/);
  assert.match(view, /待补齐（仍可编排）/);
  assert.match(view, /useScheduleConfiguration/);
  assert.match(view, /ScheduleAccountsDrawer/);
  assert.match(view, /ScheduleSendConfigsDrawer/);
  assert.match(scheduleAccountsDrawer, /改名只更新账号展示名称/);
  assert.match(scheduleAccountsDrawer, /修改 .*账号名称/);
  assert.match(scheduleAccountsDrawer, /onRename/);
  assert.match(scheduleConfigurationHook, /renameAccount/);
  assert.match(scheduleConfigurationHook, /api\.patch\(`\/api\/schedules\/accounts\/\$\{accountId\}`/);
  assert.match(view, /confirmAccount,\s*renameAccount,\s*mergeAccount/);
  assert.match(scheduleToolbar, /账号管理/);
  assert.match(scheduleToolbar, /发送配置/);
});

test("直播间只提交账号稳定标识，并保留后端引用保护错误", () => {
  assert.match(scheduleRoomSettingsHook, /accountIds: accountIdsDraft/);
  assert.match(scheduleRoomSettingsHook, /scheduleRecovery/);
  assert.match(scheduleLarkSettingsDialog, /onToggleAccount/);
  assert.match(scheduleLarkSettingsDialog, /账号管理/);
  assert.match(view, /accountReferenceFocus/);
  assert.match(view, /focusedAccountEntries/);
});

test("来自主播归属保护的排班定位参数只消费一次", () => {
  assert.match(view, /useLocation/);
  assert.match(view, /roomId = Number\(context\.get\("roomId"\)\)/);
  assert.match(view, /entryId = String\(context\.get\("entryId"\)/);
  assert.match(view, /setReadinessEntryFocus\(\{ roomName: targetRoom\.name, entryId \}\)/);
  assert.match(view, /navigate\(location\.pathname, \{ replace: true \}\)/);
});

test("待处理气泡与发送确认复用 readiness 事实并提供可定位回流", () => {
  assert.match(scheduleReadinessHook, /\/api\/schedules\/readiness\?/);
  assert.match(scheduleReadinessHook, /requestSequenceRef/);
  assert.match(view, /useScheduleReadiness/);
  assert.match(view, /ACCOUNT_MISSING/);
  assert.match(view, /STREAMER_ARCHIVED/);
  assert.match(view, /SHARE_VERSION_STALE/);
  assert.match(view, /账号待指定/);
  assert.match(view, /定位第一条/);
  assert.match(view, /focusReadinessEntry/);
  assert.match(view, /发送最新排班/);
  assert.match(view, /openLatestShare/);
  assert.match(view, /配置发送群/);
  assert.match(scheduleShareDialog, /needsSendConfig/);
  assert.match(scheduleShareDialog, /onConfigureSendConfig/);
});

test("待处理消息收起时使用紧凑气泡，不遮挡排班时间轴", () => {
  assert.match(pendingMessageBubble, /h-11 w-11/);
  assert.match(pendingMessageBubble, /absolute right-0 top-0/);
  assert.match(pendingMessageBubble, /aria-label=\{`\$\{title\}，\$\{visibleMessages\.length\} 条`\}/);
  assert.doesNotMatch(pendingMessageBubble, /ChevronDown/);
});

test("排班保存遇到稳定 API 错误时保留草稿并给出可行动提示", () => {
  assert.match(shiftEditor, /scheduleRecovery/);
  assert.match(shiftEditor, /刷新排班并保留草稿/);
  assert.match(scheduleActionsHook, /recoverScheduleOperation/);
  assert.doesNotMatch(scheduleActionsHook, /alert\(err\.message\)/);
});

test("直播工作台侧栏保留运营与数据中心直接入口，千川数据从数据单内切换", () => {
  const sidebarFile = path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "components",
    "Sidebar.jsx"
  );
  const sidebar = fs.readFileSync(sidebarFile, "utf8");
  assert.match(sidebar, /Sidebar/);
  assert.match(sidebar, /\/schedule/);
  assert.match(sidebar, /\/streamers/);
  assert.match(sidebar, /\/live-data/);
  assert.match(sidebar, /\/qianchuan-plans/);
  assert.match(sidebar, /数据中心/);
  assert.match(sidebar, /label: "数据中心"[\s\S]*\/live-data"[\s\S]*\/qianchuan-plans"/);
  assert.doesNotMatch(sidebar, /to: "\/qianchuan-data", label: "千川数据"/);
  assert.doesNotMatch(sidebar, /to: "\/data-center"/);
  assert.match(sidebar, /巨量数据/);
});

test("排班视觉统一保留时间轴、可操作空态和移动端一日浏览", () => {
  assert.match(view, /!hasLoadedCurrentScope && !error/);
  assert.match(view, /<Layout pendingMessages=\{pendingMessages\}>/);
  assert.doesNotMatch(view, /PendingMessageBubble/);
  assert.match(layout, /<PendingMessageBubble messages=\{allPendingMessages\}/);
  assert.match(timelineGrid, /当前范围还没有班次/);
  assert.match(timelineGrid, /创建班次/);
  assert.match(timelineGrid, /onCreate\(\{/);
  assert.match(timelineGrid, /min-w-\[960px\]/);
  assert.match(timelineGrid, /min-w-full/);
  assert.match(view, /timelineWeekDays/);
  assert.match(view, /overflow-x-auto/);
  assert.doesNotMatch(
    scheduleVisualUi,
    /tracking-|bg-white|text-white|(?:bg|text|border)-(?:red|emerald|green|amber)-\d+/
  );
  assert.match(useSchedules, /requestGuardRef/);
  assert.match(useSchedules, /hasLoadedCurrentScope/);
  assert.match(view, /error && !hasLoadedCurrentScope/);
  assert.match(useSchedules, /dictionaryLoading/);
  assert.match(useSchedules, /dictionaryError/);
  assert.match(useSchedules, /lastSuccessfulAt/);
  assert.match(useSchedules, /loadDictionaries\(\{ silent: true \}\)/);
  assert.match(view, /dictionaryInitialLoading/);
  assert.match(view, /dictionaryUnavailable/);
  assert.match(view, /dictionaryError && rooms\.length > 0/);
  assert.match(pointerSession, /pointercancel/);
  assert.match(view, /aria-busy=\{loading \|\| dictionaryLoading\}/);
  assert.match(view, /pending: refreshing/);
  assert.match(view, /aria-pressed=\{isActive\}/);
  assert.match(timelineCards, /tabIndex=\{0\}/);
  assert.match(timelineCards, /aria-pressed=\{isSelected\}/);
  assert.match(timelineCards, /onKeyDown/);
  assert.match(timelineCards, /onKeyboardSelect/);
  assert.match(timelineGrid, /onKeyboardSelect/);

  assert.match(timelineGrid, /if \(clipboardTemplate\) onPasteAnchorChange\?\.\(anchor\)/);
  assert.match(timelineGrid, /if \(clipboardTemplate\) onPasteAnchorChange\?\.\(null\)/);

});

test("排班提供月视图，并点击日期回到原有周时间轴继续编辑", () => {
  const monthGrid = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "frontend",
      "dashboard",
      "src",
      "schedule",
      "components",
      "ScheduleMonthGrid.jsx"
    ),
    "utf8"
  );
  const schedulesHook = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "frontend",
      "dashboard",
      "src",
      "schedule",
      "hooks",
      "useSchedules.js"
    ),
    "utf8"
  );

  assert.match(view, /viewMode/);
  assert.match(view, /ScheduleMonthGrid/);
  assert.match(view, /setViewMode\("week"\)/);
  assert.match(scheduleToolbar, /周视图/);
  assert.match(scheduleToolbar, /月视图/);
  assert.match(scheduleToolbar, /type=\{isMonthView \? "month" : "date"\}/);
  assert.match(schedulesHook, /\/api\/schedules\/range/);
  assert.match(schedulesHook, /viewMode === "month"/);
  assert.match(monthGrid, /buildMonthGridDays/);
  assert.match(monthGrid, /查看该周时间轴/);
  assert.match(monthGrid, /外发 · \{outboundLabel\}/);
  assert.match(monthGrid, /待处理 \{shareSummary\.pendingCount\}/);
  assert.match(view, /monthShareRecords/);
  assert.match(view, /\/api\/schedule-shares\?/);
  assert.match(view, /monthRangeStart/);
  assert.match(view, /monthRangeEnd/);
  assert.match(monthGrid, /排班密度/);
  assert.match(monthGrid, /点击进入时间线处理/);
  assert.doesNotMatch(monthGrid, /controlShifts/);
  assert.doesNotMatch(monthGrid, /hostNames\?\.\[0\]/);
});

test("排班请求序列只接受最新范围响应", async () => {
  const requestSequenceFile = path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "schedule",
    "lib",
    "requestSequence.js"
  );
  assert.ok(fs.existsSync(requestSequenceFile));
  const { createLatestRequestGuard } = await import(
    pathToFileURL(requestSequenceFile).href
  );
  const guard = createLatestRequestGuard();
  const first = guard.begin();
  const second = guard.begin();
  assert.equal(guard.isCurrent(first), false);
  assert.equal(guard.isCurrent(second), true);
  guard.invalidate();
  assert.equal(guard.isCurrent(second), false);
});
