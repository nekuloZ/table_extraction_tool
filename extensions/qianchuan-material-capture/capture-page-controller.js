// 页面采集 controller：封装截图、页面刷新、脚本注入、连通性检测与单次执行。
// 调度、账号连接与业务提交通过显式依赖传入，避免它们和 Chrome 页面 API 混在后台入口。
(function initCapturePageController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CapturePageController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCapturePageControllerApi() {
  function create(dependencies = {}) {
    const {
      chrome,
      autoFollowProfileIds,
      contentScriptFiles,
      defaultCaptureIntervalMs,
      defaultCaptureProfileId,
      heavyCaptureExecutorGapMs,
      heavyCaptureTabSettleMs,
      captureTabSettleMs: defaultCaptureTabSettleMs,
      pageInjectTimeoutMs,
      pageStateTimeoutMs,
      assertCaptureScope,
      captureProfile,
      captureProfileSummary,
      captureScreenshotScope,
      captureTabWithDebugger,
      getCaptureLabExecutors,
      isAutoFollowProfile,
      isBuyinUrl,
      isReceiverMissingError,
      isSupportedCaptureUrl,
      normalizeCaptureLabExecutor,
      persistCaptureRuntimeTarget,
      rememberCaptureDownload,
      resolveCaptureLabTab,
      sanitizeFilenamePart,
      saveCaptureLabExecutors,
      setActiveCaptureExecutorStep,
      structuredCaptureFilename,
      uploadLabRun,
      wait,
      withTimeout,
    } = dependencies;

function downloadDataUrl({ url, filename }) {
  return new Promise((resolve, reject) => {
    if (!chrome.downloads?.download) {
      reject(new Error("当前插件没有 downloads 权限，请重新加载扩展。"));
      return;
    }
    chrome.downloads.download(
      {
        url,
        filename,
        saveAs: false,
        conflictAction: "uniquify",
      },
      (downloadId) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        resolve(downloadId);
      }
    );
  });
}

async function captureScreenshotToLocal(sender, input = {}) {
  const tab = sender?.tab;
  if (!tab?.id || !tab?.windowId) {
    throw new Error("没有找到当前采集页面，无法截图");
  }
  const profile = captureProfile(input.profileId);
  const scope = assertCaptureScope(captureScreenshotScope(input), "截图采集");
  let windowFullscreen = {
    requested: false,
    applied: false,
    beforeState: "",
    afterState: "",
    errorMessage: "",
  };

  try {
    if (input.fullscreenWindow === true) {
      windowFullscreen = {
        requested: true,
        applied: false,
        beforeState: "",
        afterState: "",
        errorMessage: "CDP 后台截图模式不会切换浏览器窗口全屏",
      };
    }

    await wait(profile.id === "qianchuan_dashboard" ? 1800 : windowFullscreen.requested ? 900 : 800);
    const capturedAt = new Date();
    const dataUrl = await captureTabWithDebugger(tab.id);
    const fileName = structuredCaptureFilename({
      capturedAt,
      roomName: scope.roomName,
      accountName: scope.accountName,
      profileId: profile.id,
      profileLabel: profile.label,
      pageTitle: tab.title || input.pageTitle || "",
    });
    const filename = [
      "qianchuan-captures",
      sanitizeFilenamePart(scope.roomName, "直播间"),
      sanitizeFilenamePart(scope.accountName, "账号"),
      sanitizeFilenamePart(profile.label || profile.id, "采集页面"),
      fileName,
    ].join("/");
    const downloadId = await downloadDataUrl({ url: dataUrl, filename });
    await rememberCaptureDownload({
      downloadId,
      filename,
      capturedAt: capturedAt.toISOString(),
      profileId: profile.id,
      executorInstanceId: input.executorInstanceId || "",
      roomName: scope.roomName,
      accountName: scope.accountName,
    });
    return {
      downloadId,
      filename,
      imageDataUrl: dataUrl,
      profileId: profile.id,
      profileLabel: profile.label,
      pageUrl: tab.url || input.pageUrl || "",
      pageTitle: tab.title || input.pageTitle || "",
      capturedAt: capturedAt.toISOString(),
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
      windowFullscreen,
      restoredActiveTabId: null,
    };
  } finally {
    // CDP 截图不切前台、不改窗口状态，因此不需要恢复用户当前桌面。
  }
}

async function uploadCaptureLabFailure(config, errorCode, errorMessage) {
  const now = new Date().toISOString();
  const tabs =
    Array.isArray(config?.tabs) && config.tabs.length
      ? config.tabs
      : ["live_room", "video", "aigc"];
  await uploadLabRun({
    pageUrl:
      config?.pageUrl || "https://qianchuan.jinritemai.com/uni-prom/detail",
    pageTitle: config?.pageTitle || "",
    triggerType: "scheduled",
    intervalMs: config?.intervalMs || defaultCaptureIntervalMs,
    status: "failed",
    startedAt: now,
    finishedAt: now,
    durationMs: 1,
    tabs: tabs.map((tabType) => ({
      tabType,
      status: "failed",
      recordCount: 0,
      fieldCompleteness: 0,
      errorMessage,
    })),
    errorCode,
    errorMessage,
    rawPayload: {
      uploadedBy: "qianchuan-material-capture-extension-background",
      mode: "capture_lab",
      reason: errorCode,
      executorInstanceId: config?.id || "",
      profileId: config?.profileId || defaultCaptureProfileId,
      configuredPageUrl: config?.pageUrl || "",
    },
  });
}

function captureLabResponseSucceeded(response) {
  return Boolean(response?.ok && response.data && response.data.status !== "failed");
}

function captureLabResponseError(response, fallback) {
  const payload = response?.data || {};
  if (response?.ok && !response.data) {
    return "页面正在采集中，或采集脚本没有返回结果。";
  }
  return (
    payload.errorMessage ||
    payload.errorCode ||
    response?.error ||
    fallback ||
    "采集失败"
  );
}

async function sendTabMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function waitForTabComplete(tabId, timeoutMs = 15 * 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab?.id) break;
    if (tab.status === "complete") return tab;
    await wait(500);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

function captureTabSettleMs(profileId) {
  return profileId === "qianchuan_dashboard"
    ? heavyCaptureTabSettleMs
    : defaultCaptureTabSettleMs;
}

function captureExecutorGapMs(profileId) {
  return profileId === "qianchuan_dashboard"
    ? heavyCaptureExecutorGapMs
    : CAPTURE_EXECUTOR_GAP_MS;
}

function isScreenshotProfile(profileId) {
  return autoFollowProfileIds.has(captureProfile(profileId).id);
}

async function activateCaptureTab(tab, config = {}) {
  if (!tab?.id) {
    throw new Error("没有找到可执行采集的页面");
  }
  const profile = captureProfile(config.profileId);
  await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
  if (tab.windowId && chrome.windows?.update) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  }
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`当前页面不是${profile.label}，无法执行采集`);
  }
  return current?.id ? current : tab;
}

