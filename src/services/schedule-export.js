const ExcelJS = require("exceljs");
const { toShanghaiDate } = require("../db");
const { addDays, addMonths, normalizeDate, scheduleError } = require("./schedule-core");
const {
  daysBetween,
  minuteText,
  sourceText,
  weekdayText,
} = require("./schedule-formatters");

function sanitizeFilenamePart(value) {
  return String(value || "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "")
    .slice(0, 60);
}

function currentShanghaiMonth(now) {
  return toShanghaiDate(now).slice(0, 7);
}

function normalizeMonthRange(monthValue) {
  const month = String(monthValue || "").trim();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw scheduleError("导出月份格式应为 YYYY-MM");
  }
  const startDate = normalizeDate(`${month}-01`);
  const endExclusiveDate = addMonths(startDate, 1);
  return {
    mode: "month",
    month,
    startDate,
    endDate: addDays(endExclusiveDate, -1),
    endExclusiveDate,
    label: `${month} 月`,
  };
}

function normalizeExportRange(input = {}, now = new Date()) {
  const mode = String(input.mode || "").trim();
  const roomName = String(input.roomName || input.room_name || "").trim();
  if (mode === "month" || input.month) {
    const range = normalizeMonthRange(input.month || currentShanghaiMonth(now));
    return { ...range, roomName };
  }

  const startDate = normalizeDate(
    input.startDate || input.start_date || toShanghaiDate(now)
  );
  const endDate = normalizeDate(input.endDate || input.end_date || startDate);
  if (daysBetween(startDate, endDate) < 0) {
    throw scheduleError("导出结束日期不能早于开始日期");
  }
  const endExclusiveDate = addDays(endDate, 1);
  if (daysBetween(startDate, endExclusiveDate) > 370) {
    throw scheduleError("单次最多导出 370 天排班");
  }
  return {
    mode: "range",
    startDate,
    endDate,
    endExclusiveDate,
    roomName,
    label: startDate === endDate ? startDate : `${startDate} 至 ${endDate}`,
  };
}

function formatExportFilename(range) {
  const scope = range.roomName ? sanitizeFilenamePart(range.roomName) : "全部直播间";
  const rangePart =
    range.mode === "month"
      ? sanitizeFilenamePart(range.month)
      : sanitizeFilenamePart(`${range.startDate}至${range.endDate}`);
  return `直播排班表_${rangePart}_${scope}.xlsx`;
}

function scheduleDurationHours(entry) {
  return Math.round(((Number(entry.endMinute) - Number(entry.startMinute)) / 60) * 100) / 100;
}

function detailRows(entries) {
  return entries.map((entry, index) => ({
    index: index + 1,
    scheduleDate: entry.scheduleDate,
    weekday: weekdayText(entry.scheduleDate),
    roomName: entry.roomName,
    start: minuteText(entry.startMinute),
    end: minuteText(entry.endMinute),
    range: `${minuteText(entry.startMinute)}-${minuteText(entry.endMinute)}`,
    hours: scheduleDurationHours(entry),
    host: (entry.hostNames || []).join("、") || "未选主播",
    accountName: entry.accountName || "-",
    notes: entry.notes || "",
    source: sourceText(entry.source),
  }));
}

