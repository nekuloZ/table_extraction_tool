// 同行采集 controller：负责 Buyin 页面采集、数据导入与每日回填计划。
// Chrome/CDP、页面脚本和工作台请求全部通过明确依赖传入。
(function initCompetitorCollectionController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CompetitorCollectionController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCompetitorCollectionControllerApi() {
  function create(dependencies = {}) {
    const {
      chrome,
      alarmApi,
      attachDebugger,
      buyinCompetitorDefaultPage,
      captureExecutorQueueState,
      competitorAlarmName,
      competitorBackfillBatchLimit,
      competitorCdpSettleMs,
      competitorScheduleKey,
      debuggerCaptureErrorMessage,
      defaultCompetitorScheduleTime,
      detachDebugger,
      ensureBuyinContentScript,
      findBuyinTab,
      getCaptureLabPageState,
      requestJson,
      requireAlarmApi,
      sendDebuggerCommand,
      sendTabMessage,
      updateActiveCaptureExecutorJob,
      wait,
      waitForTabComplete,
    } = dependencies;

function normalizeCompetitorTimeOfDay(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return defaultCompetitorScheduleTime;
  const hour = Math.max(0, Math.min(23, Number(match[1]) || 0));
  const minute = Math.max(0, Math.min(59, Number(match[2]) || 0));
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function nextCompetitorRunAt(enabled, timeOfDay) {
  if (!enabled) return "";
  const [hour, minute] = normalizeCompetitorTimeOfDay(timeOfDay)
    .split(":")
    .map((value) => Number(value));
  const nextRun = new Date();
  nextRun.setHours(hour, minute, 0, 0);
  if (nextRun.getTime() <= Date.now() + 1000) {
    nextRun.setDate(nextRun.getDate() + 1);
  }
  return nextRun.toISOString();
}

function normalizeCompetitorSchedule(input = {}) {
  const enabled = input.enabled === true;
  const timeOfDay = normalizeCompetitorTimeOfDay(input.timeOfDay);
  return {
    enabled,
    timeOfDay,
    nextRunAt: input.nextRunAt || nextCompetitorRunAt(enabled, timeOfDay),
    lastRunAt: input.lastRunAt || "",
    lastResult: input.lastResult || null,
    lastError: input.lastError || "",
  };
}

async function getCompetitorSchedule() {
  const result = await chrome.storage.local.get([competitorScheduleKey]);
  return normalizeCompetitorSchedule(result[competitorScheduleKey] || {});
}

async function saveCompetitorSchedule(schedule) {
  const normalized = normalizeCompetitorSchedule(schedule);
  await chrome.storage.local.set({ [competitorScheduleKey]: normalized });
  return normalized;
}

async function createCompetitorAlarm(schedule, { clearExisting = false } = {}) {
  const alarms = requireAlarmApi();
  const normalized = normalizeCompetitorSchedule(schedule);
  if (clearExisting) {
    await alarms.clear(competitorAlarmName);
  }
  if (!normalized.enabled) {
    await alarms.clear(competitorAlarmName);
    return saveCompetitorSchedule({
      ...normalized,
      nextRunAt: "",
    });
  }
  const nextRunAt = nextCompetitorRunAt(true, normalized.timeOfDay);
  alarms.create(competitorAlarmName, {
    when: Date.parse(nextRunAt),
    periodInMinutes: 24 * 60,
  });
  return saveCompetitorSchedule({
    ...normalized,
    nextRunAt,
    lastError: "",
  });
}

async function ensureCompetitorAlarm() {
  const schedule = await getCompetitorSchedule();
  if (!schedule.enabled) {
    await alarmApi()?.clear?.(competitorAlarmName);
    return schedule;
  }
  const existing = await alarmApi()?.get?.(competitorAlarmName);
  if (!existing || Math.round(Number(existing.periodInMinutes) || 0) !== 24 * 60) {
    return createCompetitorAlarm(schedule, { clearExisting: true });
  }
  return schedule;
}

async function restoreCompetitorAlarm() {
  return ensureCompetitorAlarm();
}

async function captureLabExecutorsWithPageState(executors = []) {
  const states = [];
  for (const executor of executors) {
    const pageState = await getCaptureLabPageState(executor);
    states.push({
      ...executor,
      pageUrl: pageState?.pageUrl || executor.pageUrl,
      pageTitle: pageState?.pageTitle || executor.pageTitle,
      pageState,
    });
  }
  return states;
}

async function competitorStatus() {
  const tab = await findBuyinTab();
  if (!tab?.id) {
    return {
      connected: false,
      pageUrl: "",
      pageTitle: "",
      label: "未打开 buyin",
      tone: "warn",
    };
  }
  const current = await waitForTabComplete(tab.id, 3000);
  try {
    const page = await ensureBuyinContentScript(current || tab);
    return {
      connected: true,
      pageUrl: page?.pageUrl || current?.url || tab.url || "",
      pageTitle: page?.pageTitle || current?.title || tab.title || "",
      isLoginPage: Boolean(page?.isLoginPage),
      isBuyinDarenSquarePage: Boolean(page?.isBuyinDarenSquarePage),
      isBuyinDarenProfilePage: Boolean(page?.isBuyinDarenProfilePage),
      label: page?.isLoginPage
        ? "buyin 需要登录"
        : page?.isBuyinDarenSquarePage
          ? "达人广场"
          : page?.isBuyinDarenProfilePage
            ? "达人详情"
            : "buyin 页面",
      tone: page?.isLoginPage ? "warn" : "good",
    };
  } catch (error) {
    return {
      connected: false,
      pageUrl: current?.url || tab.url || "",
      pageTitle: current?.title || tab.title || "",
      label: "脚本未就绪",
      tone: "bad",
      error: error.message || "无法检测 buyin 页面",
    };
  }
}

async function importCompetitorCapture(capture) {
  if (!capture?.payload) {
    return {
      imported: false,
      message: capture?.message || "当前页面没有可导入的同行数据。",
      capture,
    };
  }
  const imported = await requestJson("/api/competitors/import", {
    method: "POST",
    body: capture.payload,
  });
  return {
    imported: true,
    kind: capture.kind,
    capture,
    imported,
    summary: imported?.summary || {},
  };
}

function competitorSummaryCount(summary = {}, key) {
  return Number(summary?.[key]) || 0;
}

function competitorSearchItems(capture = {}) {
  return Array.isArray(capture?.payload?.items) ? capture.payload.items : [];
}

async function captureBuyinTab(tab, input = {}) {
  const current = await waitForTabComplete(tab.id, 20 * 1000);
  await ensureBuyinContentScript(current || tab);
  const response = await sendTabMessage((current || tab).id, {
    type: "BUYIN_COMPETITOR_CAPTURE",
    payload: input,
  });
  if (!response?.ok) {
    throw new Error(response?.error || "同行采集失败");
  }
  return response.data || {};
}

async function createCompetitorCdpTab(url = buyinCompetitorDefaultPage) {
  const tab = await chrome.tabs.create({
    url: "about:blank",
    active: false,
  });
  try {
    return await navigateBuyinTabWithCdp(tab, url);
  } catch (error) {
    await closeCompetitorCdpTab(tab);
    throw error;
  }
}

async function closeCompetitorCdpTab(tab) {
  if (!tab?.id) return;
  await chrome.tabs.remove(tab.id).catch(() => {});
}

async function navigateBuyinTabWithCdp(tab, url) {
  if (!tab?.id) throw new Error("没有找到可后台采集的 buyin 标签页");
  let attached = false;
  try {
    await attachDebugger(tab.id);
    attached = true;
    await sendDebuggerCommand(tab.id, "Page.enable").catch(() => {});
    await sendDebuggerCommand(tab.id, "Page.navigate", { url });
    const current = await waitForTabComplete(tab.id, 30 * 1000);
    await wait(competitorCdpSettleMs);
    return current?.id ? current : await chrome.tabs.get(tab.id).catch(() => tab);
  } catch (error) {
    throw new Error(
      `CDP 后台导航失败：${debuggerCaptureErrorMessage(error)}`
    );
  } finally {
    if (attached) {
      await detachDebugger(tab.id);
    }
  }
}

async function captureCompetitorSearchAndDetails(tab, input = {}, searchCapture) {
  const keyword = String(input.keyword || "").trim();
  const captureLimit = Math.max(1, Math.min(Number(input.limit) || 1, 1));
  const listItems = competitorSearchItems(searchCapture).slice(0, captureLimit);
  if (!listItems.length) {
    return {
      imported: false,
      kind: "search_and_detail",
      message: "已搜索抖音号，但没有抓到同行达人列表。",
      capture: searchCapture,
      summary: {
        profileCount: 0,
        sessionCount: 0,
        detailProfileCount: 0,
        failedDetailCount: 0,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  }

  const listImport = await importCompetitorCapture(searchCapture);
  const details = [];
  const failures = [];
  let sessionCount = 0;
  let detailProfileCount = 0;
  let currentTab = tab;

  for (const item of listItems) {
    const profileUrl = item.profileUrl || item.profile_url || "";
    if (!profileUrl) {
      failures.push({
        uid: item.uid || "",
        name: item.name || "",
        error: "缺少达人详情页 URL",
      });
      continue;
    }
    try {
      currentTab = await navigateBuyinTabWithCdp(currentTab, profileUrl);
      const detailCapture = await captureBuyinTab(currentTab, {
        keyword,
        profile: item,
        limit: 1,
      });
      if (detailCapture.loginRequired) {
        return {
          imported: Boolean(listImport.imported),
          loginRequired: true,
          kind: "search_and_detail",
          message: "buyin 需要登录，请在打开的页面完成登录后再采集。",
          capture: searchCapture,
          details,
          failures,
          summary: {
            profileCount: listItems.length,
            sessionCount,
            detailProfileCount,
            failedDetailCount: failures.length,
          },
          captureEngine: "cdp-debugger",
          backgroundCapture: true,
        };
      }
      if (detailCapture.kind !== "profile_detail") {
        throw new Error(
          detailCapture.message ||
            `达人详情页未返回场景分析数据：kind=${detailCapture.kind || "unknown"} page=${
              detailCapture.pageUrl || ""
            }`
        );
      }
      const detailImport = await importCompetitorCapture(detailCapture);
      const detailSessionCount = competitorSummaryCount(
        detailImport.summary,
        "sessionCount"
      );
      sessionCount += detailSessionCount;
      detailProfileCount += detailImport.imported ? 1 : 0;
      details.push({
        uid: item.uid || detailCapture.payload?.opened?.uid || "",
        name: item.name || detailCapture.payload?.opened?.name || "",
        profileUrl,
        imported: detailImport.imported,
        sessionCount: detailSessionCount,
      });
    } catch (error) {
      failures.push({
        uid: item.uid || "",
        name: item.name || "",
        profileUrl,
        error: error.message || "达人详情采集失败",
      });
    }
  }

  return {
    imported: Boolean(listImport.imported || detailProfileCount),
    kind: "search_and_detail",
    capture: searchCapture,
    details,
    failures,
    summary: {
      profileCount: listItems.length,
      sessionCount,
      detailProfileCount,
      failedDetailCount: failures.length,
    },
    captureEngine: "cdp-debugger",
    backgroundCapture: true,
  };
}

async function captureCompetitorProfileDetail(input = {}) {
  const profile = input.profile || {};
  const profileUrl = input.profileUrl || profile.profileUrl || profile.profile_url || "";
  const keyword = String(input.keyword || profile.sourceKeyword || "").trim();
  const baseFailure = {
    uid: profile.uid || "",
    name: profile.name || "",
    profileUrl,
  };
  if (!profileUrl) {
    return {
      imported: false,
      kind: "profile_detail",
      details: [],
      failures: [
        {
          ...baseFailure,
          error: "缺少达人详情页 URL",
        },
      ],
      summary: {
        profileCount: 1,
        sessionCount: 0,
        detailProfileCount: 0,
        failedDetailCount: 1,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  }

  let captureTab = null;
  try {
    captureTab = await createCompetitorCdpTab(profileUrl);
    const detailCapture = await captureBuyinTab(captureTab, {
      keyword,
      profile,
      limit: 1,
      backgroundCapture: true,
      captureEngine: "cdp-debugger",
    });
    if (detailCapture.loginRequired) {
      return {
        imported: false,
        loginRequired: true,
        kind: "profile_detail",
        message: "buyin 需要登录，请在打开的页面完成登录后再采集。",
        details: [],
        failures: [],
        summary: {
          profileCount: 1,
          sessionCount: 0,
          detailProfileCount: 0,
          failedDetailCount: 0,
        },
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    if (detailCapture.kind !== "profile_detail") {
      throw new Error(
        detailCapture.message ||
          `达人详情页未返回场景分析数据：kind=${detailCapture.kind || "unknown"} page=${
            detailCapture.pageUrl || ""
          }`
      );
    }

    const detailImport = await importCompetitorCapture(detailCapture);
    const sessionCount = competitorSummaryCount(detailImport.summary, "sessionCount");
    return {
      imported: Boolean(detailImport.imported),
      kind: "profile_detail",
      capture: detailCapture,
      details: [
        {
          uid: profile.uid || detailCapture.payload?.opened?.uid || "",
          name: profile.name || detailCapture.payload?.opened?.name || "",
          profileUrl,
          imported: detailImport.imported,
          sessionCount,
        },
      ],
      failures: [],
      summary: {
        profileCount: detailImport.imported ? 1 : 0,
        sessionCount,
        detailProfileCount: detailImport.imported ? 1 : 0,
        failedDetailCount: 0,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  } catch (error) {
    return {
      imported: false,
      kind: "profile_detail",
      details: [],
      failures: [
        {
          ...baseFailure,
          error: error.message || "达人详情采集失败",
        },
      ],
      summary: {
        profileCount: 1,
        sessionCount: 0,
        detailProfileCount: 0,
        failedDetailCount: 1,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  } finally {
    if (captureTab) await closeCompetitorCdpTab(captureTab);
  }
}

async function captureActiveBuyinCompetitor(input = {}) {
  const douyinAccountId = String(input.douyinAccountId || input.uid || "").trim();
  const directProfileUrl =
    input.profileUrl || input.profile?.profileUrl || input.profile?.profile_url || "";
  // 只有已经持有有效详情页 URL（含 Buyin 内部 uid）时才直接采集详情；
  // 不能拿抖音号直接拼详情页 URL，否则 uid 参数错误。
  if (input.mode === "profile_detail" && directProfileUrl) {
    return captureCompetitorProfileDetail({
      ...input,
      mode: "profile_detail",
      profileUrl: directProfileUrl,
      profile: input.profile || { uid: douyinAccountId },
      keyword: input.keyword || "",
    });
  }

  const captureTab = await createCompetitorCdpTab(buyinCompetitorDefaultPage);
  try {
    const capture = await captureBuyinTab(captureTab, {
      ...input,
      backgroundCapture: true,
      captureEngine: "cdp-debugger",
    });
    if (capture.loginRequired) {
      return {
        imported: false,
        loginRequired: true,
        kind: "login_required",
        message: "buyin 需要登录，请先点“打开 buyin”完成登录，再回到系统后台采集。",
        capture,
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    if (["search_not_ready", "search_empty", "search_mismatch"].includes(capture.kind)) {
      const payload = capture.payload || {};
      return {
        imported: false,
        kind: capture.kind,
        message: payload.message || "Buyin 搜索未返回可用结果",
        capture,
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    if (capture.kind === "search_list") {
      if (input.mode === "search_and_detail") {
        return captureCompetitorSearchAndDetails(captureTab, input, capture);
      }
      return {
        ...(await importCompetitorCapture(capture)),
        kind: "search_list",
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    return {
      ...(await importCompetitorCapture(capture)),
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  } finally {
    await closeCompetitorCdpTab(captureTab);
  }
}

function competitorProfileUrl(profile = {}) {
  return profile.profileUrl || profile.profile_url || "";
}

function competitorProfileNeedsBackfill(profile = {}) {
  const sessionCount = Number(profile.sessionCount || profile.session_count || 0);
  return Boolean(competitorProfileUrl(profile)) && (sessionCount === 0 || sessionCount === 20);
}

function competitorProfileCanCollect(profile = {}) {
  return Boolean(competitorProfileUrl(profile));
}

function competitorBatchLimit(value) {
  const limit = Math.round(Number(value) || competitorBackfillBatchLimit);
  return Math.max(1, Math.min(limit, 50));
}

async function listCompetitorProfilesForBackfill() {
  const profiles = await requestJson("/api/competitors/profiles");
  return Array.isArray(profiles) ? profiles : [];
}

async function runScheduledCompetitorBackfill({
  triggerType = "scheduled",
  collectMode = "missing",
  limit = competitorBackfillBatchLimit,
} = {}) {
  const schedule = await getCompetitorSchedule();
  if (triggerType === "scheduled" && !schedule.enabled) {
    return { skipped: true, reason: "disabled", schedule };
  }

  const startedAt = new Date().toISOString();
  const profiles = await listCompetitorProfilesForBackfill();
  const candidateProfiles =
    collectMode === "all"
      ? profiles.filter(competitorProfileCanCollect)
      : profiles.filter(competitorProfileNeedsBackfill);
  const targets = candidateProfiles.slice(0, competitorBatchLimit(limit));
  const details = [];
  const failures = [];
  let sessionCount = 0;
  let loginRequired = false;

  for (const [index, profile] of targets.entries()) {
    updateActiveCaptureExecutorJob({
      label: `同行采集 ${index + 1}/${targets.length}`,
      triggerType,
      competitorUid: profile.uid || "",
      competitorName: profile.name || profile.sourceKeyword || "",
      stepIndex: index + 1,
      stepTotal: targets.length,
      stepStartedAt: new Date().toISOString(),
    });

    const result = await captureCompetitorProfileDetail({
      mode: "profile_detail",
      keyword: profile.sourceKeyword || profile.source_keyword || "",
      profileUrl: competitorProfileUrl(profile),
      profile,
    });
    if (result.loginRequired) {
      loginRequired = true;
      failures.push({
        uid: profile.uid || "",
        name: profile.name || profile.sourceKeyword || "",
        profileUrl: competitorProfileUrl(profile),
        error: result.message || "buyin 需要登录",
      });
      break;
    }
    details.push(...(result.details || []));
    failures.push(...(result.failures || []));
    sessionCount += competitorSummaryCount(result.summary, "sessionCount");
  }

  const summary = {
    profileCount: targets.length,
    detailProfileCount: details.length,
    failedDetailCount: failures.length,
    targetCount: targets.length,
    successCount: details.length,
    failedCount: failures.length,
    sessionCount,
    remainingCount: Math.max(0, candidateProfiles.length - targets.length),
    loginRequired,
    collectMode,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
  const nextSchedule = await saveCompetitorSchedule({
    ...schedule,
    lastRunAt: summary.finishedAt,
    nextRunAt: nextCompetitorRunAt(schedule.enabled, schedule.timeOfDay),
    lastResult: summary,
    lastError: failures[0]?.error || "",
  });
  return {
    imported: details.length > 0,
    kind: "profile_details",
    backgroundCapture: true,
    captureEngine: "cdp-debugger",
    details,
    failures,
    summary,
    schedule: nextSchedule,
  };
}

async function competitorScheduleStatus() {
  const schedule = await ensureCompetitorAlarm();
  const profiles = await listCompetitorProfilesForBackfill().catch(() => []);
  return {
    schedule,
    dueCount: profiles.filter(competitorProfileNeedsBackfill).length,
    queue: captureExecutorQueueState(),
  };
}

async function startCompetitorSchedule(input = {}) {
  const schedule = await createCompetitorAlarm(
    {
      ...(await getCompetitorSchedule()),
      enabled: true,
      timeOfDay: input.timeOfDay,
    },
    { clearExisting: true }
  );
  return competitorScheduleStatus().then((status) => ({
    ...status,
    schedule,
  }));
}

async function stopCompetitorSchedule() {
  const schedule = await createCompetitorAlarm(
    {
      ...(await getCompetitorSchedule()),
      enabled: false,
    },
    { clearExisting: true }
  );
  return {
    schedule,
    dueCount: 0,
    queue: captureExecutorQueueState(),
  };
}

    return {
      captureLabExecutorsWithPageState,
      competitorScheduleStatus,
      competitorStatus,
      restoreCompetitorAlarm,
      runScheduledCompetitorBackfill,
      startCompetitorSchedule,
      stopCompetitorSchedule,
    };
  }

  return { create };
});
