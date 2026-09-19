// 同行任务页面执行器：封装 Buyin/Compass 的 DOM 采集、身份桥接与详情页跳转。
// 任务领取、终端会话和服务端回传仍由 collector-task-runner 负责。
(function initCollectorPageCaptureController(root, factory) {
  const api = factory(typeof module === "object" && module.exports
    ? require("./competitor-profile-url") : root.CompetitorProfileUrl);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CollectorPageCaptureController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCollectorPageCaptureControllerApi(profileUrlContract) {
  function create(dependencies = {}) {
    const {
      attachDebugger,
      buyinIdentityMainBridgeFile,
      chrome,
      collectorTaskCaptureMessage,
      collectorTaskPingMessage,
      compassDetailResolveTimeoutMs,
      compassIdentityMainBridgeFile,
      contentScriptFiles,
      detachDebugger,
      isReceiverMissingError,
      sendDebuggerCommand,
      sendTabMessage,
      wait,
      waitForTabComplete,
    } = dependencies;
    const compassDetailPrepareTimeoutMs = Number.isFinite(Number(dependencies.compassDetailPrepareTimeoutMs))
      ? Math.max(1, Number(dependencies.compassDetailPrepareTimeoutMs))
      : 45 * 1000;
    const compassDetailTimeoutMs = Number.isFinite(Number(compassDetailResolveTimeoutMs))
      ? Math.max(1, Number(compassDetailResolveTimeoutMs))
      : 15 * 1000;
    let compassClickProbeSequence = 0;

    async function ensureCollectorContentScript(tab) {
      if (dependencies.ensureContentScriptInjected) {
        await dependencies.ensureContentScriptInjected(tab.id);
        const response = await sendTabMessage(tab.id, { type: collectorTaskPingMessage });
        if (!response?.ok) throw Object.assign(new Error("页面脚本未响应就绪检查"), { code: "CONTENT_SCRIPT_NOT_READY" });
        return response;
      }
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
      // 唯一新增不是归属证据；多个关联页也不能任取第一条。
      const related = candidates.filter((item) => item?.openerTabId === tab.id);
      return related.length === 1 ? related[0] : null;
    }

    async function readCompassDetailProfileUrlFromFetch(tabId, requestId) {
      const response = await sendDebuggerCommand(tabId, "Fetch.getResponseBody", { requestId });
      return compassDetailProfileUrlFromResponse(response);
    }

    function compassDetailError(code, message, clickEvidence = null) {
      const error = new Error(message);
      error.code = code;
      if (clickEvidence) error.clickEvidence = clickEvidence;
      return error;
    }

    function compassClickProbeKey() {
      compassClickProbeSequence += 1;
      return "jarvis-compass-click-" + Date.now() + "-" + compassClickProbeSequence;
    }

    async function evaluateCompassClickProbe(tabId, action, probe = {}) {
      const expression = `(() => {
        const key = ${JSON.stringify(String(probe.key || ""))};
        const store = globalThis.__jarvisCompassClickProbes || (globalThis.__jarvisCompassClickProbes = {});
        const compact = (entry) => entry ? ({
          phase: entry.phase || "armed",
          targetMatched: Boolean(entry.targetMatched),
          trusted: entry.trusted === true,
          eventTypes: Array.isArray(entry.eventTypes) ? entry.eventTypes.slice(0, 4) : [],
          rowIndex: Number.isInteger(entry.rowIndex) ? entry.rowIndex : null,
          contextLost: Boolean(entry.contextLost),
          inputDispatched: Boolean(entry.inputDispatched),
        }) : null;
        const clear = () => {
          const entry = store[key];
          if (!entry) return null;
          document.removeEventListener("pointerdown", entry.listener, true);
          document.removeEventListener("mousedown", entry.listener, true);
          document.removeEventListener("mouseup", entry.listener, true);
          document.removeEventListener("click", entry.listener, true);
          delete store[key];
          return compact(entry);
        };
        if (${JSON.stringify(action)} === "clear") return clear();
        if (${JSON.stringify(action)} === "read") return compact(store[key]);
        clear();
        const expected = ${JSON.stringify({
          clientX: Number(probe.clientX),
          clientY: Number(probe.clientY),
          rowIndex: Number(probe?.rowFingerprint?.rowIndex),
          accountName: String(probe?.rowFingerprint?.accountName || ""),
        })};
        const rowAtIndex = Array.from(document.querySelectorAll("tbody tr"))
          .filter((row) => !row.classList.contains("aurora-table-measure-row"))[expected.rowIndex] || null;
        const pointTarget = document.elementFromPoint(expected.clientX, expected.clientY);
        const button = pointTarget && pointTarget.closest ? pointTarget.closest("button, a") : null;
        const targetMatched = Boolean(
          rowAtIndex && button && rowAtIndex.contains(button) &&
          String(button.textContent || "").trim() === "查看详情" &&
          (!expected.accountName || String(rowAtIndex.innerText || "").replace(/\\s+/g, "").includes(expected.accountName))
        );
        const entry = {
          phase: "armed",
          targetMatched,
          trusted: false,
          eventTypes: [],
          rowIndex: Number.isInteger(expected.rowIndex) ? expected.rowIndex : null,
          inputDispatched: false,
          listener: null,
        };
        entry.listener = (event) => {
          const eventButton = event.target && event.target.closest ? event.target.closest("button, a") : null;
          if (!targetMatched || eventButton !== button) return;
          entry.eventTypes.push(event.type);
          entry.trusted = entry.trusted || event.isTrusted === true;
          entry.phase = event.type === "click" ? "delivered" : "dispatching";
        };
        store[key] = entry;
        document.addEventListener("pointerdown", entry.listener, true);
        document.addEventListener("mousedown", entry.listener, true);
        document.addEventListener("mouseup", entry.listener, true);
        document.addEventListener("click", entry.listener, true);
        return compact(entry);
      })()`;
      const response = await sendDebuggerCommand(tabId, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      return response?.result?.value || null;
    }

    // content script 只能产生 isTrusted=false 的 DOM 事件。罗盘“查看详情”入口
    // 会忽略该类事件，因此由已附着的 CDP 在精确匹配行的按钮坐标发出浏览器输入。
    async function dispatchTrustedCompassDetailClick(tabId, clickTarget = {}) {
      const clientX = Number(clickTarget.clientX);
      const clientY = Number(clickTarget.clientY);
      if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
        const error = new Error("罗盘榜单详情入口未返回可点击坐标");
        error.code = "detail_entry_not_clickable";
        throw error;
      }
      await sendDebuggerCommand(tabId, "Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: clientX,
        y: clientY,
        button: "none",
        buttons: 0,
      });
      await sendDebuggerCommand(tabId, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: clientX,
        y: clientY,
        button: "left",
        buttons: 1,
        clickCount: 1,
      });
      // mousePressed 与 mouseReleased 之间不能插入 Runtime.evaluate。真实 Edge 中，
      // evaluate 可能等待当前输入分派结束，而页面只有收到 mouseReleased 才会结束该次
      // 输入，最终形成互相等待并吃满详情跳转超时。
      await sendDebuggerCommand(tabId, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: clientX,
        y: clientY,
        button: "left",
        buttons: 0,
        clickCount: 1,
      });
      return true;
    }

    async function readCompassClickEvidence(tabId, clickProbe, timeoutMs = 1200) {
      let timeoutId = null;
      const timeout = new Promise((resolve) => {
        timeoutId = setTimeout(() => resolve(null), timeoutMs);
      });
      try {
        return await Promise.race([
          evaluateCompassClickProbe(tabId, "read", clickProbe).catch(() => null),
          timeout,
        ]);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }

    function compassClickDelivered(clickEvidence) {
      if (clickEvidence?.contextLost) {
        return clickEvidence?.targetMatched === true && clickEvidence?.trusted === true &&
          clickEvidence?.eventTypes?.some((type) => type === "pointerdown" || type === "mousedown");
      }
      return clickEvidence?.targetMatched === true && clickEvidence?.trusted === true &&
        clickEvidence?.eventTypes?.includes("click");
    }

    async function compassClickProbeContextLost(tab) {
      const currentTab = await chrome.tabs.get(tab.id).catch(() => null);
      return Boolean(
        currentTab?.id &&
        String(currentTab.url || "") &&
        String(currentTab.url || "") !== String(tab.url || "")
      );
    }

    function compassPrepareTimeout(triggerPromise) {
      let timeoutId = null;
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(compassDetailError(
          "COMPASS_DETAIL_TARGET_PREPARE_TIMEOUT",
          "罗盘未在限定时间内完成企业号精确定位，未执行“查看详情”点击",
          { phase: "target_prepare_timeout", targetMatched: false, trusted: false, eventTypes: [] }
        )), compassDetailPrepareTimeoutMs);
      });
      return Promise.race([triggerPromise, timeout]).finally(() => {
        if (timeoutId) clearTimeout(timeoutId);
      });
    }

    async function resolveCompassDetailProfileUrl(tab, trigger) {
      if (!tab?.id) throw new Error("没有找到罗盘榜单标签页");
      let attached = false;
      let listener = null;
      let timeoutId = null;
      let triggerResult = null;
      let triggerPromise = null;
      let clickProbe = null;
      let clickEvidence = null;
      let existingTabIds = null;
      try {
        try {
          await attachDebugger(tab.id);
        } catch (error) {
          throw compassDetailError(
            "COMPASS_DETAIL_DEBUGGER_UNAVAILABLE",
            "无法接管罗盘页面以执行“查看详情”点击，请关闭其它调试工具后重试",
            { phase: "debugger_unavailable", targetMatched: false, trusted: false, eventTypes: [] }
          );
        }
        attached = true;
        try {
          await sendDebuggerCommand(tab.id, "Fetch.enable", {
            patterns: [{
              urlPattern: "*business_api/home/buyin_author_skip*",
              requestStage: "Response",
            }],
          });
        } catch (error) {
          throw compassDetailError(
            "COMPASS_DETAIL_DEBUGGER_UNAVAILABLE",
            "无法监听罗盘详情跳转，请关闭其它调试工具后重试",
            { phase: "debugger_unavailable", targetMatched: false, trusted: false, eventTypes: [] }
          );
        }
        // 先完成“名称搜索 -> Author ID + rowIndex 精确定位 -> 目标按钮坐标”这一步。
        // 不能把它与真实点击后的跳转计时混在一起：前者超时意味着没有点，后者才是
        // 平台接受点击却未打开详情页。准备超时后不再允许异步 trigger 继续点击页面。
        triggerResult = await compassPrepareTimeout(Promise.resolve(trigger()));
        clickProbe = {
          key: compassClickProbeKey(),
          ...(triggerResult?.clickTarget || {}),
        };
        try {
          clickEvidence = await evaluateCompassClickProbe(tab.id, "arm", clickProbe);
        } catch (error) {
          throw compassDetailError(
            "COMPASS_DETAIL_DEBUGGER_UNAVAILABLE",
            "无法确认罗盘“查看详情”点击目标，请关闭其它调试工具后重试",
            { phase: "probe_unavailable", targetMatched: false, trusted: false, eventTypes: [] }
          );
        }
        if (!clickEvidence?.targetMatched) {
          throw compassDetailError(
            "COMPASS_DETAIL_CLICK_NOT_DELIVERED",
            "罗盘“查看详情”入口未处于预期企业号行，已停止采集以避免错采",
            clickEvidence || { phase: "armed", targetMatched: false, trusted: false, eventTypes: [] }
          );
        }
        // 搜索和精确身份定位可能持续数秒。只在真实点击前记录标签页基线，缩小
        // “本次新增详情页”的因果窗口，避免把准备阶段用户打开的页面算进来。
        existingTabIds = await compassOpenTabIds();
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
          // 在发出输入前就监听直接导航，避免详情页打开后读取旧 document 的点击证据
          // 阻塞，从而错过本次新增的 Buyin 标签页。
          void (async () => {
            while (!settled) {
              const directTab = await findCompassDirectDetailProfileTab(tab, existingTabIds);
              if (directTab) {
                finish(resolve, { profileUrl: String(directTab.url), source: "direct_navigation", tab: directTab });
                return;
              }
              await wait(250);
            }
          })().catch((error) => finish(reject, error));
          timeoutId = setTimeout(() => {
            void (async () => {
              const finalEvidence = await readCompassClickEvidence(tab.id, clickProbe);
              if (finalEvidence) {
                clickEvidence = {
                  ...finalEvidence,
                  inputDispatched: clickEvidence?.inputDispatched === true,
                };
              }
              const error = compassClickDelivered(clickEvidence)
                ? compassDetailError(
                  "COMPASS_DETAIL_NO_TRANSITION",
                  "罗盘“查看详情”已点击，但未在限定时间内打开达人主页",
                  clickEvidence
                )
                : compassDetailError(
                  "COMPASS_DETAIL_CLICK_NOT_DELIVERED",
                  "罗盘未确认收到可信的“查看详情”点击，请刷新页面和插件后重试",
                  clickEvidence || { phase: "unknown", targetMatched: false, trusted: false, eventTypes: [] }
                );
              finish(reject, error);
            })().catch((error) => finish(reject, error));
          }, compassDetailTimeoutMs);
          triggerPromise = Promise.resolve()
            .then(async () => {
              try {
                clickEvidence = { ...clickEvidence, phase: "dispatching", inputDispatched: false };
                await dispatchTrustedCompassDetailClick(tab.id, triggerResult?.clickTarget);
                clickEvidence = { ...clickEvidence, inputDispatched: true };
              } catch (error) {
                throw compassDetailError(
                  "COMPASS_DETAIL_DEBUGGER_UNAVAILABLE",
                  "无法向罗盘页面发送“查看详情”点击，请关闭其它调试工具后重试",
                  clickEvidence
                );
              }
              try {
                const deliveredEvidence = await readCompassClickEvidence(tab.id, clickProbe);
                if (deliveredEvidence) {
                  clickEvidence = {
                    ...deliveredEvidence,
                    inputDispatched: clickEvidence?.inputDispatched === true,
                  };
                }
                else if (await compassClickProbeContextLost(tab)) clickEvidence = { ...clickEvidence, contextLost: true };
              } catch (error) {
                // 当前标签直跳会销毁旧 document；继续检查当前标签，不把这类成功路径误报为点击失败。
                if (await compassClickProbeContextLost(tab)) clickEvidence = { ...clickEvidence, contextLost: true };
              }
            })
            .catch((error) => { finish(reject, error); });
        });
        await triggerPromise;
        return {
          profileUrl: resolution.profileUrl,
          profileTab: resolution.tab || null,
          detail: triggerResult?.detail || triggerResult || {},
          resolutionSource: resolution.source,
          clickEvidence,
        };
      } catch (error) {
        if (!error?.clickEvidence && clickEvidence) error.clickEvidence = clickEvidence;
        throw error;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (listener) chrome.debugger.onEvent.removeListener(listener);
        if (attached && clickProbe) await evaluateCompassClickProbe(tab.id, "clear", clickProbe).catch(() => {});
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
          return {
            detail: response.data?.detail || {},
            clickTarget: response.data?.clickTarget || {},
          };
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
            clickEvidence: resolvedDetail.clickEvidence || null,
            capturedAt: new Date().toISOString(),
          },
        };
      } catch (error) {
        const clickEvidence = error?.clickEvidence || null;
        return {
          failure: {
            status: "failed",
            errorCode: String(error?.code || "compass_detail_failed"),
            errorMessage: error?.message || "罗盘达人详情采集失败",
          },
          evidenceSnapshot: {
            pageRoute: "compass",
            pageUrl: tab.url || "",
            ...(clickEvidence ? { clickEvidence } : {}),
            capturedAt: new Date().toISOString(),
          },
        };
      } finally {
        if (detailTab?.id) await chrome.tabs.remove(detailTab.id).catch(() => {});
      }
    }

    async function confirmProfileForLookup(tab, lookup, pageRoute) {
      const expected = lookup.expectedIdentity || {};
      const reject = (code, message, stage) => Object.assign(new Error(message), { code, stage });
      if (lookup.purpose !== "profile_confirmation" || !expected.canonicalPlatformUid
        || !["creator", "enterprise"].includes(expected.targetKind)) {
        throw reject("PROFILE_CONFIRMATION_IDENTITY_MISMATCH", "缺少明确的目标身份");
      }
      const route = expected.targetKind === "creator" ? "buyin" : "compass";
      if (route !== pageRoute) throw reject("PROFILE_PAGE_UNAVAILABLE", "当前页面与目标类型不符");
      const task = { target: { sourceType: route, targetKind: expected.targetKind,
        douyinAccountId: expected.canonicalPlatformUid, name: lookup.accountName } };
      let entryUrl, expectedPageUid, detailTab;
      let ownsDetailTab = false;
      let enterpriseNavigationConfirmed = false;
      await ensureCollectorContentScript(tab);
      if (route === "buyin") {
        await ensureBuyinIdentityMainBridge(tab);
        const response = await sendTabMessage(tab.id, { type: "BUYIN_COMPETITOR_CAPTURE",
          payload: { keyword: expected.canonicalPlatformUid, name: lookup.accountName, targetKind: expected.targetKind } });
        if (!response?.ok) throw reject("PROFILE_CONFIRMATION_SEARCH_FAILED", response?.error || "达人搜索执行失败");
        if (response.data?.kind !== "search_list") {
          throw reject("PROFILE_CONFIRMATION_SEARCH_UNAVAILABLE",
            String(response.data?.message || response.data?.payload?.message || response.data?.kind || "搜索未返回列表").slice(0,400));
        }
        const selected = response?.data?.payload?.selectedItem;
        if (!selected
          || ![selected.douyinAccountId, selected.awemeId].includes(expected.canonicalPlatformUid)) {
          throw reject("PROFILE_CONFIRMATION_IDENTITY_MISMATCH",
            `搜索结果未能精确确认目标账号（期望 ${expected.canonicalPlatformUid}；返回抖音号 ${String(selected?.douyinAccountId || "").slice(0,120)} / awemeId ${String(selected?.awemeId || "").slice(0,120)}）`);
        }
        const page = profileUrlContract.parseNavigationProfileUrl(selected.profileUrl);
        if (!page || page.uid !== selected.uid) {
          // Report only shape/identity diagnostics, never the raw URL or query values.
          let shape = "invalid-url";
          try {
            const candidateUrl = new URL(selected.profileUrl);
            shape = `host=${candidateUrl.hostname};path=${candidateUrl.pathname};keys=${[...candidateUrl.searchParams.keys()].join(",")};uidLength=${(candidateUrl.searchParams.get("uid") || "").length};uidSafe=${/^[A-Za-z0-9_-]+$/.test(candidateUrl.searchParams.get("uid") || "")}`;
          } catch (_) {}
          throw reject("PROFILE_CONFIRMATION_PAGE_MISMATCH",
            `搜索结果主页不一致 [url-check-v2;parsed=${Boolean(page)};uidType=${typeof selected.uid};uidEqual=${Boolean(page && page.uid === String(selected.uid))};${shape}]`);
        }
        entryUrl = page.profileUrl;
        expectedPageUid = page.uid;
      } else {
        await ensureCompassIdentityMainBridge(tab);
        const resolved = await resolveCompassDetailProfileUrl(tab, async () => {
          const response = await sendTabMessage(tab.id, { type: "COLLECTOR_TASK_OPEN_COMPASS_DETAIL", payload: { task } });
          if (!response?.ok || response.data?.errorCode
            || response.data?.detail?.rankRecord?.canonicalPlatformUid !== expected.canonicalPlatformUid) {
            throw reject("PROFILE_CONFIRMATION_IDENTITY_MISMATCH", "罗盘未能精确确认目标账号");
          }
          return { detail: response.data.detail, clickTarget: response.data.clickTarget || {} };
        });
        entryUrl = resolved.profileUrl;
        detailTab = resolved.profileTab;
        // Only the exact Author ID row above can establish this enterprise navigation.
        enterpriseNavigationConfirmed = resolved.resolutionSource === "direct_navigation"
          ? Boolean(detailTab?.id && (detailTab.id === tab.id || detailTab.openerTabId === tab.id))
          : resolved.resolutionSource === "fetch_response" && !detailTab;
        const page = profileUrlContract.parseProfileEntryUrl(entryUrl);
        if (!page) throw reject("PROFILE_CONFIRMATION_PAGE_MISMATCH",
          `详情入口没有明确的最终主页 [stage=entry;source=${resolved.resolutionSource === "fetch_response" ? "fetch_response" : resolved.resolutionSource === "direct_navigation" ? "direct_navigation" : "unknown"}]`);
        expectedPageUid = page.uid;
      }
      try {
        // 复用本次关联主页；仅可信入口未返回关联页面时创建本任务拥有的页。
        if (!detailTab?.id) {
          detailTab = await chrome.tabs.create({ url: entryUrl, active: false, windowId: tab.windowId });
          ownsDetailTab = true;
        }
        const ready = await waitForCompassDetailProfileTab(detailTab.id);
        const page = profileUrlContract.parseNavigationProfileUrl(ready.url);
        if (!page) {
          throw reject("PROFILE_CONFIRMATION_PAGE_MISMATCH", "最终主页地址未通过验证 [stage=final_url]", "final_url");
        }
        // 罗盘入口与 Buyin 最终 UID 不要求跨系统等值；仅接受已确认目标行的关联跳转。
        // 达人号、未知归属页仍使用原校验；读取期间的主页一致性检查也保留。
        if (expectedPageUid !== page.uid
          && !(expected.targetKind === "enterprise" && enterpriseNavigationConfirmed)) {
          throw reject("PROFILE_CONFIRMATION_PAGE_MISMATCH", "最终主页与定位结果不一致 [stage=final_identity]", "final_identity");
        }
        await ensureCollectorContentScript(ready);
        let response;
        for (let attempt = 0; attempt < 21; attempt += 1) {
          const current = await chrome.tabs.get(ready.id);
          if (profileUrlContract.parseNavigationProfileUrl(current?.url)?.uid !== page.uid) {
            throw reject("PROFILE_CONFIRMATION_PAGE_MISMATCH", "等待资料期间主页发生变化", "metadata_identity");
          }
          response = await sendTabMessage(ready.id, { type: "BUYIN_PROFILE_METADATA_READ",
            payload: { expectedPageUid: page.uid, requireAvatar: true } });
          if (response?.ok || response?.code !== "PROFILE_METADATA_NOT_READY" || attempt === 20) break;
          await wait(500);
        }
        if (!response?.ok) throw reject(response?.code || "PROFILE_METADATA_NOT_READY", response?.error || "主页资料未加载");
        const metadata = response.data || {};
        const afterRead = await chrome.tabs.get(ready.id);
        if (metadata.pageUid !== page.uid || metadata.profileUrl !== page.profileUrl
          || profileUrlContract.parseNavigationProfileUrl(afterRead?.url)?.uid !== page.uid) {
          throw reject("PROFILE_CONFIRMATION_PAGE_MISMATCH", "资料读取期间主页发生变化 [stage=metadata_identity]", "metadata_identity");
        }
        return { ...metadata, targetKind: expected.targetKind, canonicalPlatformUid: expected.canonicalPlatformUid,
          douyinAccountId: expected.targetKind === "creator" ? expected.canonicalPlatformUid : "" };
      } finally {
        if (ownsDetailTab && detailTab?.id) await chrome.tabs.remove(detailTab.id).catch(() => {});
      }
    }

    async function captureDirectProfileTask(tab, task) {
      const target = collectorTaskTarget(task);
      const saved = target.confirmedProfile;
      const expected = profileUrlContract?.parsePersistentProfileUrl(saved?.profileUrl);
      // Claimed task snapshots carry the target identity in douyinAccountId (also for enterprise Author IDs).
      // Accept the explicit canonical field where present, but never accept conflicting identities.
      const targetIdentity = target.canonicalPlatformUid || target.douyinAccountId;
      const conflictingIdentity = target.canonicalPlatformUid && target.douyinAccountId
        && target.canonicalPlatformUid !== target.douyinAccountId;
      const fail = (code, message) => ({ failure: { status: "failed", errorCode: code, errorMessage: message } });
      if (!expected || !saved.profileUid || !saved.canonicalPlatformUid
        || conflictingIdentity || saved.targetKind !== target.targetKind || saved.canonicalPlatformUid !== targetIdentity) {
        return fail("PROFILE_DIRECT_INVALID_SNAPSHOT", "主页资料快照无效，请更新资料后重试");
      }
      // Check the current browser URL, not the tab URL captured before navigation.
      const current = await chrome.tabs.get(tab.id);
      if (profileUrlContract.parseNavigationProfileUrl(current.url)?.uid !== expected.uid) {
        return fail("PROFILE_DIRECT_PAGE_MISMATCH", "当前页面与保存的主页不符，请更新资料");
      }
      const verifyPage = async () => {
        for (let attempt = 0; attempt <= 20; attempt++) {
          const live = await chrome.tabs.get(tab.id);
          if (profileUrlContract.parseNavigationProfileUrl(live?.url)?.uid !== expected.uid) return false;
          const response = await sendTabMessage(tab.id, {
            type: "BUYIN_PROFILE_METADATA_READ", payload: { expectedPageUid: expected.uid },
          });
          if (response?.ok) return response.data?.pageUid === expected.uid
            && profileUrlContract.parsePersistentProfileUrl(response.data?.profileUrl)?.uid === expected.uid;
          if (response?.code !== "PROFILE_METADATA_NOT_READY") return false;
          if (attempt === 20) throw Object.assign(new Error("主页资料卡加载超时，尚未开始或完成表格采集"),
            { code: "PROFILE_METADATA_NOT_READY" });
          await wait(500);
        }
      };
      if (!await verifyPage()) return fail("PROFILE_DIRECT_PAGE_MISMATCH", "主页不可用或已变化，请更新资料");
      const response = await sendTabMessage(tab.id, {
        type: collectorTaskCaptureMessage,
        payload: { task: { ...task, target: { ...target, sourceType: "buyin" } },
          profile: { uid: expected.uid, profileUrl: expected.profileUrl } },
      });
      if (!response?.ok) return fail("PROFILE_DIRECT_CAPTURE_FAILED", response?.error || "主页采集失败");
      const capture = response.data || {};
      if (capture.loginRequired || capture.errorCode) return { failure: collectorTaskFailure(capture) };
      if (capture.capture?.kind !== "profile_detail") return fail("PROFILE_DIRECT_DETAIL_REQUIRED", "主页未返回详情，未回退搜索");
      if (!await verifyPage()) return fail("PROFILE_DIRECT_PAGE_MISMATCH", "采集过程中主页已变化，结果未提交");
      const history = capture.capture.payload?.sceneTable || {};
      if (history.completeness !== "complete") return { failure: collectorHistoryIncompleteFailure(task, history) };
      return { resultSnapshot: collectorBuyinResultSnapshot(task, {}, capture),
        evidenceSnapshot: { pageRoute: "buyin", pageUrl: expected.profileUrl, capturedAt: new Date().toISOString() } };
    }

    async function captureCollectorTaskForTab(tab, task, pageRoute) {
        await ensureCollectorContentScript(tab);
        if (collectorTaskTarget(task).confirmedProfile) return captureDirectProfileTask(tab, task);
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
        confirmProfileForLookup,
        supportsDirectProfile: () => typeof profileUrlContract?.parsePersistentProfileUrl === "function",
      captureBuyinCollectorTask,
      captureCollectorTaskForTab,
      collectorTaskFailure,
      collectorHistoryIncompleteFailure,
      ensureCollectorContentScript,
      ensureCompassIdentityMainBridge,
      dispatchTrustedCompassDetailClick,
    };
  }

  return { create };
});
