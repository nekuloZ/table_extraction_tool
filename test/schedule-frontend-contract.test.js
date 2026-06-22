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

test("排班时间轴支持拖动调整、复制和空白处新增", () => {
  assert.equal(fs.existsSync(timelinePath), true);
  assert.match(app, /pointerdown/);
  assert.match(app, /data-action="copy"/);
  assert.match(app, /createDraftAt/);
  assert.match(app, /data-action="delete"/);
});
