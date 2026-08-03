const { buildDailyHandoffReport, calculateAutoHandoff } = require("../domain/daily-handoff");
const { toShanghaiDate } = require("../db");
const { normalizeDate, scheduleError } = require("./schedule-core");

function normalizeOptionalMinute(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const minute = Number(value);
  if (!Number.isInteger(minute) || minute < 0 || minute > 2880) {
    throw scheduleError("交接时间无效");
  }
  return minute;
}

function normalizeName(value, fallback) {
  if (value === undefined || value === null) return fallback;
  return String(value).trim();
}

function createDailyHandoffService({
  repository,
  scheduleRepository,
  liveDataSheetRepository,
  now = () => new Date(),
}) {
  async function load(dateInput) {
    const date = normalizeDate(dateInput || toShanghaiDate(now()));
    const scheduleEntries = await scheduleRepository.listEntries(date);
    const automatic = calculateAutoHandoff(scheduleEntries);
    if (!automatic) {
      return buildDailyHandoffReport({ date, scheduleEntries });
    }
    const handoff = await repository.syncAutomatic({
      date,
      ...automatic,
    });
    const actualSheets = await liveDataSheetRepository.listByBusinessDate(date);
    return buildDailyHandoffReport({
      date,
      scheduleEntries,
      actualSheets,
      handoff,
    });
  }

  return {
    get(date) {
      return load(date);
    },

    async update(dateInput, input = {}) {
      const report = await load(dateInput);
      if (report.status === "rest") {
        throw scheduleError("当天无排班，不能设置中控交接", 404);
      }
      const handoffMinute = normalizeOptionalMinute(
        input.handoffMinute,
        report.effective.handoffMinute
      );
      if (
        handoffMinute < report.automatic.startMinute ||
        handoffMinute > report.automatic.endMinute
      ) {
        throw scheduleError("交接时间应在当天排班时段内");
      }
      const reason = String(input.reason || "").trim();
      if (!reason) throw scheduleError("请填写人工调整原因");
      const date = report.date;
      await repository.setOverride({
        date,
        handoffMinute,
        earlyOperator: normalizeName(input.earlyOperator, report.effective.earlyOperator),
        lateOperator: normalizeName(input.lateOperator, report.effective.lateOperator),
        reason,
      });
      return load(date);
    },

    async clear(dateInput) {
      const report = await load(dateInput);
      if (report.status === "rest") return report;
      await repository.clearOverride(report.date);
      return load(report.date);
    },
  };
}

module.exports = {
  createDailyHandoffService,
};
