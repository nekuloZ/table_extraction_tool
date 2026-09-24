const { toShanghaiDate } = require("../db/time");

const MATCH_BASES = new Set(["schedule_projection", "actual_confirmed"]);
const CAPTURE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function targetError(code, message) {
  const error = new Error(message);
  error.code = code;
  error.status = 409;
  error.expose = true;
  return error;
}

function normalizePositiveInteger(value, code = "PLUGIN_TARGET_INVALID") {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw targetError(code, "插件账号目标缺少有效标识");
  }
  return id;
}

function normalizeCapturedAt(value) {
  const capturedAt = new Date(value);
  if (!Number.isFinite(capturedAt.getTime())) {
    throw targetError("PLUGIN_TARGET_INVALID", "插件账号目标缺少有效采集时间");
  }
  return capturedAt;
}

function normalizeCaptureId(value) {
  const captureId = String(value || "").trim().toLowerCase();
  if (!CAPTURE_ID_PATTERN.test(captureId)) {
    throw targetError("PLUGIN_CAPTURE_INVALID", "插件采集缺少有效 captureId");
  }
  return captureId;
}

function assertCaptureFreshness(capturedAt, {
  now = new Date(),
  futureToleranceMs = 60 * 1000,
  maximumAgeMs = 2 * 60 * 60 * 1000,
} = {}) {
  const value = normalizeCapturedAt(capturedAt);
  const nowValue = normalizeCapturedAt(now);
  const delta = value.getTime() - nowValue.getTime();
  if (delta > futureToleranceMs) {
    throw targetError("PLUGIN_CAPTURE_STALE", "采集时间不能超过当前时间 1 分钟");
  }
  if (nowValue.getTime() - value.getTime() > maximumAgeMs) {
    throw targetError("PLUGIN_CAPTURE_STALE", "采集已超过可上传时限，请重新采集");
  }
  return value;
}

function sheetMatchBasis(sheet = {}) {
  return sheet.actual_interval_confirmed_at || sheet.actualIntervalConfirmedAt
    ? "actual_confirmed"
    : "schedule_projection";
}

function businessDateValue(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    // pg may parse a DATE column as a Date. Keep its calendar day instead of
    // String(date), which yields e.g. "Tue Sep 02" and drops valid candidates.
    return value.toISOString().slice(0, 10);
  }
  const normalized = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(normalized) ? normalized.slice(0, 10) : "";
}

function sheetTargetWindow(sheet = {}) {
  const businessDate = businessDateValue(sheet.business_date ?? sheet.businessDate);
  const startMinute = Number(sheet.start_minute ?? sheet.startMinute);
  const endMinute = Number(sheet.end_minute ?? sheet.endMinute);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(businessDate) ||
    !Number.isInteger(startMinute) ||
    !Number.isInteger(endMinute) ||
    startMinute < 0 ||
    endMinute <= startMinute
  ) {
    return null;
  }
  const base = new Date(`${businessDate}T00:00:00+08:00`);
  if (!Number.isFinite(base.getTime())) return null;
  return {
    startsAt: new Date(base.getTime() + startMinute * 60 * 1000),
    endsAt: new Date(base.getTime() + endMinute * 60 * 1000),
  };
}

function serializeCandidate(sheet = {}) {
  const interval = sheetTargetWindow(sheet);
  if (!interval) return null;
  const sheetId = Number(sheet.id);
  const revision = Number(sheet.revision);
  if (!Number.isSafeInteger(sheetId) || sheetId <= 0 || !Number.isSafeInteger(revision) || revision < 0) {
    return null;
  }
  const matchBasis = sheetMatchBasis(sheet);
  if (!MATCH_BASES.has(matchBasis)) return null;
  return {
    sheetId,
    revision,
    scheduleEntryId: Number(sheet.schedule_entry_id ?? sheet.scheduleEntryId) || null,
    roomId: Number(sheet.room_id ?? sheet.roomId) || null,
    roomName: String(sheet.room_name || sheet.roomName || ""),
    accountId: Number(sheet.account_id ?? sheet.accountId) || null,
    accountName: String(sheet.account_name || sheet.accountName || ""),
    businessDate: businessDateValue(sheet.business_date ?? sheet.businessDate),
    startMinute: Number(sheet.start_minute ?? sheet.startMinute),
    endMinute: Number(sheet.end_minute ?? sheet.endMinute),
    segmentNo: Number(sheet.segment_no ?? sheet.segmentNo) || 1,
    matchBasis,
    actualIntervalConfirmedAt:
      sheet.actual_interval_confirmed_at || sheet.actualIntervalConfirmedAt || null,
    startsAt: interval.startsAt.toISOString(),
    endsAt: interval.endsAt.toISOString(),
  };
}