function dateRange(startDate, endDate) {
  const dates = [];
  let cursor = startDate;
  while (daysBetween(cursor, endDate) >= 0) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

function shortDateText(dateText) {
  return dateText.slice(5).replace("-", "/");
}

function roundHours(minutes) {
  return Math.round((Number(minutes || 0) / 60) * 100) / 100;
}

function sortedAccountNames(entries) {
  const priority = new Map([
    ["大号", 1],
    ["小号", 2],
  ]);
  return [
    ...new Set(entries.map((entry) => entry.accountName || "未填账号")),
  ].sort((left, right) => {
    const byPriority =
      (priority.get(left) || 99) - (priority.get(right) || 99);
    if (byPriority) return byPriority;
    return left.localeCompare(right, "zh-Hans-CN");
  });
}

function hostWorkHourRows(entries, dateKeys, accountNames) {
  const map = new Map();
  for (const entry of entries) {
    const hosts = (entry.hostNames || [])
      .map((host) => String(host || "").trim())
      .filter(Boolean);
    const hostNames = hosts.length ? hosts : ["未选主播"];
    const minutes = Number(entry.endMinute) - Number(entry.startMinute);
    const accountName = entry.accountName || "未填账号";
    for (const hostName of hostNames) {
      if (!map.has(hostName)) {
        map.set(hostName, {
          hostName,
          totalMinutes: 0,
          shiftCount: 0,
          accountMinutes: new Map(accountNames.map((name) => [name, 0])),
          dateMinutes: new Map(dateKeys.map((date) => [date, 0])),
          rooms: new Set(),
          firstDate: "",
          lastDate: "",
        });
      }
      const row = map.get(hostName);
      row.totalMinutes += minutes;
      row.shiftCount += 1;
      row.accountMinutes.set(
        accountName,
        (row.accountMinutes.get(accountName) || 0) + minutes
      );
      row.dateMinutes.set(
        entry.scheduleDate,
        (row.dateMinutes.get(entry.scheduleDate) || 0) + minutes
      );
      if (entry.roomName) row.rooms.add(entry.roomName);
      if (!row.firstDate || entry.scheduleDate < row.firstDate) {
        row.firstDate = entry.scheduleDate;
      }
      if (!row.lastDate || entry.scheduleDate > row.lastDate) {
        row.lastDate = entry.scheduleDate;
      }
    }
  }
  return [...map.values()]
    .sort((left, right) => left.hostName.localeCompare(right.hostName, "zh-Hans-CN"))
    .map((row) => ({
      ...row,
      totalHours: roundHours(row.totalMinutes),
      averageHours: row.shiftCount ? roundHours(row.totalMinutes / row.shiftCount) : 0,
    }));
}

function styleHeader(row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { name: "Microsoft YaHei", bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1F4E79" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });
}

function styleBodyRow(row) {
  row.eachCell((cell) => {
    cell.font = { name: "Microsoft YaHei", size: 10 };
    cell.alignment = { vertical: "middle", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FFE2E8F0" } },
      bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
      left: { style: "thin", color: { argb: "FFE2E8F0" } },
      right: { style: "thin", color: { argb: "FFE2E8F0" } },
    };
  });
}

function addTitle(sheet, title, subtitle, columnCount) {
  sheet.mergeCells(1, 1, 1, columnCount);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: "Microsoft YaHei", size: 18, bold: true, color: { argb: "FF0F172A" } };
  titleCell.alignment = { vertical: "middle", horizontal: "center" };
  sheet.getRow(1).height = 30;
  sheet.mergeCells(2, 1, 2, columnCount);
  const subtitleCell = sheet.getCell(2, 1);
  subtitleCell.value = subtitle;
  subtitleCell.font = { name: "Microsoft YaHei", size: 10, color: { argb: "FF64748B" } };
  subtitleCell.alignment = { vertical: "middle", horizontal: "center" };
}

function addOverviewSheet(workbook, entries, range, generatedAt, options = {}) {
  const {
    sheetName = "排班总览",
    title = "主播工时汇总",
    tabColor = "FF1F4E79",
    subtitleRule = "",
    hostCountLabel = "主播人数",
    shiftCountLabel = "排班场次",
    durationLabel = "直播间时长",
    allocatedHoursLabel = "主播工时合计",
    emptyText = "当前范围暂无排班",
  } = options;
  const dateKeys = dateRange(range.startDate, range.endDate);
  const accountNames = sortedAccountNames(entries);
  const rows = hostWorkHourRows(entries, dateKeys, accountNames);
  const baseColumns = [
    { key: "hostName", width: 16 },
    { key: "totalHours", width: 14 },
    { key: "shiftCount", width: 12 },
    { key: "averageHours", width: 14 },
    ...accountNames.map((accountName) => ({
      key: `account:${accountName}`,
      width: 13,
    })),
    { key: "rooms", width: 22 },
    { key: "firstDate", width: 14 },
    { key: "lastDate", width: 14 },
  ];
  const dailyColumns = dateKeys.map((date) => ({
    key: `date:${date}`,
    width: 9,
  }));
  const columns = [...baseColumns, ...dailyColumns];
  const accountStartColumn = 5;
  const roomColumn = accountStartColumn + accountNames.length;
  const firstDateColumn = roomColumn + 1;
  const lastDateColumn = roomColumn + 2;
  const dailyStartColumn = lastDateColumn + 1;
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: "frozen", xSplit: 1, ySplit: 9 }],
    properties: { tabColor: { argb: tabColor } },
  });
  sheet.columns = columns;
  const totalHours = entries.reduce(
    (sum, entry) => sum + Number(entry.endMinute) - Number(entry.startMinute),
    0
  ) / 60;
  const allocatedHostHours = rows.reduce(
    (sum, row) => sum + row.totalMinutes,
    0
  ) / 60;
  addTitle(
    sheet,
    title,
    `范围：${range.label} ｜ 直播间：${range.roomName || "全部直播间"}${subtitleRule} ｜ 生成时间：${generatedAt}`,
    columns.length
  );
  const metrics = [
    [hostCountLabel, rows.length],
    [shiftCountLabel, entries.length],
    [durationLabel, `${Math.round(totalHours * 100) / 100} 小时`],
    [allocatedHoursLabel, `${Math.round(allocatedHostHours * 100) / 100} 小时`],
  ];
  metrics.forEach(([label, value], index) => {
    const row = sheet.getRow(4 + index);
    row.values = [label, value];
    row.getCell(1).font = { name: "Microsoft YaHei", bold: true, color: { argb: "FF475569" } };
    row.getCell(2).font = { name: "Microsoft YaHei", bold: true, size: 12 };
  });

  const headerRow = sheet.getRow(9);
  headerRow.values = [
    "主播",
    "合计工时(h)",
    "排班场次",
    "平均单场(h)",
    ...accountNames.map((accountName) => `${accountName}工时(h)`),
    "涉及直播间",
    "首次排班",
    "最后排班",
    ...dateKeys.map(shortDateText),
  ];
  styleHeader(headerRow);
  if (!rows.length) {
    const emptyRow = sheet.getRow(10);
    emptyRow.values = [emptyText];
    sheet.mergeCells(10, 1, 10, columns.length);
    styleBodyRow(emptyRow);
  } else {
    rows.forEach((item, index) => {
      const row = sheet.getRow(10 + index);
      row.values = [
        item.hostName,
        item.totalHours,
        item.shiftCount,
        item.averageHours,
        ...accountNames.map((accountName) =>
          roundHours(item.accountMinutes.get(accountName) || 0)
        ),
        [...item.rooms].join("、"),
        item.firstDate,
        item.lastDate,
        ...dateKeys.map((date) => {
          const hours = roundHours(item.dateMinutes.get(date) || 0);
          return hours || "";
        }),
      ];
      styleBodyRow(row);
      for (let column = 2; column < roomColumn; column += 1) {
        row.getCell(column).numFmt = "0.00";
      }
      for (let column = dailyStartColumn; column <= columns.length; column += 1) {
        row.getCell(column).numFmt = "0.00";
      }
    });
    const totalRow = sheet.getRow(10 + rows.length);
    totalRow.values = [
      "合计",
      roundHours(rows.reduce((sum, row) => sum + row.totalMinutes, 0)),
      rows.reduce((sum, row) => sum + row.shiftCount, 0),
      "",
      ...accountNames.map((accountName) =>
        roundHours(
          rows.reduce(
            (sum, row) => sum + (row.accountMinutes.get(accountName) || 0),
            0
          )
        )
      ),
      "",
      "",
      "",
      ...dateKeys.map((date) => {
        const hours = roundHours(
          rows.reduce((sum, row) => sum + (row.dateMinutes.get(date) || 0), 0)
        );
        return hours || "";
      }),
    ];
    styleBodyRow(totalRow);
    totalRow.eachCell((cell) => {
      cell.font = { name: "Microsoft YaHei", size: 10, bold: true };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF8FAFC" },
      };
    });
    for (let column = 2; column < roomColumn; column += 1) {
      totalRow.getCell(column).numFmt = "0.00";
    }
    for (let column = dailyStartColumn; column <= columns.length; column += 1) {
      totalRow.getCell(column).numFmt = "0.00";
    }
  }
  sheet.getRow(9).height = 28;
  sheet.autoFilter = {
    from: { row: 9, column: 1 },
    to: { row: 9, column: columns.length },
  };
}

