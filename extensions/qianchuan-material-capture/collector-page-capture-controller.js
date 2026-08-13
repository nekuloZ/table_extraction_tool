// 同行任务页面执行器：封装 Buyin/Compass 的 DOM 采集、身份桥接与详情页跳转。
// 任务领取、终端会话和服务端回传仍由 collector-task-runner 负责。
(function initCollectorPageCaptureController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CollectorPageCaptureController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCollectorPageCaptureControllerApi() {
  function create(dependencies = {}) {
    const {
      attachDebugger,
      buyinIdentityMainBridgeFile,
      chrome,
      collectorTaskCaptureMessage,
      collectorTaskPingMessage,
      compassIdentityMainBridgeFile,
      contentScriptFiles,
      detachDebugger,
      isReceiverMissingError,
      sendDebuggerCommand,
      sendTabMessage,
      wait,
      waitForTabComplete,
    } = dependencies;

    async function ensureCollectorContentScript(tab) {
      try {
        const response = await sendTabMessage(tab.id, { type: collectorTaskPingMessage });
        if (response?.ok) return response;
      } catch (error) {
        if (!isReceiverMissingError(error)) throw error;
      }
      if (!chrome.scripting?.executeScript) {
        throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
      }
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: contentScriptFiles,
      });
      await wait(500);
      return sendTabMessage(tab.id, { type: collectorTaskPingMessage });
    }

    // 静态 MAIN world script 只会在页面导航时注入。扩展刚更新而罗盘页一直
    // 未刷新的情况下，企业号查询仍需显式补注入，否则 content script 的事件会
    // 没有接收端，界面只会停在“查询账号”。桥本身是幂等的，可安全重复执行。
    async function ensureCompassIdentityMainBridge(tab) {
      if (!tab?.id) throw new Error("没有找到可执行企业号查询的罗盘页面");
      if (!chrome.scripting?.executeScript) {
        throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
      }
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        files: [compassIdentityMainBridgeFile],
      });
    }

    // Buyin 的行记录同样只稳定存在于页面主世界的 React fiber 中。桥只回传
    // 当前搜索结果的公开达人标识，供 content script 用抖音号做精确匹配。
    async function ensureBuyinIdentityMainBridge(tab) {
      if (!tab?.id) throw new Error("没有找到可执行达人身份确认的精选联盟页面");
      if (!chrome.scripting?.executeScript) {
        throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
      }
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        files: [buyinIdentityMainBridgeFile],
      });
    }

    function collectorTaskTarget(task = {}) {
      return task?.target && typeof task.target === "object" ? task.target : {};
    }

    function canRetryCollectionTask(task = {}) {
      // 只有服务端创建的定时任务带有 retry deadline；手动补抓没有这个窗口，
      // 不能上报 retrying，否则服务端会把它归为 missed。
      return String(task?.triggerType || task?.trigger_type || "").trim().toLowerCase() === "scheduled";
    }

    // 同行采集会话任务的服务端快照只有 pageRoute，没有 target.sourceType；
    // content script 按 target.sourceType 分发适配器，这里用页面实际路由补齐，避免 unsupported_source。
    function collectorTaskWithPageSourceType(task, pageRoute) {
      const target = collectorTaskTarget(task);
      if (String(target.sourceType || "").trim()) return task;
      return { ...task, target: { ...target, sourceType: String(pageRoute || "").trim() } };
    }

    function collectorDiagnosticSummary(diagnostic = {}) {
      if (!diagnostic || typeof diagnostic !== "object") return "";
      const labels = (items, maxItems = 5) =>
        (Array.isArray(items) ? items : [])
          .map((item) => String(item || "").replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .slice(0, maxItems)
          .join("、");
      const inputLabels = (Array.isArray(diagnostic.inputs) ? diagnostic.inputs : [])
        .map((item) => item?.ariaLabel || item?.placeholder || item?.tag)
        .filter(Boolean)
        .slice(0, 5)
        .join("、");
      const pieces = [
        diagnostic.pagePath ? "页面 " + String(diagnostic.pagePath) : "",
        inputLabels ? "输入 " + inputLabels : "",
        labels(diagnostic.buttonLabels) ? "按钮 " + labels(diagnostic.buttonLabels) : "",
        labels(diagnostic.tableHeaders) ? "表头 " + labels(diagnostic.tableHeaders) : "",
      ].filter(Boolean);
      return pieces.length ? "DOM 诊断：" + pieces.join("；").slice(0, 650) : "";
    }

    function collectorTaskFailure(capture = {}) {
      const diagnostic = collectorDiagnosticSummary(capture.diagnostic);
      const message = String(
        capture.errorMessage ||
          capture.message ||
          (capture.loginRequired ? "平台登录已失效" : "同行页面未返回有效采集结果")
      );
      return {
        status: capture.loginRequired ? "login_required" : "failed",
        errorCode: String(capture.errorCode || (capture.loginRequired ? "login_required" : "dom_capture_failed")),
        errorMessage: (diagnostic ? message + "（" + diagnostic + "）" : message).slice(0, 1000),
      };
    }

    // 失败证据用于工作台复盘，保持为紧凑的公开搜索元数据，绝不保存页面 HTML、Cookie 或详情页 URL。
    function collectorBuyinSearchAttemptEvidence(attempt = {}) {
      const search = attempt?.search && typeof attempt.search === "object" ? attempt.search : {};
      const candidates = Array.isArray(attempt?.candidates) ? attempt.candidates : [];
      return {
        kind: String(attempt?.kind || "").slice(0, 80),
        keyword: String(attempt?.keyword || search.keyword || "").slice(0, 120),
        searched: Boolean(search.searched),
        clicked: Boolean(search.clicked),
        changed: Boolean(search.changed),
        settled: Boolean(search.settled),
        empty: Boolean(search.empty),
        timedOut: Boolean(search.timedOut),
        waitedMs: Number(search.waitedMs) || 0,
        itemCount: Number(search.itemCount) || candidates.length,
        candidates: candidates.slice(0, 5).map((item) => ({
          name: String(item?.name || "").slice(0, 120),
          uid: String(item?.uid || "").slice(0, 120),
          awemeId: String(item?.awemeId || "").slice(0, 120),
          douyinAccountId: String(item?.douyinAccountId || "").slice(0, 120),
        })),
      };
    }

    function collectorBuyinSearchEvidence(searchCapture = {}, payload = {}) {
      const diagnostic = payload?.diagnostic && typeof payload.diagnostic === "object" ? payload.diagnostic : {};
      const primary = diagnostic.primarySearch || {
        kind: searchCapture.capture?.kind || "",
        keyword: payload.keyword,
        search: payload.search,
        candidates: payload.items,
      };
      const fallback = diagnostic.fallbackSearch;
      return {
        schemaVersion: 1,
        sourceType: "buyin",
        capturedAt: searchCapture.capturedAt || new Date().toISOString(),
        searchPage: {
          url: String(searchCapture.pageUrl || "").slice(0, 1000),
          title: String(searchCapture.pageTitle || "").slice(0, 240),
        },
        searches: {
          primary: collectorBuyinSearchAttemptEvidence(primary),
          ...(fallback ? { fallback: collectorBuyinSearchAttemptEvidence(fallback) } : {}),
        },
      };
    }

    function collectorHistoryIncompleteFailure(task = {}, sceneTable = {}) {
      const reason = String(sceneTable.completenessReason || "unknown");
      return {
        status: canRetryCollectionTask(task) ? "retrying" : "failed",
        errorCode: "HISTORY_PAGINATION_INCOMPLETE",
        errorMessage: `达人直播历史分页未完整采集（${reason}），未将部分数据标记为成功。`,
      };
    }

    function collectorBuyinResultSnapshot(task = {}, searchCapture = {}, detailCapture = {}) {
      const target = collectorTaskTarget(task);
      return {
        schemaVersion: 1,
        sourceType: "buyin",
        target: {
          douyinAccountId: String(target.douyinAccountId || ""),
          targetKind: String(target.targetKind || ""),
          primaryCategory: String(target.primaryCategory || ""),
        },
        capturedAt: detailCapture.capturedAt || searchCapture.capturedAt || new Date().toISOString(),
        evidence: {
          searchPageUrl: searchCapture.pageUrl || "",
          searchPageTitle: searchCapture.pageTitle || "",
          detailPageUrl: detailCapture.pageUrl || "",
          detailPageTitle: detailCapture.pageTitle || "",
        },
        profile: detailCapture.capture?.payload?.opened || {},
        overview: detailCapture.capture?.payload?.overview || {},
        history: detailCapture.capture?.payload?.sceneTable || {},
        search: searchCapture.capture?.payload || {},
        recordCount: detailCapture.capture?.payload?.sceneTable?.rowCount || 0,
      };
    }

    // 平台正常响应但未找到目标或暂无数据：按目标架构 §3.2 这是成功完成的业务结果
    //（completed/no_data），不再伪装为采集失败。投影层会跳过空结果。
    function collectorBuyinNoDataSnapshot(task = {}, searchCapture = {}, reason = "") {
      const snapshot = collectorBuyinResultSnapshot(task, searchCapture, {});
      return {
        ...snapshot,
        snapshotState: "no_data",
        noDataReason: String(reason || "").slice(0, 500),
        profile: {},
        overview: {},
        history: {
          headers: [],
          rows: [],
          rowCount: 0,
          completeness: "complete",
          completenessReason: "no_data",
        },
        recordCount: 0,
      };
    }

    async function captureBuyinCollectorTask(tab, task) {
      await ensureBuyinIdentityMainBridge(tab);
      const searchResponse = await sendTabMessage(tab.id, {
        type: collectorTaskCaptureMessage,
        payload: { task },
      });
      if (!searchResponse?.ok) throw new Error(searchResponse?.error || "Buyin 同行页面采集失败");
      const searchCapture = searchResponse.data || {};
      if (searchCapture.loginRequired || searchCapture.errorCode) return { failure: collectorTaskFailure(searchCapture) };
      if (searchCapture.capture?.kind === "creator_not_found") {
        const result = searchCapture.capture?.payload || {};
        const retryableSearchEmpty = Boolean(result.retryableSearchEmpty);
        return {
          failure: {
            status: retryableSearchEmpty && canRetryCollectionTask(task) ? "retrying" : "failed",
            errorCode: retryableSearchEmpty ? "SEARCH_RESULT_EMPTY_UNCONFIRMED" : "TARGET_IDENTITY_UNCONFIRMED",
            errorMessage:
              (retryableSearchEmpty
                ? "精选联盟搜索结果在等待期内仍为空，无法确认达人身份，系统将稍后重试。"
                : result.message) ||
              "精选联盟未能确认与目标抖音号匹配的达人，请补充准确达人名后重试",
            evidenceSnapshot: collectorBuyinSearchEvidence(searchCapture, result),
          },
        };
      }
      if (searchCapture.capture?.kind === "search_empty") {
        const empty = searchCapture.capture?.payload || {};
        return {
          noDataSnapshot: collectorBuyinNoDataSnapshot(
            task,
            searchCapture,
            empty.message || "按抖音号搜索后没有返回结果"
          ),
        };
      }
      if (searchCapture.capture?.kind === "search_not_ready") {
        const notReady = searchCapture.capture?.payload || {};
        return {
          failure: {
            // 定时任务刚打开达人广场时，Buyin 可能还在跳转/渲染搜索区。把它
            // 放回会话队列由既有退避策略重试，不能把一次页面未稳定当作终态失败。
            status: canRetryCollectionTask(task) ? "retrying" : "failed",
            errorCode: "SEARCH_PAGE_NOT_READY",
            errorMessage: notReady.message || "按抖音号搜索后列表未刷新，请稍后重试",
            evidenceSnapshot: collectorBuyinSearchEvidence(searchCapture, notReady),
          },
        };
      }
      if (searchCapture.capture?.kind === "search_mismatch") {
        const mismatch = searchCapture.capture?.payload || {};
        return {
          noDataSnapshot: collectorBuyinNoDataSnapshot(
            task,
            searchCapture,
            mismatch.message || "按关键词搜索后未找到匹配达人"
          ),
        };
      }
      if (searchCapture.capture?.kind !== "search_list") {
        const capture = searchCapture.capture || {};
        const pageContextUnavailable = capture.kind === "unsupported";
        return {
          failure: {
            // content script 已接入但页面仍未落到达人广场时，通常是刚打开
            // 独立容器后的重定向或 SPA 路由尚未稳定。此时保留页面信息并重试。
            status: pageContextUnavailable && canRetryCollectionTask(task) ? "retrying" : "failed",
            errorCode: pageContextUnavailable ? "PAGE_CONTEXT_NOT_READY" : "UNEXPECTED_CAPTURE_RESULT",
            errorMessage: String(
              capture.message ||
              (pageContextUnavailable
                ? "Buyin 页面尚未进入达人广场，系统将稍后重试"
                : "Buyin 达人广场未返回搜索结果")
            ).slice(0, 1000),
            evidenceSnapshot: collectorBuyinSearchEvidence(searchCapture, capture.payload || {}),
          },
        };
      }
      const searchPayload = searchCapture.capture?.payload || {};
      const selectedItem = searchPayload.selectedItem;
      const profile = selectedItem?.profileUrl
        ? selectedItem
        : Array.isArray(searchPayload.items)
          ? searchPayload.items.find((item) => String(item?.profileUrl || "").trim())
          : null;
      if (!profile?.profileUrl) {
        if (String(collectorTaskTarget(task).targetKind || "").toLowerCase() === "creator") {
          return {
            failure: {
              status: "failed",
              errorCode: "TARGET_IDENTITY_UNCONFIRMED",
              errorMessage: "精选联盟未返回可打开且可确认的达人详情，请补充准确达人名后重试",
            },
          };
        }
        return {
          noDataSnapshot: collectorBuyinNoDataSnapshot(
            task,
            searchCapture,
            "按抖音号搜索后未找到可打开的达人详情页"
          ),
        };
      }
      const detailTab = await chrome.tabs.update(tab.id, { url: profile.profileUrl });
      const readyTab = await waitForTabComplete(detailTab.id, 30 * 1000);
      await ensureCollectorContentScript(readyTab || detailTab);
      const detailResponse = await sendTabMessage((readyTab || detailTab).id, {
        type: collectorTaskCaptureMessage,
        payload: { task, profile },
      });
      if (!detailResponse?.ok) throw new Error(detailResponse?.error || "Buyin 达人详情采集失败");
      const detailCapture = detailResponse.data || {};
      if (detailCapture.loginRequired || detailCapture.errorCode) return { failure: collectorTaskFailure(detailCapture) };
      if (detailCapture.capture?.kind !== "profile_detail") {
        return {
          failure: {
            status: "failed",
            errorCode: "history_not_found",
            errorMessage: "Buyin 达人详情页未返回直播历史列表",
          },
        };
      }
      const sceneTable = detailCapture.capture?.payload?.sceneTable || {};
      if (sceneTable.completeness !== "complete") {
        return { failure: collectorHistoryIncompleteFailure(task, sceneTable) };
      }
      return { resultSnapshot: collectorBuyinResultSnapshot(task, searchCapture, detailCapture) };
    }

    function isBuyinDarenProfileUrl(value) {
      try {
        const url = new URL(String(value || ""), "https://buyin.jinritemai.com");
        return (
          url.hostname === "buyin.jinritemai.com" &&
          url.pathname.startsWith("/dashboard/servicehall/daren-profile") &&
          Boolean(url.searchParams.get("uid"))
        );
      } catch (_error) {
        return false;
      }
    }

    function compassDetailProfileUrlFromResponse(response = {}) {
      let body = String(response.body || "");
      if (response.base64Encoded) body = atob(body);
      const payload = JSON.parse(body);
      const profileUrl = String(payload?.data?.URL || "").trim();
      const parsed = new URL(profileUrl);
      if (isBuyinDarenProfileUrl(parsed.toString())) return parsed.toString();

      // 罗盘实际返回的是 xdLogin 包装地址。它携带一次性登录态交接参数，
      // 直接提取 target_url 会丢失交接；必须完整保留该 URL 后再等待最终详情页。
      const targetUrl = parsed.searchParams.get("target_url");
      const isLoginBridge =
        parsed.hostname === "buyin.jinritemai.com" &&
        parsed.pathname === "/index/xdLogin/" &&
        isBuyinDarenProfileUrl(targetUrl);
      if (!isLoginBridge) {
        throw new Error("罗盘详情入口未返回可验证的精选联盟达人主页");
      }
      return parsed.toString();
    }

    async function waitForCompassDetailProfileTab(tabId, timeoutMs = 45 * 1000) {
      const deadline = Date.now() + timeoutMs;
      let lastTab = null;
      while (Date.now() < deadline) {
        const current = await chrome.tabs.get(tabId).catch(() => null);
        if (!current?.id) break;
        lastTab = current;
        if (current.status === "complete" && isBuyinDarenProfileUrl(current.url)) return current;
        await wait(500);
      }
      const finalUrl = String(lastTab?.url || "");
      const error = new Error(
        finalUrl.includes("buyin.jinritemai.com")
          ? "罗盘详情跳转未落到达人主页，请确认抖店登录态后重试"
          : "罗盘详情跳转后离开精选联盟达人主页，请确认抖店登录态后重试"
      );
      error.code = "compass_detail_redirect_unresolved";
      throw error;
    }

    async function compassOpenTabIds() {
      if (typeof chrome.tabs?.query !== "function") return null;
      const tabs = await chrome.tabs.query({}).catch(() => null);
      if (!Array.isArray(tabs)) return null;
      return new Set(tabs.map((item) => item?.id).filter(Number.isInteger));
    }

    async function findCompassDirectDetailProfileTab(tab, existingTabIds) {
      const currentTab = await chrome.tabs.get(tab.id).catch(() => null);
      if (currentTab?.id && isBuyinDarenProfileUrl(currentTab.url)) return currentTab;
      if (!existingTabIds || typeof chrome.tabs?.query !== "function") {
        return null;
      }
      const candidates = (await chrome.tabs.query({}).catch(() => []))
        .filter((item) => !existingTabIds.has(item?.id) && isBuyinDarenProfileUrl(item?.url));
      // 罗盘“查看详情”会弹出独立浏览器窗口，新标签不再与榜单共享 windowId。
      // 优先通过 opener 精确关联；只有本次点击唯一产生一个候选时才接受无 opener 的旧浏览器行为。
      return candidates.find((item) => item?.openerTabId === tab.id)
        || (candidates.length === 1 ? candidates[0] : null);
    }

    async function readCompassDetailProfileUrlFromFetch(tabId, requestId) {
      const response = await sendDebuggerCommand(tabId, "Fetch.getResponseBody", { requestId });
      return compassDetailProfileUrlFromResponse(response);
    }

    async function resolveCompassDetailProfileUrl(tab, trigger) {
      if (!tab?.id) throw new Error("没有找到罗盘榜单标签页");
      let attached = false;
      let listener = null;
      let timeoutId = null;
      let triggerResult = null;
      let triggerPromise = null;
      const existingTabIds = await compassOpenTabIds();
      try {
        await attachDebugger(tab.id);
        attached = true;
        await sendDebuggerCommand(tab.id, "Fetch.enable", {
          patterns: [{
            urlPattern: "*business_api/home/buyin_author_skip*",
            requestStage: "Response",
          }],
        });
        const resolution = await new Promise((resolve, reject) => {
          let settled = false;
          const finish = (callback, value) => {
            if (settled) return;
            settled = true;
            if (timeoutId) clearTimeout(timeoutId);
            if (listener) chrome.debugger.onEvent.removeListener(listener);
            listener = null;
            callback(value);
          };
          listener = (source, method, params = {}) => {
            if (source?.tabId !== tab.id) return;
            if (method !== "Fetch.requestPaused" || !params.responseStatusCode) return;
            const responseUrl = String(params.request?.url || "");
            if (!/\/business_api\/home\/buyin_author_skip(?:\?|$)/.test(responseUrl)) return;
            const requestId = String(params.requestId || "");
            if (!requestId) return;
            (async () => {
              try {
                const resolvedUrl = await readCompassDetailProfileUrlFromFetch(tab.id, requestId);
                await sendDebuggerCommand(tab.id, "Fetch.continueRequest", { requestId });
                finish(resolve, { profileUrl: resolvedUrl, source: "fetch_response" });
              } catch (error) {
                await sendDebuggerCommand(tab.id, "Fetch.continueRequest", { requestId }).catch(() => {});
                finish(reject, error);
              }
            })();
          };
          chrome.debugger.onEvent.addListener(listener);
          timeoutId = setTimeout(
            () => finish(reject, new Error("罗盘“查看详情”未在限定时间内返回达人主页")),
            15 * 1000
          );
          triggerPromise = Promise.resolve(trigger())
            .then((result) => {
              triggerResult = result;
              // 罗盘已出现“直接在当前/新标签页打开 Buyin 主页”的行为，不会产生
              // buyin_author_skip 回包。只接受本次点击后出现的主页，避免把已有标签误判为成功。
              void (async () => {
                while (!settled) {
                  const directTab = await findCompassDirectDetailProfileTab(tab, existingTabIds);
                  if (directTab) {
                    finish(resolve, { profileUrl: String(directTab.url), source: "direct_navigation" });
                    return;
                  }
                  await wait(250);
                }
              })().catch((error) => finish(reject, error));
            })
            .catch((error) => { finish(reject, error); });
        });
        await triggerPromise;
        return {
          profileUrl: resolution.profileUrl,
          detail: triggerResult || {},
          resolutionSource: resolution.source,
        };
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (listener) chrome.debugger.onEvent.removeListener(listener);
        if (attached) await sendDebuggerCommand(tab.id, "Fetch.disable").catch(() => {});
        if (attached) await detachDebugger(tab.id);
      }
    }

    function collectorCompassResultSnapshot(task, detail = {}, detailCapture = {}, profileUrl = "") {
      const target = collectorTaskTarget(task);
      const payload = detailCapture.payload || {};
      const sceneTable = payload.sceneTable || {};
      return {
        schemaVersion: 1,
        snapshotState: "records",
        sourceType: "compass",
        pageRoute: "compass",
        target: {
          douyinAccountId: target.douyinAccountId,
          targetKind: target.targetKind,
          name: target.name,
        },
        capturedAt: new Date().toISOString(),
        search: {
          query: target.name,
          source: "compass_rank",
          rankRecord: detail.rankRecord || {},
        },
        profile: payload.opened || detail.profile || {},
        overview: payload.overview || {},
        history: sceneTable,
        records: Array.isArray(sceneTable.rows) ? sceneTable.rows : [],
        recordCount: Number(sceneTable.rowCount || 0),
        evidence: { detailPageUrl: profileUrl },
      };
    }

    async function captureCompassCollectorTask(tab, task) {
      let detailTab = null;
      try {
        await ensureCollectorContentScript(tab);
        // 终端或插件刚更新时，当前已打开的罗盘页不会自动补注入 MAIN world bridge。
        // 企业号精确匹配依赖该桥读取 author_id，必须在每次执行前确保它已就绪。
        await ensureCompassIdentityMainBridge(tab);
        const resolvedDetail = await resolveCompassDetailProfileUrl(tab, async () => {
          const response = await sendTabMessage(tab.id, {
            type: "COLLECTOR_TASK_OPEN_COMPASS_DETAIL",
            payload: { task },
          });
          if (!response?.ok) throw new Error(response?.error || "罗盘达人榜单未能打开详情页");
          if (response.data?.errorCode) {
            const error = new Error(response.data.errorMessage || "罗盘达人详情未打开");
            error.code = response.data.errorCode;
            throw error;
          }
          return response.data?.detail || {};
        });
        const detailEntryUrl = resolvedDetail.profileUrl;
        detailTab = await chrome.tabs.create({ url: detailEntryUrl, active: false, windowId: tab.windowId });
        const readyTab = await waitForCompassDetailProfileTab(detailTab.id);
        const detailPageUrl = String(readyTab.url || "");
        await ensureCollectorContentScript(readyTab);
        const uid = new URL(detailPageUrl).searchParams.get("uid") || "";
        const detailResponse = await sendTabMessage(readyTab.id, {
          type: "BUYIN_COMPETITOR_CAPTURE",
          payload: {
            keyword: String(collectorTaskTarget(task).name || ""),
            profile: {
              ...(resolvedDetail.detail?.profile || {}),
              uid,
              profileUrl: detailPageUrl,
            },
          },
        });
        if (!detailResponse?.ok) throw new Error(detailResponse?.error || "精选联盟达人详情采集失败");
        const detailCapture = detailResponse.data || {};
        if (detailCapture.loginRequired || detailCapture.errorCode) return { failure: collectorTaskFailure(detailCapture) };
        if (detailCapture.kind !== "profile_detail") {
          return {
            failure: {
              status: "failed",
              errorCode: "history_not_found",
              errorMessage: "精选联盟达人详情页未返回场景分析数据",
            },
          };
        }
        const sceneTable = detailCapture.payload?.sceneTable || {};
        if (sceneTable.completeness !== "complete") {
          return { failure: collectorHistoryIncompleteFailure(task, sceneTable) };
        }
        return {
          resultSnapshot: collectorCompassResultSnapshot(task, resolvedDetail.detail || {}, detailCapture, detailPageUrl),
          evidenceSnapshot: {
            pageRoute: "compass",
            pageUrl: tab.url || "",
            detailPageUrl,
            detailResolutionSource: resolvedDetail.resolutionSource,
            capturedAt: new Date().toISOString(),
          },
        };
      } catch (error) {
        return {
          failure: {
            status: "failed",
            errorCode: String(error?.code || "compass_detail_failed"),
            errorMessage: error?.message || "罗盘达人详情采集失败",
          },
        };
      } finally {
        if (detailTab?.id) await chrome.tabs.remove(detailTab.id).catch(() => {});
      }
    }

    async function captureCollectorTaskForTab(tab, task, pageRoute) {
      await ensureCollectorContentScript(tab);
      const effectiveTask = collectorTaskWithPageSourceType(task, pageRoute);
      if (pageRoute === "buyin") {
        const outcome = await captureBuyinCollectorTask(tab, effectiveTask);
        if (outcome.failure) return outcome;
        return {
          ...outcome,
          evidenceSnapshot: { pageRoute, pageUrl: tab.url || "", capturedAt: new Date().toISOString() },
        };
      }
      if (pageRoute === "compass") return captureCompassCollectorTask(tab, effectiveTask);
      const response = await sendTabMessage(tab.id, {
        type: collectorTaskCaptureMessage,
        payload: { task: effectiveTask },
      });
      if (!response?.ok) throw new Error(response?.error || "罗盘同行页面采集失败");
      const capture = response.data || {};
      if (capture.loginRequired || capture.errorCode) return { failure: collectorTaskFailure(capture) };
      return {
        resultSnapshot: capture.resultSnapshot || capture,
        evidenceSnapshot: { pageRoute, pageUrl: tab.url || "", capturedAt: new Date().toISOString() },
      };
    }

    return {
      captureBuyinCollectorTask,
      captureCollectorTaskForTab,
      collectorTaskFailure,
      collectorHistoryIncompleteFailure,
      ensureCollectorContentScript,
      ensureCompassIdentityMainBridge,
    };
  }

  return { create };
});
