const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const modulePath = path.join(
  __dirname,
  "..",
  "public",
  "schedule-timeline.js"
);

test("时间轴工具以 5 分钟吸附并限制在一天内", () => {
  assert.equal(fs.existsSync(modulePath), true);
  if (!fs.existsSync(modulePath)) return;

  const { snapMinute } = require(modulePath);
  assert.equal(snapMinute(62), 60);
  assert.equal(snapMinute(63), 65);
  assert.equal(snapMinute(-10), 0);
  assert.equal(snapMinute(1500), 1440);
});

test("时间轴布局按一天 1440 分钟计算位置", () => {
  assert.equal(fs.existsSync(modulePath), true);
  if (!fs.existsSync(modulePath)) return;

  const { entryLayout } = require(modulePath);
  assert.deepEqual(entryLayout({ startMinute: 360, endMinute: 720 }), {
    topPercent: 25,
    heightPercent: 25,
  });
});

test("竖向时间轴根据指针纵坐标换算分钟", () => {
  const { pointerMinute } = require(modulePath);

  assert.equal(
    pointerMinute(460, { top: 100, height: 1440 }),
    360
  );
});

test("跨日班次在周视图拆成开始日与次日两个视觉分段", () => {
  const { splitEntryForWeek } = require(modulePath);
  const segments = splitEntryForWeek(
    {
      id: 7,
      scheduleDate: "2026-06-22",
      startMinute: 1320,
      endMinute: 1560,
    },
    "2026-06-22"
  );

  assert.deepEqual(
    segments.map(({ dayIndex, startMinute, endMinute, continuation }) => ({
      dayIndex,
      startMinute,
      endMinute,
      continuation,
    })),
    [
      {
        dayIndex: 0,
        startMinute: 1320,
        endMinute: 1440,
        continuation: false,
      },
      {
        dayIndex: 1,
        startMinute: 0,
        endMinute: 120,
        continuation: true,
      },
    ]
  );
});

test("从上周日跨入本周一的班次只展示本周延续段", () => {
  const { splitEntryForWeek } = require(modulePath);
  const segments = splitEntryForWeek(
    {
      id: 8,
      scheduleDate: "2026-06-21",
      startMinute: 1380,
      endMinute: 1560,
    },
    "2026-06-22"
  );

  assert.equal(segments.length, 1);
  assert.deepEqual(
    {
      dayIndex: segments[0].dayIndex,
      startMinute: segments[0].startMinute,
      endMinute: segments[0].endMinute,
      continuation: segments[0].continuation,
    },
    {
      dayIndex: 0,
      startMinute: 0,
      endMinute: 120,
      continuation: true,
    }
  );
});

test("周视图移动班次时保留时长并允许跨到次日", () => {
  const { moveEntryInWeek } = require(modulePath);
  const moved = moveEntryInWeek(
    {
      startMinute: 1320,
      endMinute: 1560,
    },
    90
  );

  assert.deepEqual(moved, {
    startMinute: 1410,
    endMinute: 1650,
  });
});

test("周视图拉伸结束时间时允许延伸到次日", () => {
  const { resizeEntryInWeek } = require(modulePath);
  const resized = resizeEntryInWeek(
    {
      startMinute: 1320,
      endMinute: 1440,
    },
    "end",
    1560
  );

  assert.deepEqual(resized, {
    startMinute: 1320,
    endMinute: 1560,
  });
});

test("跨日视觉分段标记首段和末段手柄归属", () => {
  const { splitEntryForWeek } = require(modulePath);
  const segments = splitEntryForWeek(
    {
      id: 7,
      scheduleDate: "2026-06-22",
      startMinute: 1320,
      endMinute: 1560,
    },
    "2026-06-22"
  );

  assert.equal(segments[0].isFirstSegment, true);
  assert.equal(segments[0].isLastSegment, false);
  assert.equal(segments[1].isFirstSegment, false);
  assert.equal(segments[1].isLastSegment, true);
  assert.equal(segments[1].segmentOffset, 1);
});
