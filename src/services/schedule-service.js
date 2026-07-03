const {
  parseScheduleFile,
  parseScheduleText,
  splitHosts,
} = require("../domain/schedule-parser");
const { toShanghaiDate } = require("../db");
const ExcelJS = require("exceljs");

function scheduleError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

function normalizeShareTarget(target) {
  if (!target) return {};
  if (typeof target === "string") {
    const chatId = target.trim();
    return chatId ? { chatId } : {};
  }
  const chatId = String(target.chatId || target.chat_id || "").trim();
  const receiveIdType = String(
    target.receiveIdType || target.receive_id_type || ""
  ).trim();
  return {
    ...(chatId ? { chatId } : {}),
    ...(receiveIdType ? { receiveIdType } : {}),
  };
}

function normalizeRoomTargetMap(targets = {}) {
  const entries =
    targets instanceof Map ? targets.entries() : Object.entries(targets || {});
  const map = new Map();
  for (const [roomName, target] of entries) {
    const normalizedRoomName = String(roomName || "").trim();
    const normalizedTarget = normalizeShareTarget(target);
    if (normalizedRoomName && normalizedTarget.chatId) {
      map.set(normalizedRoomName, normalizedTarget);
    }
  }
  return map;
}

function shareTargetKey(target = {}) {
  return `${target.receiveIdType || ""}:${target.chatId || ""}`;
}

const STREAMER_COOPERATION_STATUSES = new Set([
  "trialing",
  "full_time",
  "part_time",
]);

const LEGACY_STREAMER_COOPERATION_STATUS_MAP = new Map([
  ["trial_converted_full_time", "full_time"],
  ["trial_converted_part_time", "part_time"],
  ["trial_abandoned", "trialing"],
]);

const CONTROL_OPERATOR_OPTIONS = ["陈豪", "陈欣怡"];

function normalizeCooperationStatus(value) {
  const status = String(value || "full_time").trim();
  if (STREAMER_COOPERATION_STATUSES.has(status)) return status;
  return LEGACY_STREAMER_COOPERATION_STATUS_MAP.get(status) || "";
}

function isLegacyAbandonedStatus(value) {
  return String(value || "").trim() === "trial_abandoned";
}

function normalizeDate(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw scheduleError("排班日期格式应为 YYYY-MM-DD");
  }
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== text) {
    throw scheduleError("排班日期无效");
  }
  return text;
}

function normalizeOptionalDate(value, fieldName) {
  if (value === undefined || value === null || value === "") return "";
  try {
    return normalizeDate(value);
  } catch {
    throw scheduleError(`${fieldName}格式应为 YYYY-MM-DD`);
  }
}

function normalizeMinute(value, name, maximum = 1440) {
  const minute = Number(value);
  if (!Number.isInteger(minute) || minute < 0 || minute > maximum) {
    throw scheduleError(`${name}无效`);
  }
  return minute;
}

function normalizeOptionalMinute(value, name, maximum = 1440) {
  if (value === undefined || value === null || value === "") return null;
  return normalizeMinute(value, name, maximum);
}

function operatorHandoffInput(input) {
  const rawMinute = hasOwn(input, "operatorHandoffMinute")
    ? input.operatorHandoffMinute
    : input.operator_handoff_minute;
  return {
    minute: normalizeOptionalMinute(rawMinute, "接班时间", 2880),
    operatorName: String(
      input.handoffOperatorName || input.handoff_operator_name || ""
    ).trim(),
  };
}

