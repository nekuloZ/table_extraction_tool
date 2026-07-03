const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modulePath = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "lib",
  "timeline.js"
);

async function loadTimeline() {
  return import(pathToFileURL(modulePath).href);
}

test("时间轴工具以 30 分钟吸附并限制在一天内", async () => {
  const { snapMinute } = await loadTimeline();
  assert.equal(snapMinute(62), 60);
  assert.equal(snapMinute(76), 90);
  assert.equal(snapMinute(-10), 0);
  assert.equal(snapMinute(1500), 1440);
});

test("时间轴磁吸优先贴近整点，其他位置仍按 30 分钟对齐", async () => {
  const { magnetMinute } = await loadTimeline();
  assert.equal(magnetMinute(616), 600);
  assert.equal(magnetMinute(617), 630);
  assert.equal(magnetMinute(-10), 0);
});

test("时间轴布局按一天 1440 分钟计算位置", async () => {
  const { entryLayout } = await loadTimeline();
  assert.deepEqual(entryLayout({ startMinute: 360, endMinute: 720 }), {
    topPercent: 25,
    heightPercent: 25,
  });
});

test("竖向时间轴根据指针纵坐标换算分钟", async () => {
  const { pointerMinute } = await loadTimeline();

  assert.equal(pointerMinute(460, { top: 100, height: 1440 }), 360);
});

test("跨日班次在周视图拆成开始日与次日两个视觉分段", async () => {
  const { splitEntryForWeek } = await loadTimeline();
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
    segments.map(({
      dayIndex,
      startMinute,
      endMinute,
      originalStartMinute,
      originalEndMinute,
      continuation,
    }) => ({
      dayIndex,
      startMinute,
      endMinute,
      originalStartMinute,
      originalEndMinute,
      continuation,
    })),
    [
      {
        dayIndex: 0,
        startMinute: 1320,
        endMinute: 1440,
        originalStartMinute: 1320,
        originalEndMinute: 1560,
        continuation: false,
      },
      {
        dayIndex: 1,
        startMinute: 0,
        endMinute: 120,
        originalStartMinute: 1320,
        originalEndMinute: 1560,
        continuation: true,
      },
    ]
  );
});

