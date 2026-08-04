const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildControlShiftReport,
  calculateControlShift,
} = require("../src/domain/control-shift");
const {
  createControlShiftService,
} = require("../src/services/control-shift-service");

test("中控班次只按当天最早与最晚排班计算，不读取单场中控", () => {
  const shift = calculateControlShift([
    { room_name: "水泵直播间", start_minute: 600, end_minute: 720, operator_name: "无关人员" },
    { room_name: "吹风机直播间", start_minute: 540, end_minute: 1320, operator_name: "另一位无关人员" },
    { room_name: "水泵直播间", start_minute: 780, end_minute: 1380 },
  ]);

  assert.deepEqual(shift, {
    startMinute: 540,
    endMinute: 1380,
    handoffMinute: 960,
    earlyOperator: "陈豪",
    lateOperator: "陈欣怡",
  });
});

test("中控班次报告不累计并行直播工时，并明确无排班日", () => {
  const scheduled = buildControlShiftReport({
    date: "2026-08-04",
    scheduleEntries: [
      { start_minute: 540, end_minute: 1320 },
      { start_minute: 600, end_minute: 1200 },
    ],
  });
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.shift.handoffMinute, 930);
  assert.equal("plannedMinutes" in scheduled, false);

  const rest = buildControlShiftReport({ date: "2026-08-05" });
  assert.deepEqual(rest, {
    date: "2026-08-05",
    status: "rest",
    message: "当天无排班，中控无需值班",
    shift: null,
  });
});

test("中控班次范围读取汇总所有直播间，并保留无排班日", async () => {
  const calls = [];
  const service = createControlShiftService({
    scheduleRepository: {
      async listEntriesRange(startDate, endDate, roomName) {
        calls.push([startDate, endDate, roomName]);
        return [
          { schedule_date: "2026-08-04", room_name: "水泵直播间", start_minute: 600, end_minute: 720 },
          { schedule_date: "2026-08-04", room_name: "吹风机直播间", start_minute: 540, end_minute: 1380 },
        ];
      },
    },
  });

  const reports = await service.listRange("2026-08-04", "2026-08-06");
  assert.deepEqual(calls, [["2026-08-04", "2026-08-06", undefined]]);
  assert.equal(reports.length, 2);
  assert.equal(reports[0].shift.startMinute, 540);
  assert.equal(reports[0].shift.endMinute, 1380);
  assert.equal(reports[1].status, "rest");
});

test("中控班次范围能按数据库 Date 类型的排班日期正确归类", async () => {
  const service = createControlShiftService({
    scheduleRepository: {
      async listEntriesRange() {
        return [
          {
            schedule_date: new Date("2026-08-04T00:00:00.000Z"),
            start_minute: 480,
            end_minute: 1440,
          },
        ];
      },
    },
  });

  const [report] = await service.listRange("2026-08-04", "2026-08-05");
  assert.equal(report.status, "scheduled");
  assert.equal(report.shift.handoffMinute, 960);
});

test("中控班次存在已生效快照时不被后续计划修正回算", async () => {
  const service = createControlShiftService({
    scheduleRepository: {
      async listEntriesRange() {
        return [{ schedule_date: "2026-08-04", start_minute: 600, end_minute: 1200 }];
      },
      async listControlShiftSnapshots() {
        return [
          {
            schedule_date: "2026-08-04",
            start_minute: 420,
            end_minute: 1470,
            handoff_minute: 945,
            early_operator: "陈豪",
            late_operator: "陈欣怡",
          },
        ];
      },
    },
  });

  const [report] = await service.listRange("2026-08-04", "2026-08-05");
  assert.deepEqual(report.shift, {
    startMinute: 420,
    endMinute: 1470,
    handoffMinute: 945,
    earlyOperator: "陈豪",
    lateOperator: "陈欣怡",
  });
});

test("同步最新排班预览忽略历史快照，只重算当前全部排班边界", async () => {
  const calls = [];
  const service = createControlShiftService({
    scheduleRepository: {
      async listEntries(date) {
        calls.push(date);
        return [
          { room_name: "水泵直播间", start_minute: 360, end_minute: 720 },
          { room_name: "吹风机直播间", start_minute: 840, end_minute: 1530 },
        ];
      },
      async listControlShiftSnapshots() {
        return [
          {
            schedule_date: "2026-08-04",
            start_minute: 420,
            end_minute: 1440,
            handoff_minute: 930,
            early_operator: "旧早班",
            late_operator: "旧晚班",
          },
        ];
      },
    },
  });

  const report = await service.getLatest("2026-08-04");
  assert.deepEqual(calls, ["2026-08-04"]);
  assert.equal(report.isManual, undefined);
  assert.deepEqual(report.shift, {
    startMinute: 360,
    endMinute: 1530,
    handoffMinute: 945,
    earlyOperator: "陈豪",
    lateOperator: "陈欣怡",
  });
});

test("中控班次允许按日期人工覆盖，并可恢复快照或自动计算", async () => {
  let override = null;
  const service = createControlShiftService({
    scheduleRepository: {
      async listEntries(date) {
        assert.equal(date, "2026-08-04");
        return [{ start_minute: 420, end_minute: 1440 }];
      },
      async listEntriesRange() {
        return [{ schedule_date: "2026-08-04", start_minute: 420, end_minute: 1440 }];
      },
      async listControlShiftSnapshots() {
        return [
          {
            schedule_date: "2026-08-04",
            start_minute: 420,
            handoff_minute: 930,
            end_minute: 1440,
            early_operator: "陈豪",
            late_operator: "陈欣怡",
          },
        ];
      },
      async listControlShiftOverrides() {
        return override ? [override] : [];
      },
      async upsertControlShiftOverride(input) {
        override = { schedule_date: input.scheduleDate, ...input };
        return override;
      },
      async removeControlShiftOverride() {
        override = null;
      },
    },
  });

  const adjusted = await service.saveOverride("2026-08-04", {
    startMinute: 450,
    handoffMinute: 990,
    endMinute: 1500,
    earlyOperator: "王早班",
    lateOperator: "李晚班",
  });
  assert.equal(adjusted.isManual, true);
  assert.equal(adjusted.message, "已按人工调整");
  assert.deepEqual(adjusted.shift, {
    startMinute: 450,
    handoffMinute: 990,
    endMinute: 1500,
    earlyOperator: "王早班",
    lateOperator: "李晚班",
  });

  const [rangeReport] = await service.listRange("2026-08-04", "2026-08-05");
  assert.equal(rangeReport.isManual, true);
  assert.equal(rangeReport.shift.endMinute, 1500);

  const restored = await service.resetOverride("2026-08-04");
  assert.equal(restored.isManual, undefined);
  assert.equal(restored.shift.earlyOperator, "陈豪");

  await assert.rejects(
    service.saveOverride("2026-08-04", {
      startMinute: 900,
      handoffMinute: 900,
      endMinute: 1200,
      earlyOperator: "王早班",
      lateOperator: "李晚班",
    }),
    /必须依次递增/
  );
});

test("中控班次范围拒绝无效和过长日期范围", async () => {
  const service = createControlShiftService({
    scheduleRepository: { async listEntries() { return []; } },
  });

  await assert.rejects(
    service.listRange("2026-08-05", "2026-08-04"),
    /结束日期必须晚于开始日期/
  );
  await assert.rejects(
    service.listRange("2026-08-01", "2026-09-13"),
    /最多读取 42 天/
  );
});
