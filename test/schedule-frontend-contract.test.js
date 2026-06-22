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

test("排班页面展示竖向时间轴、五个直播间列和轻量编辑面板", () => {
  assert.match(html, /id="importButton"/);
  assert.match(html, /id="scheduleTimeline"/);
  assert.match(html, /id="timeAxis"/);
  assert.match(html, /id="roomHeaders"/);
  assert.match(html, /id="roomColumns"/);
  assert.match(html, /id="quickEditor"/);
  assert.match(html, /id="previousDayButton"/);
  assert.match(html, /id="nextDayButton"/);
  assert.match(html, /id="schedulePaste"/);
  assert.match(html, /accept="\.xlsx,\.csv"/);
  assert.match(html, /id="confirmImportButton"/);
  assert.doesNotMatch(html, /id="roomFilter"/);
  assert.doesNotMatch(html, /class="schedule-table"/);
  assert.match(app, /data-room-slot/);
  assert.match(app, /data-action="rename-room"/);
});

test("排班时间轴支持拖动调整和空白处新增", () => {
  assert.equal(fs.existsSync(timelinePath), true);
  assert.match(app, /pointerdown/);
  assert.match(app, /createDraftAt/);
  assert.match(app, /data-action="delete"/);
});

test("排班使用统一直播间和主播字典，并按整天复制前一天", () => {
  assert.match(html, /id="copyPreviousDayButton"/);
  assert.match(html, /id="streamerManagerButton"/);
  assert.match(html, /id="streamerDialog"/);
  assert.match(html, /id="entryHosts"/);
  assert.match(app, /\/api\/schedules\/streamers/);
  assert.match(app, /\/api\/schedules\/copy-day/);
  assert.match(app, /<select[^>]+data-field="roomName"/);
  assert.match(app, /class="preview-host-picker" data-field="hosts"/);
  assert.doesNotMatch(html, /id="copyBanner"/);
  assert.doesNotMatch(html, /id="copyEntryButton"/);
  assert.doesNotMatch(app, /data-action="copy"/);
});