function normalizeEntry(input, { source = "manual" } = {}) {
  const scheduleDate = normalizeDate(input.scheduleDate);
  const roomName = String(input.roomName || "").trim();
  const startMinute = normalizeMinute(input.startMinute, "开始时间");
  const endMinute = normalizeMinute(input.endMinute, "结束时间", 2880);
  if (!roomName) throw scheduleError("请填写直播间名称");
  if (startMinute >= 1440 || endMinute <= startMinute) {
    throw scheduleError("结束时间必须晚于开始时间");
  }
  if (endMinute - startMinute < 30) {
    throw scheduleError("单场直播至少 30 分钟");
  }
  if (endMinute - startMinute > 1440) {
    throw scheduleError("单场直播不能超过 24 小时");
  }
  const hostNames = Array.isArray(input.hostNames)
    ? [...new Set(input.hostNames.map((name) => String(name).trim()).filter(Boolean))]
    : splitHosts(input.hostNames);
  if (hostNames.length !== 1) {
    throw scheduleError("一条排班只能选择一位主播");
  }
  const accountName = String(input.accountName || "").trim();
  if (!accountName) throw scheduleError("请选择直播账号");
  const operatorName = String(input.operatorName || input.operator_name || "").trim();
  const handoff = operatorHandoffInput(input);
  if (handoff.minute !== null || handoff.operatorName) {
    if (!operatorName) throw scheduleError("请先选择原中控");
    if (handoff.minute === null) throw scheduleError("请填写接班时间");
    if (!handoff.operatorName) throw scheduleError("请选择接班中控");
    if (handoff.minute <= startMinute || handoff.minute >= endMinute) {
      throw scheduleError("接班时间必须在直播时段内");
    }
    if (handoff.operatorName === operatorName) {
      throw scheduleError("接班中控不能和原中控相同");
    }
  }

  return {
    scheduleDate,
    roomName,
    startMinute,
    endMinute,
    hostNames,
    accountName,
    operatorName,
    operatorHandoffMinute: handoff.minute,
    handoffOperatorName: handoff.operatorName,
    notes: String(input.notes || "").trim(),
    source,
  };
}

function normalizeBusinessDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value || "").slice(0, 10);
}

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addMonths(value, months) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

