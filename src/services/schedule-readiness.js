const { addDays } = require("./schedule-core");
const { toShanghaiDate } = require("../db/time");
const { evaluateStreamerProductEligibility } = require("../domain/streamer-product-eligibility");

const SEVERITY_ORDER = Object.freeze({
  blocking: 0,
  warning: 1,
});

function dateFrom(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return toShanghaiDate(value);
  }
  return String(value || "").slice(0, 10);
}

function numberFrom(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function nonBlank(value) {
  return String(value || "").trim();
}

function isFutureScheduleEntry(entry, now = new Date()) {
  const entryDate = dateFrom(entry?.schedule_date ?? entry?.scheduleDate);
  const startMinute = Number(entry?.start_minute ?? entry?.startMinute);
  const referenceAt = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (
    !entryDate ||
    !Number.isInteger(startMinute) ||
    startMinute < 0 ||
    startMinute >= 1440 ||
    !Number.isFinite(referenceAt)
  ) {
    return false;
  }

  const shanghaiMidnight = Date.parse(`${entryDate}T00:00:00+08:00`);
  if (!Number.isFinite(shanghaiMidnight)) return false;
  return shanghaiMidnight + startMinute * 60_000 > referenceAt;
}

function datesInRange(from, to) {
  const dates = [];
  for (let date = from; date < to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function createIssue({
  ruleCode,
  severity,
  roomId,
  date,
  entryId = null,
  streamerId = null,
  message,
  action,
}) {
  return {
    issueKey:
      entryId === null
        ? `${ruleCode}:${roomId}:${date}`
        : `${ruleCode}:${entryId}`,
    ruleCode,
    severity,
    roomId,
    date,
    ...(entryId === null ? {} : { entryId }),
    ...(streamerId === null ? {} : { streamerId }),
    message,
    action,
  };
}

function compareIssues(left, right) {
  return (
    (SEVERITY_ORDER[left.severity] ?? 99) -
      (SEVERITY_ORDER[right.severity] ?? 99) ||
    String(left.date).localeCompare(String(right.date)) ||
    Number(left.roomId) - Number(right.roomId) ||
    Number(left.entryId ?? 0) - Number(right.entryId ?? 0) ||
    String(left.ruleCode).localeCompare(String(right.ruleCode))
  );
}

function evaluateScheduleReadiness(context = {}) {
  const room = context.room || null;
  const roomId = numberFrom(room?.slot_index ?? room?.slotIndex ?? context.roomId);
  const from = dateFrom(context.from);
  const to = dateFrom(context.to);
  const now = context.now || new Date();
  // 单房旧发送仍要求直播间自身配置群；多房发送由发送配置提供唯一群目标。
  const requireRoomTarget = context.requireRoomTarget !== false;
  const issues = [];

  if (!room || !roomId || !from || !to || from >= to) {
    return { isReady: false, issues };
  }

  const entries = Array.isArray(context.entries) ? context.entries : [];
  if (requireRoomTarget && !nonBlank(room.lark_chat_id ?? room.larkChatId)) {
    issues.push(
      createIssue({
        ruleCode: "LARK_TARGET_MISSING",
        severity: "blocking",
        roomId,
        date: from,
        message: "当前直播间未配置飞书目标",
        action: { type: "configure_room", roomId },
      })
    );
  }

  for (const entry of entries) {
    const entryId = numberFrom(entry.id);
    if (!entryId) continue;
    const entryDate = dateFrom(entry.schedule_date ?? entry.scheduleDate) || from;
    const streamerId = numberFrom(entry.streamer_id ?? entry.streamerId);
    const resolvedStreamerId = numberFrom(Object.hasOwn(entry, "streamer_id_resolved")
      ? entry.streamer_id_resolved : streamerId);
    const isFuture = isFutureScheduleEntry(entry, now);

    if (isFuture && !entry.cancelled_at && !entry.cancelledAt && !nonBlank(entry.account_name ?? entry.accountName)) {
      issues.push(
        createIssue({
          ruleCode: "ACCOUNT_MISSING",
          severity: "blocking",
          roomId,
          date: entryDate,
          entryId,
          message: "排班尚未指定直播账号",
          action: { type: "edit_schedule_entry", entryId },
        })
      );
    }

    if (isFuture && !entry.cancelled_at && !entry.cancelledAt) {
      const qualification = evaluateStreamerProductEligibility({
        room: {slotIndex: roomId, productId: room.product_id ?? room.productId},
        streamer: resolvedStreamerId ? {
          id: resolvedStreamerId,
          isActive: entry.streamer_is_active,
          cooperationStatus: entry.streamer_cooperation_status,
          productIds: entry.streamer_product_ids,
        } : null,
      });
      if (!qualification.eligible) {
        const ruleCode = qualification.reasonCode;
        const messages = {
          ROOM_PRODUCT_MISSING: "直播间未配置品，暂不可新排班或外发未来排班",
          STREAMER_NOT_FOUND: "排班主播身份待核对",
          STREAMER_ARCHIVED: "排班主播已归档",
          STREAMER_STATE_UNKNOWN: "排班主播录用状态待核对",
          STREAMER_PRODUCT_MISSING: "排班主播尚未分品",
          STREAMER_PRODUCT_INVALID: "排班主播的品配置无效",
          STREAMER_PRODUCT_MISMATCH: "排班主播的归属品与直播间不匹配",
        };
        issues.push(createIssue({
          ruleCode, severity: "blocking", roomId, date: entryDate, entryId,
          streamerId: resolvedStreamerId,
          message: messages[ruleCode] || "排班资格待核对",
          action: {type: "edit_schedule_entry", entryId},
        }));
      }
    }
  }

  const scopeGenerations = new Map(
    (context.scopeGenerations || []).map((row) => [
      dateFrom(row.schedule_date ?? row.scheduleDate),
      Number(row.generation || 0),
    ])
  );
  const latestShares = new Map(
    (context.latestShares || []).map((row) => [
      dateFrom(row.schedule_date ?? row.scheduleDate),
      Number(row.scope_generation ?? row.scopeGeneration ?? 0),
    ])
  );
  for (const date of datesInRange(from, to)) {
    const currentGeneration = scopeGenerations.get(date) || 0;
    const latestGeneration = latestShares.get(date);
    if (latestGeneration !== undefined && latestGeneration < currentGeneration) {
      issues.push(
        createIssue({
          ruleCode: "SHARE_VERSION_STALE",
          severity: "warning",
          roomId,
          date,
          message: "当前排班已变更，最近外发版本已过期",
          action: { type: "create_schedule_share", roomId, date },
        })
      );
    }
  }

  const deduplicated = [...new Map(issues.map((issue) => [issue.issueKey, issue])).values()]
    .sort(compareIssues);
  return {
    isReady: !deduplicated.some((issue) => issue.severity === "blocking"),
    issues: deduplicated,
  };
}

module.exports = {
  SEVERITY_ORDER,
  compareIssues,
  evaluateScheduleReadiness,
  isFutureScheduleEntry,
};
