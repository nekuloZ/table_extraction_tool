const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "lib",
    "sheet-week.js"
  )
).href;

test("数据单周视图固定按周一至周日生成，并可按直播间筛选", async () => {
  const {
    buildSheetWeekDates,
    buildSheetWeekRoomTabs,
    filterSheetWeekByRoom,
    summarizeSheetWeek,
  } = await import(modelUrl);
  const dates = buildSheetWeekDates("2026-07-24");

  assert.deepEqual(dates, [
    "2026-07-20",
    "2026-07-21",
    "2026-07-22",
    "2026-07-23",
    "2026-07-24",
    "2026-07-25",
    "2026-07-26",
  ]);
  assert.deepEqual(
    summarizeSheetWeek([
      {
        sheets: [
          { id: 1, status: "completed" },
          { id: 2, status: "pending" },
          { id: 3, status: "completed", isScheduleOrphaned: true },
        ],
      },
    ]),
    { total: 2, completed: 1, pending: 1 }
  );
  const days = [
    { businessDate: "2026-07-20", sheets: [{ id: 1, roomName: "直播间 A" }] },
    {
      businessDate: "2026-07-21",
      sheets: [
        { id: 2, roomName: "直播间 B" },
        { id: 3, roomName: "直播间 A" },
      ],
    },
  ];
  assert.deepEqual(buildSheetWeekRoomTabs(days), [
    { roomName: "直播间 A", count: 2 },
    { roomName: "直播间 B", count: 1 },
  ]);
  assert.deepEqual(buildSheetWeekRoomTabs(days, "直播间 C"), [
    { roomName: "直播间 A", count: 2 },
    { roomName: "直播间 B", count: 1 },
    { roomName: "直播间 C", count: 0 },
  ]);
  assert.deepEqual(
    filterSheetWeekByRoom(days, "直播间 B").map((day) => day.sheets.map((sheet) => sheet.id)),
    [[], [2]]
  );
});
