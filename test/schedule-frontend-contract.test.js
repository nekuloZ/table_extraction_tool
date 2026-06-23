const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(
  path.join(__dirname, "..", "schedule.html"),
  "utf8"
);
const app = fs.readFileSync(
  path.join(__dirname, "..", "public", "schedule.js"),
  "utf8"
);
const timelinePath = path.join(
  __dirname,
  "..",
  "public",
  "schedule-timeline.js"
);

test("排班页面展示直播间标签、周一至周日七列和轻量编辑面板", () => {
  assert.match(html, /id="importButton"/);
  assert.match(html, /id="scheduleTimeline"/);
  assert.match(html, /id="timeAxis"/);
  assert.match(html, /id="roomTabs"/);
  assert.match(html, /id="weekHeaders"/);
  assert.match(html, /id="dayColumns"/);
  assert.match(html, /id="quickEditor"/);
  assert.match(html, /id="previousWeekButton"/);
  assert.match(html, /id="nextWeekButton"/);
  assert.match(html, /id="schedulePaste"/);
  assert.match(html, /accept="\.xlsx,\.csv"/);
  assert.match(html, /id="confirmImportButton"/);
  assert.doesNotMatch(html, /id="roomFilter"/);
  assert.doesNotMatch(html, /class="schedule-table"/);
  assert.match(app, /splitEntryForWeek/);
  assert.match(app, /data-room-name/);
});

test("排班时间轴统一为长按拖动、框选多选和选中工具条", () => {
  assert.equal(fs.existsSync(timelinePath), true);
  assert.match(app, /pointerdown/);
  assert.match(app, /pointermove/);
  assert.match(app, /pointerup/);
  assert.match(app, /LONG_PRESS_MS/);
  assert.match(app, /selection-marquee/);
  assert.match(app, /moveEntriesInWeek/);
  assert.match(html, /id="selectionToolbar"/);
  assert.match(html, /id="selectionCount"/);
  assert.match(html, /id="editSelectedButton"/);
  assert.match(html, /id="deleteSelectedButton"/);
  assert.doesNotMatch(app, /data-resize="start"/);
  assert.doesNotMatch(app, /data-resize="end"/);
  assert.doesNotMatch(app, /timeline-selection-vertical/);
  assert.doesNotMatch(app, /data-action="delete"/);
});

test("排班支持双击空白新增两小时草稿和 Shift 拖动新增自定义时长", () => {
  assert.doesNotMatch(html, /id="addEntryButton"/);
  assert.match(app, /dblclick/);
  assert.match(app, /event\.shiftKey/);
  assert.match(app, /DEFAULT_DRAFT_DURATION = 120/);
  assert.match(app, /draftPreview/);
  assert.match(app, /schedule-draft-preview/);
  assert.match(app, /startCreateSelection/);
  assert.match(app, /schedule-create-selection/);
  assert.match(app, /createDraftAt/);
  assert.match(html, /新增默认 2 小时班次/);
});

test("快捷操作提示迁移到右上角帮助弹窗，不占用时间轴高度", () => {
  assert.match(html, /id="shortcutHelpButton"/);
  assert.match(html, /id="shortcutHelpDialog"/);
  assert.match(html, /双击空白/);
  assert.match(html, /Shift/);
  assert.doesNotMatch(html, /class="timeline-help"/);
  assert.doesNotMatch(html, /timeline-interaction-hint/);
});

test("排班快捷键支持五分钟微调、复制、粘贴、撤回和 Delete 删除", () => {
  assert.match(app, /ArrowUp/);
  assert.match(app, /ArrowDown/);
  assert.match(app, /event\.key === "Delete"/);
  assert.match(app, /deleteSelectedEntries/);
  assert.match(app, /isTextEditingTarget/);
  assert.match(app, /copySelectedEntries/);
  assert.match(app, /pasteCopiedEntries/);
  assert.match(app, /undoLastAction/);
  assert.match(app, /event\.(ctrlKey|metaKey)/);
});

test("短按班次打开编辑面板，长按仍用于拖动", () => {
  assert.match(app, /LONG_PRESS_MS/);
  assert.match(app, /interaction\.entryId/);
  assert.match(app, /if \(!interaction\.active\)/);
  assert.match(app, /openEntryEditor\(entry\)/);
});

test("班次卡片显示直播时长、账号和运营", () => {
  assert.match(app, /formatDuration/);
  assert.match(app, /schedule-card-duration/);
  assert.match(app, /schedule-card-meta/);
  assert.match(app, /账号/);
  assert.match(app, /运营/);
});

test("排班使用统一直播间和主播字典，并可复制上一周", () => {
  assert.match(html, /id="copyPreviousWeekButton"/);
  assert.match(html, /id="entryHosts"/);
  assert.match(app, /\/api\/schedules\/streamers/);
  assert.match(app, /\/api\/schedules\/week/);
  assert.match(app, /<select[^>]+data-field="roomName"/);
  assert.match(app, /class="preview-host-picker" data-field="hosts"/);
  assert.doesNotMatch(html, /id="streamerDialog"/);
});

test("直播工作台使用左侧导航并提供三个子路由", () => {
  assert.match(html, /class="app-sidebar"/);
  assert.match(html, /href="\/schedule"/);
  assert.match(html, /href="\/streamers"/);
  assert.match(html, /href="\/live-data"/);
});
