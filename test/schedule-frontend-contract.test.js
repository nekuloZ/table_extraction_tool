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

test("排班时间轴支持拖动、拉伸、框选新增和班次删除", () => {
  assert.equal(fs.existsSync(timelinePath), true);
  assert.match(app, /pointerdown/);
  assert.match(app, /pointermove/);
  assert.match(app, /pointerup/);
  assert.match(app, /data-resize="start"/);
  assert.match(app, /data-resize="end"/);
  assert.match(app, /timeline-selection-vertical/);
  assert.match(app, /moveEntryInWeek/);
  assert.match(app, /resizeEntryInWeek/);
  assert.match(app, /createDraftAt/);
  assert.match(app, /data-action="delete"/);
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