function parsePageSessionTime(value) {
  const match = String(value || "").trim().match(
    /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/
  );
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "00"] = match;
  const parsed = new Date(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hour.padStart(2, "0")}:${minute}:${second}+08:00`);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function assertPageSessionForCandidate(pageSession, candidate, { required = false } = {}) {
  if (!pageSession && !required) return;
  const start = parsePageSessionTime(pageSession?.liveStartTime);
  const end = parsePageSessionTime(pageSession?.liveEndTime);
  const status = String(pageSession?.status || "");
  const targetStart = new Date(candidate?.startsAt || "");
  const targetEnd = new Date(candidate?.endsAt || "");
  if (!String(pageSession?.liveRoomId || "").trim() || !start ||
      !["live", "ended"].includes(status) || (status === "ended" && !end) ||
      !Number.isFinite(targetStart.getTime()) || !Number.isFinite(targetEnd.getTime())) {
    throw targetError("PAGE_SESSION_UNVERIFIED", "页面场次信息不足，不能自动写入数据单");
  }
  if (start.getTime() >= targetEnd.getTime() ||
      (end && end.getTime() <= targetStart.getTime())) {
    throw targetError("PAGE_SESSION_STALE", "页面场次与目标数据单时段不重叠，已停止自动写入");
  }
}

function sortCandidates(left, right) {
  return new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime() ||
    left.segmentNo - right.segmentNo ||
    left.sheetId - right.sheetId;
}

function candidatesForAccount({ accountId, sheets = [] } = {}) {
  const normalizedAccountId = normalizePositiveInteger(accountId);
  return (Array.isArray(sheets) ? sheets : [])
    .filter((sheet) => Number(sheet.account_id ?? sheet.accountId) === normalizedAccountId)
    .map(serializeCandidate)
    .filter(Boolean)
    .sort(sortCandidates);
}

function candidatesForCapture({ accountId, capturedAt, sheets = [] } = {}) {
  const captured = normalizeCapturedAt(capturedAt);
  return candidatesForAccount({ accountId, sheets })
    .filter((candidate) => {
      const startsAt = new Date(candidate.startsAt).getTime();
      const endsAt = new Date(candidate.endsAt).getTime();
      const capturedAtMs = captured.getTime();
      return startsAt <= capturedAtMs && capturedAtMs < endsAt;
    });
}

function targetDecision({ accountId, capturedAt, sheets = [] } = {}) {
  const candidates = candidatesForCapture({ accountId, capturedAt, sheets });
  return {
    accountId: normalizePositiveInteger(accountId),
    capturedAt: normalizeCapturedAt(capturedAt).toISOString(),
    businessDate: toShanghaiDate(normalizeCapturedAt(capturedAt)),
    status: candidates.length === 1 ? "auto_targeted" : "manual_required",
    candidates,
    ...(candidates.length === 1 ? { target: candidates[0] } : {}),
  };
}

module.exports = {
  MATCH_BASES,
  candidatesForAccount,
  candidatesForCapture,
  assertCaptureFreshness,
  assertPageSessionForCandidate,
  normalizeCaptureId,
  normalizeCapturedAt,
  normalizePositiveInteger,
  serializeCandidate,
  sheetMatchBasis,
  sheetTargetWindow,
  targetDecision,
  targetError,
};
