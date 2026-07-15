(function initLiveDashboardSubmission(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardSubmission = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardSubmission() {
  const FINAL_SNAPSHOT_MAX_AGE_MS = 5 * 60 * 1000;
  const SCHEDULE_FINALIZE_RECOVERY_MS = 2 * 60 * 60 * 1000;

  function normalizeText(value) {
    return String(value || "").trim();
  }

  function scheduleEntryEndAt(entry = {}) {
    const scheduleDate = normalizeText(entry.scheduleDate || entry.schedule_date).slice(0, 10);
    const endMinute = Number(entry.endMinute ?? entry.end_minute);
    if (!scheduleDate || !Number.isFinite(endMinute) || endMinute < 0) return null;
    return new Date(new Date(`${scheduleDate}T00:00:00+08:00`).getTime() + endMinute * 60 * 1000);
  }

  function scheduleEntryStartAt(entry = {}) {
    const scheduleDate = normalizeText(entry.scheduleDate || entry.schedule_date).slice(0, 10);
    const startMinute = Number(entry.startMinute ?? entry.start_minute);
    if (!scheduleDate || !Number.isFinite(startMinute) || startMinute < 0) return null;
    return new Date(new Date(`${scheduleDate}T00:00:00+08:00`).getTime() + startMinute * 60 * 1000);
  }

  function matchingSchedules(entries = [], { roomName = "", accountName = "" } = {}) {
    const room = normalizeText(roomName);
    const account = normalizeText(accountName);
    return (Array.isArray(entries) ? entries : [])
      .filter((entry) => normalizeText(entry.roomName || entry.room_name) === room)
      .filter((entry) => normalizeText(entry.accountName || entry.account_name) === account)
      .map((entry) => ({
        ...entry,
        startAt: scheduleEntryStartAt(entry),
        endAt: scheduleEntryEndAt(entry),
      }))
      .filter((entry) => entry.startAt && entry.endAt && Number.isInteger(Number(entry.id)))
      .sort((left, right) => left.endAt.getTime() - right.endAt.getTime());
  }

  function currentSchedule(entries = [], scope = {}, now = new Date()) {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    return matchingSchedules(entries, scope).find((entry) => {
      return entry.startAt.getTime() <= nowMs && nowMs < entry.endAt.getTime();
    }) || null;
  }

  function nextSchedule(entries = [], scope = {}, now = new Date()) {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    return matchingSchedules(entries, scope).find((entry) => entry.startAt.getTime() > nowMs) || null;
  }

  function dueSchedules(entries = [], scope = {}, now = new Date(), graceMs = FINAL_SNAPSHOT_MAX_AGE_MS) {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    return matchingSchedules(entries, scope).filter((entry) => {
      const delta = nowMs - entry.endAt.getTime();
      return delta >= 0 && delta <= graceMs;
    });
  }

  function recoverableSchedules(
    entries = [],
    scope = {},
    now = new Date(),
    recoveryMs = SCHEDULE_FINALIZE_RECOVERY_MS
  ) {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    return matchingSchedules(entries, scope).filter((entry) => {
      const delta = nowMs - entry.endAt.getTime();
      return delta >= 0 && delta <= recoveryMs;
    });
  }

  function submissionKey({ scheduleEntryId, liveRoomId = "", liveStartTime = "" } = {}) {
    return [Number(scheduleEntryId) || "", normalizeText(liveRoomId), normalizeText(liveStartTime)].join("|");
  }

  function isSnapshotFresh(state = {}, now = new Date(), maxAgeMs = FINAL_SNAPSHOT_MAX_AGE_MS) {
    const lastSeenAt = new Date(state.lastSeenAt || state.snapshot?.capturedAt || "").getTime();
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    return Number.isFinite(lastSeenAt) && Number.isFinite(nowMs) && nowMs - lastSeenAt <= maxAgeMs;
  }

  function parseShanghaiDateTime(value) {
    const match = normalizeText(value).match(
      /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/
    );
    if (!match) return null;
    const [, year, month, day, hour, minute, second = "00"] = match;
    const iso =
      year +
      "-" +
      month.padStart(2, "0") +
      "-" +
      day.padStart(2, "0") +
      "T" +
      hour.padStart(2, "0") +
      ":" +
      minute +
      ":" +
      second +
      "+08:00";
    const parsed = new Date(iso);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  function sessionEndedAt(session = {}) {
    return parseShanghaiDateTime(session.liveEndTime)?.toISOString() || "";
  }

  function hasSessionEnded(session = {}) {
    return Boolean(sessionEndedAt(session));
  }

  function hasDashboardSessionEnded(profileId, session = {}) {
    if (hasSessionEnded(session)) return true;
    return (
      normalizeText(profileId) === "qianchuan_dashboard" &&
      normalizeText(session.status) === "not_live_observed"
    );
  }

  function mapLiveDashboardMetrics(metrics = {}) {
    const sourceByTarget = {
      liveRevenue: "liveRevenue",
      dealPeople: "dealPeople",
      dealItems: "dealItems",
      refundAmount: "refundAmount",
      qianchuanSpend: "qianchuanSpend",
      cumulativeViewers: "cumulativeViewers",
      exposureCount: "exposureCount",
      onlineViewers: "averageOnlineUsers",
    };
    return Object.fromEntries(
      Object.entries(sourceByTarget)
        .map(([target, source]) => [target, metrics[source]])
        .filter(([, metric]) => metric && Number.isFinite(Number(metric.value)))
        .map(([target, metric]) => [target, { ...metric, source: "compass_dom" }])
    );
  }

  function buildStructuredImportPayload({
    metrics = {},
    productName = "",
    captureContext = null,
    source = "",
    submissionKey: structuredSubmissionKey = "",
  } = {}) {
    const payload = { metrics, productName: normalizeText(productName) };
    if (normalizeText(source)) payload.source = normalizeText(source);
    if (normalizeText(structuredSubmissionKey)) {
      payload.submissionKey = normalizeText(structuredSubmissionKey);
    }
    if (!captureContext) return payload;
    payload.captureContext = {
      installationId: normalizeText(captureContext.installationId),
      containerId: normalizeText(captureContext.containerId),
      sourceType: normalizeText(captureContext.sourceType),
      roomName: normalizeText(captureContext.roomName),
      accountName: normalizeText(captureContext.accountName),
      ...(normalizeText(captureContext.deviceCredential)
        ? { deviceCredential: normalizeText(captureContext.deviceCredential) }
        : {}),
    };
    return payload;
  }
  return {
    FINAL_SNAPSHOT_MAX_AGE_MS,
    SCHEDULE_FINALIZE_RECOVERY_MS,
    buildStructuredImportPayload,
    currentSchedule,
    dueSchedules,
    hasDashboardSessionEnded,
    hasSessionEnded,
    isSnapshotFresh,
    mapLiveDashboardMetrics,
    nextSchedule,
    recoverableSchedules,
    parseShanghaiDateTime,
    sessionEndedAt,
    matchingSchedules,
    scheduleEntryEndAt,
    scheduleEntryStartAt,
    submissionKey,
  };
});
