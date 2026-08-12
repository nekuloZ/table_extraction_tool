const assert = require("node:assert/strict");
const test = require("node:test");

const {
  resolveControlShift,
} = require("../src/domain/control-shift-resolver");

test("中控 resolver 固定按 override、snapshot、automatic 的优先级选择", () => {
  const automaticEntries = [
    { start_minute: 420, end_minute: 1020 },
    { start_minute: 600, end_minute: 1440 },
  ];
  const snapshot = {
    start_minute: 450,
    handoff_minute: 930,
    end_minute: 1410,
    early_operator: "快照早班",
    late_operator: "快照晚班",
  };
  const override = {
    start_minute: 480,
    handoff_minute: 960,
    end_minute: 1500,
    early_operator: "人工早班",
    late_operator: "人工晚班",
  };

  assert.deepEqual(
    resolveControlShift({
      date: "2026-08-12",
      scheduleEntries: automaticEntries,
      snapshot,
      override,
    }),
    {
      date: "2026-08-12",
      status: "scheduled",
      message: "已按人工调整",
      shift: {
        startMinute: 480,
        handoffMinute: 960,
        endMinute: 1500,
        earlyOperator: "人工早班",
        lateOperator: "人工晚班",
      },
      isManual: true,
    }
  );

  assert.equal(
    resolveControlShift({
      date: "2026-08-12",
      scheduleEntries: automaticEntries,
      snapshot,
    }).shift.earlyOperator,
    "快照早班"
  );
  assert.deepEqual(
    resolveControlShift({
      date: "2026-08-12",
      scheduleEntries: automaticEntries,
    }).shift,
    {
      startMinute: 420,
      handoffMinute: 930,
      endMinute: 1440,
      earlyOperator: "陈豪",
      lateOperator: "陈欣怡",
    }
  );
});
