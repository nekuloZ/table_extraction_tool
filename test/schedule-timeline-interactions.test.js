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
  "timeline-interactions.js"
);

async function loadInteractions() {
  return import(pathToFileURL(modulePath).href);
}

test("时间轴拖拽偏移按日期宽度和分钟高度吸附", async () => {
  const { dragOffsetFromPointer } = await loadInteractions();

  assert.deepEqual(
    dragOffsetFromPointer({
      deltaX: 210,
      deltaY: 616,
      dayWidth: 200,
      columnHeight: 1440,
    }),
    {
      deltaDays: 1,
      deltaMinutes: 600,
    }
  );
  assert.deepEqual(
    dragOffsetFromPointer({
      deltaX: -90,
      deltaY: 617,
      dayWidth: 200,
      columnHeight: 1440,
    }),
    {
      deltaDays: 0,
      deltaMinutes: 630,
    }
  );
});

test("时间轴 resize 预览守住前置边界和最短时长", async () => {
  const { resizeEntryFromPointer } = await loadInteractions();
  const original = {
    id: 7,
    scheduleDate: "2026-06-22",
    roomName: "吹风机直播间",
    startMinute: 600,
    endMinute: 720,
  };

  assert.deepEqual(
    resizeEntryFromPointer({
      original,
      edge: "start",
      currentMinute: 480,
      previousBoundary: 570,
      minShiftMinutes: 30,
    }),
    {
      ...original,
      startMinute: 570,
    }
  );
  assert.deepEqual(
    resizeEntryFromPointer({
      original,
      edge: "start",
      currentMinute: 705,
      previousBoundary: 0,
      minShiftMinutes: 30,
    }),
    {
      ...original,
      startMinute: 690,
    }
  );
  assert.deepEqual(
    resizeEntryFromPointer({
      original,
      edge: "end",
      currentMinute: 610,
      minShiftMinutes: 30,
    }),
    {
      ...original,
      endMinute: 630,
    }
  );
});

test("时间轴创建和框选预览只在超过阈值后激活", async () => {
  const { createPreviewFromPointer, marqueePreviewFromPointer } =
    await loadInteractions();

  assert.deepEqual(
    createPreviewFromPointer({
      dayIndex: 2,
      startMinute: 600,
      currentMinute: 540,
      startPoint: { x: 20, y: 120 },
      currentPoint: { x: 20, y: 124 },
      activationDistance: 10,
    }),
    {
      dayIndex: 2,
      startMinute: 540,
      endMinute: 600,
      isActive: false,
    }
  );
  assert.deepEqual(
    createPreviewFromPointer({
      dayIndex: 2,
      startMinute: 600,
      currentMinute: 720,
      startPoint: { x: 20, y: 120 },
      currentPoint: { x: 20, y: 140 },
      activationDistance: 10,
    }),
    {
      dayIndex: 2,
      startMinute: 600,
      endMinute: 720,
      isActive: true,
    }
  );
  assert.equal(
    marqueePreviewFromPointer({
      startPoint: { x: 100, y: 200 },
      currentPoint: { x: 102, y: 203 },
      activationDistance: 5,
    }),
    null
  );
  assert.deepEqual(
    marqueePreviewFromPointer({
      startPoint: { x: 100, y: 200 },
      currentPoint: { x: 80, y: 260 },
      activationDistance: 5,
    }),
    {
      rect: {
        left: 80,
        top: 200,
        right: 100,
        bottom: 260,
      },
    }
  );
});

test("时间轴框选相交和 resize 前置边界只看同日同直播间", async () => {
  const {
    collectIntersectingSegmentIds,
    findPreviousResizeBoundary,
    rectanglesIntersect,
  } =
    await loadInteractions();
  const target = {
    id: 3,
    scheduleDate: "2026-06-22",
    roomName: "吹风机直播间",
    startMinute: 720,
    endMinute: 840,
  };

  assert.equal(
    rectanglesIntersect(
      { left: 0, top: 0, right: 100, bottom: 100 },
      { left: 80, top: 80, right: 160, bottom: 160 }
    ),
    true
  );
  assert.equal(
    rectanglesIntersect(
      { left: 0, top: 0, right: 100, bottom: 100 },
      { left: 101, top: 20, right: 160, bottom: 60 }
    ),
    false
  );
  assert.equal(
    findPreviousResizeBoundary(
      [
        {
          id: 1,
          scheduleDate: "2026-06-22",
          roomName: "吹风机直播间",
          startMinute: 540,
          endMinute: 600,
        },
        {
          id: 2,
          scheduleDate: "2026-06-22",
          roomName: "吹风机直播间",
          startMinute: 600,
          endMinute: 690,
        },
        {
          id: 4,
          scheduleDate: "2026-06-22",
          roomName: "水泵直播间",
          startMinute: 690,
          endMinute: 720,
        },
        {
          id: 5,
          scheduleDate: "2026-06-23",
          roomName: "吹风机直播间",
          startMinute: 690,
          endMinute: 720,
        },
        target,
      ],
      target
    ),
    690
  );
  assert.deepEqual(
    Array.from(
      collectIntersectingSegmentIds({
        segments: [
          { id: 1, segmentKey: "a" },
          { id: 2, segmentKey: "b" },
          { id: 3, segmentKey: "missing" },
        ],
        marqueeRect: { left: 0, top: 0, right: 100, bottom: 100 },
        getSegmentRect: (segment) =>
          ({
            a: { left: 20, top: 20, right: 40, bottom: 40 },
            b: { left: 120, top: 20, right: 160, bottom: 60 },
          })[segment.segmentKey] || null,
      })
    ),
    [1]
  );
});
