const assert = require("node:assert/strict");
const test = require("node:test");

const { buildDailyHandoffReport } = require("../src/domain/daily-handoff");
const {
  createDailyHandoffService,
} = require("../src/services/daily-handoff-service");

const schedules = [
  { id: 1, start_minute: 600, end_minute: 720, operator_name: "陈豪" },
  { id: 2, start_minute: 780, end_minute: 960, operator_name: "陈欣怡" },
];

test("日级中控交接按排班中点分配计划与已保存实际时长", () => {
  const report = buildDailyHandoffReport({
    date: "2026-08-04",
    scheduleEntries: schedules,
    actualSheets: [
      { start_minute: 610, end_minute: 700, context_overridden: true },
      { start_minute: 810, end_minute: 900, context_overridden: true },
      { start_minute: 910, end_minute: 960, context_overridden: false },
    ],
    handoff: {
      handoff_minute: 780,
      early_operator: "陈豪",
      late_operator: "陈欣怡",
    },
  });

  assert.equal(report.effective.handoffMinute, 780);
  assert.equal(report.early.plannedMinutes, 120);
  assert.equal(report.late.plannedMinutes, 180);
  assert.equal(report.early.actualMinutes, 90);
  assert.equal(report.late.actualMinutes, 90);
  assert.equal(report.totals.actualMinutes, 180);
});

test("日级中控交接保留人工覆盖，并拒绝无排班日的覆盖", async () => {
  let stored = null;
  const repository = {
    async syncAutomatic(input) {
      stored = stored || {
        business_date: input.date,
        auto_handoff_minute: input.autoHandoffMinute,
        handoff_minute: input.autoHandoffMinute,
        early_operator: input.earlyOperator,
        late_operator: input.lateOperator,
        overridden: false,
        override_reason: "",
      };
      stored.auto_handoff_minute = input.autoHandoffMinute;
      return stored;
    },
    async setOverride(input) {
      stored = {
        ...stored,
        handoff_minute: input.handoffMinute,
        early_operator: input.earlyOperator,
        late_operator: input.lateOperator,
        overridden: true,
        override_reason: input.reason,
      };
      return stored;
    },
    async clearOverride() {
      stored = {
        ...stored,
        handoff_minute: stored.auto_handoff_minute,
        overridden: false,
        override_reason: "",
      };
      return stored;
    },
  };
  const service = createDailyHandoffService({
    repository,
    scheduleRepository: {
      async listEntries(date) {
        return date === "2026-08-04" ? schedules : [];
      },
    },
    liveDataSheetRepository: { async listByBusinessDate() { return []; } },
  });

  const overridden = await service.update("2026-08-04", {
    handoffMinute: 800,
    earlyOperator: "陈豪",
    lateOperator: "陈欣怡",
    reason: "晚间活动延后",
  });
  assert.equal(overridden.overridden, true);
  assert.equal(overridden.effective.handoffMinute, 800);
  assert.equal(overridden.overrideReason, "晚间活动延后");

  const automatic = await service.clear("2026-08-04");
  assert.equal(automatic.overridden, false);
  assert.equal(automatic.effective.handoffMinute, 780);
  await assert.rejects(
    service.update("2026-08-05", { reason: "无排班" }),
    /当天无排班/
  );
});

test("日级中控交接按交接点切分跨交接场次，并保留 00:00 覆盖", () => {
  const report = buildDailyHandoffReport({
    date: "2026-08-04",
    scheduleEntries: [
      { start_minute: 540, end_minute: 1020, operator_name: "陈豪" },
    ],
    actualSheets: [
      { start_minute: 540, end_minute: 1020, context_overridden: true },
      { start_minute: 600, end_minute: 660, context_overridden: true, status: "not_started" },
    ],
    handoff: { handoff_minute: 780, early_operator: "陈豪", late_operator: "陈欣怡" },
  });

  assert.equal(report.early.plannedMinutes, 240);
  assert.equal(report.late.plannedMinutes, 240);
  assert.equal(report.early.actualMinutes, 240);
  assert.equal(report.late.actualMinutes, 240);

  const midnight = buildDailyHandoffReport({
    date: "2026-08-04",
    scheduleEntries: [{ start_minute: 0, end_minute: 120, operator_name: "陈豪" }],
    handoff: { handoff_minute: 0 },
  });
  assert.equal(midnight.effective.handoffMinute, 0);
});
