// 直播大屏桥接 controller：维护页面快照、运行目标和变化上传状态。
// 数据单自动提交不在这里处理，避免页面状态同步与业务入库重试互相耦合。
(function initLiveDashboardBridgeController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardBridgeController = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardBridgeControllerApi() {
  function create(dependencies = {}) {
    const {
      bridgeStateKey,
      bridgeUploadIntervalMs,
      captureProfile,
      chrome,
      getCaptureLabExecutors,
      normalizeCaptureLabExecutor,
      saveCaptureLabExecutors,
      uploadLabRun,
    } = dependencies;

    async function getLiveDashboardBridgeStates() {
      const result = await chrome.storage.local.get([bridgeStateKey]);
      return result[bridgeStateKey] && typeof result[bridgeStateKey] === "object"
        ? result[bridgeStateKey]
        : {};
    }

    function liveDashboardBridgeContextKey(snapshot = {}, sender = {}) {
      const context = snapshot.context || {};
      const session = snapshot.session || {};
      const roomId = String(context.liveRoomId || "").trim();
      const liveStartTime = String(session.liveStartTime || "").trim();
      const pageUrl = String(snapshot.page?.url || sender.tab?.url || "").split("#")[0];
      return [roomId, liveStartTime, pageUrl].filter(Boolean).join("|") || `tab:${sender.tab?.id || "unknown"}`;
    }

    async function saveLiveDashboardBridgeState(contextKey, state) {
      const states = await getLiveDashboardBridgeStates();
      const next = {
        ...states,
        [contextKey]: state,
      };
      const entries = Object.entries(next)
        .sort((left, right) =>
          String(right[1]?.lastSeenAt || "").localeCompare(String(left[1]?.lastSeenAt || ""))
        )
        .slice(0, 20);
      const compact = Object.fromEntries(entries);
      await chrome.storage.local.set({ [bridgeStateKey]: compact });
      return state;
    }

    function liveDashboardStateForTab(states, input = {}) {
      const pageUrl = String(input.pageUrl || "").split("#")[0];
      let liveRoomId = "";
      try {
        liveRoomId = new URL(input.pageUrl || "").searchParams.get("live_room_id") || "";
      } catch {}
      return Object.values(states)
        .filter((state) => {
          const snapshot = state?.snapshot || {};
          const snapshotUrl = String(snapshot.page?.url || "").split("#")[0];
          const snapshotRoomId = String(snapshot.context?.liveRoomId || "");
          return (pageUrl && snapshotUrl === pageUrl) || (liveRoomId && snapshotRoomId === liveRoomId);
        })
        .sort((left, right) => String(right.lastSeenAt || "").localeCompare(String(left.lastSeenAt || "")))[0] || null;
    }

    function liveDashboardBridgeUploadPayload(snapshot, contextKey, sender) {
      const completeness = snapshot.completeness || {};
      return {
        pageUrl: snapshot.page?.url || sender.tab?.url || "",
        pageTitle: snapshot.page?.title || sender.tab?.title || "",
        triggerType: "bridge_sync",
        profileId: snapshot.source,
        accountId: snapshot.accountId,
        connectionId: snapshot.connectionId,
        status: "succeeded",
        startedAt: snapshot.capturedAt || new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: 0,
        roomName: snapshot.session?.roomName || "",
        accountName: snapshot.accountName || snapshot.session?.accountName || "",
        tabs: [
          {
            tabType: "live_dashboard_structured",
            status: "succeeded",
            recordCount: 1,
            fieldCompleteness:
              completeness.requiredTotal > 0
                ? completeness.requiredPresent / completeness.requiredTotal
                : 0,
            records: [snapshot],
            meta: { captureMode: "dom_bridge", contextKey },
            errorMessage: "",
          },
        ],
        summary: {
          status: "succeeded",
          tabCount: 1,
          durationMs: 0,
          failedTabs: 0,
          totalRecords: 1,
          succeededTabs: 1,
          averageFieldCompleteness:
            completeness.requiredTotal > 0
              ? completeness.requiredPresent / completeness.requiredTotal
              : 0,
        },
        rawPayload: {
          uploadedBy: "qianchuan-material-capture-extension",
          mode: "live_dashboard_bridge",
          source: "dom",
          contextKey,
          liveRoomId: snapshot.context?.liveRoomId || "",
          liveStartTime: snapshot.session?.liveStartTime || snapshot.contentFingerprint || "",
          snapshot,
        },
      };
    }

    function liveDashboardProfileIdForSnapshot(snapshot = {}) {
      if (snapshot.source === "qianchuan_dashboard") return "qianchuan_dashboard";
      if (snapshot.source === "compass_live_dashboard") return "compass_live_dashboard";
      return "";
    }

    function liveDashboardSourceTypeForProfile(profileId) {
      return profileId === "qianchuan_dashboard" ? "qianchuan" : "compass";
    }

    function liveDashboardExecutorMatchesPage(executor = {}, pageUrl = "") {
      const profile = captureProfile(executor.profileId);
      return profile?.sameTargetUrl?.(
        executor.runtimeTarget?.pageUrl || executor.pageUrl || "",
        pageUrl
      );
    }

    async function syncLiveDashboardExecutorRuntimeTarget(executor = {}, sender = {}, pageUrl = "") {
      const tabId = Number(sender.tab?.id);
      if (!executor.id || !Number.isInteger(tabId) || !pageUrl) return executor;
      const currentTarget = executor.runtimeTarget || {};
      if (Number(currentTarget.tabId) === tabId && String(currentTarget.pageUrl || "") === pageUrl) {
        return executor;
      }
      const executors = await getCaptureLabExecutors();
      const updated = normalizeCaptureLabExecutor({
        ...executor,
        runtimeTarget: {
          ...currentTarget,
          tabId,
          windowId: Number.isInteger(sender.tab?.windowId) ? sender.tab.windowId : null,
          pageUrl,
          pageTitle: String(sender.tab?.title || executor.pageTitle || ""),
          resolvedAt: new Date().toISOString(),
          matchMode: "bridge_sync",
        },
        updatedAt: new Date().toISOString(),
      });
      await saveCaptureLabExecutors(executors.map((item) => (item.id === executor.id ? updated : item)));
      return updated;
    }

    async function syncLiveDashboardBridgeState(input = {}, sender = {}) {
      const profileId = liveDashboardProfileIdForSnapshot(input);
      if (!profileId) throw new Error("直播大屏桥接数据源不正确");
      if (!input.context?.liveRoomId) {
        throw new Error("直播大屏桥接缺少 live_room_id，未保存本次数据");
      }
      const executors = await getCaptureLabExecutors().catch(() => []);
      const tabId = Number(sender.tab?.id);
      const pageUrl = String(input.page?.url || sender.tab?.url || "").split("#")[0];
      const profileExecutors = executors.filter((executor) => executor.profileId === profileId);
      const executorInCurrentTab = profileExecutors.find(
        (executor) => Number(executor.runtimeTarget?.tabId) === tabId
      );
      const pageMatches = profileExecutors.filter(
        (executor) => liveDashboardExecutorMatchesPage(executor, pageUrl)
      );
      let boundExecutor =
        (executorInCurrentTab && liveDashboardExecutorMatchesPage(executorInCurrentTab, pageUrl)
          ? executorInCurrentTab
          : null) ||
        (pageMatches.length === 1 ? pageMatches[0] : null);
      if (boundExecutor) {
        boundExecutor = await syncLiveDashboardExecutorRuntimeTarget(boundExecutor, sender, pageUrl);
      }
      if (!boundExecutor) {
        return {
          matched: false,
          matchStatus: pageMatches.length > 1 ? "page_ambiguous" : "page_unmatched",
          tabId: sender.tab?.id || null,
          lastUploadStatus: "not_attempted",
          lastUploadError: pageMatches.length > 1
            ? "同一链接匹配多个账号会话，请先在当前会话明确连接此页，未保存或上传字段。"
            : "当前页面未匹配任何已连接的数据源，未保存或上传本页字段。",
        };
      }
      const scopedInput = {
        ...input,
        accountId: boundExecutor.accountId,
        connectionId: boundExecutor.connectionId,
        roomName: boundExecutor.roomName,
        accountName: boundExecutor.accountName,
        expectedCaptureIntervalSeconds: Math.round(bridgeUploadIntervalMs / 1000),
        session: {
          ...(input.session || {}),
          roomName: boundExecutor.roomName,
          accountName: boundExecutor.accountName,
        },
      };
      const contextKey = liveDashboardBridgeContextKey(scopedInput, sender);
      const states = await getLiveDashboardBridgeStates();
      const previous = states[contextKey] || null;
      const now = new Date().toISOString();
      const changed = !previous?.snapshot || scopedInput.changed !== false;
      const next = {
        contextKey,
        snapshot: scopedInput,
        lastSeenAt: now,
        lastChangedAt: changed ? now : previous?.lastChangedAt || now,
        lastUploadedAt: previous?.lastUploadedAt || null,
        pendingUpload: Boolean(previous?.pendingUpload || changed),
        lastUploadStatus: previous?.lastUploadStatus || "not_attempted",
        lastUploadError: previous?.lastUploadError || "",
        tabId: sender.tab?.id || null,
      };
      const shouldUpload =
        next.pendingUpload &&
        (!previous?.lastUploadedAt ||
          Date.now() - Date.parse(previous.lastUploadedAt) >= bridgeUploadIntervalMs);
      if (shouldUpload) {
        try {
          await uploadLabRun(liveDashboardBridgeUploadPayload(scopedInput, contextKey, sender));
          next.lastUploadedAt = now;
          next.pendingUpload = false;
          next.lastUploadStatus = "succeeded";
          next.lastUploadError = "";
        } catch (error) {
          next.lastUploadStatus = "failed";
          next.lastUploadError = error.message || "系统采集记录上传失败";
        }
      }
      await saveLiveDashboardBridgeState(contextKey, next);
      return next;
    }

    async function getLiveDashboardBridgeState(input = {}) {
      const states = await getLiveDashboardBridgeStates();
      return liveDashboardStateForTab(states, input);
    }

    function liveDashboardStateForExecutor(states = {}, executor = {}) {
      const expectedTabId = Number(executor.runtimeTarget?.tabId || executor.tabId || 0);
      const expectedPageUrl = String(executor.runtimeTarget?.pageUrl || executor.pageUrl || "");
      return Object.values(states)
        .filter((state) => {
          const snapshotPageUrl = String(state?.snapshot?.page?.url || "");
          const tabMatches = expectedTabId > 0 && Number(state.tabId) === expectedTabId;
          const pageMatches = expectedPageUrl && liveDashboardExecutorMatchesPage(executor, snapshotPageUrl);
          return Boolean((expectedTabId ? tabMatches : true) && (expectedPageUrl ? pageMatches : true));
        })
        .sort((left, right) => String(right.lastSeenAt || "").localeCompare(String(left.lastSeenAt || "")))[0] || null;
    }

    return {
      getLiveDashboardBridgeState,
      getLiveDashboardBridgeStates,
      liveDashboardBridgeContextKey,
      liveDashboardBridgeUploadPayload,
      liveDashboardExecutorMatchesPage,
      liveDashboardProfileIdForSnapshot,
      liveDashboardSourceTypeForProfile,
      liveDashboardStateForExecutor,
      liveDashboardStateForTab,
      saveLiveDashboardBridgeState,
      syncLiveDashboardBridgeState,
      syncLiveDashboardExecutorRuntimeTarget,
    };
  }

  return { create };
});
