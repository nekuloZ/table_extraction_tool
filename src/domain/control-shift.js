const CONTROL_SHIFT_ASSIGNMENT = Object.freeze({
  earlyOperator: "陈豪",
  lateOperator: "陈欣怡",
});

function minute(row, camelName, snakeName) {
  const value = Number(row?.[camelName] ?? row?.[snakeName]);
  return Number.isFinite(value) ? value : 0;
}

function calculateControlShift(scheduleEntries = []) {
  if (!scheduleEntries.length) return null;

  const startMinute = Math.min(
    ...scheduleEntries.map((entry) => minute(entry, "startMinute", "start_minute"))
  );
  const endMinute = Math.max(
    ...scheduleEntries.map((entry) => minute(entry, "endMinute", "end_minute"))
  );

  return {
    startMinute,
    endMinute,
    handoffMinute: Math.floor((startMinute + endMinute) / 2),
    ...CONTROL_SHIFT_ASSIGNMENT,
  };
}

function buildControlShiftReportFromShift({ date, shift } = {}) {
  if (!shift) {
    return {
      date,
      status: "rest",
      message: "当天无排班，中控无需值班",
      shift: null,
    };
  }

  return {
    date,
    status: "scheduled",
    message: "按当天最早与最晚排班自动计算",
    shift,
  };
}

function buildControlShiftReport({ date, scheduleEntries = [] } = {}) {
  return buildControlShiftReportFromShift({
    date,
    shift: calculateControlShift(scheduleEntries),
  });
}

function buildManualControlShiftReport({ date, shift } = {}) {
  return {
    ...buildControlShiftReportFromShift({ date, shift }),
    isManual: true,
    message: "已按人工调整",
  };
}

module.exports = {
  CONTROL_SHIFT_ASSIGNMENT,
  buildControlShiftReport,
  buildControlShiftReportFromShift,
  buildManualControlShiftReport,
  calculateControlShift,
};
