// 直播大屏自动提交 controller：负责策略、尝试记录、最终快照与重试编排。
// 页面 DOM/CDP 操作保留为明确注入的依赖，避免业务提交与浏览器细节耦合。
(function initLiveDashboardAutoSubmissionController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardAutoSubmissionController = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardAutoSubmissionControllerApi() {
  "use strict";

  function create(dependencies = {}) {
    const {
      chrome,
      LiveDashboardSubmission,
      autoFollowProfileIds,
      autoUploadPoliciesKey,
      autoUploadSchemaVersion,
      autoUploadRecordsKey,
      autoUploadRecordsSchemaVersion,
      submissionsKey,
      submissionAttemptsKey,
      finalizeLastRunKey,
      finalizeAlarmName,
      finalizePeriodMinutes,
      getCaptureLabExecutors,
      listRecentDataSheetsForScope,
      pluginSheetAccess,
      getLiveDashboardBridgeStates,
      findLiveDashboardState,
      captureExecutorQueueState,
      getLiveDashboardDataSources,
      liveDashboardSourceTypeForProfile,
      claimLiveDashboardConnection,
      classifyBrowserSessionError,
      browserSessionErrorMessage,
      requestJson,
      browserExtensionVersion,
      errorWithFailureNode,
      listTodayScheduleEntries,
      resolveCaptureLabTab,
      captureLabResolutionError,
      persistCaptureRuntimeTarget,
      refreshCaptureTab,
      ensureContentScript,
      sendTabMessage,
      alarmApi,
      registerBrowserSessionInstallation,
      requestBrowserSessionJson,
    } = dependencies;

function autoUploadError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function liveDashboardAutoUploadScope(executor = {}) {
  return LiveDashboardSubmission.autoUploadScope({
    profileId: executor.profileId,
    roomName: executor.roomName,
    accountName: executor.accountName,
    accountId: executor.accountId,
  });
}

function capturePauseKey(executor = {}) {
  const connectionId = Number(executor.connectionId);
  const containerId = String(executor.containerId || "").trim();
  return connectionId > 0 && containerId
    ? `capture-pause:${connectionId}:${encodeURIComponent(containerId)}` : "";
}

async function getLiveDashboardAutoUploadPolicy(executor = {}) {
  const scope = liveDashboardAutoUploadScope(executor);
  const scopeKey = LiveDashboardSubmission.autoUploadScopeKey(scope);
  const result = await chrome.storage.local.get([autoUploadPoliciesKey]);
  const stored = result[autoUploadPoliciesKey];
  const value = stored?.schemaVersion === autoUploadSchemaVersion
    ? stored?.policies?.[scopeKey]
    : null;
  const pauseKey = capturePauseKey(executor);
  const paused = Boolean(pauseKey && stored?.schemaVersion === autoUploadSchemaVersion &&
    stored?.policies?.[pauseKey]?.paused);
  const isValid = LiveDashboardSubmission.isValidAutoUploadDelayMinutes(value?.delayMinutes);
  return {
    scope,
    scopeKey,
    delayMinutes: LiveDashboardSubmission.normalizeAutoUploadDelayMinutes(value?.delayMinutes),
    paused,
    source: isValid ? "saved" : "default",
    updatedAt: isValid ? String(value?.updatedAt || "") : "",
  };
}

async function setLiveDashboardCapturePaused(executor = {}, paused = true) {
  const pauseKey = capturePauseKey(executor);
  if (!pauseKey || !autoFollowProfileIds.has(executor.profileId)) {
    throw autoUploadError("auto_upload_unbound", "当前会话没有已绑定的数据大屏账号");
  }
  const existing = await chrome.storage.local.get([autoUploadPoliciesKey]);
  const stored = existing[autoUploadPoliciesKey];
  const policies = stored?.schemaVersion === autoUploadSchemaVersion &&
    stored?.policies && typeof stored.policies === "object" ? stored.policies : {};
  await chrome.storage.local.set({
    [autoUploadPoliciesKey]: {
      schemaVersion: autoUploadSchemaVersion,
      policies: { ...policies, [pauseKey]: { paused: Boolean(paused), updatedAt: new Date().toISOString() } },
    },
  });
  return { paused: Boolean(paused) };
}

async function saveLiveDashboardAutoUploadPolicy(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId);
  if (!executor || !autoFollowProfileIds.has(executor.profileId)) {
    throw autoUploadError("auto_upload_unbound", "当前页面没有已绑定的数据大屏账号");
  }
  if (!LiveDashboardSubmission.isValidAutoUploadDelayMinutes(input.delayMinutes)) {
    throw autoUploadError("auto_upload_invalid_delay", "延迟只能设置为 0 到 15 分钟的整数");
  }
  const currentStatus = await getLiveDashboardAutoUploadStatusForExecutor(executor);
  if (currentStatus.current?.status === "submitting") {
    throw autoUploadError("auto_upload_submitting", "当前实际数据单正在上传，暂不能调整本段延迟");
  }
  const scope = liveDashboardAutoUploadScope(executor);
  const scopeKey = LiveDashboardSubmission.autoUploadScopeKey(scope);
  const existing = await chrome.storage.local.get([autoUploadPoliciesKey]);
  const stored = existing[autoUploadPoliciesKey];
  const policies = stored?.schemaVersion === autoUploadSchemaVersion &&
    stored?.policies && typeof stored.policies === "object"
    ? stored.policies
    : {};
  const value = {
    delayMinutes: Number(input.delayMinutes),
    updatedAt: new Date().toISOString(),
  };
  await chrome.storage.local.set({
    [autoUploadPoliciesKey]: {
      schemaVersion: autoUploadSchemaVersion,
      policies: { ...policies, [scopeKey]: value },
    },
  });
  return { scope, scopeKey, ...value, source: "saved" };
}

async function getLiveDashboardAutoUploadRecords() {
  const result = await chrome.storage.local.get([autoUploadRecordsKey]);
  const stored = result[autoUploadRecordsKey];
  if (stored?.schemaVersion !== autoUploadRecordsSchemaVersion ||
      !stored?.records || typeof stored.records !== "object") {
    return { schemaVersion: autoUploadRecordsSchemaVersion, records: {} };
  }
  return stored;
}

async function saveLiveDashboardAutoUploadRecord(key, value = {}) {
  const current = await getLiveDashboardAutoUploadRecords();
  const records = {
    ...current.records,
    [key]: { ...value, autoSubmissionKey: key },
  };
  const compact = Object.fromEntries(
    Object.entries(records)
      .sort((left, right) => String(right[1]?.updatedAt || "").localeCompare(String(left[1]?.updatedAt || "")))
      .slice(0, 240)
  );
  const next = {
    schemaVersion: autoUploadRecordsSchemaVersion,
    records: compact,
  };
  await chrome.storage.local.set({ [autoUploadRecordsKey]: next });
  return next.records[key] || null;
}

function liveDashboardAutoUploadRecord(executor = {}, targetSheet = {}, patch = {}) {
  const now = new Date().toISOString();
  const scope = liveDashboardAutoUploadScope(executor);
  const targetSheetId = Number(targetSheet.id);
  const autoSubmissionKey = LiveDashboardSubmission.autoSubmissionKey({
    executorInstanceId: executor.id,
    targetSheetId,
  });
  return {
    schemaVersion: autoUploadRecordsSchemaVersion,
    executorInstanceId: String(executor.id || ""),
    profileId: scope.profileId,
    roomName: scope.roomName,
    accountName: scope.accountName,
    accountId: scope.accountId,
    targetSheetId,
    sheetId: targetSheetId,
    segmentNo: Number(targetSheet.segmentNo ?? targetSheet.segment_no) || 1,
    scheduleEntryId: Number(targetSheet.scheduleEntryId ?? targetSheet.schedule_entry_id) || null,
    autoSubmissionKey,
    phase: "submitting",
    attemptedAt: now,
    updatedAt: now,
    leaseExpiresAt: new Date(Date.now() + LiveDashboardSubmission.AUTO_UPLOAD_SUBMITTING_LEASE_MS).toISOString(),
    ...patch,
  };
}

function decorateAutoUploadRuntime(plan = {}, { state = null, queue = {} } = {}) {
  const current = plan.current ? { ...plan.current } : null;
  if (!current || !["due_now", "retrying"].includes(current.status)) return plan;
  const active = queue.active || null;
  const activeForExecutor = active && active.executorInstanceId === current.record?.executorInstanceId;
  if (activeForExecutor && /finalize|retry/i.test(String(active.label || ""))) {
    return { ...plan, status: "preparing_snapshot", current: { ...current, status: "preparing_snapshot" } };
  }
  if (submittingLeaseActive(current.record || {}) || active?.targetSheetId === current.sheetId) {
    return { ...plan, status: "submitting", current: { ...current, status: "submitting" } };
  }
  if (!state) {
    return { ...plan, status: "unready", current: { ...current, status: "unready" } };
  }
  return plan;
}


async function getLiveDashboardSubmissions() {
  const result = await chrome.storage.local.get([submissionsKey]);
  return result[submissionsKey] &&
    typeof result[submissionsKey] === "object"
    ? result[submissionsKey]
    : {};
}

async function saveLiveDashboardSubmission(key, value) {
  const current = await getLiveDashboardSubmissions();
  const next = {
    ...current,
    [key]: value,
  };
  const compact = Object.fromEntries(
    Object.entries(next)
      .sort((left, right) => String(right[1]?.updatedAt || "").localeCompare(String(left[1]?.updatedAt || "")))
      .slice(0, 120)
  );
  await chrome.storage.local.set({ [submissionsKey]: compact });
  return compact[key];
}


async function getLiveDashboardSubmissionAttempts() {
  const result = await chrome.storage.local.get([submissionAttemptsKey]);
  return Array.isArray(result[submissionAttemptsKey])
    ? result[submissionAttemptsKey]
    : [];
}

async function saveLiveDashboardSubmissionAttempt(attempt = {}) {
  const current = await getLiveDashboardSubmissionAttempts();
  const next = [
    attempt,
    ...current.filter((item) => item.attemptId !== attempt.attemptId),
  ]
    .sort((left, right) =>
      String(right.updatedAt || right.attemptedAt || "").localeCompare(
        String(left.updatedAt || left.attemptedAt || "")
      )
    )
    .slice(0, 240);
  await chrome.storage.local.set({ [submissionAttemptsKey]: next });
  return attempt;
}

async function latestLiveDashboardSubmissionAttempt(executor = {}, schedule = null) {
  const attempts = await getLiveDashboardSubmissionAttempts();
  return attempts.find((item) =>
    item.executorInstanceId === executor.id &&
    (!schedule || Number(item.scheduleEntryId) === Number(schedule.id))
  ) || null;
}

async function saveLiveDashboardFinalizeRun(value = {}) {
  await chrome.storage.local.set({ [finalizeLastRunKey]: value });
  return value;
}

async function getLiveDashboardFinalizeRun() {
  const result = await chrome.storage.local.get([finalizeLastRunKey]);
  return result[finalizeLastRunKey] || null;
}

function createLiveDashboardSubmissionAttempt(executor = {}, schedule = {}, now = new Date(), targetSheet = null) {
  const attemptedAt = now.toISOString();
  const scheduledStartAt = LiveDashboardSubmission.scheduleEntryStartAt(schedule)?.toISOString() || "";
  const scheduledEndAt = LiveDashboardSubmission.scheduleEntryEndAt(schedule)?.toISOString() || "";
  return {
    attemptId: [
      "auto",
      executor.id || "executor",
      Number(schedule.id) || "schedule",
      attemptedAt,
    ].join(":"),
    executorInstanceId: String(executor.id || ""),
    profileId: String(executor.profileId || ""),
    roomName: String(executor.roomName || ""),
    accountName: String(executor.accountName || ""),
    accountId: Number(executor.accountId) || null,
    scheduleEntryId: Number(schedule.id) || null,
    sheetId: Number(targetSheet?.id) || null,
    targetSheetId: Number(targetSheet?.id) || null,
    segmentNo: Number(targetSheet?.segmentNo ?? targetSheet?.segment_no) || 1,
    autoSubmissionKey: targetSheet
      ? LiveDashboardSubmission.autoSubmissionKey({
        executorInstanceId: executor.id,
        targetSheetId: targetSheet.id,
      })
      : "",
    scheduledStartAt,
    scheduledEndAt,
    triggerType: "schedule_end",
    status: "attempting",
    failureNode: "",
    errorMessage: "",
    extensionVersion: browserExtensionVersion(),
    attemptedAt,
    updatedAt: attemptedAt,
  };
}

async function recordBrowserSessionUploadAttempt(input = {}) {
  const context = await registerBrowserSessionInstallation();
  return requestBrowserSessionJson("/api/browser-sessions/upload-attempts", {
    method: "POST",
    body: {
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
      executorInstanceId: input.executorInstanceId || "",
      profileId: input.profileId || "",
      roomName: input.roomName || "",
      accountName: input.accountName || "",
      scheduleEntryId: input.scheduleEntryId || null,
      connectionId: input.connectionId || null,
      accountId: input.accountId || null,
      targetSheetId: input.targetSheetId || input.sheetId || null,
      targetRevision: input.targetRevision ?? null,
      matchBasis: input.matchBasis || "",
      selectionMode: input.selectionMode || "",
      capturedAt: input.snapshotCapturedAt || input.capturedAt || null,
      triggerType: input.triggerType || "",
      status: input.status || "failed",
      failureNode: input.failureNode || "",
      errorMessage: input.errorMessage || "",
      extensionVersion: browserExtensionVersion(),
      attemptedAt: input.attemptedAt || new Date().toISOString(),
      details: input.details || {},
    },
  });
}

async function safelyRecordBrowserSessionUploadAttempt(input = {}) {
  try {
    const saved = await recordBrowserSessionUploadAttempt(input);
    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, errorMessage: error.message || "上传日志写入失败" };
  }
}

async function finalizeLiveDashboardSubmissionAttempt(attempt, patch = {}) {
  const finalized = {
    ...attempt,
    ...patch,
    updatedAt: patch.updatedAt || new Date().toISOString(),
  };
  await saveLiveDashboardSubmissionAttempt(finalized);
  const logResult = await safelyRecordBrowserSessionUploadAttempt({
    ...finalized,
    details: {
      sheetId: finalized.sheetId || null,
      scheduledEndAt: finalized.scheduledEndAt || "",
      snapshotCapturedAt: finalized.snapshotCapturedAt || "",
    },
  });
  if (logResult.ok) {
    return saveLiveDashboardSubmissionAttempt({ ...finalized, logStatus: "saved" });
  }
  return saveLiveDashboardSubmissionAttempt({
    ...finalized,
    logStatus: "failed",
    logError: logResult.errorMessage,
  });
}
function liveDashboardExecutorRoomId(executor = {}) {
  const pageUrl = String(executor.runtimeTarget?.pageUrl || executor.pageUrl || "");
  try {
    return new URL(pageUrl).searchParams.get("live_room_id") || "";
  } catch {
    return "";
  }
}

function liveDashboardSubmissionScope(executor = {}) {
  return {
    roomName: String(executor.roomName || "").trim(),
    accountName: String(executor.accountName || "").trim(),
    accountId: Number(executor.accountId) || null,
  };
}

async function liveDashboardSourceForExecutor(executor = {}) {
  const scope = liveDashboardSubmissionScope(executor);
  const sourceType = liveDashboardSourceTypeForProfile(executor.profileId);
  const accountId = Number(executor.accountId);
  const sources = await getLiveDashboardDataSources();
  const currentSession = typeof registerBrowserSessionInstallation === "function"
    ? await registerBrowserSessionInstallation()
    : null;
  const currentContainerId = String(currentSession?.containerId || "").trim();
  const containerId = String(executor.containerId || currentContainerId).trim();
  const connectionId = Number(executor.connectionId);
  if (currentContainerId && containerId !== currentContainerId) {
    throw new Error("自动采集执行器不属于当前浏览器会话，请在对应账号会话中重新连接页面");
  }
  if (!currentContainerId && sources.length > 1) {
    throw new Error("无法确认多个账号会话中的当前会话，未选择数据连接");
  }
  const inCurrentSession = currentContainerId
    ? sources.filter((item) => item.sessionContainerId === currentContainerId)
    : sources;
  const hasConnectionId = Number.isSafeInteger(connectionId) && connectionId > 0;
  const hasAccountId = Number.isSafeInteger(accountId) && accountId > 0;
  const source = (hasConnectionId
    ? inCurrentSession.find((item) => item.sourceType === sourceType &&
      Number(item.connectionId) === connectionId)
    : null) || (!hasConnectionId && hasAccountId
    ? inCurrentSession.find((item) => item.sourceType === sourceType && Number(item.accountId) === accountId)
    : null) || (!hasConnectionId && !hasAccountId ? inCurrentSession.find(
      (item) =>
        item.sourceType === sourceType &&
        item.roomName === scope.roomName &&
        item.accountName === scope.accountName
    ) : null);
  if (!source) {
    throw new Error(
      sourceType === "qianchuan"
        ? "当前巨量千川还没有可提交的数据连接"
        : "当前直播大屏还没有可提交的罗盘连接"
    );
  }
  return source;
}

function liveDashboardSubmissionErrorMessage(error) {
  const code = classifyBrowserSessionError(error);
  if (code !== "unknown") {
    return browserSessionErrorMessage(error);
  }
  return String(error?.message || error || "直播大屏提交失败");
}
function dashboardSubmissionKey(executor = {}, schedule = {}, state = {}, targetSheet = null) {
  const snapshot = state.snapshot || {};
  const isQianchuan = executor.profileId === "qianchuan_dashboard";
  const targetSheetId = Number(targetSheet?.id) || 0;
  if (isQianchuan) {
    return [
      "qianchuan-sheet",
      targetSheetId || "unbound",
      snapshot.context?.liveRoomId || "",
      snapshot.session?.liveStartTime || "",
    ].join("|");
  }
  return LiveDashboardSubmission.submissionKey({
    scheduleEntryId: schedule.id,
    liveRoomId: snapshot.context?.liveRoomId || "",
    // 没有页面开播时间时，必须按实际数据单去重，不能把续播写回第 1 段。
    liveStartTime: snapshot.session?.liveStartTime ||
      `${snapshot.contentFingerprint || "snapshot"}:sheet:${targetSheetId || "default"}`,
  });
}

function dashboardActualEndAt(snapshot = {}, fallback = "") {
  return LiveDashboardSubmission.sessionEndedAt(snapshot.session || {}) || fallback;
}

async function findDataSheetForSchedule(schedule, executor) {
  // Server checks current ownership and rejects multiple actual segments.
  return pluginSheetAccess.forSchedule({
    profileId: executor.profileId, accountId: executor.accountId,
    scheduleEntryId: schedule.id,
  });
}

async function saveLiveDashboardAutoUploadState(executor, targetSheet, patch = {}) {
  const base = liveDashboardAutoUploadRecord(executor, targetSheet, {
    phase: patch.status || patch.phase || "submitting",
    status: patch.status || patch.phase || "submitting",
    ...patch,
  });
  return saveLiveDashboardAutoUploadRecord(base.autoSubmissionKey, base);
}

async function recoverLiveDashboardAutoUploadAfterManualSubmission(executor, targetSheet, captureId = "") {
  const autoSubmissionKey = LiveDashboardSubmission.autoSubmissionKey({
    executorInstanceId: executor.id,
    targetSheetId: targetSheet.id,
  });
  const records = await getLiveDashboardAutoUploadRecords();
  const previous = records.records?.[autoSubmissionKey] || null;
  const previousPhase = String(previous?.phase || previous?.status || "");
  if (!["failed", "waiting_snapshot", "attention"].includes(previousPhase)) return null;
  return saveLiveDashboardAutoUploadState(executor, targetSheet, {
    status: "recovered_manually",
    recoveryMode: "manual",
    recoveredAt: new Date().toISOString(),
    recoveredCaptureId: String(captureId || ""),
    recoveredFrom: {
      phase: previousPhase,
      failureNode: String(previous?.failureNode || ""),
      errorMessage: String(previous?.errorMessage || ""),
      updatedAt: String(previous?.updatedAt || ""),
    },
  });
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
    .join(",")}}`;
}

async function payloadEvidence(rawPayload = {}) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    throw new Error("当前浏览器不支持输入证据摘要，未提交数据单");
  }
  const bytes = new TextEncoder().encode(stableJson(rawPayload));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const contentSha256 = Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return [{ inlinePayload: true, contentSha256 }];
}

function reusableCompassCapture(record = {}) {
  const captureEnvelope = record?.captureEnvelope;
  const captureId = String(record?.captureId || "").trim();
  const capturedAt = String(record?.captureCapturedAt || "").trim();
  const captureContext = captureEnvelope?.sourceMetadata?.captureContext;
  if (!captureId || !capturedAt || !captureContext ||
      !captureEnvelope?.rawPayload || !captureEnvelope?.basePatch ||
      !Array.isArray(captureEnvelope?.evidence)) {
    return null;
  }
  return {
    captureId,
    capturedAt,
    captureContext,
    captureEnvelope,
    actualEndAt: String(record?.actualEndAt || "").trim(),
  };
}

function assertReusableCaptureConnection(retryCapture = {}, currentCaptureContext = {}) {
  const previous = retryCapture.captureContext || {};
  const sameConnection = Number(previous.connectionId) > 0 &&
    Number(previous.connectionId) === Number(currentCaptureContext.connectionId);
  const sameAccount = Number(previous.accountId) > 0 &&
    Number(previous.accountId) === Number(currentCaptureContext.accountId);
  const sameInstallation = String(previous.installationId || "") &&
    String(previous.installationId) === String(currentCaptureContext.installationId || "");
  if (!sameConnection || !sameAccount || !sameInstallation) {
    throw autoUploadError(
      "capture_retry_rebind_required",
      "原始采集所属账号连接已变化，请重新读取页面后再上传"
    );
  }
}

function submittingLeaseActive(record = {}, now = new Date()) {
  if ((record.phase || record.status) !== "submitting") return false;
  const expiresAt = new Date(record.leaseExpiresAt || "").getTime() ||
    new Date(record.updatedAt || record.attemptedAt || "").getTime() + LiveDashboardSubmission.AUTO_UPLOAD_SUBMITTING_LEASE_MS;
  return expiresAt > now.getTime();
}

function canPrepareNewSnapshot(record) {
  if (!record) return true;
  if (record.uploadRequest || reusableCompassCapture(record)) return false;
  return (record.phase || record.status) === "waiting_snapshot";
}

function storedUploadContext(request = {}) {
  return request.body?.sourceMetadata?.executionContext?.captureContext ||
    request.body?.sourceMetadata?.captureContext || request.body?.rawPayload?.capture?.captureContext;
}

async function submitVersionedInput({
  route,
  sheet,
  basePatch,
  rawPayload,
  sourceMetadata,
  evidence = null,
  accountTarget = null,
  operation: suppliedOperation = null,
  captureContext: operationCaptureContext = null,
  beforeSubmit = null,
}) {
  const operation = suppliedOperation || await (async () => {
    const captureContext = operationCaptureContext || sourceMetadata.captureContext || sourceMetadata.executionContext?.captureContext;
    return pluginSheetAccess.operation({
      profileId: route === "/api/qianchuan-data-sheets" ? "qianchuan_dashboard" : "compass_live_dashboard",
      connectionId: captureContext?.connectionId, sheetId: sheet.id, captureContext,
    });
  })();
  if (!operation?.token || !operation?.submissionKey || !operation?.inputSchemaVersion) {
    throw new Error("服务端未签发当前数据单的插件输入凭据，请刷新后重试");
  }
  const request = {
    route: `${route}/input-submissions`,
    sheetId: Number(sheet.id),
    body: {
      operationToken: operation.token,
      submissionKey: operation.submissionKey,
      inputSchemaVersion: operation.inputSchemaVersion,
      basePatch,
      rawPayload,
      evidence: evidence || await payloadEvidence(rawPayload),
      sourceMetadata,
      ...(accountTarget ? { accountTarget } : {}),
    },
  };
  if (beforeSubmit) await beforeSubmit(request);
  return requestJson(request.route, { method: "POST", headers: await pluginSheetAccess.uploadHeaders(), body: request.body });
}

function createLiveDashboardCaptureId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  // Chrome MV3 正常会提供 randomUUID；此分支只保障旧运行时仍产生符合服务端格式的稳定 ID。
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (token) => {
    const value = Math.floor(Math.random() * 16);
    return (token === "x" ? value : (value & 0x3) | 0x8).toString(16);
  });
}

async function resolveLiveDashboardAccountTarget({ captureContext, capturedAt, captureId, capture, scheduledTarget = null }) {
  try {
    return await requestJson("/api/live-data-sheets/plugin-targets/resolve", {
      method: "POST",
      body: {
        captureContext,
        capturedAt,
        captureId,
        capture,
        ...(scheduledTarget ? { scheduledTarget } : {}),
      },
    });
  } catch (error) {
    // 只有服务端明确不存在该能力时才兼容旧排班定位。网络错误必须保留 capture
    // 等待重试，不能误写入旧目标。
    if (Number(error?.status) === 404) {
      return {
        status: "legacy_fallback",
        rollout: { enabled: false },
      };
    }
    throw error;
  }
}

async function selectLiveDashboardAccountTarget({
  resolution,
  requestedSheetId,
  isManual,
  captureContext,
  captureId,
}) {
  if (!resolution?.rollout?.enabled) return null;
  if (!isManual) {
    if (resolution.status === "auto_targeted" && resolution.target) return resolution.target;
    throw autoUploadError(
      "account_target_manual_required",
      "当前账号在采集时刻没有唯一匹配的数据单，请在工作台选择实际数据单后重试"
    );
  }
  if (!Number.isSafeInteger(Number(requestedSheetId)) || Number(requestedSheetId) <= 0) {
    throw autoUploadError(
      "account_target_manual_required",
      "请选择要上传的数据单"
    );
  }
  const decision = await requestJson("/api/live-data-sheets/plugin-targets/manual-select", {
    method: "POST",
    body: {
      captureContext,
      captureId,
      sheetId: Number(requestedSheetId),
      reasonCode: "PLUGIN_OPERATOR_SELECTED_DATA_SHEET",
    },
  });
  if (!decision?.target || Number(decision.target.sheetId) !== Number(requestedSheetId)) {
    throw autoUploadError("account_target_manual_required", "人工选择数据单未成功保存，请刷新后重试");
  }
  return decision.target;
}

async function recordLiveDashboardAccountTargetSmoke({ captureContext, selectionToken }) {
  return requestJson("/api/live-data-sheets/plugin-targets/smoke", {
    method: "POST",
    body: { captureContext, selectionToken },
  });
}

async function submitLiveDashboardSchedule({
  executor,
  schedule,
  state,
  triggerType,
  targetSheet = null,
  retryRecord = null,
  now = new Date(),
}) {
  let failureNode = "validate_snapshot";
  let captureId = retryRecord?.captureId || "";
  let captureCapturedAt = retryRecord?.captureCapturedAt || "";
  let captureEnvelope = retryRecord?.captureEnvelope || null;
  let uploadRequest = retryRecord?.uploadRequest || null;
  const profileId = executor.profileId;
  const isQianchuan = profileId === "qianchuan_dashboard";
  const reusableCapture = isQianchuan ? null : reusableCompassCapture(retryRecord);
  if (!uploadRequest && !reusableCapture && !LiveDashboardSubmission.isSnapshotFresh(state, now)) {
    throw errorWithFailureNode(
      new Error("直播大屏最近数据已过期，未提交到数据单"),
      failureNode
    );
  }
  const snapshot = state?.snapshot || {};
  const metrics = uploadRequest ? uploadRequest.body?.basePatch || {} : reusableCapture
    ? reusableCapture.captureEnvelope.basePatch
    : isQianchuan
    ? snapshot.metrics || {}
    : LiveDashboardSubmission.mapLiveDashboardMetrics(snapshot.metrics || {});
  if (!Object.keys(metrics).length) {
    throw errorWithFailureNode(new Error("当前直播大屏没有可提交的核心指标"), failureNode);
  }
  if (!uploadRequest && isQianchuan && snapshot.completeness?.readyForStructuredImport !== true) {
    throw errorWithFailureNode(
      new Error("请先在巨量千川点击业务全屏，读取完整 36 个字段后再提交"),
      failureNode
    );
  }
  const isManual = triggerType === "manual";
  if (!isManual && !targetSheet?.id) {
    throw autoUploadError("auto_upload_target_unavailable", "当前没有可自动上传的实际数据单");
  }
  let captureSessionProof = null;
  const key = !isManual
    ? LiveDashboardSubmission.autoSubmissionKey({
      executorInstanceId: executor.id,
      targetSheetId: targetSheet.id,
    })
    : dashboardSubmissionKey(executor, schedule, state, targetSheet);
  const submissions = isManual
    ? await getLiveDashboardSubmissions()
    : await getLiveDashboardAutoUploadRecords();
  const existing = isManual ? submissions[key] : submissions.records?.[key];
  if (!isManual && (["submitted", "protected", "pending", "recovered_manually"].includes(existing?.phase || existing?.status) ||
      existing?.retryBlocked || submittingLeaseActive(existing, now))) {
    return existing;
  }

  const scheduledEndAt = LiveDashboardSubmission.scheduleEntryEndAt(
    targetSheet || schedule
  );
  const scheduledTarget = !isManual && targetSheet?.id
    ? {
      sheetId: Number(targetSheet.id),
      revision: Number(targetSheet.revision),
      scheduleEntryId: Number(targetSheet.scheduleEntryId ?? targetSheet.schedule_entry_id ?? schedule?.id) || null,
    }
    : null;
  const submittedAt = now.toISOString();
  const importSubmissionKey = isManual ? `${key}|manual:${submittedAt}` : key;
  const actualEndAt = dashboardActualEndAt(
    snapshot,
    retryRecord?.actualEndAt || reusableCapture?.actualEndAt ||
      (triggerType === "manual" ? submittedAt : scheduledEndAt?.toISOString() || submittedAt)
  );
  const saveSubmission = (patch) => {
    const value = { ...(retryRecord || {}), ...(uploadRequest ? { uploadRequest } : {}),
      snapshotCapturedAt: String(retryRecord?.snapshotCapturedAt || uploadRequest?.body?.sourceMetadata?.capturedAt || snapshot.capturedAt || ""),
      ...patch,
      phase: patch.status || patch.phase,
      leaseExpiresAt: (patch.status || patch.phase) === "submitting"
        ? new Date(Date.now() + LiveDashboardSubmission.AUTO_UPLOAD_SUBMITTING_LEASE_MS).toISOString() : "",
    };
    return isManual ? saveLiveDashboardSubmission(key, { key, ...value })
      : saveLiveDashboardAutoUploadState(executor, targetSheet, value);
  };
  const rememberUpload = async (request) => {
    uploadRequest = { ...request, profileId };
    try {
      await saveSubmission({ status: "submitting", captureId, captureCapturedAt, captureEnvelope, uploadRequest,
        snapshotCapturedAt: String(snapshot.capturedAt || ""),
        actualEndAt, scheduledEndAt: scheduledEndAt?.toISOString() || "", updatedAt: new Date().toISOString() });
    } catch (error) {
      error.retryBlocked = true;
      error.failureNode = "persist_upload_request";
      throw error;
    }
  };
  await saveSubmission({
    status: "submitting",
    scheduleEntryId: Number(schedule.id),
    triggerType,
    scheduledEndAt: scheduledEndAt?.toISOString() || "",
    actualEndAt,
    updatedAt: submittedAt,
  });
  try {
    failureNode = "validate_page_session";
    if (!isManual && !isQianchuan) {
      const persistedProof = uploadRequest?.body?.sourceMetadata?.pageSession ||
        reusableCapture?.captureEnvelope?.sourceMetadata?.pageSession;
      const proofSnapshot = uploadRequest || reusableCapture
        ? { context: { liveRoomId: persistedProof?.liveRoomId }, session: persistedProof || {} }
        : snapshot;
      captureSessionProof = LiveDashboardSubmission.assertSnapshotSessionForSheet(proofSnapshot, targetSheet);
    }
    failureNode = "resolve_connection";
    const source = await liveDashboardSourceForExecutor(executor);
    failureNode = "claim_connection";
    const { captureContext } = await claimLiveDashboardConnection(source);
    // Runtime proof authorizes lease/target calls; evidence uses stable identity only.
    // Upload admission receives fresh device proof in headers, including on replay.
    const { deviceCredential: _deviceCredential, ...evidenceCaptureContext } = captureContext;
    let savedSheet;
    let sheetId;
    let accountTarget = null;
    let accountTargetSmokePending = false;
    let compassCapture = null;
    if (uploadRequest) {
      failureNode = "validate_retry_request";
      const expectedRoute = isQianchuan ? "/api/qianchuan-data-sheets/input-submissions" : "/api/live-data-sheets/input-submissions";
      if (uploadRequest.profileId !== profileId || uploadRequest.route !== expectedRoute ||
          Number(uploadRequest.sheetId) !== Number(targetSheet?.id) || !uploadRequest.body?.operationToken ||
          !uploadRequest.body?.submissionKey || !uploadRequest.body?.inputSchemaVersion) {
        throw autoUploadError("capture_retry_invalid", "原上传请求与当前目标不一致，请人工核查，未重新采集");
      }
      assertReusableCaptureConnection({ captureContext: storedUploadContext(uploadRequest) }, captureContext);
      sheetId = Number(uploadRequest.sheetId);
      if (!isQianchuan && uploadRequest.body.accountTarget) {
        accountTarget = { ...uploadRequest.body.accountTarget, revision: targetSheet.revision };
      }
      failureNode = "upload_data_sheet";
      savedSheet = await requestJson(uploadRequest.route, { method: "POST", headers: await pluginSheetAccess.uploadHeaders(), body: uploadRequest.body });
    } else {
    if (!isQianchuan) {
      if (reusableCapture) {
        assertReusableCaptureConnection(reusableCapture, captureContext);
        captureId = reusableCapture.captureId;
        captureCapturedAt = reusableCapture.capturedAt;
        captureEnvelope = reusableCapture.captureEnvelope;
        compassCapture = {
          rawPayload: captureEnvelope.rawPayload,
          evidence: captureEnvelope.evidence,
          sourceMetadata: captureEnvelope.sourceMetadata,
        };
      } else {
        captureId = createLiveDashboardCaptureId();
        captureCapturedAt = snapshot.capturedAt || submittedAt;
        failureNode = "build_capture_evidence";
        const rawPayload = LiveDashboardSubmission.buildStructuredImportPayload({
          metrics,
          captureContext: evidenceCaptureContext,
          source: "compass_dashboard",
          submissionKey: importSubmissionKey,
          extensionVersion: browserExtensionVersion(),
          triggerType,
          uploadStage: failureNode,
        });
        const evidence = await payloadEvidence(rawPayload);
        const sourceMetadata = {
          pluginVersion: browserExtensionVersion(),
          capturedAt: captureCapturedAt,
          captureId,
          captureConnectionId: Number(captureContext.connectionId) || null,
          captureContext: evidenceCaptureContext,
          ...(captureSessionProof ? { pageSession: captureSessionProof } : {}),
        };
        captureEnvelope = {
          inputSchemaVersion: "live-v1",
          basePatch: metrics,
          rawPayload,
          evidence,
          sourceMetadata,
        };
        compassCapture = { rawPayload, evidence, sourceMetadata };
      }
      await saveSubmission({
        status: "submitting",
        scheduleEntryId: Number(schedule.id),
        triggerType,
        captureId,
        captureCapturedAt,
        captureStatus: "resolving",
        captureEnvelope,
        updatedAt: new Date().toISOString(),
      });
      failureNode = "resolve_account_target";
      const resolution = await resolveLiveDashboardAccountTarget({
        captureContext,
        capturedAt: captureCapturedAt,
        captureId,
        capture: captureEnvelope,
        scheduledTarget,
      });
      accountTarget = await selectLiveDashboardAccountTarget({
        resolution,
        requestedSheetId: targetSheet?.id,
        isManual,
        captureContext,
        captureId,
      });
      if (accountTarget) {
        targetSheet = {
          ...(targetSheet || {}),
          id: accountTarget.sheetId,
          revision: accountTarget.revision,
          businessDate: accountTarget.businessDate,
          startMinute: accountTarget.startMinute,
          endMinute: accountTarget.endMinute,
          segmentNo: accountTarget.segmentNo,
        };
      }
    }
    if (isQianchuan) {
      failureNode = "find_data_sheet";
      const sheet = targetSheet || await findDataSheetForSchedule(schedule, executor);
      sheetId = Number(sheet.id);
      failureNode = "upload_data_sheet";
      const submissionKey = isManual
        ? `sheet:${sheetId}:manual:${submittedAt}`
        : `sheet:${sheetId}`;
      const rawPayload = {
        capture: {
          source: "qianchuan_dashboard",
          capturedAt: snapshot.capturedAt || submittedAt,
          page: snapshot.page || {},
          pageUrl: snapshot.page?.url || "",
          context: snapshot.context || {},
          scope: liveDashboardSubmissionScope(executor),
          captureContext: evidenceCaptureContext,
          trend: snapshot.network?.totalTrend || { availability: "not_captured" },
          actionLog: snapshot.network?.actionLog || { availability: "not_captured" },
          extensionVersion: browserExtensionVersion(),
          triggerType,
          uploadStage: failureNode,
        },
        metrics,
      };
          savedSheet = await submitVersionedInput({
            beforeSubmit: rememberUpload,
            captureContext,
            route: "/api/qianchuan-data-sheets",
            sheet,
            basePatch: metrics,
        rawPayload,
        sourceMetadata: {
          pluginVersion: browserExtensionVersion(),
          capturedAt: snapshot.capturedAt || submittedAt,
          executionContext: {
            triggerType,
            captureContext: evidenceCaptureContext,
            scope: liveDashboardSubmissionScope(executor),
          },
        },
      });
    } else {
      failureNode = "find_data_sheet";
      const sheet = accountTarget
        ? {
          id: accountTarget.sheetId,
          revision: accountTarget.revision,
          businessDate: accountTarget.businessDate,
        }
        : targetSheet || await findDataSheetForSchedule(schedule, executor);
      sheetId = Number(sheet.id);
      failureNode = "upload_data_sheet";
      const rawPayload = compassCapture?.rawPayload;
      if (!rawPayload) throw new Error("直播大屏采集证据尚未准备完成");
      savedSheet = await submitVersionedInput({
          beforeSubmit: rememberUpload,
          captureContext,
          route: "/api/live-data-sheets",
          sheet,
          basePatch: metrics,
          rawPayload,
          evidence: compassCapture.evidence,
          sourceMetadata: {
            ...compassCapture.sourceMetadata,
            pluginVersion: browserExtensionVersion(),
            capturedAt: captureCapturedAt || submittedAt,
            executionContext: {
              triggerType,
              captureContext: evidenceCaptureContext,
              ...(accountTarget
                ? {
                  accountTarget: {
                    selectionToken: accountTarget.selectionToken,
                    capturedAt: captureCapturedAt || submittedAt,
                    captureId,
                  },
                }
                : {}),
            },
          },
          ...(accountTarget
            ? {
              accountTarget: {
                selectionToken: accountTarget.selectionToken,
                capturedAt: captureCapturedAt || submittedAt,
                captureId,
              },
            }
            : {}),
          ...(accountTarget
            ? {
              operation: {
                token: accountTarget.operationToken,
                submissionKey: accountTarget.submissionKey,
                inputSchemaVersion: accountTarget.inputSchemaVersion,
              },
            }
            : {}),
        });
    }
    }
    const importResult = savedSheet || {};
    const importedSheet = importResult.sheet || importResult;
    if (importResult.pending) {
      return await saveSubmission({
        status: "pending",
        uploadRequest: null,
        sheetId,
        scheduleEntryId: Number(schedule.id),
        triggerType,
        scheduledEndAt: scheduledEndAt?.toISOString() || "",
        actualEndAt,
        ...(captureId
          ? {
            captureId,
            captureCapturedAt,
            captureStatus: "submitted",
            captureEnvelope,
          }
          : {}),
        updatedAt: new Date().toISOString(),
      });
    }
    const savedStatus = String(importedSheet?.status || "needs_review");
    if (accountTarget && !importResult.pending && !importResult.protected) {
      try {
        await recordLiveDashboardAccountTargetSmoke({
          captureContext,
          selectionToken: accountTarget.selectionToken,
        });
      } catch (_error) {
        accountTargetSmokePending = true;
      }
    }
    const savedSubmission = await saveSubmission({
      status: importResult.protected ? "protected" : "submitted",
      uploadRequest: null,
      sheetId,
      scheduleEntryId: Number(schedule.id),
      triggerType,
      scheduledEndAt: scheduledEndAt?.toISOString() || "",
      actualEndAt,
      snapshotCapturedAt: String(retryRecord?.snapshotCapturedAt || uploadRequest?.body?.sourceMetadata?.capturedAt || snapshot.capturedAt || ""),
      submittedAt,
      ...(accountTarget
        ? {
          accountId: Number(captureContext.accountId) || null,
          connectionId: Number(captureContext.connectionId) || null,
          targetRevision: accountTarget.revision,
          matchBasis: accountTarget.matchBasis,
          selectionMode: "account_target_v1",
          accountTargetSmokePending,
        }
        : {}),
      ...(captureId
        ? {
          captureId,
          captureCapturedAt,
          captureStatus: importResult.protected ? "protected" : "submitted",
          captureEnvelope,
        }
        : {}),
      updatedAt: new Date().toISOString(),
      sheetStatus: savedStatus,
    });
    if (isManual && !importResult.protected) {
      await recoverLiveDashboardAutoUploadAfterManualSubmission(executor, targetSheet, captureId);
    }
    return savedSubmission;
  } catch (error) {
    const errorMessage = liveDashboardSubmissionErrorMessage(error);
    await saveSubmission({
      status: "failed",
      retryBlocked: Boolean(error.retryBlocked || failureNode === "validate_retry_request" ||
        error.code === "capture_retry_rebind_required" || String(error.code || "").startsWith("PAGE_SESSION_") ||
        (Number(error.status) >= 400 && Number(error.status) < 500)),
      scheduleEntryId: Number(schedule.id),
      triggerType,
      scheduledEndAt: scheduledEndAt?.toISOString() || "",
      actualEndAt,
      errorMessage,
      failureNode: error.failureNode || failureNode,
      ...(captureId
        ? {
          captureId,
          captureCapturedAt,
          captureStatus: "retry_pending",
          captureEnvelope,
        }
        : {}),
      updatedAt: new Date().toISOString(),
    });
    const submissionError = new Error(errorMessage);
    submissionError.code = error.code;
    submissionError.status = error.status;
    submissionError.failureNode = error.failureNode || failureNode;
    throw submissionError;
  }
}

async function currentLiveDashboardSchedule(executor, { now = new Date() } = {}) {
  const schedules = await listTodayScheduleEntries();
  return LiveDashboardSubmission.currentSchedule(
    schedules,
    liveDashboardSubmissionScope(executor),
    now
  );
}

async function closestLiveDashboardSchedule(executor, { now = new Date() } = {}) {
  const schedules = await listTodayScheduleEntries();
  return LiveDashboardSubmission.closestEndSchedule(
    schedules,
    liveDashboardSubmissionScope(executor),
    now
  );
}

async function getLiveDashboardAutoUploadStatusForExecutor(executor, { now = new Date() } = {}) {
  const scope = liveDashboardSubmissionScope(executor);
  const [dataSheetResult, policy, records, attempts, states] = await Promise.all([
    listRecentDataSheetsForScope({ profileId: executor.profileId, ...scope }),
    getLiveDashboardAutoUploadPolicy(executor),
    getLiveDashboardAutoUploadRecords(),
    getLiveDashboardSubmissionAttempts(),
    getLiveDashboardBridgeStates(),
  ]);
  const plan = LiveDashboardSubmission.planAutoUpload({
    executor,
    sheets: dataSheetResult.sheets,
    records,
    attempts,
    delayMinutes: policy.delayMinutes,
    now,
  });
  if (policy.paused) return { ...plan, status: "paused", policy: { ...plan.policy, paused: true } };
  const record = plan.current?.record;
  if (record?.retryBlocked || (record?.phase || record?.status) === "pending") {
    const status = record.retryBlocked ? "attention" : "pending";
    return { ...plan, status, current: { ...plan.current, status } };
  }
  const state = findLiveDashboardState(states, executor);
  return decorateAutoUploadRuntime(plan, {
    state,
    queue: captureExecutorQueueState(),
  });
}

async function getLiveDashboardSubmissionStatus(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId) || null;
  if (!executor || !autoFollowProfileIds.has(executor.profileId)) {
    return {
      schemaVersion: autoUploadSchemaVersion,
      status: "unbound",
      autoUpload: { schemaVersion: autoUploadSchemaVersion, status: "unbound" },
    };
  }
  const autoUpload = await getLiveDashboardAutoUploadStatusForExecutor(executor);
  return {
    schemaVersion: autoUploadSchemaVersion,
    status: autoUpload.status,
    autoUpload,
    sheetId: autoUpload.current?.sheetId || null,
    scheduleEntryId: autoUpload.current?.scheduleEntryId || null,
    segmentNo: autoUpload.current?.segmentNo || null,
    lastAutomaticAttempt: autoUpload.latestResult || null,
  };
}

async function retryLiveDashboardAutoUpload(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId) || null;
  if (!executor || !autoFollowProfileIds.has(executor.profileId)) {
    throw autoUploadError("auto_upload_unbound", "当前页面没有已绑定的数据大屏账号");
  }
  const autoUpload = await getLiveDashboardAutoUploadStatusForExecutor(executor);
  if (autoUpload.status !== "attention" || !autoUpload.current?.sheetId) {
    throw autoUploadError("auto_upload_target_unavailable", "当前没有需要人工重试的实际数据单");
  }
  const dataSheetResult = await listRecentDataSheetsForScope({
    profileId: executor.profileId,
    ...liveDashboardSubmissionScope(executor),
  });
  const targetSheet = dataSheetResult.sheets.find(
    (sheet) => Number(sheet.id) === Number(autoUpload.current.sheetId)
  );
  if (!targetSheet) {
    throw autoUploadError("auto_upload_target_unavailable", "目标实际数据单已不可用，请刷新后重试");
  }
  const schedule = LiveDashboardSubmission.scheduleFromDataSheet(targetSheet);
  const retryRecord = autoUpload.current?.record;
  if (retryRecord?.retryBlocked) {
    throw autoUploadError("capture_retry_blocked", retryRecord.errorMessage || "原上传需要人工核查，不能自动重新采集");
  }
  if (!canPrepareNewSnapshot(retryRecord)) {
    if (!retryRecord?.uploadRequest && !reusableCompassCapture(retryRecord)) {
      await blockUnrecoverableUpload(executor, targetSheet, retryRecord);
      throw autoUploadError("capture_retry_missing_evidence", "原上传证据不完整，请核查数据单后人工补录");
    }
    return submitLiveDashboardSchedule({
      executor,
      schedule,
      targetSheet,
      retryRecord,
      triggerType: "manual_retry",
    });
  }
  let state;
  try {
    state = await prepareScheduledLiveDashboardState(executor);
  } catch (error) {
    await saveLiveDashboardAutoUploadState(executor, targetSheet, {
      status: "failed",
      triggerType: "manual_retry",
      failureNode: error.failureNode || "prepare_snapshot",
      errorMessage: error.message || "未能准备最新快照",
    });
    throw error;
  }
  return submitLiveDashboardSchedule({
    executor,
    schedule,
    state,
    targetSheet,
    triggerType: "manual_retry",
  });
}

async function submitCurrentLiveDashboard(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId);
  if (!executor || !autoFollowProfileIds.has(executor.profileId)) {
    throw new Error("当前页面没有已绑定的数据大屏账号");
  }
  const dataSheetId = Number(input.dataSheetId);
  if (!Number.isInteger(dataSheetId) || dataSheetId <= 0) {
    throw new Error("请选择要写入的数据单");
  }
  // 列表只是便捷入口；点击提交时按明确 ID 重验，不能因跨日或自动匹配而换单。
  const selectedSheet = await pluginSheetAccess.sheet({
    profileId: executor.profileId, accountId: executor.accountId, sheetId: dataSheetId,
  });
  const targetSheet = LiveDashboardSubmission.matchingDataSheets(
    [selectedSheet], liveDashboardSubmissionScope(executor)
  ).find((sheet) => sheet.id === dataSheetId) || null;
  if (!targetSheet) {
    throw new Error("所选数据单不存在或不属于当前绑定账号，请刷新后重选");
  }
  const schedule = LiveDashboardSubmission.scheduleFromDataSheet(targetSheet);
  const states = await getLiveDashboardBridgeStates();
  const state = findLiveDashboardState(states, executor);
  if (!state) throw new Error("尚未读取到当前直播大屏数据");
  return submitLiveDashboardSchedule({
    executor,
    schedule,
    state,
    targetSheet,
    triggerType: "manual",
  });
}

async function prepareScheduledLiveDashboardState(executor) {
  let failureNode = "find_dashboard_page";
  try {
    const resolution = await resolveCaptureLabTab(executor);
    if (!resolution.tab?.id) {
      throw new Error(captureLabResolutionError(resolution));
    }
    failureNode = "persist_runtime_target";
    // 重开页面后使用刚保存的 tabId 查找快照，不能继续拿旧执行器定位。
    executor = await persistCaptureRuntimeTarget(executor, resolution.tab, resolution.matchMode);
    failureNode = "refresh_dashboard_page";
    const refreshedTab = await refreshCaptureTab(resolution.tab, executor);
    failureNode = "inject_content_script";
    await ensureContentScript(refreshedTab, executor);
    failureNode = "read_final_snapshot";
    const response = await sendTabMessage(refreshedTab.id, {
      type: "LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT",
    });
    if (!response?.ok) {
      throw new Error(response?.error || "刷新后的大屏数据准备失败");
    }
    failureNode = "sync_final_snapshot";
    const states = await getLiveDashboardBridgeStates();
    const state = findLiveDashboardState(states, executor);
    if (!state) throw new Error("刷新页面后尚未同步到对应数据连接");
    return state;
  } catch (error) {
    throw errorWithFailureNode(error, failureNode);
  }
}

async function blockUnrecoverableUpload(executor, targetSheet, record) {
  return saveLiveDashboardAutoUploadState(executor, targetSheet, {
    ...record, phase: "failed", status: "failed", retryBlocked: true,
    failureNode: "missing_upload_request", errorMessage: "原上传证据不完整，请核查数据单后人工补录",
    updatedAt: new Date().toISOString(),
  });
}

async function runScheduledLiveDashboardSubmissions() {
  const now = new Date();
  const executors = await getCaptureLabExecutors();
  const results = [];
  for (const executor of executors.filter((item) => autoFollowProfileIds.has(item.profileId))) {
    const scope = liveDashboardSubmissionScope(executor);
    const [dataSheetResult, policy, records, attempts] = await Promise.all([
      listRecentDataSheetsForScope({ profileId: executor.profileId, ...scope }),
      getLiveDashboardAutoUploadPolicy(executor),
      getLiveDashboardAutoUploadRecords(),
      getLiveDashboardSubmissionAttempts(),
    ]);
    if (policy.paused) continue;
    const autoUpload = LiveDashboardSubmission.planAutoUpload({
      executor,
      sheets: dataSheetResult.sheets.filter((sheet) => {
        const key = LiveDashboardSubmission.autoSubmissionKey({ executorInstanceId: executor.id, targetSheetId: sheet.id });
        const record = records.records?.[key];
        return record?.profileId !== executor.profileId || (!record.retryBlocked && (record.phase || record.status) !== "pending");
      }),
      records,
      attempts,
      delayMinutes: policy.delayMinutes,
      now,
    });
    if (!autoUpload.current || !["due_now", "retrying"].includes(autoUpload.status)) continue;
    if (new Date(autoUpload.current.nextAttemptAt).getTime() > now.getTime()) continue;
    const targetSheet = dataSheetResult.sheets.find(
      (sheet) => Number(sheet.id) === Number(autoUpload.current.sheetId)
    );
    const schedule = LiveDashboardSubmission.scheduleFromDataSheet(targetSheet);
    if (!targetSheet) continue;
    const record = autoUpload.current.record;
    const retryRecord = canPrepareNewSnapshot(record) ? null : record;
    if (retryRecord && !retryRecord.uploadRequest && !reusableCompassCapture(retryRecord)) {
      const blocked = await blockUnrecoverableUpload(executor, targetSheet, retryRecord);
      results.push(blocked);
      continue;
    }
    let state = null;
    let prepareError = null;
    try {
      if (!retryRecord) state = await prepareScheduledLiveDashboardState(executor);
    } catch (error) {
      prepareError = error;
    }
    const attempt = createLiveDashboardSubmissionAttempt(executor, schedule, now, targetSheet);
    await saveLiveDashboardSubmissionAttempt(attempt);
    if (!retryRecord && (!state || !LiveDashboardSubmission.isSnapshotFresh(state, now))) {
      await saveLiveDashboardAutoUploadState(executor, targetSheet, {
        status: "waiting_snapshot",
        triggerType: "actual_segment_end",
        failureNode: prepareError?.failureNode || "validate_snapshot",
        errorMessage: prepareError?.message || "刷新后尚未获得新快照",
      });
      const waiting = await finalizeLiveDashboardSubmissionAttempt(attempt, {
        status: "waiting_snapshot",
        failureNode: prepareError?.failureNode || "validate_snapshot",
        errorMessage: prepareError?.message || "刷新后尚未获得新快照",
        scheduledEndAt: LiveDashboardSubmission.scheduleEntryEndAt(schedule)?.toISOString() || "",
      });
      results.push(waiting);
      continue;
    }
    try {
      const result = await submitLiveDashboardSchedule({
        executor,
        schedule,
        state,
        retryRecord,
        targetSheet,
        triggerType: "actual_segment_end",
        now,
      });
      const finalized = await finalizeLiveDashboardSubmissionAttempt(attempt, {
        status: result.status || result.phase || "submitted",
        sheetId: result.sheetId || targetSheet.id,
        targetSheetId: result.sheetId || targetSheet.id,
        connectionId: result.connectionId || null,
        accountId: result.accountId || null,
        targetRevision: result.targetRevision ?? null,
        matchBasis: result.matchBasis || "",
        selectionMode: result.selectionMode || "",
        scheduledEndAt: result.scheduledEndAt || "",
        snapshotCapturedAt: result.snapshotCapturedAt || state?.snapshot?.capturedAt || "",
        errorMessage: "",
        failureNode: "",
      });
      results.push(finalized);
    } catch (error) {
      const failed = await finalizeLiveDashboardSubmissionAttempt(attempt, {
        status: "failed",
        failureNode: error.failureNode || "upload_data_sheet",
        errorMessage: error.message || "直播大屏定时提交失败",
        scheduledEndAt: LiveDashboardSubmission.scheduleEntryEndAt(schedule)?.toISOString() || "",
      });
      results.push(failed);
    }
  }
  return results;
}


async function executeLiveDashboardFinalizeRun() {
  const startedAt = new Date().toISOString();
  try {
    const results = await runScheduledLiveDashboardSubmissions();
    const hasAttention = results.some((item) =>
      !["submitted", "protected", "recovered_manually"].includes(item.status)
    );
    const finished = await saveLiveDashboardFinalizeRun({
      status: hasAttention ? "attention" : "succeeded",
      startedAt,
      finishedAt: new Date().toISOString(),
      attemptCount: results.length,
      results,
    });
    return finished;
  } catch (error) {
    const failed = {
      status: "failed",
      startedAt,
      finishedAt: new Date().toISOString(),
      attemptCount: 0,
      failureNode: error.failureNode || "load_finalize_context",
      errorMessage: error.message || "自动提交任务启动失败",
      extensionVersion: browserExtensionVersion(),
    };
    await saveLiveDashboardFinalizeRun(failed);
    await safelyRecordBrowserSessionUploadAttempt({
      profileId: "live_dashboard_finalize",
      triggerType: "schedule_end",
      status: "failed",
      failureNode: failed.failureNode,
      errorMessage: failed.errorMessage,
      attemptedAt: startedAt,
    });
    throw errorWithFailureNode(error, failed.failureNode);
  }
}
async function restoreLiveDashboardFinalizeAlarm() {
  const alarms = alarmApi();
  if (!alarms?.create) return null;
  alarms.create(finalizeAlarmName, {
    periodInMinutes: finalizePeriodMinutes,
  });
  return { periodInMinutes: finalizePeriodMinutes };
}

    return {
      getLiveDashboardSubmissionStatus,
      saveLiveDashboardAutoUploadPolicy,
      setLiveDashboardCapturePaused,
      retryLiveDashboardAutoUpload,
      safelyRecordUploadAttempt: safelyRecordBrowserSessionUploadAttempt,
      submitCurrentLiveDashboard,
      executeLiveDashboardFinalizeRun,
      restoreLiveDashboardFinalizeAlarm,
    };
  }

  return { create };
});