async function refreshCaptureTab(tab, config = {}) {
  if (!tab?.id) {
    throw new Error("没有找到可刷新的采集页面");
  }
  const profile = captureProfile(config.profileId);
  await chrome.tabs.reload(tab.id, { bypassCache: true });
  const current = await waitForTabComplete(tab.id, 30 * 1000);
  const pageUrl = current?.url || tab.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`刷新后当前页面不是${profile.label}，无法执行采集`);
  }
  // 采集前统一刷新，刷新完成后再按页面类型等待数据区稳定。
  await wait(captureTabSettleMs(profile.id));
  return current?.id ? current : tab;
}

async function injectContentScript(tab, config = {}) {
  if (!tab?.id) {
    throw new Error("没有找到可注入的采集页面");
  }
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  const profile = captureProfile(config.profileId);
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`当前页面不是${profile.label}，无法注入采集脚本`);
  }
  if (dependencies.ensureContentScriptInjected) return dependencies.ensureContentScriptInjected(tab.id);
  if (!chrome.scripting?.executeScript) {
    throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: contentScriptFiles,
  });
  await wait(500);
}

async function injectBuyinContentScript(tab) {
  if (!tab?.id) {
    throw new Error("没有找到可注入的 buyin 页面");
  }
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  if (!isBuyinUrl(pageUrl)) {
    throw new Error("当前页面不是 buyin，无法注入同行采集脚本");
  }
  if (dependencies.ensureContentScriptInjected) return dependencies.ensureContentScriptInjected(tab.id);
  if (!chrome.scripting?.executeScript) {
    throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: contentScriptFiles,
  });
  await wait(500);
}