function addDetailSheet(workbook, entries, range, generatedAt) {
  const sheet = workbook.addWorksheet("排班明细", {
    views: [{ state: "frozen", ySplit: 4 }],
    properties: { tabColor: { argb: "FF2563EB" } },
  });
  sheet.columns = [
    { key: "index", width: 8 },
    { key: "scheduleDate", width: 14 },
    { key: "weekday", width: 10 },
    { key: "roomName", width: 20 },
    { key: "start", width: 12 },
    { key: "end", width: 12 },
    { key: "range", width: 20 },
    { key: "hours", width: 12 },
    { key: "host", width: 16 },
    { key: "accountName", width: 14 },
    { key: "notes", width: 24 },
    { key: "source", width: 10 },
  ];
  addTitle(
    sheet,
    "直播排班明细",
    `范围：${range.label} ｜ 直播间：${range.roomName || "全部直播间"} ｜ 生成时间：${generatedAt}`,
    12
  );
  const headerRow = sheet.getRow(4);
  headerRow.values = [
    "序号",
    "日期",
    "星期",
    "直播间",
    "开始",
    "结束",
    "完整时段",
    "时长(h)",
    "主播",
    "账号",
    "备注",
    "录入",
  ];
  styleHeader(headerRow);
  const rows = detailRows(entries);
  if (!rows.length) {
    const emptyRow = sheet.getRow(5);
    emptyRow.values = ["当前范围暂无排班"];
    sheet.mergeCells(5, 1, 5, 12);
    styleBodyRow(emptyRow);
  } else {
    rows.forEach((item, index) => {
      const row = sheet.getRow(5 + index);
      row.values = [
        item.index,
        item.scheduleDate,
        item.weekday,
        item.roomName,
        item.start,
        item.end,
        item.range,
        item.hours,
        item.host,
        item.accountName,
        item.notes,
        item.source,
      ];
      styleBodyRow(row);
      row.getCell(8).numFmt = "0.00";
    });
  }
  sheet.autoFilter = { from: "A4", to: "L4" };
}

