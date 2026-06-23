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

test("多选班次整体移动时保留间距、时长并按天平移", () => {
  const { moveEntriesInWeek } = require(modulePath);
  const moved = moveEntriesInWeek(
    [
      {
        id: 1,
        scheduleDate: "2026-06-22",
        startMinute: 600,
        endMinute: 720,
      },
      {
        id: 2,
        scheduleDate: "2026-06-23",
        startMinute: 750,
        endMinute: 840,
      },
    ],
    5,
    1
  );

  assert.deepEqual(moved, [
    {
      id: 1,
      scheduleDate: "2026-06-23",
      startMinute: 605,
      endMinute: 725,
    },
    {
      id: 2,
      scheduleDate: "2026-06-24",
      startMinute: 755,
      endMinute: 845,
    },
  ]);
});

test("多选班次靠近零点时使用统一偏移，避免组内间距变形", () => {
  const { moveEntriesInWeek } = require(modulePath);
  const moved = moveEntriesInWeek(
    [
      { id: 1, scheduleDate: "2026-06-22", startMinute: 15, endMinute: 75 },
      { id: 2, scheduleDate: "2026-06-22", startMinute: 45, endMinute: 105 },
    ],
    -30,
    0
  );

  assert.deepEqual(
    moved.map(({ startMinute, endMinute }) => ({ startMinute, endMinute })),
    [
      { startMinute: 0, endMinute: 60 },
      { startMinute: 30, endMinute: 90 },
    ]
  );
});

test("粘贴班次按天偏移并移除原记录标识", () => {
  const { copyEntriesToDayOffset } = require(modulePath);
  const copies = copyEntriesToDayOffset(
    [
      {
        id: 12,
        scheduleDate: "2026-06-22",
        startMinute: 1320,
        endMinute: 1560,
        hostNames: ["曾广钰"],
      },
      {
        id: 13,
        scheduleDate: "2026-06-23",
        startMinute: 600,
        endMinute: 720,
        hostNames: ["卢家博"],
      },
    ],
    1
  );

  assert.deepEqual(copies, [
    {
      scheduleDate: "2026-06-23",
      startMinute: 1320,
      endMinute: 1560,
      hostNames: ["曾广钰"],
    },
    {
      scheduleDate: "2026-06-24",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["卢家博"],
    },
  ]);
});

test("鼠标框选只选中与框选区域相交的班次", () => {
  const { rectanglesIntersect } = require(modulePath);

  assert.equal(
    rectanglesIntersect(
      { left: 10, top: 10, right: 80, bottom: 80 },
      { left: 70, top: 70, right: 120, bottom: 120 }
    ),
    true
  );
  assert.equal(
    rectanglesIntersect(
      { left: 10, top: 10, right: 80, bottom: 80 },
      { left: 81, top: 10, right: 120, bottom: 80 }
    ),
    false
  );
});

test("跨日视觉分段保留首段和末段归属", () => {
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
