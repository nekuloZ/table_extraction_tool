const { toShanghaiDate } = require("../db");
const {
  buildControlShiftReport,
  buildControlShiftReportFromShift,
  buildManualControlShiftReport,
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

function storedScheduleDate(record) {
  const value = record.schedule_date ?? record.scheduleDate;
  return value instanceof Date ? toShanghaiDate(value) : normalizeDate(value);
}

function storedShift(record) {
  return {
    startMinute: Number(record.start_minute ?? record.startMinute),
    endMinute: Number(record.end_minute ?? record.endMinute),
    handoffMinute: Number(record.handoff_minute ?? record.handoffMinute),
    earlyOperator: String(record.early_operator ?? record.earlyOperator ?? ""),
    lateOperator: String(record.late_operator ?? record.lateOperator ?? ""),
  };
}

function manualShift(input = {}) {
  const startMinute = Number(input.startMinute ?? input.start_minute);
  const handoffMinute = Number(input.handoffMinute ?? input.handoff_minute);
  const endMinute = Number(input.endMinute ?? input.end_minute);
  const earlyOperator = String(input.earlyOperator ?? input.early_operator ?? "").trim();
  const lateOperator = String(input.lateOperator ?? input.late_operator ?? "").trim();

  if (![startMinute, handoffMinute, endMinute].every(Number.isInteger)) {
    throw scheduleError("中控班时间必须为整分钟");
  }
  if (startMinute < 0 || startMinute >= 1440 || endMinute > 2880) {
    throw scheduleError("中控班时间超出可用范围");
  }
  if (!(startMinute < handoffMinute && handoffMinute < endMinute)) {
    throw scheduleError("中控班开始、交接、结束时间必须依次递增");
  }
  if (!earlyOperator || !lateOperator) {
    throw scheduleError("请填写早班和晚班中控");
  }

  return { startMinute, handoffMinute, endMinute, earlyOperator, lateOperator };
}

function createControlShiftService({ scheduleRepository, now = () => new Date() }) {
  async function get(dateInput) {
    const date = normalizeDate(dateInput || toShanghaiDate(now()));
    if (scheduleRepository.listControlShiftOverrides) {
      const overrides = await scheduleRepository.listControlShiftOverrides(
        date,
        addDays(date, 1)
      );
      if (overrides[0]) {
        return buildManualControlShiftReport({
          date,
          shift: storedShift(overrides[0]),
        });
      }
    }
    if (scheduleRepository.listControlShiftSnapshots) {
      const snapshots = await scheduleRepository.listControlShiftSnapshots(
        date,
        addDays(date, 1)
      );
      if (snapshots[0]) {
        return buildControlShiftReportFromShift({
          date,
          shift: storedShift(snapshots[0]),
        });
      }
    }
    const scheduleEntries = await scheduleRepository.listEntries(date);
    return buildControlShiftReport({ date, scheduleEntries });
  }

  return {
    get,

    async getLatest(dateInput) {
      const date = normalizeDate(dateInput || toShanghaiDate(now()));
      const scheduleEntries = await scheduleRepository.listEntries(date);
      return buildControlShiftReport({ date, scheduleEntries });
    },

    async saveOverride(dateInput, input) {
      const date = normalizeDate(dateInput);
      const current = await get(date);
      if (!current.shift) {
        throw scheduleError("当天无排班，不能调整中控班次");
      }
      if (!scheduleRepository.upsertControlShiftOverride) {
        throw new Error("中控人工调整存储未启用");
      }
      const shift = manualShift(input);
      const record = await scheduleRepository.upsertControlShiftOverride({
        scheduleDate: date,
        ...shift,
      });
      return buildManualControlShiftReport({
        date,
        shift: storedShift(record || { scheduleDate: date, ...shift }),
      });
    },

    async resetOverride(dateInput) {
      const date = normalizeDate(dateInput);
      if (!scheduleRepository.removeControlShiftOverride) {
        throw new Error("中控人工调整存储未启用");
      }
      await scheduleRepository.removeControlShiftOverride(date);
      return get(date);
    },

    async listRange(startValue, endValue) {
      const { startDate, endDate, days } = validateRange(startValue, endValue);
      const [entries, snapshots, overrides] = await Promise.all([
        scheduleRepository.listEntriesRange
          ? scheduleRepository.listEntriesRange(startDate, endDate)
          : Promise.all(days.map((date) => scheduleRepository.listEntries(date))).then(
              (groups) => groups.flat()
            ),
        scheduleRepository.listControlShiftSnapshots
          ? scheduleRepository.listControlShiftSnapshots(startDate, endDate)
          : Promise.resolve([]),
        scheduleRepository.listControlShiftOverrides
          ? scheduleRepository.listControlShiftOverrides(startDate, endDate)
          : Promise.resolve([]),
      ]);
      const entriesByDate = entries.reduce((groups, entry) => {
        const date = entryScheduleDate(entry);
        if (!groups.has(date)) groups.set(date, []);
        groups.get(date).push(entry);
        return groups;
      }, new Map());
      const snapshotsByDate = new Map(
        snapshots.map((snapshot) => [storedScheduleDate(snapshot), snapshot])
      );
      const overridesByDate = new Map(
        overrides.map((override) => [storedScheduleDate(override), override])
      );

      return days.map((date) => {
        const override = overridesByDate.get(date);
        const snapshot = snapshotsByDate.get(date);
        return override
          ? buildManualControlShiftReport({
              date,
              shift: storedShift(override),
            })
          : snapshot
          ? buildControlShiftReportFromShift({
              date,
              shift: storedShift(snapshot),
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
  manualShift,
  validateRange,
};