function sameIdentifier(left, right) {
  if (left === null || left === undefined || right === null || right === undefined) {
    return false;
  }
  return String(left) === String(right);
}

function actualSheetIsRecorded(sheet) {
  const overridden = sheet.contextOverridden ?? sheet.context_overridden;
  return (overridden === true || overridden === 1 || overridden === "1" || overridden === "true")
    && String(sheet.status || "").trim() !== "not_started";
}

function actualSheetIsNotStarted(sheet) {
  return String(sheet.status || "").trim() === "not_started";
}

function actualSegmentText(sheet) {
  return `${minuteText(sheet.startMinute ?? sheet.start_minute)}-${minuteText(
    sheet.endMinute ?? sheet.end_minute
  )}`;
}

function actualSegmentDuration(sheet) {
  const startMinute = Number(sheet.startMinute ?? sheet.start_minute);
  const endMinute = Number(sheet.endMinute ?? sheet.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) return 0;
  return Math.max(0, endMinute - startMinute);
}

function sortedRecordedActualSegments(sheets) {
  return (sheets || [])
    .filter(actualSheetIsRecorded)
    .sort((left, right) => {
      const segmentDiff =
        Number(left.segmentNo ?? left.segment_no ?? 1) -
        Number(right.segmentNo ?? right.segment_no ?? 1);
      if (segmentDiff) return segmentDiff;
      return (
        Number(left.startMinute ?? left.start_minute) -
        Number(right.startMinute ?? right.start_minute)
      );
    });
}