function daysBetween(startDate, endDate) {
  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

function minuteText(value) {
  const minute = Number(value);
  const day = Math.floor(minute / 1440);
  const withinDay = ((minute % 1440) + 1440) % 1440;
  const hour = Math.floor(withinDay / 60);
  const rest = withinDay % 60;
  const time = `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  return day > 0 ? `次日${time}` : time;
}

function formatOperatorText(entry) {
  const operatorName = String(entry.operatorName || "").trim();
  const handoffOperatorName = String(entry.handoffOperatorName || "").trim();
  const handoffMinute = Number(entry.operatorHandoffMinute);
  if (
    operatorName &&
    handoffOperatorName &&
    Number.isFinite(handoffMinute) &&
    handoffMinute > Number(entry.startMinute) &&
    handoffMinute < Number(entry.endMinute)
  ) {
    return [
      `${operatorName} ${minuteText(entry.startMinute)}-${minuteText(handoffMinute)}`,
      `${handoffOperatorName} ${minuteText(handoffMinute)}-${minuteText(entry.endMinute)}`,
    ].join(" / ");
  }
  return operatorName;
}

function weekdayText(dateText) {
  const day = new Date(`${dateText}T12:00:00Z`).getUTCDay();
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][day];
}

function sourceText(value) {
  return value === "import" ? "导入" : "手工";
}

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
    operator: formatOperatorText(entry) || "-",
    handoffTime:
      entry.operatorHandoffMinute === null || entry.operatorHandoffMinute === undefined
        ? "-"
        : minuteText(entry.operatorHandoffMinute),
    handoffOperator: entry.handoffOperatorName || "-",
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

function addOverviewSheet(workbook, entries, range, generatedAt) {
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
  const sheet = workbook.addWorksheet("排班总览", {
    views: [{ state: "frozen", xSplit: 1, ySplit: 9 }],
    properties: { tabColor: { argb: "FF1F4E79" } },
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
    "主播工时汇总",
    `范围：${range.label} ｜ 直播间：${range.roomName || "全部直播间"} ｜ 生成时间：${generatedAt}`,
    columns.length
  );
  const metrics = [
    ["主播人数", rows.length],
    ["排班场次", entries.length],
    ["直播间时长", `${Math.round(totalHours * 100) / 100} 小时`],
    ["主播工时合计", `${Math.round(allocatedHostHours * 100) / 100} 小时`],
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
    emptyRow.values = ["当前范围暂无排班"];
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
    { key: "operator", width: 32 },
    { key: "handoffTime", width: 12 },
    { key: "handoffOperator", width: 14 },
    { key: "notes", width: 24 },
    { key: "source", width: 10 },
  ];
  addTitle(
    sheet,
    "直播排班明细",
    `范围：${range.label} ｜ 直播间：${range.roomName || "全部直播间"} ｜ 生成时间：${generatedAt}`,
    15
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
    "中控安排",
    "接班时间",
    "接班中控",
    "备注",
    "录入",
  ];
  styleHeader(headerRow);
  const rows = detailRows(entries);
  if (!rows.length) {
    const emptyRow = sheet.getRow(5);
    emptyRow.values = ["当前范围暂无排班"];
    sheet.mergeCells(5, 1, 5, 15);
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
        item.operator,
        item.handoffTime,
        item.handoffOperator,
        item.notes,
        item.source,
      ];
      styleBodyRow(row);
      row.getCell(8).numFmt = "0.00";
    });
  }
  sheet.autoFilter = { from: "A4", to: "O4" };
}

async function buildScheduleExportWorkbook(entries, range, { generatedAt } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "table-extraction-tool";
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.properties.date1904 = false;
  const generatedText = generatedAt || new Date().toISOString();
  addOverviewSheet(workbook, entries, range, generatedText);
  addDetailSheet(workbook, entries, range, generatedText);
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function shanghaiDateTimeText(date = new Date()) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(date)
    .replace(/\//g, "-");
}

function visibleRangeForDate(entry, targetDate) {
  const dayOffset = daysBetween(entry.scheduleDate, targetDate);
  const startMinute =
    dayOffset === 0 ? Number(entry.startMinute) : 0;
  const endMinute = Math.min(
    1440,
    Number(entry.endMinute) - dayOffset * 1440
  );
  return {
    startMinute,
    endMinute,
    continuation: dayOffset > 0,
  };
}

function formatScheduleEntry(entry, targetDate) {
  const host = (entry.hostNames || []).join("、") || "未选主播";
  const operatorText = formatOperatorText(entry);
  const parts = [
    `主播：${host}`,
    entry.accountName ? `账号：${entry.accountName}` : null,
    operatorText ? `中控：${operatorText}` : null,
    entry.notes ? `备注：${entry.notes}` : null,
  ].filter(Boolean);
  return `${formatScheduleEntryTime(entry, targetDate)} ${parts.join(" | ")}`;
}

function formatScheduleEntryTime(entry, targetDate) {
  const isContinuation = entry.scheduleDate !== targetDate;
  const prefix = isContinuation ? "接上日 " : "";
  return `${prefix}${minuteText(entry.startMinute)}-${minuteText(
    entry.endMinute
  )}`;
}

function sortedDayScheduleEntries(scheduleDate, entries) {
  return [...entries].sort((left, right) => {
    const byRoom = String(left.roomName || "").localeCompare(
      String(right.roomName || ""),
      "zh-Hans-CN"
    );
    if (byRoom !== 0) return byRoom;
    const leftRange = visibleRangeForDate(left, scheduleDate);
    const rightRange = visibleRangeForDate(right, scheduleDate);
    return (
      leftRange.startMinute - rightRange.startMinute ||
      String(left.scheduleDate || "").localeCompare(
        String(right.scheduleDate || "")
      ) ||
      Number(left.id || 0) - Number(right.id || 0)
    );
  });
}

function groupDayScheduleEntries(scheduleDate, entries) {
  const sorted = sortedDayScheduleEntries(scheduleDate, entries);
  const groups = [];
  let current = null;
  for (const entry of sorted) {
    if (!current || current.roomName !== entry.roomName) {
      current = {
        roomName: entry.roomName || "未命名直播间",
        entries: [],
      };
      groups.push(current);
    }
    current.entries.push(entry);
  }
  return groups;
}

function formatDayScheduleMessage(scheduleDate, entries) {
  const groups = groupDayScheduleEntries(scheduleDate, entries);
  const lines = [`${scheduleDate} 直播排班`];
  if (!groups.length) {
    lines.push("", "暂无排班。");
    return lines.join("\n");
  }

  for (const group of groups) {
    lines.push("", `【${group.roomName}】`);
    for (const entry of group.entries) {
      lines.push(formatScheduleEntry(entry, scheduleDate));
    }
  }
  return lines.join("\n");
}

function scheduleEntryCardCells(entry, targetDate) {
  return [
    formatScheduleEntryTime(entry, targetDate),
    (entry.hostNames || []).join("、") || "未选主播",
    entry.accountName || "-",
    formatOperatorText(entry) || "-",
    entry.notes || "-",
  ];
}

function scheduleTableCell(content, weight) {
  return {
    tag: "column",
    width: "weighted",
    weight,
    vertical_align: "top",
    elements: [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: String(content || "-"),
        },
      },
    ],
  };
}

function scheduleTableRow(cells, { header = false } = {}) {
  const weights = [4, 3, 2, 2, 3];
  return {
    tag: "column_set",
    flex_mode: "none",
    background_style: header ? "grey" : "default",
    columns: cells.map((cell, index) =>
      scheduleTableCell(header ? `**${cell}**` : cell, weights[index] || 1)
    ),
  };
}

function formatDayScheduleCard(scheduleDate, entries) {
  const groups = groupDayScheduleEntries(scheduleDate, entries);
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0);
  const elements = [
    {
      tag: "div",
      text: {
        tag: "lark_md",
        content: `**共 ${count} 场 · ${groups.length} 个直播间**`,
      },
    },
  ];

  if (!groups.length) {
    elements.push({
      tag: "div",
      text: {
        tag: "lark_md",
        content: "今日暂无直播排班。",
      },
    });
  }

  for (const group of groups) {
    elements.push({ tag: "hr" });
    elements.push({
      tag: "div",
      text: {
        tag: "lark_md",
        content: `**${group.roomName}**`,
      },
    });
    elements.push(
      scheduleTableRow(["时段", "主播", "账号", "中控", "备注"], {
        header: true,
      })
    );
    for (const entry of group.entries) {
      elements.push(scheduleTableRow(scheduleEntryCardCells(entry, scheduleDate)));
    }
  }

  return {
    config: {
      wide_screen_mode: true,
    },
    header: {
      template: "blue",
      title: {
        tag: "plain_text",
        content: `${scheduleDate} 直播排班`,
      },
    },
    elements,
  };
}

function serializeEntry(row) {
  return {
    id: Number(row.id),
    scheduleDate: normalizeBusinessDate(
      row.schedule_date || row.scheduleDate
    ),
    roomName: row.room_name || row.roomName || "",
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    hostNames: Array.isArray(row.host_names || row.hostNames)
      ? row.host_names || row.hostNames
      : [],
    accountName: row.account_name || row.accountName || "",
    operatorName: row.operator_name || row.operatorName || "",
    operatorHandoffMinute:
      row.operator_handoff_minute ?? row.operatorHandoffMinute ?? null,
    handoffOperatorName:
      row.handoff_operator_name || row.handoffOperatorName || "",
    notes: row.notes || "",
    source: row.source || "manual",
  };
}

function serializeRoom(row) {
  return {
    slotIndex: Number(row.slot_index ?? row.slotIndex),
    name: String(row.name || ""),
    larkChatId: String(row.lark_chat_id || row.larkChatId || ""),
  };
}

function normalizeLarkChatId(value) {
  const chatId = String(value || "").trim();
  if (chatId.length > 160) {
    throw scheduleError("飞书群 chat_id 不能超过 160 个字符");
  }
  return chatId;
}

function normalizeRoomPatch(input) {
  const patch =
    input && typeof input === "object" && !Array.isArray(input)
      ? input
      : { name: input };
  const hasName = hasOwn(patch, "name");
  const hasLarkChatId = hasOwn(patch, "larkChatId") || hasOwn(patch, "lark_chat_id");
  const next = {
    hasName,
    hasLarkChatId,
  };
  if (hasName) {
    next.name = String(patch.name || "").trim();
    if (!next.name) throw scheduleError("直播间名称不能为空");
    if (next.name.length > 40) {
      throw scheduleError("直播间名称不能超过 40 个字符");
    }
  }
  if (hasLarkChatId) {
    next.larkChatId = normalizeLarkChatId(
      hasOwn(patch, "larkChatId") ? patch.larkChatId : patch.lark_chat_id
    );
  }
  if (!hasName && !hasLarkChatId) {
    throw scheduleError("请填写直播间名称或飞书群 chat_id");
  }
  return next;
}

function normalizeRoomNames(value) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.map((name) => String(name || "").trim()).filter(Boolean)
    ),
  ];
}

function serializeStreamer(row) {
  const rawCooperationStatus =
    row.cooperation_status || row.cooperationStatus || "full_time";
  const cooperationStatus = normalizeCooperationStatus(rawCooperationStatus);
  return {
    id: Number(row.id),
    name: String(row.name || ""),
    roomNames: normalizeRoomNames(row.room_names || row.roomNames),
    cooperationStatus: cooperationStatus || "full_time",
    startedOn: normalizeBusinessDate(row.started_on || row.startedOn || ""),
    trialStartedOn: normalizeBusinessDate(
      row.trial_started_on || row.trialStartedOn || ""
    ),
    notes: String(row.notes || ""),
    isActive: isLegacyAbandonedStatus(rawCooperationStatus)
      ? false
      : Boolean(row.is_active ?? row.isActive),
  };
}

function normalizeStreamer(input, { defaultActive = true } = {}) {
  const name = String(input?.name || "").trim();
  if (!name) throw scheduleError("主播名称不能为空");
  if (name.length > 40) {
    throw scheduleError("主播名称不能超过 40 个字符");
  }
  const rawCooperationStatus = String(
    input?.cooperationStatus || "full_time"
  ).trim();
  const cooperationStatus = normalizeCooperationStatus(rawCooperationStatus);
  if (!cooperationStatus) {
    throw scheduleError("主播合作阶段无效");
  }
  const notes = String(input?.notes || "").trim();
  if (notes.length > 200) {
    throw scheduleError("主播备注不能超过 200 个字符");
  }
  const isLegacyAbandoned = isLegacyAbandonedStatus(rawCooperationStatus);
  return {
    name,
    roomNames: normalizeRoomNames(input?.roomNames),
    cooperationStatus,
    startedOn: normalizeOptionalDate(input?.startedOn, "合作开始日期"),
    trialStartedOn: normalizeOptionalDate(input?.trialStartedOn, "试播日期"),
    notes,
    isActive: isLegacyAbandoned
      ? false
      : input?.isActive === undefined
        ? defaultActive
        : Boolean(input.isActive),
  };
}

function roomNameSet(rows) {
  return new Set(
    (rows || []).map((row) => String(row.name || "").trim()).filter(Boolean)
  );
}

function validateGroup(group) {
  const scheduleDate = normalizeDate(group.scheduleDate);
  const roomName = String(group.roomName || "").trim();
  if (!roomName) throw scheduleError("导入数据缺少直播间名称");
  const entries = (group.entries || [])
    .map((entry) =>
      normalizeEntry(
        {
          ...entry,
          scheduleDate,
          roomName,
        },
        { source: "import" }
      )
    )
    .sort((a, b) => a.startMinute - b.startMinute);
  if (!entries.length) throw scheduleError("导入数据没有有效排班");
  for (let index = 1; index < entries.length; index += 1) {
    if (entries[index].startMinute < entries[index - 1].endMinute) {
      throw scheduleError(
        `${roomName} 存在重叠时段，请先修正导入预览`
      );
    }
  }
  return { scheduleDate, roomName, entries };
}

function createScheduleService({
  repository,
  now = () => new Date(),
  larkMessenger = null,
  scheduleRoomTargets = {},
}) {
  const roomTargetMap = normalizeRoomTargetMap(scheduleRoomTargets);

  async function prepareStreamer(input, options = {}) {
    const streamer = normalizeStreamer(input, options);
    if (!repository.listRooms) return streamer;

    const rooms = await repository.listRooms();
    const allowedRooms = roomNameSet(rooms);
    if (!streamer.roomNames.length) {
      streamer.roomNames = [...allowedRooms];
    }
    const invalidRooms = streamer.roomNames.filter(
      (roomName) => !allowedRooms.has(roomName)
    );
    if (invalidRooms.length) {
      throw scheduleError(`直播间不存在：${invalidRooms.join("、")}`);
    }
    return streamer;
  }

  async function validateReferences(entry, { allowedInactiveNames = [] } = {}) {
    if (repository.findRoomByName) {
      const room = await repository.findRoomByName(entry.roomName);
      if (!room) {
        throw scheduleError("请选择已配置的直播间");
      }
    }
    if (entry.hostNames.length && repository.findStreamersByNames) {
      const streamers = await repository.findStreamersByNames(entry.hostNames);
      const activeStreamers = streamers.filter(
        (streamer) =>
          (streamer.is_active ?? streamer.isActive) &&
          !isLegacyAbandonedStatus(
            streamer.cooperation_status ?? streamer.cooperationStatus
          )
      );
      const activeNames = new Set(
        activeStreamers.map((streamer) => String(streamer.name).toLowerCase())
      );
      const allowedNames = new Set(
        allowedInactiveNames.map((name) => String(name).toLowerCase())
      );
      const invalidNames = entry.hostNames.filter(
        (name) =>
          !activeNames.has(name.toLowerCase()) &&
          !allowedNames.has(name.toLowerCase())
      );
      if (invalidNames.length) {
        throw scheduleError(
          `主播未录入或未录用/已归档：${invalidNames.join("、")}`
        );
      }
      const roomMatchedNames = new Set(
        activeStreamers
          .filter((streamer) => {
            const roomNames = normalizeRoomNames(
              streamer.room_names || streamer.roomNames
            );
            return (
              roomNames.length === 0 ||
              roomNames.includes(entry.roomName) ||
              allowedNames.has(String(streamer.name).toLowerCase())
            );
          })
          .map((streamer) => String(streamer.name).toLowerCase())
      );
      const roomMismatchNames = entry.hostNames.filter(
        (name) =>
          !roomMatchedNames.has(name.toLowerCase()) &&
          !allowedNames.has(name.toLowerCase())
      );
      if (roomMismatchNames.length) {
        throw scheduleError(
          `主播不属于当前直播间：${roomMismatchNames.join("、")}`
        );
      }
    }
  }

  return {
    async listRooms() {
      return (await repository.listRooms()).map(serializeRoom);
    },

    async renameRoom(slotValue, roomPatch) {
      const slotIndex = Number(slotValue);
      if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 5) {
        throw scheduleError("直播间序号无效");
      }
      const patch = normalizeRoomPatch(roomPatch);
      if (patch.hasName) {
        const existing = await repository.findRoomByName(patch.name);
        if (existing && Number(existing.slot_index) !== slotIndex) {
          throw scheduleError("该直播间名称已被使用");
        }
      }
      const update = {};
      if (patch.hasName) update.name = patch.name;
      if (patch.hasLarkChatId) update.larkChatId = patch.larkChatId;
      const room = repository.updateRoom
        ? await repository.updateRoom(slotIndex, update)
        : await repository.renameRoom(slotIndex, patch.name);
      if (!room) throw scheduleError("直播间不存在", 404);
      return serializeRoom(room);
    },

    async listStreamers() {
      return (await repository.listStreamers()).map(serializeStreamer);
    },

    async listOperators() {
      return CONTROL_OPERATOR_OPTIONS;
    },

    async createStreamer(input) {
      const streamer = await prepareStreamer(input);
      const existing = await repository.findStreamerByName(streamer.name);
      if (existing) throw scheduleError("主播名称已存在");
      return serializeStreamer(await repository.createStreamer(streamer));
    },

    async updateStreamer(id, input) {
      const existing = await repository.getStreamer(id);
      if (!existing) throw scheduleError("主播不存在", 404);
      const streamer = await prepareStreamer(input, {
        defaultActive: Boolean(existing.is_active ?? existing.isActive),
      });
      const duplicate = await repository.findStreamerByName(streamer.name);
      if (duplicate && Number(duplicate.id) !== Number(id)) {
        throw scheduleError("主播名称已存在");
      }
      const updated = await repository.updateStreamer(
        id,
        streamer,
        existing.name
      );
      if (!updated) throw scheduleError("主播不存在", 404);
      return serializeStreamer(updated);
    },

    async removeStreamer(id) {
      if (await repository.isStreamerUsed(id)) {
        throw scheduleError("主播已用于排班，请归档而不是删除");
      }
      const removed = await repository.deleteStreamer(id);
      if (!removed) throw scheduleError("主播不存在", 404);
      return { id: Number(removed.id) };
    },

    async listDay(scheduleDate = toShanghaiDate(now())) {
      const date = normalizeDate(scheduleDate);
      return (await repository.listEntries(date)).map(serializeEntry);
    },

    async shareDay(input = {}) {
      const date = normalizeDate(input?.date || toShanghaiDate(now()));
      const roomName = String(input?.roomName || input?.room_name || "").trim();
      if (
        !larkMessenger?.sendInteractiveMessage &&
        !larkMessenger?.sendTextMessage
      ) {
        throw scheduleError("未配置飞书发送服务", 503);
      }
      const rows = await repository.listEntries(date);
      const entries = rows
        .map(serializeEntry)
        .filter((entry) => !roomName || entry.roomName === roomName);
      const manualTarget = normalizeShareTarget(input?.target);
      const buckets = [];

      if (manualTarget.chatId || !entries.length) {
        buckets.push({
          entries,
          rooms: groupDayScheduleEntries(date, entries).map(
            (group) => group.roomName
          ),
          target: manualTarget,
        });
      } else {
        const bucketMap = new Map();
        for (const group of groupDayScheduleEntries(date, entries)) {
          const target = roomTargetMap.get(group.roomName) || {};
          const key = shareTargetKey(target);
          if (!bucketMap.has(key)) {
            bucketMap.set(key, {
              entries: [],
              rooms: [],
              target,
            });
          }
          const bucket = bucketMap.get(key);
          bucket.entries.push(...group.entries);
          bucket.rooms.push(group.roomName);
        }
        buckets.push(...bucketMap.values());
      }

      const deliveries = [];
      for (const bucket of buckets) {
        const text = formatDayScheduleMessage(date, bucket.entries);
        const card = formatDayScheduleCard(date, bucket.entries);
        const sent = larkMessenger.sendInteractiveMessage
          ? await larkMessenger.sendInteractiveMessage({
              chatId: bucket.target.chatId,
              receiveIdType: bucket.target.receiveIdType,
              card,
            })
          : await larkMessenger.sendTextMessage({
              chatId: bucket.target.chatId,
              receiveIdType: bucket.target.receiveIdType,
              text,
            });
        deliveries.push({
          count: bucket.entries.length,
          rooms: bucket.rooms,
          text,
          card,
          target: {
            type: "feishu",
            chatId: sent.chatId || bucket.target.chatId || null,
            receiveIdType:
              sent.receiveIdType || bucket.target.receiveIdType || "chat_id",
          },
          messageId: sent.messageId || null,
        });
      }
      const primaryDelivery = deliveries[0] || {};
      return {
        date,
        roomName: roomName || null,
        count: entries.length,
        sentCount: deliveries.length,
        text: primaryDelivery.text || formatDayScheduleMessage(date, entries),
        card: primaryDelivery.card || formatDayScheduleCard(date, entries),
        target: primaryDelivery.target || null,
        messageId: primaryDelivery.messageId || null,
        deliveries,
      };
    },

    async exportExcel(input = {}) {
      const current = now();
      const range = normalizeExportRange(input, current);
      if (
        range.roomName &&
        repository.findRoomByName &&
        !(await repository.findRoomByName(range.roomName))
      ) {
        throw scheduleError("请选择已配置的直播间");
      }
      if (!repository.listEntriesRange) {
        throw scheduleError("当前存储层不支持排班导出", 503);
      }
      const entries = (
        await repository.listEntriesRange(
          range.startDate,
          range.endExclusiveDate,
          range.roomName
        )
      ).map(serializeEntry);
      const buffer = await buildScheduleExportWorkbook(entries, range, {
        generatedAt: shanghaiDateTimeText(current),
      });
      return {
        filename: formatExportFilename(range),
        buffer,
        count: entries.length,
        range,
      };
    },

    async listWeek(startValue, roomValue) {
      const startDate = normalizeDate(startValue);
      const roomName = String(roomValue || "").trim();
      if (!roomName) throw scheduleError("请选择直播间");
      if (repository.findRoomByName && !(await repository.findRoomByName(roomName))) {
        throw scheduleError("请选择已配置的直播间");
      }
      const endDate = addDays(startDate, 7);
      return (
        await repository.listWeekEntries(startDate, endDate, roomName)
      ).map(serializeEntry);
    },

    previewText(text) {
      if (!String(text || "").trim()) {
        throw scheduleError("请粘贴排班表内容");
      }
      return parseScheduleText(text);
    },

    previewFile(file) {
      return parseScheduleFile(file);
    },

    async importGroups(groups) {
      if (!Array.isArray(groups) || !groups.length) {
        throw scheduleError("没有可导入的排班数据");
      }
      const imported = [];
      for (const groupInput of groups) {
        const group = validateGroup(groupInput);
        for (const entry of group.entries) {
          await validateReferences(entry);
        }
        const rows = await repository.replaceGroup(group);
        imported.push({
          scheduleDate: group.scheduleDate,
          roomName: group.roomName,
          count: rows.length,
        });
      }
      return imported;
    },

    async create(input) {
      const entry = normalizeEntry(input);
      await validateReferences(entry);
      const overlap = await repository.findOverlap(entry);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }
      return serializeEntry(await repository.createEntry(entry));
    },

    async update(id, input) {
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      const entry = normalizeEntry(input);
      await validateReferences(entry, {
        allowedInactiveNames: serializeEntry(existing).hostNames,
      });
      const overlap = await repository.findOverlap(entry, id);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }
      return serializeEntry(await repository.updateEntry(id, entry));
    },

    async remove(id) {
      const removed = await repository.deleteEntry(id);
      if (!removed) throw scheduleError("排班记录不存在", 404);
      return { id: Number(removed.id) };
    },

    async copyDay(input) {
      const sourceDate = normalizeDate(input?.sourceDate);
      const targetDate = normalizeDate(input?.targetDate);
      if (sourceDate === targetDate) {
        throw scheduleError("来源日期和目标日期不能相同");
      }
      const rows = await repository.copyDay(sourceDate, targetDate);
      if (!rows.length) {
        throw scheduleError("来源日期没有可复制的排班");
      }
      const entries = rows.map(serializeEntry);
      return {
        sourceDate,
        targetDate,
        count: entries.length,
        entries,
      };
    },

    async copyWeek(input) {
      const sourceStart = normalizeDate(input?.sourceStart);
      const targetStart = normalizeDate(input?.targetStart);
      if (sourceStart === targetStart) {
        throw scheduleError("来源周和目标周不能相同");
      }
      if (targetStart !== addDays(sourceStart, 7)) {
        throw scheduleError("目标周必须紧接来源周");
      }
      const rows = await repository.copyWeek(sourceStart, targetStart);
      if (!rows.length) {
        throw scheduleError("上一周没有可复制的排班");
      }
      return {
        sourceStart,
        targetStart,
        count: rows.length,
        entries: rows.map(serializeEntry),
      };
    },
  };
}

module.exports = {
  createScheduleService,
  formatOperatorText,
  normalizeEntry,
  scheduleError,
  serializeEntry,
  serializeRoom,
  serializeStreamer,
  STREAMER_COOPERATION_STATUSES,
  validateGroup,
};
