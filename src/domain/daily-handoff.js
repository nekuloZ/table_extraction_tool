function readValue(row, camelName, snakeName) {
  return row?.[camelName] ?? row?.[snakeName];
}

function minute(row, camelName, snakeName) {
  const value = Number(readValue(row, camelName, snakeName));
  return Number.isFinite(value) ? value : 0;
}

function operatorName(row) {
  return String(readValue(row, "operatorName", "operator_name") || "").trim();
}

function totalMinutes(rows) {
  return rows.reduce(
    (sum, row) => Math.max(0, minute(row, "endMinute", "end_minute") - minute(row, "startMinute", "start_minute")) + sum,
    0
  );
}

function splitMinutesByHandoff(rows, handoffMinute) {
  return rows.reduce(
    (total, row) => {
      const startMinute = minute(row, "startMinute", "start_minute");
      const endMinute = minute(row, "endMinute", "end_minute");
      const earlyEnd = Math.min(endMinute, handoffMinute);
      const lateStart = Math.max(startMinute, handoffMinute);
      total.early += Math.max(0, earlyEnd - startMinute);
      total.late += Math.max(0, endMinute - lateStart);
      return total;
    },
    { early: 0, late: 0 }
  );
}

function calculateAutoHandoff(scheduleEntries = []) {
  if (!scheduleEntries.length) return null;
  const sortedByStart = [...scheduleEntries].sort(
    (left, right) =>
      minute(left, "startMinute", "start_minute") -
      minute(right, "startMinute", "start_minute")
  );
  const sortedByEnd = [...scheduleEntries].sort(
    (left, right) =>
      minute(right, "endMinute", "end_minute") -
      minute(left, "endMinute", "end_minute")
  );
  const startMinute = minute(sortedByStart[0], "startMinute", "start_minute");
  const endMinute = minute(sortedByEnd[0], "endMinute", "end_minute");
  return {
    startMinute,
    endMinute,
    autoHandoffMinute: Math.floor((startMinute + endMinute) / 2),
    earlyOperator: operatorName(sortedByStart[0]),
    lateOperator: operatorName(sortedByEnd[0]),
    plannedMinutes: totalMinutes(scheduleEntries),
  };
}

function buildDailyHandoffReport({
  date,
  scheduleEntries = [],
  actualSheets = [],
  handoff = null,
} = {}) {
  const automatic = calculateAutoHandoff(scheduleEntries);
  if (!automatic) {
    return {
      date,
      status: "rest",
      message: "当天无排班，中控休息",
      automatic: null,
      effective: null,
      early: null,
      late: null,
      totals: { plannedMinutes: 0, actualMinutes: 0 },
    };
  }

  const overridden = Boolean(handoff?.overridden);
  const effective = {
    handoffMinute: (() => {
      const saved = Number(handoff?.handoff_minute ?? handoff?.handoffMinute);
      return Number.isFinite(saved) ? saved : automatic.autoHandoffMinute;
    })(),
    earlyOperator:
      String(handoff?.early_operator ?? handoff?.earlyOperator ?? automatic.earlyOperator),
    lateOperator:
      String(handoff?.late_operator ?? handoff?.lateOperator ?? automatic.lateOperator),
  };
  const actual = actualSheets.filter(
    (sheet) =>
      Boolean(readValue(sheet, "contextOverridden", "context_overridden")) &&
      String(readValue(sheet, "status", "status") || "") !== "not_started"
  );
  const plannedSplit = splitMinutesByHandoff(scheduleEntries, effective.handoffMinute);
  const actualSplit = splitMinutesByHandoff(actual, effective.handoffMinute);

  return {
    date,
    status: "scheduled",
    message: overridden ? "已使用人工交接覆盖" : "按排班自动计算交接",
    overridden,
    overrideReason: String(handoff?.override_reason ?? handoff?.overrideReason ?? ""),
    automatic: automatic,
    effective,
    early: {
      operatorName: effective.earlyOperator,
      plannedMinutes: plannedSplit.early,
      actualMinutes: actualSplit.early,
    },
    late: {
      operatorName: effective.lateOperator,
      plannedMinutes: plannedSplit.late,
      actualMinutes: actualSplit.late,
    },
    totals: {
      plannedMinutes: totalMinutes(scheduleEntries),
      actualMinutes: totalMinutes(actual),
    },
  };
}

module.exports = {
  buildDailyHandoffReport,
  calculateAutoHandoff,
  splitMinutesByHandoff,
};
