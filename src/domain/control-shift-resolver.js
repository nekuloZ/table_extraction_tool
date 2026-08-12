const {
  buildControlShiftReport,
  buildControlShiftReportFromShift,
  buildManualControlShiftReport,
} = require("./control-shift");

function controlShiftFromRecord(record) {
  if (!record) return null;
  return {
    startMinute: Number(record.startMinute ?? record.start_minute),
    endMinute: Number(record.endMinute ?? record.end_minute),
    handoffMinute: Number(record.handoffMinute ?? record.handoff_minute),
    earlyOperator: String(record.earlyOperator ?? record.early_operator ?? "").trim(),
    lateOperator: String(record.lateOperator ?? record.late_operator ?? "").trim(),
  };
}

function resolveControlShift({
  date,
  scheduleEntries = [],
  snapshot = null,
  override = null,
} = {}) {
  if (override) {
    return buildManualControlShiftReport({
      date,
      shift: controlShiftFromRecord(override),
    });
  }
  if (snapshot) {
    return buildControlShiftReportFromShift({
      date,
      shift: controlShiftFromRecord(snapshot),
    });
  }
  return buildControlShiftReport({ date, scheduleEntries });
}

module.exports = {
  controlShiftFromRecord,
  resolveControlShift,
};
