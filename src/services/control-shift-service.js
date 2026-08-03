const { toShanghaiDate } = require("../db");
const { buildControlShiftReport } = require("../domain/control-shift");
const { addDays, normalizeDate, scheduleError } = require("./schedule-core");

const MAX_RANGE_DAYS = 42;

function rangeDays(startDate, endDate) {
  const days = [];
  for (let date = startDate; date < endDate; date = addDays(date, 1)) {
    days.push(date);
  }
  return days;
}

function validateRange(startValue, endValue) {
  const startDate = normalizeDate(startValue);
  const endDate = normalizeDate(endValue);
  if (endDate <= startDate) {
    throw scheduleError("中控排班范围结束日期必须晚于开始日期");
  }
  const days = rangeDays(startDate, endDate);
  if (days.length > MAX_RANGE_DAYS) {
    throw scheduleError("中控排班最多读取 42 天");
  }
  return { startDate, endDate, days };
}

function entryScheduleDate(entry) {
  const value = entry.schedule_date ?? entry.scheduleDate;
  return value instanceof Date ? toShanghaiDate(value) : normalizeDate(value);
}

function createControlShiftService({ scheduleRepository, now = () => new Date() }) {
  async function get(dateInput) {
    const date = normalizeDate(dateInput || toShanghaiDate(now()));
    const scheduleEntries = await scheduleRepository.listEntries(date);
    return buildControlShiftReport({ date, scheduleEntries });
  }

  return {
    get,

    async listRange(startValue, endValue) {
      const { startDate, endDate, days } = validateRange(startValue, endValue);
      const entries = scheduleRepository.listEntriesRange
        ? await scheduleRepository.listEntriesRange(startDate, endDate)
        : (await Promise.all(days.map((date) => scheduleRepository.listEntries(date)))).flat();
      const entriesByDate = entries.reduce((groups, entry) => {
        const date = entryScheduleDate(entry);
        if (!groups.has(date)) groups.set(date, []);
        groups.get(date).push(entry);
        return groups;
      }, new Map());

      return days.map((date) =>
        buildControlShiftReport({
          date,
          scheduleEntries: entriesByDate.get(date) || [],
        })
      );
    },
  };
}

module.exports = {
  createControlShiftService,
  validateRange,
};