async function ensureBuyinContentScript(tab) {
  if (dependencies.ensureContentScriptInjected) {
    await injectBuyinContentScript(tab);
    return sendTabMessage(tab.id, { type: "BUYIN_COMPETITOR_PING" });
  }
  try {
    const response = await sendTabMessage(tab.id, {
      type: "BUYIN_COMPETITOR_PING",
    });
    if (response?.ok) return response;
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
  }
  await injectBuyinContentScript(tab);
  return sendTabMessage(tab.id, {
    type: "BUYIN_COMPETITOR_PING",
  });
}

async function ensureContentScript(tab, config = {}) {
  if (dependencies.ensureContentScriptInjected) {
    await injectContentScript(tab, config);
    return sendTabMessage(tab.id, { type: CONTENT_SCRIPT_READY_MESSAGE });
  }
  try {
    const response = await sendTabMessage(tab.id, {
      type: CONTENT_SCRIPT_READY_MESSAGE,
    });
    if (response?.ok) return response;
    // 旧版页面脚本能收到消息但不认识 ping 时，Chrome 会返回 undefined。
    // 这说明接收端存在，不能重复注入同一个 content script，直接继续发送正式采集消息。
    if (response === undefined) {
      return { ok: true, legacy: true };
    }
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
  }

  await injectContentScript(tab, config);
  return sendTabMessage(tab.id, {
    type: CONTENT_SCRIPT_READY_MESSAGE,
  });
}

async function sendCaptureLabMessage(tab, message, config = {}) {
  const readyTab = isScreenshotProfile(config.profileId)
    ? tab
    : await activateCaptureTab(tab, config);
  const refreshedTab = await refreshCaptureTab(readyTab, config);
  try {
    await ensureContentScript(refreshedTab, config);
    return await sendTabMessage(refreshedTab.id, message);
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
    await injectContentScript(refreshedTab, config);
    return sendTabMessage(refreshedTab.id, message);
  }
}

