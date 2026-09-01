const { toShanghaiDate } = require("../db/time");

const MATCH_BASES = new Set(["schedule_projection", "actual_confirmed"]);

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

function sheetMatchBasis(sheet = {}) {
  return sheet.actual_interval_confirmed_at || sheet.actualIntervalConfirmedAt
    ? "actual_confirmed"
    : "schedule_projection";
}

function sheetTargetWindow(sheet = {}) {
  const businessDate = String(sheet.business_date || sheet.businessDate || "").slice(0, 10);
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
    roomId: Number(sheet.room_id ?? sheet.roomId) || null,
    roomName: String(sheet.room_name || sheet.roomName || ""),
    accountId: Number(sheet.account_id ?? sheet.accountId) || null,
    accountName: String(sheet.account_name || sheet.accountName || ""),
    businessDate: String(sheet.business_date || sheet.businessDate || "").slice(0, 10),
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

function candidatesForCapture({ accountId, capturedAt, sheets = [] } = {}) {
  const normalizedAccountId = normalizePositiveInteger(accountId);
  const captured = normalizeCapturedAt(capturedAt);
  return (Array.isArray(sheets) ? sheets : [])
    .filter((sheet) => Number(sheet.account_id ?? sheet.accountId) === normalizedAccountId)
    .map(serializeCandidate)
    .filter(Boolean)
    .filter((candidate) => {
      const startsAt = new Date(candidate.startsAt).getTime();
      const endsAt = new Date(candidate.endsAt).getTime();
      const capturedAtMs = captured.getTime();
      return startsAt <= capturedAtMs && capturedAtMs < endsAt;
    })
    .sort((left, right) =>
      new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime() ||
      left.segmentNo - right.segmentNo ||
      left.sheetId - right.sheetId
    );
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
  candidatesForCapture,
  normalizeCapturedAt,
  normalizePositiveInteger,
  serializeCandidate,
  sheetMatchBasis,
  sheetTargetWindow,
  targetDecision,
  targetError,
};
