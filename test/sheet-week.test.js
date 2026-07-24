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

test("数据单周视图固定按周一至周日生成，并排除已删除排班的进度", async () => {
  const { buildSheetWeekDates, summarizeSheetWeek } = await import(modelUrl);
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
});