async function getCaptureLabPageState(config = null) {
  const profile = captureProfile(config?.profileId);
  if (!config?.enabled) {
    return {
      tone: "warn",
      label: "未开启",
      detail: `执行器已注册；开启开关后会按自然刻度抓取该${profile.label}。`,
      profile: captureProfileSummary(profile),
      pageUrl: config?.pageUrl || "",
      pageTitle: config?.pageTitle || "",
    };
  }

  const resolution = await resolveCaptureLabTab(config);
  const tab = resolution.tab;
  if (!tab?.id) {
    return {
      tone: "bad",
      label: "页面未找到",
      detail: isAutoFollowProfile(profile.id)
        ? "没有找到匹配" + (config.roomName || "当前直播间") + " · " + (config.accountName || "账号") + "的" + profile.label + "，请保持新一轮大屏标签页打开。"
        : `没有找到定时采集绑定的${profile.label}，整点会失败。`,
      profile: captureProfileSummary(profile),
      pageUrl: config.pageUrl || "",
      pageTitle: config.pageTitle || "",
    };
  }

  const resolvedConfig = await persistCaptureRuntimeTarget(config, tab, resolution.matchMode);
  try {
    const response = await withTimeout(
      sendTabMessage(tab.id, {
        type: CONTENT_SCRIPT_READY_MESSAGE,
      }),
      pageStateTimeoutMs,
      "页面脚本状态检测超时"
    );
    if (response?.ok) {
      return {
        tone: "good",
        label: "脚本在线",
        detail: isAutoFollowProfile(profile.id)
          ? "已自动跟随当前" + profile.label + "（" + resolution.matchMode + "）。"
          : "已找到绑定页，页面脚本可通信。",
        profile: captureProfileSummary(profile),
        followMode: resolvedConfig.followMode,
        matchMode: resolution.matchMode,
        pageUrl: tab.url || config.pageUrl || "",
        pageTitle: tab.title || config.pageTitle || "",
      };
    }
    return {
      tone: "warn",
      label: "旧版脚本",
      detail: "页面能收到插件消息，但建议刷新千川页以使用新版状态检测。",
      profile: captureProfileSummary(profile),
      pageUrl: tab.url || config.pageUrl || "",
      pageTitle: tab.title || config.pageTitle || "",
    };
  } catch (error) {
    if (isReceiverMissingError(error)) {
      try {
        const response = await withTimeout(
          ensureContentScript(tab, config),
          pageInjectTimeoutMs,
          "页面脚本自动注入超时"
        );
        if (response?.ok) {
          return {
            tone: "good",
            label: "脚本在线",
            detail: "已找到绑定页，并自动补注入页面脚本。",
            profile: captureProfileSummary(profile),
            pageUrl: tab.url || config.pageUrl || "",
            pageTitle: tab.title || config.pageTitle || "",
          };
        }
        return {
          tone: "warn",
          label: "旧版脚本",
          detail: "页面脚本已存在，但建议刷新页面以使用新版状态检测。",
          profile: captureProfileSummary(profile),
          pageUrl: tab.url || config.pageUrl || "",
          pageTitle: tab.title || config.pageTitle || "",
        };
      } catch (injectError) {
        return {
          tone: "bad",
          label: "注入失败",
          detail: injectError.message || "已找到绑定页，但自动注入页面脚本失败。",
          profile: captureProfileSummary(profile),
          pageUrl: tab.url || config.pageUrl || "",
          pageTitle: tab.title || config.pageTitle || "",
        };
      }
    }
    return {
      tone: "bad",
      label: "检测异常",
      detail: error.message || "页面状态检测失败。",
      profile: captureProfileSummary(profile),
      pageUrl: tab.url || config.pageUrl || "",
      pageTitle: tab.title || config.pageTitle || "",
    };
  }
}

async function runScheduledCaptureLabExecutor(config) {
  if (!config?.enabled) {
    return { ok: true, skipped: true, reason: "disabled" };
  }
  const profile = captureProfile(config.profileId);
  const resolution = await resolveCaptureLabTab(config);
  const tab = resolution.tab;
  if (!tab?.id) {
    await uploadCaptureLabFailure(
      config,
      "capture_lab_no_tab",
      `没有找到已打开的${profile.label}`
    );
    return { ok: false, error: `没有找到已打开的${profile.label}` };
  }

  try {
    await persistCaptureRuntimeTarget(config, tab, resolution.matchMode);
    const response = await sendCaptureLabMessage(tab, {
      type: "CAPTURE_LAB_RUN_SCHEDULED",
      payload: {
        executorInstanceId: config.id,
        profileId: config.profileId || defaultCaptureProfileId,
        roomName: config.roomName || "",
        accountName: config.accountName || "",
        intervalMs: config.intervalMs,
        scheduleMode: config.scheduleMode,
        scheduleMinute: config.scheduleMinute,
        tabs: config.tabs || ["live_room", "video", "aigc"],
      },
    }, config);
    if (!response?.ok) {
      const errorMessage = captureLabResponseError(
        response,
        `${profile.label}采集脚本执行失败`
      );
      await uploadCaptureLabFailure(
        {
          ...config,
          pageUrl: tab.url || config.pageUrl,
          pageTitle: tab.title || config.pageTitle,
        },
        "capture_lab_tab_failed",
        errorMessage
      );
      return { ok: false, error: errorMessage };
    }
    if (!captureLabResponseSucceeded(response)) {
      return {
        ok: false,
        error: captureLabResponseError(response, `${profile.label}采集结果为空`),
      };
    }
    return { ok: true, response };
  } catch (error) {
    await uploadCaptureLabFailure(
      {
        ...config,
        pageUrl: tab.url || config.pageUrl,
        pageTitle: tab.title || config.pageTitle,
      },
      "capture_lab_tab_unreachable",
      error.message || `${profile.label}采集脚本未响应`
    );
    return { ok: false, error: error.message || `${profile.label}采集脚本未响应` };
  }
}

