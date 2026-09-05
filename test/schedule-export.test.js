const assert = require("node:assert/strict");
const test = require("node:test");
const ExcelJS = require("exceljs");

const {
  buildScheduleExportWorkbook,
  formatExportFilename,
  normalizeExportRange,
} = require("../src/services/schedule-export");

test("排班导出范围归一化保持纯函数并校验边界", () => {
  const now = new Date("2026-07-03T11:00:00+08:00");

  assert.deepEqual(normalizeExportRange({ mode: "month" }, now), {
    mode: "month",
    month: "2026-07",
    startDate: "2026-07-01",
    endDate: "2026-07-31",
    endExclusiveDate: "2026-08-01",
    roomName: "",
    label: "2026-07 月",
  });
  assert.deepEqual(
    normalizeExportRange(
      {
        mode: "range",
        startDate: "2026-07-03",
        endDate: "2026-07-05",
        roomName: "水泵直播间",
      },
      now
    ),
    {
      mode: "range",
      startDate: "2026-07-03",
      endDate: "2026-07-05",
      endExclusiveDate: "2026-07-06",
      roomName: "水泵直播间",
      label: "2026-07-03 至 2026-07-05",
    }
  );

  assert.throws(
    () =>
      normalizeExportRange({
        mode: "range",
        startDate: "2026-07-05",
        endDate: "2026-07-03",
      }),
    /导出结束日期不能早于开始日期/
  );
  assert.throws(
    () => normalizeExportRange({ mode: "month", month: "2026/07" }),
    /导出月份格式应为 YYYY-MM/
  );
});

test("排班导出文件名清理非法字符并生成实际总览、计划实际与中控日班工作表", async () => {
  const range = normalizeExportRange({
    mode: "range",
    startDate: "2026-07-03",
    endDate: "2026-07-03",
    roomName: "水泵/直播间:*?",
  });
  assert.equal(
    formatExportFilename(range),
    "直播排班表_2026-07-03至2026-07-03_水泵-直播间---.xlsx"
  );

  const buffer = await buildScheduleExportWorkbook(
    [
      {
        id: 1,
        scheduleDate: "2026-07-03",
        roomName: "水泵直播间",
        startMinute: 1260,
        endMinute: 1500,
        hostNames: ["卢家博"],
        accountName: "大号",
        operatorName: "陈豪",
        operatorHandoffMinute: 1380,
        handoffOperatorName: "陈欣怡",
        notes: "晚间主推",
        source: "manual",
      },
    ],
    range,
    {
      generatedAt: "2026-07-03 11:00",
      actualSheets: [
        {
          scheduleEntryId: 1,
          segmentNo: 1,
          startMinute: 1260,
          endMinute: 1380,
          roomName: "水泵直播间",
          hostName: "实际主播",
          accountName: "大号",
          contextOverridden: true,
          status: "completed",
        },
        {
          scheduleEntryId: 1,
          segmentNo: 2,
          startMinute: 1440,
          endMinute: 1530,
          roomName: "水泵直播间",
          hostName: "实际主播",
          accountName: "大号",
          contextOverridden: true,
          status: "completed",
        },
      ],
      controlShifts: [
        {
          date: "2026-07-03",
          shift: {
            startMinute: 420,
            handoffMinute: 930,
            endMinute: 1470,
            earlyOperator: "陈豪",
            lateOperator: "陈欣怡",
          },
        },
      ],
    }
  );

  assert.ok(buffer.length > 1024);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const overview = workbook.getWorksheet("排班总览");
  const actualOverview = workbook.getWorksheet("实际总览");
  const detail = workbook.getWorksheet("排班明细");
  const comparison = workbook.getWorksheet("计划实际对照");
  const controlShift = workbook.getWorksheet("中控日班");
  assert.ok(overview);
  assert.ok(actualOverview);
  assert.ok(detail);
  assert.ok(comparison);
  assert.ok(controlShift);
  assert.equal(overview.getCell("A1").value, "主播工时汇总");
  assert.equal(overview.getCell("A10").value, "卢家博");
  assert.equal(overview.getCell("B10").value, 4);
  assert.equal(actualOverview.getCell("A1").value, "主播实际直播工时汇总");
  assert.equal(actualOverview.getCell("A10").value, "实际主播");
  assert.equal(actualOverview.getCell("B10").value, 3.5);
  assert.equal(actualOverview.getCell("C10").value, 2);
  assert.equal(detail.getCell("A1").value, "直播排班明细");
  assert.equal(detail.getCell("G5").value, "21:00-次日01:00");
  assert.equal(detail.getCell("K5").value, "晚间主推");
  assert.equal(detail.getCell("L5").value, "手工");
  assert.equal(comparison.getCell("A1").value, "计划与实际直播对照");
  assert.equal(comparison.getCell("G5").value, "21:00-次日01:00");
  assert.equal(comparison.getCell("I5").value, "第1段 21:00-23:00；第2段 次日00:00-次日01:30");
  assert.equal(comparison.getCell("J5").value, 3.5);
  assert.equal(comparison.getCell("K5").value, -0.5);
  assert.equal(controlShift.getCell("A1").value, "中控日班");
  assert.equal(controlShift.getCell("C5").value, "07:00-15:30");
  assert.equal(controlShift.getCell("E5").value, "15:30-次日00:30");
  assert.equal(controlShift.getCell("G5").value, 8.5);
  assert.equal(controlShift.getCell("H5").value, 9);
});

test("实际总览忽略未开播场次，并在未调整实际时间时沿用计划时段", async () => {
  const range = normalizeExportRange({
    mode: "range",
    startDate: "2026-07-03",
    endDate: "2026-07-03",
  });
  const buffer = await buildScheduleExportWorkbook(
    [
      {
        id: 1,
        scheduleDate: "2026-07-03",
        roomName: "水泵直播间",
        startMinute: 600,
        endMinute: 720,
        hostNames: ["计划主播"],
        accountName: "大号",
      },
      {
        id: 2,
        scheduleDate: "2026-07-03",
        roomName: "水泵直播间",
        startMinute: 780,
        endMinute: 900,
        hostNames: ["未开播主播"],
        accountName: "小号",
      },
    ],
    range,
    {
      actualSheets: [
        { scheduleEntryId: 1, status: "pending", contextOverridden: false },
        { scheduleEntryId: 2, status: "not_started", contextOverridden: false },
      ],
    }
  );

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const actualOverview = workbook.getWorksheet("实际总览");
  assert.equal(actualOverview.getCell("A10").value, "计划主播");
  assert.equal(actualOverview.getCell("B10").value, 2);
  assert.equal(actualOverview.getCell("C10").value, 1);
  assert.equal(actualOverview.getCell("A11").value, "合计");
  assert.equal(actualOverview.getCell("B11").value, 2);
});
