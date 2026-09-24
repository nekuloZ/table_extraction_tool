// 采集执行器调度 controller：维护执行器配置、持久化与 MV3 闹钟调度。
// 页面定位、页面状态和实际采集由明确注入的依赖完成。
(function initCaptureLabSchedulerController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureLabSchedulerController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureLabSchedulerControllerApi() {
  function create(dependencies = {}) {
    const {
      chrome,
      activeTab,
      alarmApi,
      autoFollowProfileIds,
      captureExecutorGapMs,
      captureLabAlarmName,
      captureLabConfigKey,
      captureLabExecutorsKey,
      captureProfile,
      defaultCaptureIntervalMs,
      defaultCaptureProfileId,
      defaultCaptureScheduleMinute,
      defaultCaptureScheduleMode,
      getCaptureLabPageState,
      isSupportedCaptureUrl,
      persistCaptureRuntimeTarget,
      requireAlarmApi,
      resolveCaptureLabTab,
      runScheduledCaptureLabExecutor,
      setActiveCaptureExecutorStep,
      wait,
    } = dependencies;

function normalizeCaptureScheduleMinute(value, fallback = defaultCaptureScheduleMinute) {
  const minute = Number(value);
  if (minute === 30) return 30;
  if (minute === 0) return 0;
  return fallback === 30 ? 30 : 0;
}

function normalizeCaptureScheduleMode(value, fallback = defaultCaptureScheduleMode) {
  const mode = String(value || "").trim();
  if (mode === "half_hourly") return "half_hourly";
  if (mode === "hourly") return "hourly";
  return fallback === "half_hourly" ? "half_hourly" : "hourly";
}

function inferCaptureScheduleMode(input = {}) {
  if (input.scheduleMode) {
    return normalizeCaptureScheduleMode(input.scheduleMode);
  }
  if (normalizeCaptureScheduleMinute(input.scheduleMinute) === 30) {
    return "half_hourly";
  }
  const nextRun = new Date(input.nextRunAt);
  if (Number.isFinite(nextRun.getTime())) {
    return normalizeCaptureScheduleMinute(nextRun.getMinutes() >= 30 ? 30 : 0) === 30
      ? "half_hourly"
      : "hourly";
  }
  return defaultCaptureScheduleMode;
}

function nextScheduledCaptureTime(scheduleMode = defaultCaptureScheduleMode, nowMs = Date.now(), { allowNow = false } = {}) {
  const mode = normalizeCaptureScheduleMode(scheduleMode);
  const hourStart = new Date(nowMs);
  hourStart.setMinutes(0, 0, 0);
  const candidateMinutes = mode === "half_hourly" ? [0, 30, 60] : [0, 60];
  for (const minute of candidateMinutes) {
    const next = new Date(hourStart);
    next.setMinutes(minute);
    if (allowNow ? next.getTime() >= nowMs : next.getTime() > nowMs) {
      return next.getTime();
    }
  }
  return hourStart.getTime() + 60 * 60 * 1000;
}

function createCaptureLabExecutorId() {
  const random = Math.random().toString(36).slice(2, 8);
  return `exec_${Date.now().toString(36)}_${random}`;
}

function meaningfulCaptureLabExecutorName(name, fallback) {
  const normalizedName = String(name || "").trim();
  if (!normalizedName || /^\d+$/.test(normalizedName) || normalizedName.length < 2) {
    return String(fallback || "采集执行器").trim();
  }
  return normalizedName;
}

function captureLabExecutorAutoName(input = {}, profile = captureProfile(input.profileId)) {
  const roomName = String(input.roomName || "").trim();
  const accountName = String(input.accountName || "").trim();
  const accountId = Number(input.accountId);
  return [roomName, accountName, profile.label].filter(Boolean).join(" · ");
}

function isAutoFollowProfile(profileId) {
  return autoFollowProfileIds.has(captureProfile(profileId).id);
}

function normalizeFollowMode(value, profileId) {
  if (!isAutoFollowProfile(profileId)) return "strict";
  return String(value || "auto") === "strict" ? "strict" : "auto";
}

function normalizeRuntimeTarget(input = {}) {
  const target = input.runtimeTarget || {};
  return {
    tabId: Number.isInteger(target.tabId) ? target.tabId : Number.isInteger(input.tabId) ? input.tabId : null,
    windowId: Number.isInteger(target.windowId) ? target.windowId : Number.isInteger(input.windowId) ? input.windowId : null,
    pageUrl: String(target.pageUrl || input.pageUrl || ""),
    pageTitle: String(target.pageTitle || input.pageTitle || ""),
    resolvedAt: String(target.resolvedAt || ""),
    matchMode: String(target.matchMode || "") || "strict",
  };
}

function normalizeCaptureLabExecutor(input = {}) {
  const profile = captureProfile(input.profileId);
  const scheduleMode = inferCaptureScheduleMode(input);
  const scheduleMinute = scheduleMode === "half_hourly" ? 30 : 0;
  const roomName = String(input.roomName || "").trim();
  const accountName = String(input.accountName || "").trim();
  const accountId = Number(input.accountId);
  const connectionId = Number(input.connectionId);
  const containerId = String(input.containerId || "").trim();
  const fallbackName = String(input.pageTitle || profile.label || "采集执行器").trim();
  return {
    id: input.id || createCaptureLabExecutorId(),
    name:
      captureLabExecutorAutoName({ ...input, roomName, accountName }, profile) ||
      meaningfulCaptureLabExecutorName(input.name, fallbackName),
    enabled: input.enabled !== false,
    profileId: profile.id,
    profileLabel: profile.label,
    intervalMs: defaultCaptureIntervalMs,
    scheduleMode,
    scheduleMinute,
    tabs: Array.isArray(input.tabs) && input.tabs.length ? input.tabs : profile.defaultTabs,
    pageUrl: String(input.pageUrl || ""),
    pageTitle: String(input.pageTitle || ""),
    tabId: Number.isInteger(input.tabId) ? input.tabId : null,
    windowId: Number.isInteger(input.windowId) ? input.windowId : null,
    followMode: normalizeFollowMode(input.followMode, profile.id),
    runtimeTarget: normalizeRuntimeTarget(input),
    roomName,
    accountName,
    ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
    ...(Number.isSafeInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
    ...(containerId ? { containerId } : {}),
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: input.updatedAt || new Date().toISOString(),
    nextRunAt: input.nextRunAt || null,
    lastRunAt: input.lastRunAt || null,
    lastStatus: input.lastStatus || "",
    lastError: input.lastError || "",
  };
}

function sameCaptureLabExecutorTarget(left = {}, right = {}) {
  if (left.id && right.id && left.id === right.id) return true;
  const profile = captureProfile(left.profileId);
  if (profile.id !== captureProfile(right.profileId).id) return false;
  if (isAutoFollowProfile(profile.id)) {
    const leftContainer = String(left.containerId || "").trim();
    const rightContainer = String(right.containerId || "").trim();
    if (leftContainer && rightContainer && leftContainer !== rightContainer) return false;
    const leftAccountId = Number(left.accountId);
    const rightAccountId = Number(right.accountId);
    return (
      String(left.roomName || "").trim() === String(right.roomName || "").trim() &&
      (Number.isSafeInteger(leftAccountId) && leftAccountId > 0 &&
      Number.isSafeInteger(rightAccountId) && rightAccountId > 0
        ? leftAccountId === rightAccountId
        : String(left.accountName || "").trim() === String(right.accountName || "").trim())
    );
  }
  if (!left?.pageUrl || !right?.pageUrl) return false;
  return profile.sameTargetUrl(left.pageUrl, right.pageUrl) || left.pageUrl === right.pageUrl;
}

function executorTimestamp(executor = {}) {
  return new Date(executor.updatedAt || executor.createdAt || 0).getTime() || 0;
}

function dedupeCaptureLabExecutors(executors = []) {
  const sorted = executors
    .map(normalizeCaptureLabExecutor)
    .filter((executor) => executor.pageUrl)
    .sort((left, right) => {
      if (left.enabled !== right.enabled) return left.enabled ? -1 : 1;
      return executorTimestamp(right) - executorTimestamp(left);
    });
  const result = [];
  for (const executor of sorted) {
    if (result.some((existing) => sameCaptureLabExecutorTarget(existing, executor))) {
      continue;
    }
    result.push(executor);
  }
  return result.sort((left, right) => executorTimestamp(right) - executorTimestamp(left));
}

async function saveCaptureLabExecutors(executors = []) {
  const normalized = dedupeCaptureLabExecutors(executors);
  await chrome.storage.local.set({
    [captureLabExecutorsKey]: normalized,
  });
  return normalized;
}

function migrateLegacyCaptureLabConfig(config) {
  if (!config?.pageUrl) return null;
  return normalizeCaptureLabExecutor({
    ...config,
    id: config.id || "legacy_default",
    name: config.name || config.pageTitle || config.profileLabel || "旧版定时采集",
  });
}

async function getCaptureLabExecutors() {
  const result = await chrome.storage.local.get([
    captureLabExecutorsKey,
    captureLabConfigKey,
  ]);
  const existing = Array.isArray(result[captureLabExecutorsKey])
    ? result[captureLabExecutorsKey].map(normalizeCaptureLabExecutor)
    : [];
  if (existing.length) {
    const cleaned = dedupeCaptureLabExecutors(existing);
    if (cleaned.length !== existing.length) {
      await saveCaptureLabExecutors(cleaned);
    }
    return cleaned;
  }

  const migrated = migrateLegacyCaptureLabConfig(result[captureLabConfigKey]);
  if (!migrated) return [];
  await saveCaptureLabExecutors([migrated]);
  return [migrated];
}

function getCaptureLabAlarm() {
  const alarms = alarmApi();
  if (!alarms?.get) return Promise.resolve(null);
  return new Promise((resolve) => {
    alarms.get(captureLabAlarmName, (alarm) => resolve(alarm || null));
  });
}

function nextEnabledCaptureLabExecutor(executors = [], nowMs = Date.now()) {
  return executors
    .filter((executor) => executor.enabled)
    .map((executor) => {
      const time = new Date(executor.nextRunAt).getTime();
      return {
        executor,
        time: Number.isFinite(time)
          ? time
          : nextScheduledCaptureTime(executor.scheduleMode, nowMs),
      };
    })
    .sort((left, right) => left.time - right.time)[0] || null;
}

async function createCaptureLabAlarm(executors = [], { clearExisting = false } = {}) {
  const alarms = requireAlarmApi();
  if (clearExisting) {
    await alarms.clear(captureLabAlarmName);
  }
  const nowMs = Date.now();
  const normalized = executors.map((executor) => {
    const currentNextRun = new Date(executor.nextRunAt).getTime();
    return normalizeCaptureLabExecutor({
      ...executor,
      nextRunAt:
        executor.enabled &&
        (!Number.isFinite(currentNextRun) || currentNextRun < nowMs - 5000)
          ? new Date(
              nextScheduledCaptureTime(executor.scheduleMode, nowMs, {
                allowNow: true,
              })
            ).toISOString()
          : executor.nextRunAt,
    });
  });
  // Compass 直播大屏在排班结束时走结构化提交，不属于截图执行器调度。
  const screenshotExecutors = normalized.filter(
    (executor) => executor.profileId !== "compass_live_dashboard"
  );
  const next = nextEnabledCaptureLabExecutor(screenshotExecutors, nowMs);
  if (!next) {
    await alarms.clear(captureLabAlarmName);
    await saveCaptureLabExecutors(normalized);
    return normalized;
  }
  alarms.create(captureLabAlarmName, {
    when: next.time,
  });
  await saveCaptureLabExecutors(
    normalized.map((executor) => ({
      ...executor,
      alarmEnsuredAt: new Date().toISOString(),
    }))
  );
  return normalized;
}

async function ensureCaptureLabAlarm() {
  const executors = await getCaptureLabExecutors();
  if (
    !executors.some(
      (executor) =>
        executor.enabled && executor.profileId !== "compass_live_dashboard"
    )
  ) {
    await alarmApi()?.clear?.(captureLabAlarmName);
    return executors;
  }
  const alarms = alarmApi();
  if (!alarms?.create) return executors;
  const existingAlarm = await getCaptureLabAlarm();
  if (existingAlarm) return executors;
  return createCaptureLabAlarm(executors);
}

async function runScheduledCaptureLab() {
  const nowMs = Date.now();
  const executors = await getCaptureLabExecutors();
  const dueExecutors = executors.filter((executor) => {
    if (autoFollowProfileIds.has(executor.profileId)) return false;
    if (!executor.enabled) return false;
    const nextRunMs = new Date(executor.nextRunAt).getTime();
    return !Number.isFinite(nextRunMs) || nextRunMs <= nowMs + 5000;
  });

  if (!dueExecutors.length) {
    await createCaptureLabAlarm(executors, { clearExisting: true });
    return [];
  }

  const results = [];
  for (const [index, executor] of dueExecutors.entries()) {
    setActiveCaptureExecutorStep(executor, index, dueExecutors.length, "scheduled");
    const result = await runScheduledCaptureLabExecutor(executor);
    results.push({ executorId: executor.id, ...result });
    await wait(captureExecutorGapMs(executor.profileId));
  }

  const finishedAt = new Date().toISOString();
  const resultById = new Map(results.map((result) => [result.executorId, result]));
  const currentExecutors = await getCaptureLabExecutors();
  const updatedExecutors = currentExecutors.map((executor) => {
    const result = resultById.get(executor.id);
    if (!result) return executor;
    return normalizeCaptureLabExecutor({
      ...executor,
      nextRunAt: new Date(
        nextScheduledCaptureTime(executor.scheduleMode, Date.now())
      ).toISOString(),
      lastRunAt: finishedAt,
      lastStatus: result.ok ? "succeeded" : "failed",
      lastError: result.ok ? "" : result.error || "定时采集失败",
      updatedAt: finishedAt,
    });
  });
  await createCaptureLabAlarm(updatedExecutors, { clearExisting: true });
  return results;
}

function captureLabExecutorMatchesPage(executor, profile, pageUrl) {
  return (
    executor.profileId === profile.id &&
    (profile.sameTargetUrl(executor.pageUrl, pageUrl) ||
      executor.pageUrl === pageUrl)
  );
}

function nextCaptureLabRunAt(enabled, scheduleMode, existing = null) {
  if (!enabled) return null;
  const currentNextRun = new Date(existing?.nextRunAt).getTime();
  if (
    existing?.enabled &&
    existing.scheduleMode === scheduleMode &&
    Number.isFinite(currentNextRun) &&
    currentNextRun >= Date.now() - 5000
  ) {
    return existing.nextRunAt;
  }
  return new Date(
    nextScheduledCaptureTime(scheduleMode, Date.now(), { allowNow: true })
  ).toISOString();
}

async function upsertCaptureLabExecutor(
  input = {},
  { defaultEnabled = false, forceEnabled = null } = {}
) {
  requireAlarmApi();
  const tab = await activeTab();
  const profileId = input.profileId || defaultCaptureProfileId;
  const profile = captureProfile(profileId);
  const pageUrl = input.pageUrl || tab?.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`请先打开${profile.label}，再注册执行器。`);
  }
  const tabMatchesPage =
    tab?.url &&
    (profile.sameTargetUrl(tab.url, pageUrl) || tab.url === pageUrl);
  const intervalMs = defaultCaptureIntervalMs;
  const scheduleMode = normalizeCaptureScheduleMode(
    input.scheduleMode,
    normalizeCaptureScheduleMinute(input.scheduleMinute) === 30
      ? "half_hourly"
      : "hourly"
  );
  const scheduleMinute = scheduleMode === "half_hourly" ? 30 : 0;
  const executors = await getCaptureLabExecutors();
  const now = new Date().toISOString();
  const existingById = input.instanceId
    ? executors.find((executor) => executor.id === input.instanceId)
    : null;
  const roomName = String(input.roomName || existingById?.roomName || "").trim();
  const accountName = String(input.accountName || existingById?.accountName || "").trim();
  const matchesCurrentTarget = (executor) => isAutoFollowProfile(profile.id)
    ? sameCaptureLabExecutorTarget(executor, {
      profileId: profile.id,
      roomName,
      accountName,
      accountId: input.accountId,
      containerId: input.containerId,
    })
    : captureLabExecutorMatchesPage(executor, profile, pageUrl);
  const existingIndex = input.instanceId
    ? executors.findIndex((executor) => executor.id === input.instanceId)
    : executors.findIndex(matchesCurrentTarget);
  const existing = existingIndex >= 0 ? executors[existingIndex] : null;
  if (!roomName) {
    throw new Error("请选择系统直播间后再注册执行器。");
  }
  if (!accountName) {
    throw new Error("请选择账号后再注册执行器。");
  }
  const enabled =
    forceEnabled === null ? (existing ? existing.enabled : defaultEnabled) : forceEnabled;
  const config = normalizeCaptureLabExecutor({
    ...existing,
    id: existing?.id || input.instanceId || createCaptureLabExecutorId(),
    name: captureLabExecutorAutoName({ roomName, accountName }, profile),
    enabled,
    profileId: profile.id,
    profileLabel: profile.label,
    intervalMs,
    scheduleMode,
    scheduleMinute,
    tabs: input.tabs || profile.defaultTabs,
    pageUrl,
    pageTitle: input.pageTitle || (tabMatchesPage ? tab?.title : existing?.pageTitle) || "",
    tabId: tabMatchesPage ? tab?.id || null : existing?.tabId || null,
    windowId: tabMatchesPage ? tab?.windowId || null : existing?.windowId || null,
    followMode: normalizeFollowMode(input.followMode || existing?.followMode, profile.id),
    runtimeTarget: normalizeRuntimeTarget({
      runtimeTarget: {
        ...(existing?.runtimeTarget || {}),
        tabId: tabMatchesPage ? tab?.id || null : existing?.tabId || null,
        windowId: tabMatchesPage ? tab?.windowId || null : existing?.windowId || null,
        pageUrl,
        pageTitle: input.pageTitle || (tabMatchesPage ? tab?.title : existing?.pageTitle) || "",
        resolvedAt: tabMatchesPage ? now : existing?.runtimeTarget?.resolvedAt || "",
        matchMode: tabMatchesPage ? "manual_connection" : existing?.runtimeTarget?.matchMode || "strict",
      },
    }),
    roomName,
    accountName,
    accountId: Number(input.accountId) || Number(existing?.accountId) || null,
    containerId: String(input.containerId || existing?.containerId || "").trim(),
    connectionId: Number(input.connectionId) ||
      (!input.accountId || Number(input.accountId) === Number(existing?.accountId)
        ? Number(existing?.connectionId) || null : null),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    nextRunAt: nextCaptureLabRunAt(enabled, scheduleMode, existing),
    lastError: enabled ? "" : existing?.lastError || "",
  });
  const nextExecutors = [
    ...executors.filter(
      (executor, index) =>
        index !== existingIndex &&
        executor.id !== input.instanceId &&
        !matchesCurrentTarget(executor)
    ),
    config,
  ];
  await createCaptureLabAlarm(nextExecutors, { clearExisting: true });
  return {
    active: config,
    executors: await getCaptureLabExecutors(),
  };
}

async function registerCaptureLabExecutor(input = {}) {
  return upsertCaptureLabExecutor(input, { defaultEnabled: false });
}

async function startCaptureLabSchedule(input = {}) {
  return upsertCaptureLabExecutor(input, { forceEnabled: true });
}

async function toggleCaptureLabSchedule(input = {}) {
  requireAlarmApi();
  if (!input.instanceId) {
    throw new Error("缺少执行器实例 ID，无法切换定时状态。");
  }
  const executors = await getCaptureLabExecutors();
  const enabled = input.enabled !== false;
  let active = null;
  const nextExecutors = executors.map((executor) => {
    if (executor.id !== input.instanceId) return executor;
    const scheduleMode = normalizeCaptureScheduleMode(
      input.scheduleMode || executor.scheduleMode,
      normalizeCaptureScheduleMinute(input.scheduleMinute, executor.scheduleMinute) === 30
        ? "half_hourly"
        : executor.scheduleMode
    );
    active = normalizeCaptureLabExecutor({
      ...executor,
      enabled,
      scheduleMode,
      scheduleMinute: scheduleMode === "half_hourly" ? 30 : 0,
      tabs: input.tabs || executor.tabs,
      updatedAt: new Date().toISOString(),
      nextRunAt: nextCaptureLabRunAt(enabled, scheduleMode),
      lastError: enabled ? "" : executor.lastError || "",
    });
    return active;
  });
  if (!active) {
    throw new Error("没有找到当前页已注册的执行器。");
  }
  await createCaptureLabAlarm(nextExecutors, { clearExisting: true });
  return {
    active,
    executors: await getCaptureLabExecutors(),
  };
}

async function stopCaptureLabSchedule(input = {}) {
  const executors = await getCaptureLabExecutors();
  const nextExecutors = input.instanceId
    ? executors.filter((executor) => executor.id !== input.instanceId)
    : [];
  const savedExecutors = await createCaptureLabAlarm(nextExecutors, { clearExisting: true });
  return {
    enabled: savedExecutors.some((executor) => executor.enabled),
    executors: savedExecutors,
  };
}

async function reidentifyCaptureLabExecutor(input = {}) {
  if (!input.instanceId) throw new Error("缺少执行器实例 ID，无法重新识别页面。");
  const executors = await getCaptureLabExecutors();
  const config = executors.find((executor) => executor.id === input.instanceId);
  if (!config) throw new Error("没有找到这个执行器实例。");
  const resolution = await resolveCaptureLabTab(config);
  if (!resolution.tab?.id) {
    throw new Error(
      resolution.matchMode === "ambiguous"
        ? "找到多个可能的大屏页面，请暂时只保留一个对应直播间的大屏标签页。"
        : "没有找到匹配的大屏页面，请打开新一轮直播的大屏后重试。"
    );
  }
  const active = await persistCaptureRuntimeTarget(config, resolution.tab, resolution.matchMode);
  return {
    active,
    pageState: await getCaptureLabPageState(active),
  };
}

async function restoreCaptureLabAlarm() {
  return ensureCaptureLabAlarm();
}

    return {
      ensureCaptureLabAlarm,
      getCaptureLabExecutors,
      isAutoFollowProfile,
      normalizeCaptureLabExecutor,
      normalizeFollowMode,
      registerCaptureLabExecutor,
      reidentifyCaptureLabExecutor,
      restoreCaptureLabAlarm,
      runScheduledCaptureLab,
      saveCaptureLabExecutors,
      startCaptureLabSchedule,
      stopCaptureLabSchedule,
      toggleCaptureLabSchedule,
    };
  }

  return { create };
});
