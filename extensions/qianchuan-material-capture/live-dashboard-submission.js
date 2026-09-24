(function initLiveDashboardSubmission(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardSubmission = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardSubmission() {
  const FINAL_SNAPSHOT_MAX_AGE_MS = 5 * 60 * 1000;
  const SCHEDULE_AUTO_SUBMIT_DELAY_MS = 1 * 60 * 1000;
  const AUTO_UPLOAD_DEFAULT_DELAY_MINUTES = 1;
  const AUTO_UPLOAD_MAX_DELAY_MINUTES = 15;
  const AUTO_UPLOAD_RETRY_INTERVAL_MS = 60 * 1000;
  const AUTO_UPLOAD_SUBMITTING_LEASE_MS = 2 * 60 * 1000;

  function normalizeText(value) {
    return String(value || "").trim();
  }

  function shiftBusinessDate(dateText, offsetDays = 0) {
    const match = normalizeText(dateText).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const offset = Number(offsetDays);
    if (!match || !Number.isInteger(offset)) return "";
    const [, year, month, day] = match;
    const shifted = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + offset));
    return Number.isFinite(shifted.getTime()) ? shifted.toISOString().slice(0, 10) : "";
  }

  function scheduleLookupDates(businessDate) {
    const current = shiftBusinessDate(businessDate, 0);
    if (!current) return [];
    return [shiftBusinessDate(current, -1), current];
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

  function dueSchedules(
    entries = [],
    scope = {},
    now = new Date(),
    graceMs = FINAL_SNAPSHOT_MAX_AGE_MS,
    delayMs = SCHEDULE_AUTO_SUBMIT_DELAY_MS
  ) {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    return matchingSchedules(entries, scope).filter((entry) => {
      const delta = nowMs - entry.endAt.getTime();
      return delta >= delayMs && delta <= delayMs + graceMs;
    });
  }

  function closestEndSchedule(entries = [], scope = {}, now = new Date()) {
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    if (!Number.isFinite(nowMs)) return null;
    return matchingSchedules(entries, scope)
      .filter((entry) => entry.startAt.getTime() <= nowMs)
      .sort((left, right) => {
        const leftDelta = Math.abs(left.endAt.getTime() - nowMs);
        const rightDelta = Math.abs(right.endAt.getTime() - nowMs);
        return (
          leftDelta - rightDelta ||
          left.endAt.getTime() - right.endAt.getTime() ||
          Number(left.id) - Number(right.id)
        );
      })[0] || null;
  }

  function matchingDataSheets(payload = {}, {
    roomName = "",
    accountName = "",
    accountId = null,
    businessDate = "",
  } = {}) {
    const sheets = Array.isArray(payload) ? payload : Array.isArray(payload?.sheets) ? payload.sheets : [];
    const room = normalizeText(roomName);
    const account = normalizeText(accountName);
    const canonicalAccountId = Number(accountId);
    const hasCanonicalAccountId = Number.isSafeInteger(canonicalAccountId) && canonicalAccountId > 0;
    const date = normalizeText(businessDate).slice(0, 10);
    return sheets
      .filter((sheet) => Number.isInteger(Number(sheet?.id)) && Number(sheet.id) > 0)
      // 新连接以账号 ID 为唯一身份；只有历史连接未完成重绑时，才回退到旧的
      // “直播间 + 账号名称”范围。账号 ID 缺失的数据单不会被新连接猜测采用。
      .filter((sheet) => hasCanonicalAccountId
        ? Number(sheet.accountId ?? sheet.account_id) === canonicalAccountId
        : normalizeText(sheet.roomName || sheet.room_name) === room &&
          normalizeText(sheet.accountName || sheet.account_name) === account)
      .filter((sheet) => !date || normalizeText(sheet.businessDate || sheet.business_date).slice(0, 10) === date)
      .map((sheet) => ({
        ...sheet,
        id: Number(sheet.id),
        scheduleEntryId: Number(sheet.scheduleEntryId ?? sheet.schedule_entry_id) || null,
        segmentNo: Number(sheet.segmentNo ?? sheet.segment_no) || 1,
        businessDate: normalizeText(sheet.businessDate || sheet.business_date).slice(0, 10),
        roomName: normalizeText(sheet.roomName || sheet.room_name),
        accountName: normalizeText(sheet.accountName || sheet.account_name),
        accountId: Number(sheet.accountId ?? sheet.account_id) || null,
        hostName: normalizeText(sheet.hostName || sheet.host_name),
        startMinute: Number(sheet.startMinute ?? sheet.start_minute),
        endMinute: Number(sheet.endMinute ?? sheet.end_minute),
        status: normalizeText(sheet.status || "pending"),
      }))
      .sort((left, right) => left.startMinute - right.startMinute || left.endMinute - right.endMinute || left.id - right.id);
  }

  function recentDataSheets(days = [], scope = {}) {
    return (Array.isArray(days) ? days : [])
      .flatMap((day) => matchingDataSheets(day, scope))
      .sort((left, right) =>
        String(right.businessDate).localeCompare(String(left.businessDate)) ||
        left.startMinute - right.startMinute ||
        left.id - right.id
      );
  }

  function dueDataSheets(
    sheets = [],
    scope = {},
    now = new Date(),
    graceMs = FINAL_SNAPSHOT_MAX_AGE_MS,
    delayMs = SCHEDULE_AUTO_SUBMIT_DELAY_MS
  ) {
    return matchingDataSheets(sheets, scope)
      .filter((sheet) => !["not_started", "completed"].includes(sheet.status))
      .filter((sheet) => {
        const endAt = dataSheetEndAt(sheet);
        const nowMs = now instanceof Date ? now.getTime() : Number(now);
        if (!endAt || !Number.isFinite(nowMs)) return false;
        const elapsed = nowMs - endAt.getTime();
        return elapsed >= delayMs && elapsed <= delayMs + graceMs;
      });
  }

  function scheduleFromDataSheet(sheet = {}) {
    const scheduleEntryId = Number(sheet.scheduleEntryId ?? sheet.schedule_entry_id);
    const hostName = normalizeText(sheet.hostName || sheet.host_name);
    return {
      // 千川子单没有 scheduleEntryId；自动提交只需它自身的实际场次时间。
      id: Number.isInteger(scheduleEntryId) && scheduleEntryId > 0 ? scheduleEntryId : null,
      scheduleDate: normalizeText(sheet.businessDate || sheet.business_date).slice(0, 10),
      roomName: normalizeText(sheet.roomName || sheet.room_name),
      accountName: normalizeText(sheet.accountName || sheet.account_name),
      hostNames: hostName ? [hostName] : [],
      startMinute: Number(sheet.startMinute ?? sheet.start_minute),
      endMinute: Number(sheet.endMinute ?? sheet.end_minute),
    };
  }

  function normalizeAutoUploadDelayMinutes(value, fallback = AUTO_UPLOAD_DEFAULT_DELAY_MINUTES) {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= AUTO_UPLOAD_MAX_DELAY_MINUTES) {
      return parsed;
    }
    return fallback;
  }

  function isValidAutoUploadDelayMinutes(value) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 && parsed <= AUTO_UPLOAD_MAX_DELAY_MINUTES;
  }

  function autoUploadScope(input = {}) {
    const accountId = Number(input.accountId ?? input.account_id);
    return {
      profileId: normalizeText(input.profileId),
      roomName: normalizeText(input.roomName),
      accountName: normalizeText(input.accountName),
      accountId: Number.isSafeInteger(accountId) && accountId > 0 ? accountId : null,
    };
  }

  function autoUploadScopeKey(input = {}) {
    const scope = autoUploadScope(input);
    return scope.accountId
      ? JSON.stringify([scope.profileId, "account", scope.accountId])
      : JSON.stringify([scope.profileId, "legacy", scope.roomName, scope.accountName]);
  }

  function autoSubmissionKey({ executorInstanceId = "", targetSheetId = null } = {}) {
    const executorId = normalizeText(executorInstanceId);
    const sheetId = Number(targetSheetId);
    return executorId && Number.isInteger(sheetId) && sheetId > 0
      ? `auto:${executorId}:sheet:${sheetId}`
      : "";
  }

  function dataSheetEndAt(sheet = {}) {
    return scheduleEntryEndAt(scheduleFromDataSheet(sheet) || {});
  }

  function autoUploadRecordList(records = {}) {
    const source = Array.isArray(records)
      ? records
      : Array.isArray(records?.records)
        ? records.records
        : records?.records && typeof records.records === "object"
          ? Object.values(records.records)
          : records && typeof records === "object"
            ? Object.values(records)
            : [];
    return source.filter((item) => item && typeof item === "object");
  }

  function autoUploadRecordMatchesScope(record = {}, scope = {}) {
    const expected = autoUploadScope(scope);
    if (normalizeText(record.profileId) !== expected.profileId) return false;
    if (expected.accountId) return Number(record.accountId ?? record.account_id) === expected.accountId;
    return normalizeText(record.roomName) === expected.roomName &&
      normalizeText(record.accountName) === expected.accountName;
  }

  function autoUploadRecordTime(record = {}) {
    const value = record?.updatedAt || record?.submittedAt || record?.attemptedAt || "";
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function autoUploadRecordPhase(record = {}) {
    return normalizeText(record?.phase || record?.status);
  }

  function latestAutoUploadResult(records = [], scope = {}) {
    return autoUploadRecordList(records)
      .filter((record) => autoUploadRecordMatchesScope(record, scope))
      .filter((record) => ["submitted", "protected", "recovered_manually", "failed", "waiting_snapshot"].includes(autoUploadRecordPhase(record)))
      .sort((left, right) => autoUploadRecordTime(right) - autoUploadRecordTime(left))[0] || null;
  }

  function planAutoUpload({
    executor = {},
    sheets = [],
    records = {},
    attempts = [],
    delayMinutes = AUTO_UPLOAD_DEFAULT_DELAY_MINUTES,
    now = new Date(),
  } = {}) {
    const scope = autoUploadScope(executor);
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    const normalizedNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const normalizedDelay = normalizeAutoUploadDelayMinutes(delayMinutes);
    const delayMs = normalizedDelay * 60 * 1000;
    const latestResult = latestAutoUploadResult(records, scope);
    const base = {
      schemaVersion: 1,
      scope,
      policy: {
        delayMinutes: normalizedDelay,
        source: isValidAutoUploadDelayMinutes(delayMinutes) ? "saved" : "default",
      },
      current: null,
      latestResult,
      queue: { pendingCount: 0, attentionCount: 0 },
    };
    const executorInstanceId = normalizeText(executor.id || executor.executorInstanceId);
    if (!scope.profileId || (!scope.accountId && (!scope.roomName || !scope.accountName)) || !executorInstanceId) {
      return { ...base, status: "unbound" };
    }

    const recordsByKey = new Map(
      autoUploadRecordList(records)
        .filter((record) => autoUploadRecordMatchesScope(record, scope))
        .map((record) => [normalizeText(record.autoSubmissionKey), record])
        .filter(([key]) => key)
    );
    const attemptsByKey = new Map(
      (Array.isArray(attempts) ? attempts : [])
        .filter((attempt) => autoUploadRecordMatchesScope(attempt, scope))
        .map((attempt) => [normalizeText(attempt.autoSubmissionKey), attempt])
        .filter(([key]) => key)
    );
    const candidates = matchingDataSheets(sheets, scope)
      .filter((sheet) => !["not_started", "completed"].includes(sheet.status))
      .map((sheet) => {
        const endAt = dataSheetEndAt(sheet);
        if (!endAt) return null;
        const key = autoSubmissionKey({ executorInstanceId, targetSheetId: sheet.id });
        const record = recordsByKey.get(key) || null;
        const attempt = attemptsByKey.get(key) || null;
        const phase = autoUploadRecordPhase(record);
        if (["submitted", "protected", "recovered_manually"].includes(phase)) return null;
        const endAtMs = endAt.getTime();
        const targetAtMs = endAtMs + delayMs;
        const windowEndsAtMs = targetAtMs + FINAL_SNAPSHOT_MAX_AGE_MS;
        const lastAttemptAtMs = Math.max(autoUploadRecordTime(record), autoUploadRecordTime(attempt));
        const leaseEndsAtMs = new Date(record?.leaseExpiresAt || "").getTime() ||
          (phase === "submitting" ? lastAttemptAtMs + AUTO_UPLOAD_SUBMITTING_LEASE_MS : 0);
        const submittingLeaseActive = phase === "submitting" && leaseEndsAtMs > normalizedNowMs;
        const nextAttemptAtMs = phase === "failed" || phase === "waiting_snapshot" || (phase === "submitting" && !submittingLeaseActive)
          ? Math.max(targetAtMs, lastAttemptAtMs + AUTO_UPLOAD_RETRY_INTERVAL_MS)
          : targetAtMs;
        let status = "waiting_end";
        if (submittingLeaseActive) {
          status = "submitting";
        } else if (normalizedNowMs > windowEndsAtMs) {
          status = "attention";
        } else if (normalizedNowMs < targetAtMs) {
          status = "scheduled";
        } else if (phase === "failed" || phase === "waiting_snapshot" || phase === "submitting") {
          status = "retrying";
        } else {
          status = "due_now";
        }
        return {
          sheetId: sheet.id,
          segmentNo: sheet.segmentNo,
          scheduleEntryId: sheet.scheduleEntryId,
          businessDate: sheet.businessDate,
          hostName: sheet.hostName,
          startMinute: sheet.startMinute,
          endMinute: sheet.endMinute,
          autoSubmissionKey: key,
          status,
          record,
          lastAttempt: attempt,
          endAt: endAt.toISOString(),
          targetAt: new Date(targetAtMs).toISOString(),
          nextAttemptAt: new Date(nextAttemptAtMs).toISOString(),
          windowEndsAt: new Date(windowEndsAtMs).toISOString(),
        };
      })
      .filter(Boolean);
    const rank = { attention: 0, retrying: 1, due_now: 1, submitting: 2, scheduled: 3, waiting_end: 4 };
    candidates.sort((left, right) =>
      (rank[left.status] ?? 9) - (rank[right.status] ?? 9) ||
      new Date(left.nextAttemptAt).getTime() - new Date(right.nextAttemptAt).getTime() ||
      Number(left.sheetId) - Number(right.sheetId)
    );
    const current = candidates[0] || null;
    return {
      ...base,
      status: current?.status || "idle",
      current,
      queue: {
        pendingCount: candidates.filter((item) => !["attention", "submitting"].includes(item.status)).length,
        attentionCount: candidates.filter((item) => item.status === "attention").length,
      },
    };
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

  function assertSnapshotSessionForSheet(snapshot = {}, sheet = {}) {
    const target = scheduleFromDataSheet(sheet);
    const targetStart = scheduleEntryStartAt(target);
    const targetEnd = scheduleEntryEndAt(target);
    const session = snapshot.session || {};
    const liveRoomId = normalizeText(snapshot.context?.liveRoomId);
    const sessionStart = parseShanghaiDateTime(session.liveStartTime);
    const sessionEnd = parseShanghaiDateTime(session.liveEndTime);
    const status = normalizeText(session.status);
    if (!targetStart || !targetEnd || !liveRoomId || !sessionStart ||
        !["live", "ended"].includes(status) ||
        (status === "ended" && !sessionEnd)) {
      const error = new Error("当前页面缺少可核对的场次信息，已停止自动上传；请手动核对页面和数据单。");
      error.code = "PAGE_SESSION_UNVERIFIED";
      throw error;
    }
    if (sessionStart.getTime() >= targetEnd.getTime() ||
        (sessionEnd && sessionEnd.getTime() <= targetStart.getTime())) {
      const error = new Error("打开的是其他或已过时的直播场次，未上传到当前数据单。");
      error.code = "PAGE_SESSION_STALE";
      throw error;
    }
    return { liveRoomId, liveStartTime: session.liveStartTime,
      liveEndTime: session.liveEndTime || "", status };
  }

  function hasSessionEnded(session = {}) {
    return Boolean(sessionEndedAt(session));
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
    forceOverwrite = false,
    extensionVersion = "",
    triggerType = "",
    uploadStage = "",
  } = {}) {
    const payload = { metrics, productName: normalizeText(productName) };
    if (forceOverwrite) payload.forceOverwrite = true;
    if (normalizeText(source)) payload.source = normalizeText(source);
    if (normalizeText(structuredSubmissionKey)) {
      payload.submissionKey = normalizeText(structuredSubmissionKey);
    }
    if (normalizeText(extensionVersion)) payload.extensionVersion = normalizeText(extensionVersion);
    if (normalizeText(triggerType)) payload.triggerType = normalizeText(triggerType);
    if (normalizeText(uploadStage)) payload.uploadStage = normalizeText(uploadStage);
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
    AUTO_UPLOAD_DEFAULT_DELAY_MINUTES,
    AUTO_UPLOAD_MAX_DELAY_MINUTES,
    AUTO_UPLOAD_RETRY_INTERVAL_MS,
    AUTO_UPLOAD_SUBMITTING_LEASE_MS,
    FINAL_SNAPSHOT_MAX_AGE_MS,
    SCHEDULE_AUTO_SUBMIT_DELAY_MS,
    autoSubmissionKey,
    autoUploadScope,
    autoUploadScopeKey,
    buildStructuredImportPayload,
    closestEndSchedule,
    currentSchedule,
    dataSheetEndAt,
    dueDataSheets,
    dueSchedules,
    hasSessionEnded,
    isSnapshotFresh,
    isValidAutoUploadDelayMinutes,
    mapLiveDashboardMetrics,
    matchingDataSheets,
    nextSchedule,
    normalizeAutoUploadDelayMinutes,
    parseShanghaiDateTime,
    planAutoUpload,
    recentDataSheets,
    scheduleLookupDates,
    scheduleFromDataSheet,
    sessionEndedAt,
    assertSnapshotSessionForSheet,
    matchingSchedules,
    scheduleEntryEndAt,
    scheduleEntryStartAt,
    shiftBusinessDate,
    submissionKey,
  };
});
