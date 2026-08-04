const { toShanghaiDate } = require("../db");
const {
  buildControlShiftReport,
  buildControlShiftReportFromShift,
} = require("../domain/control-shift");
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

function snapshotScheduleDate(snapshot) {
  const value = snapshot.schedule_date ?? snapshot.scheduleDate;
  return value instanceof Date ? toShanghaiDate(value) : normalizeDate(value);
}

function snapshotShift(snapshot) {
  return {
    startMinute: Number(snapshot.start_minute ?? snapshot.startMinute),
    endMinute: Number(snapshot.end_minute ?? snapshot.endMinute),
    handoffMinute: Number(snapshot.handoff_minute ?? snapshot.handoffMinute),
    earlyOperator: String(snapshot.early_operator ?? snapshot.earlyOperator ?? ""),
    lateOperator: String(snapshot.late_operator ?? snapshot.lateOperator ?? ""),
  };
}

function createControlShiftService({ scheduleRepository, now = () => new Date() }) {
  async function get(dateInput) {
    const date = normalizeDate(dateInput || toShanghaiDate(now()));
    if (scheduleRepository.listControlShiftSnapshots) {
      const snapshots = await scheduleRepository.listControlShiftSnapshots(
        date,
        addDays(date, 1)
      );
      if (snapshots[0]) {
        return buildControlShiftReportFromShift({
          date,
          shift: snapshotShift(snapshots[0]),
        });
      }
    }
    const scheduleEntries = await scheduleRepository.listEntries(date);
    return buildControlShiftReport({ date, scheduleEntries });
  }

  return {
    get,

    async listRange(startValue, endValue) {
      const { startDate, endDate, days } = validateRange(startValue, endValue);
      const [entries, snapshots] = await Promise.all([
        scheduleRepository.listEntriesRange
          ? scheduleRepository.listEntriesRange(startDate, endDate)
          : Promise.all(days.map((date) => scheduleRepository.listEntries(date))).then(
              (groups) => groups.flat()
            ),
        scheduleRepository.listControlShiftSnapshots
          ? scheduleRepository.listControlShiftSnapshots(startDate, endDate)
          : Promise.resolve([]),
      ]);
      const entriesByDate = entries.reduce((groups, entry) => {
        const date = entryScheduleDate(entry);
        if (!groups.has(date)) groups.set(date, []);
        groups.get(date).push(entry);
        return groups;
      }, new Map());
      const snapshotsByDate = new Map(
        snapshots.map((snapshot) => [snapshotScheduleDate(snapshot), snapshot])
      );

      return days.map((date) => {
        const snapshot = snapshotsByDate.get(date);
        return snapshot
          ? buildControlShiftReportFromShift({
              date,
              shift: snapshotShift(snapshot),
            })
          : buildControlShiftReport({
              date,
              scheduleEntries: entriesByDate.get(date) || [],
            });
      });
    },
  };
}

module.exports = {
  createControlShiftService,
  validateRange,
};
