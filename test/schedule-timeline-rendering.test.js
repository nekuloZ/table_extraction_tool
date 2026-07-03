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
  "schedule",
  "lib",
  "timeline-rendering.js"
);

async function loadRendering() {
  return import(pathToFileURL(modulePath).href);
}

test("时间轴渲染段优先展示 resize 预览，其次展示拖拽预览", async () => {
  const { buildDisplayedSegments } = await loadRendering();
  const segments = [
    {
      id: 1,
      scheduleDate: "2026-06-22",
      dayIndex: 0,
      startMinute: 600,
      endMinute: 720,
    },
    {
      id: 2,
      scheduleDate: "2026-06-22",
      dayIndex: 0,
      startMinute: 720,
      endMinute: 840,
    },
  ];

  const displayed = buildDisplayedSegments({
    segments,
    weekStart: "2026-06-22",
    dragPlan: {
      changedEntries: [
        {
          id: 1,
          scheduleDate: "2026-06-23",
          startMinute: 660,
          endMinute: 780,
        },
        {
          id: 2,
          scheduleDate: "2026-06-23",
          startMinute: 780,
          endMinute: 900,
        },
      ],
    },
    resizePlan: {
      changedEntries: [
        {
          id: 2,
          scheduleDate: "2026-06-22",
          startMinute: 720,
          endMinute: 900,
        },
      ],
    },
  });

  assert.deepEqual(
    displayed.map(
      ({
        id,
        displayDate,
        displayDayIndex,
        displayStartMinute,
        displayEndMinute,
      }) => ({
        id,
        displayDate,
        displayDayIndex,
        displayStartMinute,
        displayEndMinute,
      })
    ),
    [
      {
        id: 1,
        displayDate: "2026-06-23",
        displayDayIndex: 1,
        displayStartMinute: 660,
        displayEndMinute: 780,
      },
      {
        id: 2,
        displayDate: "2026-06-22",
        displayDayIndex: 0,
        displayStartMinute: 720,
        displayEndMinute: 900,
      },
    ]
  );
});

test("时间轴粘贴预览包含复制段和阻塞提示段", async () => {
  const { buildPastePreviewSegments } = await loadRendering();

  const { allPreviewSegments } = buildPastePreviewSegments({
    weekStart: "2026-06-22",
    activeRoom: "吹风机直播间",
    hoverAnchor: {
      date: "2026-06-23",
      minute: 660,
    },
    pastePlan: {
      blockedReason: "target_occupied",
      previewEntries: [
        {
          previewKey: "copy-1",
          scheduleDate: "2026-06-22",
          roomName: "吹风机直播间",
          startMinute: 600,
          endMinute: 720,
          hostNames: ["曾广钰"],
          hasConflict: false,
          previewKind: "copy",
        },
      ],
    },
  });

  assert.deepEqual(
    allPreviewSegments.map(
      ({ id, dayIndex, startMinute, endMinute, previewKind, hostNames }) => ({
        id,
        dayIndex,
        startMinute,
        endMinute,
        previewKind,
        hostNames,
      })
    ),
    [
      {
        id: "copy-1",
        dayIndex: 0,
        startMinute: 600,
        endMinute: 720,
        previewKind: "copy",
        hostNames: ["曾广钰"],
      },
      {
        id: "blocked-paste-target",
        dayIndex: 1,
        startMinute: 660,
        endMinute: 690,
        previewKind: "blocked",
        hostNames: ["不能粘贴"],
      },
    ]
  );
});

test("时间轴 guide 选择和文案格式稳定", async () => {
  const {
    findDragGuideSegment,
    findResizeGuideSegment,
    formatDuration,
    formatTimelineGuideLabel,
  } = await loadRendering();
  const displayedSegments = [
    {
      id: 2,
      displayDayIndex: 2,
      displayStartMinute: 720,
      displayEndMinute: 840,
    },
    {
      id: 1,
      displayDayIndex: 1,
      displayStartMinute: 480,
      displayEndMinute: 600,
    },
  ];

  const dragSegment = findDragGuideSegment(displayedSegments, {
    ids: [1, 2],
  });
  const resizeSegment = findResizeGuideSegment(displayedSegments, {
    id: 2,
  });

  assert.equal(formatDuration(90), "1 小时 30 分钟");
  assert.equal(
    formatTimelineGuideLabel({
      action: "move",
      segment: dragSegment,
      shiftedCount: 2,
    }),
    "移动到 08:00-10:00 · 2 小时 · 顺延 2 条"
  );
  assert.equal(
    formatTimelineGuideLabel({
      action: "resize",
      segment: resizeSegment,
    }),
    "调整到 12:00-14:00 · 2 小时"
  );
});

test("时间轴当前时间提示能识别正在直播和空排班", async () => {
  const { buildCurrentTimeGuide } = await loadRendering();
  const weekDays = [
    "2026-07-06",
    "2026-07-07",
    "2026-07-08",
    "2026-07-09",
    "2026-07-10",
    "2026-07-11",
    "2026-07-12",
  ];

  assert.deepEqual(
    buildCurrentTimeGuide({
      now: new Date("2026-07-07T04:30:00.000Z"),
      weekDays,
      segments: [
        {
          id: 9,
          dayIndex: 1,
          startMinute: 720,
          endMinute: 840,
          hostNames: ["曾广钰"],
        },
      ],
    }),
    {
      today: "2026-07-07",
      currentMinute: 750,
      currentDayIndex: 1,
      currentSegment: {
        id: 9,
        dayIndex: 1,
        startMinute: 720,
        endMinute: 840,
        hostNames: ["曾广钰"],
      },
      currentTimeLabel: "正在直播 · 曾广钰 · 12:30",
    }
  );

  const emptyGuide = buildCurrentTimeGuide({
    now: new Date("2026-07-07T06:30:00.000Z"),
    weekDays,
    segments: [],
  });
  assert.equal(emptyGuide.currentSegment, null);
  assert.equal(emptyGuide.currentTimeLabel, "当前无排班 · 14:30");
});
