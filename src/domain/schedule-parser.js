const ExcelJS = require("exceljs");

function cellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value;
  if (typeof value === "object") {
    if (value.result !== undefined) return cellText(value.result);
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || "").join("");
    }
    if (value.text !== undefined) return String(value.text);
  }
  return String(value).trim();
}

function normalizeText(value) {
  return String(value ?? "")
    .trim()
    .replace(/[：﹕]/g, ":")
    .replace(/[－—–~～至]/g, "-")
    .replace(/\s+/g, "");
}

function parseDateValue(value) {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  const match = normalizeText(value).match(
    /^(20\d{2})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/
  );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function timeToMinute(hour, minute) {
  const numericHour = Number(hour);
  const numericMinute = Number(minute);
  if (
    !Number.isInteger(numericHour) ||
    !Number.isInteger(numericMinute) ||
    numericHour < 0 ||
    numericHour > 24 ||
    numericMinute < 0 ||
    numericMinute > 59 ||
    (numericHour === 24 && numericMinute !== 0)
  ) {
    return null;
  }
  return numericHour * 60 + numericMinute;
}

function parseTimeRange(value) {
  const normalized = normalizeText(value);
  const match = normalized.match(
    /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/
  );
  if (!match) return null;
  const startMinute = timeToMinute(match[1], match[2]);
  let endMinute = timeToMinute(match[3], match[4]);
  if (
    startMinute === null ||
    endMinute === null ||
    startMinute === endMinute
  ) {
    return null;
  }
  if (endMinute < startMinute) endMinute += 1440;
  return { startMinute, endMinute };
}

function splitHosts(value) {
  return [
    ...new Set(
      String(value || "")
        .split(/[\/／、,，]+/)
        .map((part) => part.trim())
        .filter(Boolean)
    ),
  ];
}

function sameEntryContext(left, right) {
  return (
    left.scheduleDate === right.scheduleDate &&
    left.roomName === right.roomName &&
    left.endMinute === right.startMinute &&
    JSON.stringify(left.hostNames) === JSON.stringify(right.hostNames) &&
    left.accountName === right.accountName &&
    left.operatorName === right.operatorName &&
    left.notes === right.notes
  );
}

function mergeAdjacentEntries(entries) {
  const merged = [];
  for (const entry of entries) {
    const previous = merged[merged.length - 1];
    if (previous && sameEntryContext(previous, entry)) {
      previous.endMinute = entry.endMinute;
      continue;
    }
    merged.push({ ...entry, hostNames: [...entry.hostNames] });
  }
  return merged;
}

function findDate(rows) {
  for (const row of rows.slice(0, 6)) {
    for (const value of row) {
      const parsed = parseDateValue(value);
      if (parsed) return parsed;
    }
  }
  return null;
}

function findHeader(rows) {
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 12); rowIndex += 1) {
    const normalized = rows[rowIndex].map(normalizeText);
    const accountIndex = normalized.findIndex((value) =>
      /直播[账帳帐][号號]/.test(value)
    );
    const operatorIndex = normalized.findIndex((value) =>
      /直播运营/.test(value)
    );
    if (accountIndex >= 0 && operatorIndex >= 0) {
      const timeIndex =
        normalized.findIndex((value) => /^(时间|时段)$/.test(value)) >= 0
          ? normalized.findIndex((value) => /^(时间|时段)$/.test(value))
          : 0;
      const roomIndex =
        normalized.findIndex((value) => value.includes("直播间")) >= 0
          ? normalized.findIndex((value) => value.includes("直播间"))
          : Math.max(0, accountIndex - 1);
      return {
        rowIndex,
        timeIndex,
        roomIndex,
        accountIndex,
        operatorIndex,
      };
    }
  }
  return null;
}

function parseScheduleRows(rows, { sheetName = "" } = {}) {
  const scheduleDate = findDate(rows);
  const header = findHeader(rows);
  const errors = [];
  const warnings = [];
  if (!scheduleDate) errors.push("未找到排班日期");
  if (!header) errors.push("未找到“直播帐号 / 直播运营”表头");
  if (errors.length) {
    return { groups: [], errors, warnings };
  }

  const headerRow = rows[header.rowIndex];
  const headerRoom = String(headerRow[header.roomIndex] || "").trim();
  const roomName =
    (headerRoom.includes("直播间") && headerRoom) ||
    (sheetName && !/^Sheet\d+$/i.test(sheetName) ? sheetName : "") ||
    "未命名直播间";
  if (roomName === "未命名直播间") {
    warnings.push("直播间名称未识别，可在导入预览中修改");
  }

  const entries = [];
  for (let rowIndex = header.rowIndex + 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const range = parseTimeRange(row[header.timeIndex]);
    if (!range) continue;
    const hostText = String(row[header.roomIndex] || "").trim();
    const accountName = String(row[header.accountIndex] || "").trim();
    const operatorName = String(row[header.operatorIndex] || "").trim();
    if (!hostText && !accountName && !operatorName) continue;

    entries.push({
      scheduleDate,
      roomName,
      startMinute: range.startMinute,
      endMinute: range.endMinute,
      hostNames: splitHosts(hostText),
      accountName,
      operatorName,
      notes: "",
    });
  }

  if (!entries.length) errors.push("未找到包含排班内容的时间行");
  return {
    groups: entries.length
      ? [
          {
            scheduleDate,
            roomName,
            entries: mergeAdjacentEntries(entries),
          },
        ]
      : [],
    errors,
    warnings,
  };
}

function rowsFromWorksheet(worksheet) {
  const rows = [];
  worksheet.eachRow({ includeEmpty: true }, (row) => {
    const values = [];
    for (let column = 1; column <= worksheet.columnCount; column += 1) {
      values.push(cellText(row.getCell(column).value));
    }
    rows.push(values);
  });
  return rows;
}

function parseDelimitedText(text) {
  const lines = String(text || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  const delimiter = lines.some((line) => line.includes("\t")) ? "\t" : ",";
  return lines.map((line) => {
    if (delimiter === "\t") return line.split("\t");
    const values = [];
    let current = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (quoted && line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (character === "," && !quoted) {
        values.push(current);
        current = "";
      } else {
        current += character;
      }
    }
    values.push(current);
    return values;
  });
}

async function parseScheduleText(text) {
  return parseScheduleRows(parseDelimitedText(text));
}

async function parseScheduleFile(file) {
  if (!file?.buffer) {
    return { groups: [], errors: ["请选择排班文件"], warnings: [] };
  }
  const filename = String(file.originalname || "").toLowerCase();
  if (filename.endsWith(".csv")) {
    return parseScheduleText(file.buffer.toString("utf8"));
  }
  if (!filename.endsWith(".xlsx")) {
    return {
      groups: [],
      errors: ["仅支持 .xlsx 或 .csv 文件"],
      warnings: [],
    };
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file.buffer);
  const groups = [];
  const errors = [];
  const warnings = [];
  for (const worksheet of workbook.worksheets) {
    const parsed = parseScheduleRows(rowsFromWorksheet(worksheet), {
      sheetName: worksheet.name,
    });
    groups.push(...parsed.groups);
    errors.push(...parsed.errors.map((error) => `${worksheet.name}: ${error}`));
    warnings.push(
      ...parsed.warnings.map((warning) => `${worksheet.name}: ${warning}`)
    );
  }
  return { groups, errors, warnings };
}

module.exports = {
  mergeAdjacentEntries,
  normalizeText,
  parseDateValue,
  parseScheduleFile,
  parseScheduleRows,
  parseScheduleText,
  parseTimeRange,
  splitHosts,
};
