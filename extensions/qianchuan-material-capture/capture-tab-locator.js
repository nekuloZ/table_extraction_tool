// 大屏只使用执行器已绑定页面；素材页保留原定位规则。
// 排程持久化、页面刷新及上传策略由调用方负责。
(function initCaptureTabLocator(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureTabLocator = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureTabLocatorApi() {
  function create(dependencies = {}) {
    const {
      captureProfile,
      chrome,
      defaultCaptureProfileId,
      ensureContentScript,
      isReceiverMissingError,
      normalizeFollowMode,
      pageInjectTimeoutMs,
      pageStateTimeoutMs,
      queryTabs,
      sendTabMessage,
      withTimeout,
    } = dependencies;

    async function captureTabContext(tab, config = {}) {
      if (!tab?.id) return null;
      const payload = {
        profileId: config.profileId || defaultCaptureProfileId,
        roomName: config.roomName || "",
        accountName: config.accountName || "",
      };
      try {
        const response = await withTimeout(
          sendTabMessage(tab.id, {
            type: "QIANCHUAN_CAPTURE_CONTEXT_PING",
            payload,
          }),
          pageStateTimeoutMs,
          "页面语义状态检测超时"
        );
        return response?.ok ? response : null;
      } catch (error) {
        if (!isReceiverMissingError(error)) return null;
        try {
          await ensureContentScript(tab, config);
          const response = await withTimeout(
            sendTabMessage(tab.id, {
              type: "QIANCHUAN_CAPTURE_CONTEXT_PING",
              payload,
            }),
            pageInjectTimeoutMs,
            "页面脚本自动注入超时"
          );
          return response?.ok ? response : null;
        } catch {
          return null;
        }
      }
    }

    async function resolveBoundDashboardTab(profile, config) {
      const pageUrl = String(config.runtimeTarget?.pageUrl || config.pageUrl || "");
      if (!pageUrl || !profile.isValidUrl(pageUrl)) {
        return { tab: null, matchMode: "bound-page-unconfigured", context: null };
      }
      const matches = (tab) => Boolean(tab?.id && profile.isValidUrl(tab.url) &&
        (tab.url === pageUrl || profile.sameTargetUrl(tab.url, pageUrl)));
      const tabId = Number(config.runtimeTarget?.tabId || config.tabId || 0);
      if (tabId > 0) {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (tab) {
          // 已绑定标签页跳往别处时明确提示，不能偷偷改采另一个页面。
          return matches(tab)
            ? { tab, matchMode: "registered-tab", context: null }
            : { tab: null, matchMode: "bound-page-changed", context: null };
        }
      }
      // 重开相同目标页面可恢复绑定，但没有绑定 URL 或有歧义时不猜测。
      const tabs = (await queryTabs({ url: profile.tabUrlPatterns })).filter(matches);
      if (tabs.length === 1) return { tab: tabs[0], matchMode: "bound-page-url", context: null };
      return { tab: null, matchMode: tabs.length ? "ambiguous" : "bound-page-missing", context: null };
    }

    async function resolveCaptureLabTab(config = {}) {
      const profile = captureProfile(config.profileId);
      if (profile.id === "compass_live_dashboard" || profile.id === "qianchuan_dashboard") {
        // 页面准备、刷新和脚本恢复交给后续采集流程，不按工作台名称探测页面文字。
        return resolveBoundDashboardTab(profile, config);
      }
      const isAutoFollow = normalizeFollowMode(config.followMode, profile.id) === "auto";
      if (!isAutoFollow) {
        if (config.tabId) {
          const tab = await chrome.tabs.get(config.tabId).catch(() => null);
          if (
            tab?.id &&
            profile.isValidUrl(tab.url) &&
            (!config.pageUrl ||
              profile.sameTargetUrl(tab.url, config.pageUrl) ||
              tab.url === config.pageUrl)
          ) {
            return { tab, matchMode: "strict", context: null };
          }
        }
        const tabs = await queryTabs({ url: profile.tabUrlPatterns });
        if (!tabs.length) return { tab: null, matchMode: "none", context: null };
        if (config.pageUrl) {
          const tab =
            tabs.find((item) => profile.sameTargetUrl(item.url, config.pageUrl)) ||
            tabs.find((item) => item.url === config.pageUrl) ||
            tabs[0];
          return { tab, matchMode: "strict", context: null };
        }
        return { tab: tabs[0], matchMode: "first-tab", context: null };
      }

      const tabs = await queryTabs({ url: profile.tabUrlPatterns });
      if (!tabs.length) return { tab: null, matchMode: "none", context: null };
      const rememberedTabId = Number(config.runtimeTarget?.tabId || config.tabId || 0);
      const rememberedTab = rememberedTabId > 0
        ? tabs.find((tab) => Number(tab.id) === rememberedTabId) || null
        : null;
      if (rememberedTab) {
        const context = await captureTabContext(rememberedTab, config);
        const rememberedPageUrl = String(config.runtimeTarget?.pageUrl || config.pageUrl || "");
        const targetMatched = Boolean(
          rememberedPageUrl &&
            (profile.sameTargetUrl(rememberedTab.url, rememberedPageUrl) ||
              rememberedTab.url === rememberedPageUrl)
        );
        if (
          context?.ok &&
          context.pageReady !== false &&
          (context.scope?.scopeMatched || targetMatched)
        ) {
          return { tab: rememberedTab, matchMode: "registered-tab", context };
        }
        // 已保存且 URL 严格匹配的页面，允许后续刷新与重新注入恢复脚本。
        if (targetMatched && !context?.ok) {
          return { tab: rememberedTab, matchMode: "registered-tab-script-recovery", context: null };
        }
      }
      const candidates = [];
      for (const tab of tabs) {
        const context = await captureTabContext(tab, config);
        if (!context?.ok) continue;
        const scope = context.scope || {};
        const scopeMatched = Boolean(scope.scopeMatched);
        const pageReady = context.pageReady !== false;
        const sameRuntimeUrl = Boolean(config.pageUrl && tab.url === config.pageUrl);
        const score = (scopeMatched ? 100 : 0) + (pageReady ? 10 : 0) + (sameRuntimeUrl ? 1 : 0);
        candidates.push({ tab, context, scopeMatched, pageReady, score });
      }
      const scoped = candidates.filter((candidate) => candidate.scopeMatched);
      if (scoped.length === 1) {
        return { tab: scoped[0].tab, matchMode: "semantic", context: scoped[0].context };
      }
      if (scoped.length > 1) return { tab: null, matchMode: "ambiguous", context: null };
      if (tabs.length === 1) {
        const only = candidates[0];
        if (only?.pageReady) {
          return { tab: only.tab, matchMode: "single-tab-fallback", context: only.context };
        }
        return { tab: tabs[0], matchMode: "single-tab-script-recovery", context: null };
      }
      return {
        tab: null,
        matchMode: candidates.length ? "scope-not-found" : "script-not-ready",
        context: null,
      };
    }

    function captureLabResolutionError(resolution = {}) {
      const messages = {
        "bound-page-unconfigured": "当前执行器尚未绑定有效的大屏页面，请在目标页面重新连接",
        "bound-page-missing": "已绑定的大屏页面未打开，请打开绑定页面或重新连接",
        "bound-page-changed": "已绑定标签页已离开原大屏，请回到绑定页面或重新连接",
        none: "没有打开对应类型的大屏页面",
        ambiguous: "找到多个匹配的大屏页面，无法确定应提交哪一个",
        "scope-not-found": "已找到大屏页面，但直播间或账号与当前数据连接不一致",
        "script-not-ready": "已找到大屏页面，但页面脚本尚未就绪",
      };
      return messages[resolution.matchMode] || "没有找到当前数据连接对应的大屏页面";
    }

    async function findCaptureLabTab(config = {}) {
      return (await resolveCaptureLabTab(config)).tab;
    }

    return {
      captureLabResolutionError,
      captureTabContext,
      findCaptureLabTab,
      resolveCaptureLabTab,
    };
  }

  return { create };
});
