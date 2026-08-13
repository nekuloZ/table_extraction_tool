const { addDays, normalizeDate, scheduleError } = require("./schedule-core");
const { evaluateScheduleReadiness } = require("./schedule-readiness");
const { toShanghaiDate } = require("../db/time");

const MAX_RANGE_DAYS = 42;

function normalizeRoomId(value) {
  const roomId = Number(value);
  if (!Number.isInteger(roomId) || roomId < 1 || roomId > 5) {
    throw scheduleError("roomId 无效", 400, "INVALID_ROOM_ID");
  }
  return roomId;
}

function daysBetween(from, to) {
  return Math.round(
    (new Date(`${to}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) /
      (24 * 60 * 60 * 1000)
  );
}

function dateFrom(value) {
  return value instanceof Date && !Number.isNaN(value.getTime())
    ? toShanghaiDate(value)
    : String(value || "").slice(0, 10);
}

function generationForDate(scopeGenerations, date) {
  const row = (scopeGenerations || []).find(
    (item) => dateFrom(item.schedule_date) === date
  );
  return Number(row?.generation || 0);
}

function createScheduleReadinessService({
  repository,
  now = () => new Date(),
} = {}) {
  if (!repository?.loadContext) {
    throw new Error("schedule readiness service requires repository");
  }

  return {
    async get(input = {}) {
      const roomId = normalizeRoomId(input.roomId);
      const from = normalizeDate(input.from || input.date);
      const to = input.to ? normalizeDate(input.to) : addDays(from, 1);
      const rangeDays = daysBetween(from, to);
      if (rangeDays < 1 || rangeDays > MAX_RANGE_DAYS) {
        throw scheduleError(
          `readiness 查询范围必须为 1 到 ${MAX_RANGE_DAYS} 天`,
          400,
          "INVALID_READINESS_RANGE"
        );
      }
      const context = await repository.loadContext({ roomId, from, to });
      if (!context.room) throw scheduleError("直播间不存在", 404, "ROOM_NOT_FOUND");
      const readiness = evaluateScheduleReadiness({
        ...context,
        roomId,
        from,
        to,
        now: now(),
      });
      return {
        roomId,
        from,
        to,
        roomRevision: Number(context.room.revision || 0),
        scopeGeneration: generationForDate(context.scopeGenerations, from),
        entryCount: Array.isArray(context.entries) ? context.entries.length : 0,
        ...readiness,
      };
    },
  };
}

module.exports = {
  MAX_RANGE_DAYS,
  createScheduleReadinessService,
};
