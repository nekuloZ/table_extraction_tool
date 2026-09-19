// 同行页面消息分派：只把已注入的页面能力映射为扩展响应，不持有任务状态。
(function initCompetitorPageMessageController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CompetitorPageMessageController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCompetitorPageMessageControllerApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      isBuyinPage,
      isBuyinDarenSquarePage,
      isBuyinDarenProfilePage,
      isBuyinLoginPage,
      isBuyinAccessDenied,
      isBuyinWorkbenchMismatch,
      isCompassCompetitorRankPage,
      isCompassLoginPage,
      collectBuyinCategoryCatalog,
      collectCompassCategoryCapability,
      collectDoudianAccountIdentity,
      captureCollectorTask,
      collectorTaskTarget,
      openCompassCompetitorDetail,
      collectCompassIdentityCandidates,
      openCompassIdentityCandidate,
      captureBuyinCompetitor,
      readBuyinProfileMetadata,
      hasProfileMetadataReader,
    } = dependencies;

    function handle(message, sendResponse) {
      if (message?.type === "PROFILE_CONFIRMATION_CAPABILITIES") {
        sendResponse({ ok: true, capabilities: typeof hasProfileMetadataReader === "function"
          && hasProfileMetadataReader() === true ? ["competitor-profile-confirmation-v1"] : [] });
        return true;
      }
      if (message?.type === "BUYIN_PROFILE_METADATA_READ") {
        try {
          if (!isBuyinDarenProfilePage() || isBuyinLoginPage() || isBuyinAccessDenied() || isBuyinWorkbenchMismatch()) {
            throw Object.assign(new Error("当前页面不可确认达人资料"), { code: "PROFILE_PAGE_UNAVAILABLE" });
          }
          sendResponse({ ok: true, data: readBuyinProfileMetadata(message.payload?.expectedPageUid, message.payload?.requireAvatar === true) });
        } catch (error) {
          sendResponse({ ok: false, error: error.message, code: error.code || "PROFILE_METADATA_NOT_READY" });
        }
        return true;
      }
      if (message?.type === "COLLECTOR_TASK_PING") {
        sendResponse({
          ok: true,
          pageUrl: pageLocation.href,
          pageTitle: pageDocument.title,
          isBuyinPage: isBuyinPage(),
          isCompassCompetitorRankPage: isCompassCompetitorRankPage(),
          isLoginPage: isBuyinLoginPage() || isCompassLoginPage(),
          isAccessDenied: isBuyinAccessDenied(),
          isWorkbenchMismatch: isBuyinWorkbenchMismatch(),
        });
        return true;
      }
      if (message?.type === "COLLECTOR_SESSION_CATEGORY_EVIDENCE") {
        Promise.resolve()
          .then(async () => {
            if (isBuyinPage()) return { kind: "catalog", catalogSnapshot: await collectBuyinCategoryCatalog() };
            if (isCompassCompetitorRankPage()) return { kind: "capability", capabilitySnapshot: await collectCompassCategoryCapability() };
            throw new Error("当前页面不是同行会话类目确认页");
          })
          .then((data) => sendResponse({ ok: true, data }))
          .catch((error) => sendResponse({ ok: false, error: error.message || "类目证据读取失败" }));
        return true;
      }
      if (message?.type === "COLLECT_DOUDIAN_IDENTITY") {
        try { sendResponse({ ok: true, ...collectDoudianAccountIdentity() }); }
        catch (error) { sendResponse({ ok: false, error: error.message || "身份读取失败" }); }
        return true;
      }
      if (message?.type === "COLLECTOR_TASK_CAPTURE") {
        captureCollectorTask(message.payload || {}).then((data) => sendResponse({ ok: true, data }))
          .catch((error) => sendResponse({ ok: false, error: error.message || "同行任务页面采集失败" }));
        return true;
      }
      if (message?.type === "COLLECTOR_TASK_OPEN_COMPASS_DETAIL") {
        openCompassCompetitorDetail(collectorTaskTarget(message.payload || {})).then((data) => sendResponse({ ok: true, data }))
          .catch((error) => sendResponse({ ok: false, error: error.message || "无法打开罗盘达人详情" }));
        return true;
      }
      if (message?.type === "IDENTITY_LOOKUP_SEARCH_COMPASS") {
        collectCompassIdentityCandidates(message.payload?.accountName).then((candidates) => sendResponse({ ok: true, data: { candidates } }))
          .catch((error) => sendResponse({ ok: false, error: error.message || "无法查询罗盘企业号" }));
        return true;
      }
      if (message?.type === "IDENTITY_LOOKUP_OPEN_COMPASS_CANDIDATE") {
        openCompassIdentityCandidate(message.payload?.rowIndex).then((data) => sendResponse({ ok: true, data }))
          .catch((error) => sendResponse({ ok: false, error: error.message || "无法打开罗盘企业号详情" }));
        return true;
      }
      if (message?.type === "BUYIN_COMPETITOR_PING") {
        sendResponse({ ok: true, pageUrl: pageLocation.href, pageTitle: pageDocument.title, isBuyinPage: isBuyinPage(), isBuyinDarenSquarePage: isBuyinDarenSquarePage(), isBuyinDarenProfilePage: isBuyinDarenProfilePage(), isLoginPage: isBuyinPage() && isBuyinLoginPage() });
        return true;
      }
      if (message?.type === "BUYIN_COMPETITOR_CAPTURE") {
        captureBuyinCompetitor(message.payload || {}).then((data) => sendResponse({ ok: true, data }))
          .catch((error) => sendResponse({ ok: false, error: error.message || "同行采集失败" }));
        return true;
      }
      return false;
    }
    return { handle };
  }
  return { create };
});
