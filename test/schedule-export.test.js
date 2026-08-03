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

test("排班导出文件名清理非法字符并生成 Excel 双工作表", async () => {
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
    { generatedAt: "2026-07-03 11:00" }
  );

  assert.ok(buffer.length > 1024);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const overview = workbook.getWorksheet("排班总览");
  const detail = workbook.getWorksheet("排班明细");
  assert.ok(overview);
  assert.ok(detail);
  assert.equal(overview.getCell("A1").value, "主播工时汇总");
  assert.equal(overview.getCell("A10").value, "卢家博");
  assert.equal(overview.getCell("B10").value, 4);
  assert.equal(detail.getCell("A1").value, "直播排班明细");
  assert.equal(detail.getCell("G5").value, "21:00-次日01:00");
  assert.equal(detail.getCell("K5").value, "晚间主推");
  assert.equal(detail.getCell("L5").value, "手工");
});
