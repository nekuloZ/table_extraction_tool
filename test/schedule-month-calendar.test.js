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
    "schedule",
    "lib",
    "month-calendar.js"
  )
).href;

test("月视图始终从周一开始生成六周日历格", async () => {
  const {
    buildMonthGridDays,
    groupEntriesByScheduleDate,
    groupShareRecordsByScheduleDate,
    isDateInMonth,
    shareStatusLabel,
  } = await import(modelUrl);
  const days = buildMonthGridDays("2026-07-18");

  assert.equal(days.length, 42);
  assert.equal(days[0], "2026-06-29");
  assert.equal(days.at(-1), "2026-08-09");
  assert.equal(isDateInMonth("2026-07-01", "2026-07-18"), true);
  assert.equal(isDateInMonth("2026-06-30", "2026-07-18"), false);
  const grouped = groupEntriesByScheduleDate([
    { id: 1, scheduleDate: "2026-07-01" },
    { id: 2, scheduleDate: "2026-07-01" },
  ]);
  assert.equal(grouped.get("2026-07-01").length, 2);

  const shareRecords = groupShareRecordsByScheduleDate([
    {
      scheduleDate: "2026-07-01",
      status: "sent",
      deliverySummary: { pending: 0 },
    },
    {
      scheduleDate: "2026-07-01",
      status: "pending",
      deliverySummary: { pending: 2 },
    },
    {
      scheduleDate: "2026-07-01",
      status: "failed",
      deliverySummary: { pending: 0 },
    },
  ]);
  assert.deepEqual(shareRecords.get("2026-07-01"), {
    status: "failed",
    pendingCount: 2,
    recordCount: 3,
  });
  assert.equal(shareStatusLabel(shareRecords.get("2026-07-01")), "外发失败");
});
