const ExcelJS = require("exceljs");
const { minuteText } = require("./schedule-formatters");

function actualDurationHours(sheet) {
  return Math.round(
    ((Number(sheet.endMinute) - Number(sheet.startMinute)) / 60) * 100
  ) / 100;
}

function sanitizeFilenamePart(value) {
  return String(value || "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "")
    .slice(0, 60);
}

function formatActualDataExportFilename(range) {
  const scope = range.roomName ? sanitizeFilenamePart(range.roomName) : "全部直播间";
  const rangePart = sanitizeFilenamePart(
    range.mode === "month" ? range.month : `${range.startDate}至${range.endDate}`
  );
  return `直播实际数据单_${rangePart}_${scope}.xlsx`;
}

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { name: "Microsoft YaHei", bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });
}

async function buildActualDataExportWorkbook(sheets, range, { generatedAt } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "table-extraction-tool";
  const sheet = workbook.addWorksheet("实际直播数据", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  sheet.columns = [
    { width: 8 }, { width: 14 }, { width: 12 }, { width: 9 }, { width: 20 },
    { width: 16 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 13 },
    { width: 14 }, { width: 24 },
  ];
  sheet.mergeCells("A1:L1");
  sheet.getCell("A1").value = "直播实际数据单";
  sheet.getCell("A1").font = { name: "Microsoft YaHei", size: 18, bold: true };
  sheet.getCell("A1").alignment = { vertical: "middle", horizontal: "center" };
  sheet.getRow(1).height = 30;
  sheet.mergeCells("A2:L2");
  sheet.getCell("A2").value = `范围：${range.label} ｜ 直播间：${range.roomName || "全部直播间"} ｜ 生成时间：${generatedAt || new Date().toISOString()}`;
  sheet.getCell("A2").alignment = { vertical: "middle", horizontal: "center" };
  const header = sheet.getRow(4);
  header.values = [
    "序号", "日期", "原排班 ID", "段次", "直播间", "主播", "账号",
    "实际开始", "实际结束", "实际时长(h)", "状态", "备注",
  ];
  styleHeader(header);
  sheets.forEach((item, index) => {
    const row = sheet.getRow(index + 5);
    row.values = [
      index + 1,
      item.businessDate,
      item.scheduleEntryId || "-",
      item.segmentNo || 1,
      item.roomName,
      item.hostName,
      item.accountName,
      minuteText(item.startMinute),
      minuteText(item.endMinute),
      actualDurationHours(item),
      item.status,
      item.notes || "",
    ];
    row.getCell(10).numFmt = "0.00";
    row.eachCell((cell) => {
      cell.font = { name: "Microsoft YaHei", size: 10 };
      cell.alignment = { vertical: "middle", wrapText: true };
    });
  });
  sheet.autoFilter = { from: "A4", to: "L4" };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

module.exports = {
  buildActualDataExportWorkbook,
  formatActualDataExportFilename,
};
