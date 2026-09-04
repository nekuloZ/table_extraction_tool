const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const timelineUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "sheets",
    "accountTimeline.js"
  )
).href;

test("账号时间轴仅展示 06:00 到次日 02:00，以 15 分钟划分并按实际时段定位", async () => {
  const {
    buildSheetTimelinePlacement,
    DATA_SHEET_TIMELINE_LABEL_TICKS,
    DATA_SHEET_TIMELINE_TICKS,
    timelinePosition,
  } = await import(timelineUrl);

  assert.equal(timelinePosition(360), 0);
  assert.equal(timelinePosition(1560), 100);
  assert.equal(timelinePosition(359), null);
  assert.equal(DATA_SHEET_TIMELINE_TICKS[0], 360);
  assert.equal(DATA_SHEET_TIMELINE_TICKS.at(-1), 1560);
  assert.equal(DATA_SHEET_TIMELINE_TICKS.length, 81);
  assert.ok(DATA_SHEET_TIMELINE_TICKS.every((minute, index, ticks) => (
    index === 0 || minute - ticks[index - 1] === 15
  )));
  assert.deepEqual(DATA_SHEET_TIMELINE_LABEL_TICKS, [
    360, 480, 600, 720, 840, 960, 1080, 1200, 1320, 1440, 1560,
  ]);
  assert.deepEqual(
    buildSheetTimelinePlacement({ startMinute: 600, endMinute: 720 }),
    { kind: "proportional", left: 20, width: 10 }
  );
  assert.deepEqual(
    buildSheetTimelinePlacement({ startMinute: 600, endMinute: 600 }),
    { kind: "status", label: "时段无效" }
  );
  assert.deepEqual(
    buildSheetTimelinePlacement({ startMinute: 300, endMinute: 360 }),
    { kind: "status", label: "超出展示范围" }
  );
});

test("当前时间红线按上海时间判断当天或次日凌晨", async () => {
  const { currentTimelineMinute } = await import(timelineUrl);

  assert.equal(
    currentTimelineMinute("2026-09-04", new Date("2026-09-04T02:30:00Z")),
    630
  );
  assert.equal(
    currentTimelineMinute("2026-09-04", new Date("2026-09-04T16:30:00Z")),
    1470
  );
  assert.equal(
    currentTimelineMinute("2026-09-04", new Date("2026-09-05T03:00:00Z")),
    null
  );
});