async function runCaptureLabExecutorOnce(input = {}) {
  if (!input.instanceId) {
    throw new Error("缺少执行器实例 ID，无法执行采集。");
  }
  const executors = await getCaptureLabExecutors();
  const config = executors.find((executor) => executor.id === input.instanceId);
  if (!config) {
    throw new Error("没有找到这个执行器实例。");
  }
  if (autoFollowProfileIds.has(config.profileId)) {
    return { ok: false, error: "数据大屏不再走截图采集，请在页面抽屉提交本场结构化数据。" };
  }
  setActiveCaptureExecutorStep(config, 0, 1, "manual");
  const profile = captureProfile(config.profileId);
  const resolution = await resolveCaptureLabTab(config);
  const tab = resolution.tab;
  if (!tab?.id) {
    return { ok: false, error: `没有找到已打开的${profile.label}` };
  }

  try {
    await persistCaptureRuntimeTarget(config, tab, resolution.matchMode);
    const response = await sendCaptureLabMessage(tab, {
      type: "CAPTURE_LAB_RUN_ONCE",
      payload: {
        executorInstanceId: config.id,
        profileId: config.profileId || defaultCaptureProfileId,
        roomName: config.roomName || "",
        accountName: config.accountName || "",
        intervalMs: config.intervalMs,
        scheduleMode: config.scheduleMode,
        scheduleMinute: config.scheduleMinute,
        tabs: config.tabs || ["live_room", "video", "aigc"],
      },
    }, config);
    const ok = captureLabResponseSucceeded(response);
    const errorMessage = captureLabResponseError(
      response,
      `${profile.label}采集脚本执行失败`
    );
    const finishedAt = new Date().toISOString();
    const latestExecutors = await getCaptureLabExecutors();
    await saveCaptureLabExecutors(
      latestExecutors.map((executor) =>
        executor.id === config.id
          ? normalizeCaptureLabExecutor({
              ...executor,
              lastRunAt: finishedAt,
              lastStatus: ok ? "succeeded" : "failed",
              lastError: ok ? "" : errorMessage,
              updatedAt: finishedAt,
            })
          : executor
      )
    );
    if (!ok) {
      return { ok: false, error: errorMessage };
    }
    return { ok: true, response };
  } catch (error) {
    const finishedAt = new Date().toISOString();
    const latestExecutors = await getCaptureLabExecutors();
    await saveCaptureLabExecutors(
      latestExecutors.map((executor) =>
        executor.id === config.id
          ? normalizeCaptureLabExecutor({
              ...executor,
              lastRunAt: finishedAt,
              lastStatus: "failed",
              lastError: error.message || `${profile.label}采集脚本未响应`,
              updatedAt: finishedAt,
            })
          : executor
      )
    );
    return { ok: false, error: error.message || `${profile.label}采集脚本未响应` };
  }
}

    return {
      captureExecutorGapMs,
      captureScreenshotToLocal,
      downloadDataUrl,
      ensureBuyinContentScript,
      ensureContentScript,
      getCaptureLabPageState,
      refreshCaptureTab,
      runCaptureLabExecutorOnce,
      runScheduledCaptureLabExecutor,
      sendTabMessage,
      waitForTabComplete,
    };
  }

  return { create };
});
