// 直播大屏页面适配器：只负责页面快照读取、稳定性判断与同步，不持有抽屉 UI 或扩展消息监听。
(function initLiveDashboardPageAdapter(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardPageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardPageAdapterApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      globalObject = globalThis,
      wait,
      sendRuntimeMessage,
      isQianchuanDashboardPage,
      isCompassLiveDashboardPage,
      liveDashboardDataScope,
      renderLiveDashboardDrawer,
      enterDashboardFullscreen,
      getBridgeSnapshot,
      setBridgeSnapshot,
      getBridgeDebounce,
      setBridgeDebounce,
      setTimeoutFn = setTimeout,
      clearTimeoutFn = clearTimeout,
      bridgeDebounceMs = 1200,
    } = dependencies;

    function currentLiveDashboardBridge() {
      if (isQianchuanDashboardPage()) {
        return {
          bridge: globalObject.QianchuanDashboardBridge,
          read: "readQianchuanDashboardSnapshot",
          shouldPublish: "shouldPublishQianchuanDashboardSnapshot",
        };
      }
      if (isCompassLiveDashboardPage()) {
        return {
          bridge: globalObject.LiveDashboardBridge,
          read: "readLiveDashboardSnapshot",
          shouldPublish: "shouldPublishLiveDashboardSnapshot",
        };
      }
      return null;
    }

    async function syncLiveDashboardState() {
      const adapter = currentLiveDashboardBridge();
      if (!adapter?.bridge?.[adapter.read]) return null;
      const dataScope = liveDashboardDataScope();
      if (!dataScope.matched) {
        setBridgeSnapshot(null);
        renderLiveDashboardDrawer(null, { status: "error", error: dataScope.message });
        return { ok: true, data: { matched: false, matchStatus: "page_unmatched", lastUploadError: dataScope.message } };
      }
      const snapshot = adapter.bridge[adapter.read](pageDocument, {
        pageUrl: pageLocation.href,
        capturedAt: new Date().toISOString(),
      });
      const previousSnapshot = getBridgeSnapshot();
      const changed =
        !previousSnapshot ||
        !adapter.bridge[adapter.shouldPublish] ||
        adapter.bridge[adapter.shouldPublish](previousSnapshot, snapshot);
      setBridgeSnapshot(snapshot);
      renderLiveDashboardDrawer(snapshot, { status: "reading" });
      try {
        const response = await sendRuntimeMessage({
          type: "LIVE_DASHBOARD_STATE_SYNC",
          payload: {
            ...snapshot,
            pageTitle: pageDocument.title,
            changed,
          },
        });
        const bridgeState = response?.data || {};
        if (bridgeState.matched === false) {
          setBridgeSnapshot(null);
          renderLiveDashboardDrawer(null, { status: "error", error: bridgeState.lastUploadError || "当前页面未匹配数据连接，未读取字段。" });
          return response;
        }
        renderLiveDashboardDrawer(snapshot, {
          status: bridgeState.lastUploadStatus === "failed" ? "error" : "success",
          error: bridgeState.lastUploadError || "",
        });
        return response;
      } catch (error) {
        renderLiveDashboardDrawer(snapshot, {
          status: "error",
          error: error.message || "直播大屏同步失败",
        });
        throw error;
      }
    }

    function scheduleLiveDashboardStateSync() {
      const previousTimer = getBridgeDebounce();
      if (previousTimer) clearTimeoutFn(previousTimer);
      setBridgeDebounce(setTimeoutFn(() => {
        setBridgeDebounce(null);
        syncLiveDashboardState().catch(() => {});
      }, bridgeDebounceMs));
    }

    async function prepareLiveDashboardFinalSnapshot({ attempts = 20, intervalMs = 500 } = {}) {
      const adapter = currentLiveDashboardBridge();
      if (!adapter) throw new Error("当前页面不是可采集的数据大屏");

      if (isQianchuanDashboardPage()) {
        await enterDashboardFullscreen();
      }

      let previousFingerprint = "";
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        await syncLiveDashboardState();
        const snapshot = getBridgeSnapshot();
        const metricCount = Object.keys(snapshot?.metrics || {}).length;
        const complete = isQianchuanDashboardPage()
          ? snapshot?.completeness?.readyForStructuredImport === true
          : metricCount > 0;
        const fingerprint = String(snapshot?.contentFingerprint || "");
        if (complete && fingerprint && fingerprint === previousFingerprint) {
          return snapshot;
        }
        previousFingerprint = complete ? fingerprint : "";
        await wait(intervalMs);
      }

      if (isQianchuanDashboardPage()) {
        const present = Number(getBridgeSnapshot()?.completeness?.requiredPresent) || 0;
        throw new Error(`千川业务全屏数据尚未稳定（${present}/36），稍后自动重试`);
      }
      throw new Error("抖音罗盘刷新后的数据尚未稳定，稍后自动重试");
    }

    return {
      currentLiveDashboardBridge,
      syncLiveDashboardState,
      scheduleLiveDashboardStateSync,
      prepareLiveDashboardFinalSnapshot,
    };
  }

  return { create };
});