function actualOverviewEntries(entries, actualSheets) {
  const sheetsByScheduleEntryId = new Map();
  for (const sheet of actualSheets || []) {
    const scheduleEntryId = sheet.scheduleEntryId ?? sheet.schedule_entry_id;
    if (scheduleEntryId === null || scheduleEntryId === undefined) continue;
    const key = String(scheduleEntryId);
    const rows = sheetsByScheduleEntryId.get(key) || [];
    rows.push(sheet);
    sheetsByScheduleEntryId.set(key, rows);
  }

  return entries.flatMap((entry) => {
    const linkedSheets = sheetsByScheduleEntryId.get(String(entry.id)) || [];
    const recordedSegments = sortedRecordedActualSegments(linkedSheets);
    if (recordedSegments.length) {
      return recordedSegments.map((segment) => ({
        scheduleDate: entry.scheduleDate,
        roomName: segment.roomName || entry.roomName,
        startMinute: segment.startMinute,
        endMinute: segment.endMinute,
        hostNames: segment.hostName ? [segment.hostName] : entry.hostNames,
        accountName: segment.accountName || entry.accountName,
      }));
    }
    if (linkedSheets.some(actualSheetIsNotStarted)) return [];
    return [entry];
  });
}

function addActualOverviewSheet(workbook, entries, range, generatedAt, actualSheets) {
  addOverviewSheet(
    workbook,
    actualOverviewEntries(entries, actualSheets),
    range,
    generatedAt,
    {
      sheetName: "实际总览",
      title: "主播实际直播工时汇总",
      tabColor: "FF0F766E",
      subtitleRule: " ｜ 已调整实际分段优先；未调整按计划时段；未开播不计入",
      hostCountLabel: "实际主播人数",
      shiftCountLabel: "实际直播段",
      durationLabel: "实际直播间时长",
      allocatedHoursLabel: "主播实际工时合计",
      emptyText: "当前范围暂无实际直播",
    }
  );
}

function addPlanActualComparisonSheet(workbook, entries, range, generatedAt, actualSheets) {
  const sheet = workbook.addWorksheet("计划实际对照", {
    views: [{ state: "frozen", ySplit: 4 }],
    properties: { tabColor: { argb: "FF0F766E" } },
  });
  const columnCount = 11;
  sheet.columns = [
    { width: 8 },
    { width: 14 },
    { width: 10 },
    { width: 20 },
    { width: 16 },
    { width: 14 },
    { width: 23 },
    { width: 14 },
    { width: 42 },
    { width: 14 },
    { width: 14 },
  ];
  addTitle(
    sheet,
    "计划与实际直播对照",
    `范围：${range.label} ｜ 直播间：${range.roomName || "全部直播间"} ｜ 未调整实际时间时按计划时段统计 ｜ 生成时间：${generatedAt}`,
    columnCount
  );
  const headerRow = sheet.getRow(4);
  headerRow.values = [
    "序号",
    "日期",
    "星期",
    "直播间",
    "主播",
    "账号",
    "计划时段",
    "计划时长(h)",
    "实际各段",
    "实际合计(h)",
    "时长差异(h)",
  ];
  styleHeader(headerRow);

  const rows = entries.map((entry, index) => {
    const linkedSheets = actualSheets.filter((sheetRow) =>
      sameIdentifier(sheetRow.scheduleEntryId ?? sheetRow.schedule_entry_id, entry.id)
    );
    const adjustedSegments = sortedRecordedActualSegments(linkedSheets);
    const adjustedMinutes = adjustedSegments.reduce(
      (sum, segment) => sum + actualSegmentDuration(segment),
      0
    );
    const planHours = scheduleDurationHours(entry);
    const hasAdjustedActual = adjustedSegments.length > 0;
    const markedNotStarted = linkedSheets.some(actualSheetIsNotStarted);
    const actualMinutes = hasAdjustedActual
      ? adjustedMinutes
      : markedNotStarted
        ? 0
        : Number(entry.endMinute) - Number(entry.startMinute);
    return {
      index: index + 1,
      entry,
      planHours,
      actualText: hasAdjustedActual
        ? adjustedSegments.map((segment, segmentIndex) => `第${segmentIndex + 1}段 ${actualSegmentText(segment)}`).join("；")
        : markedNotStarted
          ? "未开播"
          : `第1段 ${minuteText(entry.startMinute)}-${minuteText(entry.endMinute)}`,
      actualHours: roundHours(actualMinutes),
      differenceHours: Math.round((actualMinutes / 60 - planHours) * 100) / 100,
    };
  });

  if (!rows.length) {
    const emptyRow = sheet.getRow(5);
    emptyRow.values = ["当前范围暂无排班"];
    sheet.mergeCells(5, 1, 5, columnCount);
    styleBodyRow(emptyRow);
  } else {
    rows.forEach((item, index) => {
      const row = sheet.getRow(5 + index);
      row.values = [
        item.index,
        item.entry.scheduleDate,
        weekdayText(item.entry.scheduleDate),
        item.entry.roomName,
        (item.entry.hostNames || []).join("、") || "未选主播",
        item.entry.accountName || "-",
        `${minuteText(item.entry.startMinute)}-${minuteText(item.entry.endMinute)}`,
        item.planHours,
        item.actualText,
        item.actualHours,
        item.differenceHours,
      ];
      styleBodyRow(row);
      row.getCell(8).numFmt = "0.00";
      if (item.actualHours !== "") {
        row.getCell(10).numFmt = "0.00";
        row.getCell(11).numFmt = "+0.00;-0.00;0.00";
      }
    });
  }
  sheet.autoFilter = { from: "A4", to: "K4" };
}