test("从上周日跨入本周一的班次只展示本周延续段", async () => {
  const { splitEntryForWeek } = await loadTimeline();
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

test("多选班次整体移动时保留间距、时长并按天平移", async () => {
  const { moveEntriesInWeek } = await loadTimeline();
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
    30,
    1
  );

  assert.deepEqual(moved, [
    {
      id: 1,
      scheduleDate: "2026-06-23",
      startMinute: 630,
      endMinute: 750,
    },
    {
      id: 2,
      scheduleDate: "2026-06-24",
      startMinute: 780,
      endMinute: 870,
    },
  ]);
});

test("多选班次靠近零点时使用统一偏移，避免组内间距变形", async () => {
  const { moveEntriesInWeek } = await loadTimeline();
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

test("历史非 30 分钟起点在零偏移时不会被强制回弹", async () => {
  const { moveEntriesInWeek } = await loadTimeline();
  const moved = moveEntriesInWeek(
    [
      {
        id: 1,
        scheduleDate: "2026-06-22",
        startMinute: 1430,
        endMinute: 1490,
      },
    ],
    0,
    0
  );

  assert.deepEqual(moved, [
    {
      id: 1,
      scheduleDate: "2026-06-22",
      startMinute: 1430,
      endMinute: 1490,
    },
  ]);
});

test("拖动班次压到后续班次时自动顺延同直播间冲突链", async () => {
  const { reflowMovedEntries } = await loadTimeline();
  const plan = reflowMovedEntries(
    [
      {
        id: 1,
        scheduleDate: "2026-06-22",
        roomName: "吹风机直播间",
        startMinute: 600,
        endMinute: 720,
      },
      {
        id: 2,
        scheduleDate: "2026-06-22",
        roomName: "吹风机直播间",
        startMinute: 720,
        endMinute: 840,
      },
      {
        id: 3,
        scheduleDate: "2026-06-22",
        roomName: "吹风机直播间",
        startMinute: 840,
        endMinute: 900,
      },
    ],
    [1],
    60,
    0
  );

  assert.deepEqual(
    plan.changedEntries.map(({ id, startMinute, endMinute }) => ({
      id,
      startMinute,
      endMinute,
    })),
    [
      { id: 1, startMinute: 660, endMinute: 780 },
      { id: 2, startMinute: 780, endMinute: 900 },
      { id: 3, startMinute: 900, endMinute: 960 },
    ]
  );
  assert.deepEqual(
    plan.shiftedEntries.map((entry) => entry.id),
    [2, 3]
  );
  assert.deepEqual(
    plan.entries.map((entry) => entry.id),
    [3, 2, 1]
  );
});

test("粘贴班次按天偏移并移除原记录标识", async () => {
  const { copyEntriesToDayOffset } = await loadTimeline();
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

test("粘贴跨天多选班次时保留相对日期并切换到当前直播间", async () => {
  const { copyEntriesToDate } = await loadTimeline();
  const copies = copyEntriesToDate(
    [
      {
        id: 12,
        scheduleDate: "2026-06-22",
        roomName: "吹风机直播间",
        startMinute: 1320,
        endMinute: 1560,
        hostNames: ["曾广钰"],
      },
      {
        id: 13,
        scheduleDate: "2026-06-23",
        roomName: "吹风机直播间",
        startMinute: 600,
        endMinute: 720,
        hostNames: ["卢家博"],
      },
    ],
    "2026-06-29",
    { roomName: "水泵直播间" }
  );

  assert.deepEqual(copies, [
    {
      scheduleDate: "2026-06-29",
      roomName: "水泵直播间",
      startMinute: 1320,
      endMinute: 1560,
      hostNames: ["曾广钰"],
    },
    {
      scheduleDate: "2026-06-30",
      roomName: "水泵直播间",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["卢家博"],
    },
  ]);
});

test("时间块复制模板保留组内相对时间并按鼠标位置落位", async () => {
  const { createClipboardTemplate, placeTemplateAtAnchor } =
    await loadTimeline();
  const template = createClipboardTemplate([
    {
      id: 12,
      scheduleDate: "2026-06-22",
      roomName: "吹风机直播间",
      startMinute: 1320,
      endMinute: 1560,
      hostNames: ["曾广钰"],
      accountName: "大号",
      operatorName: "陈豪",
    },
    {
      id: 13,
      scheduleDate: "2026-06-23",
      roomName: "吹风机直播间",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["卢家博"],
      accountName: "小号",
      operatorName: "陈欣怡",
    },
  ]);

  assert.equal(template.count, 2);

  const entries = placeTemplateAtAnchor(template, {
    date: "2026-06-29",
    minute: 480,
    roomName: "水泵直播间",
  });

  assert.deepEqual(
    entries.map(
      ({
        scheduleDate,
        roomName,
        startMinute,
        endMinute,
        hostNames,
        accountName,
        operatorName,
      }) => ({
        scheduleDate,
        roomName,
        startMinute,
        endMinute,
        hostNames,
        accountName,
        operatorName,
      })
    ),
    [
      {
        scheduleDate: "2026-06-29",
        roomName: "水泵直播间",
        startMinute: 480,
        endMinute: 720,
        hostNames: ["曾广钰"],
        accountName: "大号",
        operatorName: "陈豪",
      },
      {
        scheduleDate: "2026-06-29",
        roomName: "水泵直播间",
        startMinute: 1200,
        endMinute: 1320,
        hostNames: ["卢家博"],
        accountName: "小号",
        operatorName: "陈欣怡",
      },
    ]
  );
});

test("鼠标粘贴落点在已有同直播间时间块内部时禁止复制", async () => {
  const { createClipboardTemplate, reflowCopiedEntries } = await loadTimeline();
  const template = createClipboardTemplate([
    {
      id: 21,
      scheduleDate: "2026-06-22",
      roomName: "吹风机直播间",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["曾广钰"],
    },
  ]);

  const plan = reflowCopiedEntries(
    template,
    {
      date: "2026-06-29",
      minute: 660,
      roomName: "吹风机直播间",
    },
    [
      {
        id: 31,
        scheduleDate: "2026-06-29",
        roomName: "吹风机直播间",
        startMinute: 600,
        endMinute: 720,
      },
      {
        id: 32,
        scheduleDate: "2026-06-29",
        roomName: "水泵直播间",
        startMinute: 600,
        endMinute: 720,
      },
    ],
    {
      roomName: "吹风机直播间",
    }
  );

  assert.equal(plan.blockedReason, "target_occupied");
  assert.deepEqual(plan.createdEntries, []);
  assert.deepEqual(plan.updateEntries, []);
});

test("鼠标粘贴到空白位置时创建时间块并顺延后续时间块", async () => {
  const { createClipboardTemplate, reflowCopiedEntries } = await loadTimeline();
  const template = createClipboardTemplate([
    {
      id: 21,
      scheduleDate: "2026-06-22",
      roomName: "吹风机直播间",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["曾广钰"],
    },
  ]);

  const plan = reflowCopiedEntries(
    template,
    {
      date: "2026-06-29",
      minute: 660,
      roomName: "吹风机直播间",
    },
    [
      {
        id: 31,
        scheduleDate: "2026-06-29",
        roomName: "吹风机直播间",
        startMinute: 720,
        endMinute: 840,
      },
      {
        id: 32,
        scheduleDate: "2026-06-29",
        roomName: "吹风机直播间",
        startMinute: 840,
        endMinute: 900,
      },
      {
        id: 33,
        scheduleDate: "2026-06-29",
        roomName: "水泵直播间",
        startMinute: 720,
        endMinute: 840,
      },
    ],
    { roomName: "吹风机直播间" }
  );

  assert.equal(plan.blockedReason, null);
  assert.deepEqual(
    plan.createdEntries.map(({ scheduleDate, roomName, startMinute, endMinute }) => ({
      scheduleDate,
      roomName,
      startMinute,
      endMinute,
    })),
    [
      {
        scheduleDate: "2026-06-29",
        roomName: "吹风机直播间",
        startMinute: 660,
        endMinute: 780,
      },
    ]
  );
  assert.deepEqual(
    plan.shiftedEntries.map(({ id, startMinute, endMinute }) => ({
      id,
      startMinute,
      endMinute,
    })),
    [
      { id: 31, startMinute: 780, endMinute: 900 },
      { id: 32, startMinute: 900, endMinute: 960 },
    ]
  );
  assert.deepEqual(
    plan.updateEntries.map((entry) => entry.id),
    [32, 31]
  );
  assert.deepEqual(
    plan.previewEntries.map((entry) => entry.previewKind),
    ["copy", "shifted", "shifted"]
  );
});

test("拉长时间块撞到后续时间块时后续块保持时长顺延", async () => {
  const { reflowResizedEntry } = await loadTimeline();
  const plan = reflowResizedEntry(
    [
      {
        id: 1,
        scheduleDate: "2026-06-22",
        roomName: "吹风机直播间",
        startMinute: 600,
        endMinute: 720,
      },
      {
        id: 2,
        scheduleDate: "2026-06-22",
        roomName: "吹风机直播间",
        startMinute: 720,
        endMinute: 840,
      },
    ],
    1,
    {
      scheduleDate: "2026-06-22",
      roomName: "吹风机直播间",
      startMinute: 600,
      endMinute: 780,
    }
  );

  assert.deepEqual(
    plan.changedEntries.map(({ id, startMinute, endMinute }) => ({
      id,
      startMinute,
      endMinute,
    })),
    [
      { id: 1, startMinute: 600, endMinute: 780 },
      { id: 2, startMinute: 780, endMinute: 900 },
    ]
  );
  assert.deepEqual(
    plan.entries.map((entry) => entry.id),
    [2, 1]
  );
});

test("鼠标框选只选中与框选区域相交的班次", async () => {
  const { rectanglesIntersect } = await loadTimeline();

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

test("跨日视觉分段保留首段和末段归属", async () => {
  const { splitEntryForWeek } = await loadTimeline();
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
  assert.equal(segments[1].originalStartMinute, 1320);
  assert.equal(segments[1].originalEndMinute, 1560);
});