function controlShiftValue(shift, camelName, snakeName) {
  const value = Number(shift?.[camelName] ?? shift?.[snakeName]);
  return Number.isFinite(value) ? value : 0;
}

function addControlShiftSheet(workbook, range, generatedAt, controlShifts) {
  const sheet = workbook.addWorksheet("中控日班", {
    views: [{ state: "frozen", ySplit: 4 }],
    properties: { tabColor: { argb: "FF7C3AED" } },
  });
  const columnCount = 8;
  sheet.columns = [
    { width: 14 },
    { width: 16 },
    { width: 22 },
    { width: 16 },
    { width: 22 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
  ];
  addTitle(
    sheet,
    "中控日班",
    `范围：${range.label} ｜ 按全部直播间排班计算，人工调整优先 ｜ 生成时间：${generatedAt}`,
    columnCount
  );
  const headerRow = sheet.getRow(4);
  headerRow.values = [
    "日期",
    "早班中控",
    "早班时段",
    "晚班中控",
    "晚班时段",
    "交接时间",
    "早班计划时长(h)",
    "晚班计划时长(h)",
  ];
  styleHeader(headerRow);

  const reports = new Map((controlShifts || []).map((report) => [report.date, report]));
  dateRange(range.startDate, range.endDate).forEach((date, index) => {
    const report = reports.get(date);
    const shift = report?.shift;
    const row = sheet.getRow(5 + index);
    if (!shift) {
      row.values = [date, "休息", "-", "休息", "-", "-", 0, 0];
    } else {
      const startMinute = controlShiftValue(shift, "startMinute", "start_minute");
      const handoffMinute = controlShiftValue(shift, "handoffMinute", "handoff_minute");
      const endMinute = controlShiftValue(shift, "endMinute", "end_minute");
      row.values = [
        date,
        shift.earlyOperator ?? shift.early_operator ?? "-",
        `${minuteText(startMinute)}-${minuteText(handoffMinute)}`,
        shift.lateOperator ?? shift.late_operator ?? "-",
        `${minuteText(handoffMinute)}-${minuteText(endMinute)}`,
        minuteText(handoffMinute),
        roundHours(Math.max(0, handoffMinute - startMinute)),
        roundHours(Math.max(0, endMinute - handoffMinute)),
      ];
    }
    styleBodyRow(row);
    row.getCell(7).numFmt = "0.00";
    row.getCell(8).numFmt = "0.00";
  });
  sheet.autoFilter = { from: "A4", to: "H4" };
}

async function buildScheduleExportWorkbook(
  entries,
  range,
  { generatedAt, actualSheets = [], controlShifts = [] } = {}
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "table-extraction-tool";
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.properties.date1904 = false;
  const generatedText = generatedAt || new Date().toISOString();
  addOverviewSheet(workbook, entries, range, generatedText);
  addActualOverviewSheet(workbook, entries, range, generatedText, actualSheets);
  addDetailSheet(workbook, entries, range, generatedText);
  addPlanActualComparisonSheet(workbook, entries, range, generatedText, actualSheets);
  addControlShiftSheet(workbook, range, generatedText, controlShifts);
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

module.exports = {
  buildScheduleExportWorkbook,
  formatExportFilename,
  normalizeExportRange,
};
