// Buyin 采集协调器：只归并页面状态、搜索结果与唯一候选确认，不直接处理消息分派。
(function initBuyinCaptureCoordinator(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BuyinCaptureCoordinator = api;
})(typeof globalThis === "object" ? globalThis : self, function createBuyinCaptureCoordinatorApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      normalizeInlineText,
      runBuyinSearch,
      requestBuyinIdentityCandidatesFromMainWorld,
      collectBuyinDarenList,
      collectBuyinProfileDetail,
      isBuyinPage,
      isBuyinLoginPage,
      isBuyinAccessDenied,
      isBuyinWorkbenchMismatch,
      isBuyinDarenProfilePage,
      isBuyinDarenSquarePage,
      extensionVersion,
    } = dependencies;

    // 失败证据只保留本次搜索是否稳定、结果数和公开达人标识；不回传 DOM、Cookie 或详情 URL。
    function searchAttemptDiagnostic(result = {}) {
      const payload = result?.payload && typeof result.payload === "object" ? result.payload : {};
      const search = payload.search && typeof payload.search === "object" ? payload.search : {};
      const candidates = (Array.isArray(payload.items) ? payload.items : [])
        .slice(0, 5)
        .map((item) => ({
          name: normalizeInlineText(item?.name).slice(0, 120),
          uid: String(item?.uid || "").slice(0, 120),
          awemeId: String(item?.awemeId || "").slice(0, 120),
          douyinAccountId: String(item?.douyinAccountId || "").slice(0, 120),
        }));
      return {
        kind: String(result?.kind || "").slice(0, 80),
        keyword: normalizeInlineText(payload.keyword || search.keyword).slice(0, 120),
        search: {
          searched: Boolean(search.searched),
          clicked: Boolean(search.clicked),
          changed: Boolean(search.changed),
          settled: Boolean(search.settled),
          empty: Boolean(search.empty),
          timedOut: Boolean(search.timedOut),
          waitedMs: Number(search.waitedMs) || 0,
          inputReady: search.inputReady !== false,
          itemCount: Number(search.itemCount) || candidates.length,
          firstItemName: normalizeInlineText(search.firstItemName).slice(0, 120),
          firstItemUid: String(search.firstItemUid || "").slice(0, 120),
        },
        candidateCount: Number(payload.count) || candidates.length,
        candidates,
      };
    }

    async function runBuyinSearchAndEvaluate(keyword, options = {}) {
      const exactNameOnly = options.exactNameOnly === true;
      const normalizedKeyword = normalizeInlineText(keyword).toLowerCase();
      // 数字抖音号搜索偶尔会返回多条模糊结果；必须在当前页全部结果中找唯一精确 ID，
      // 不能只看第一行并把排序当作身份确认。
      const limit = 20;
      const searchResult = keyword
        ? await runBuyinSearch(keyword)
        : { searched: false, keyword: "" };
      const identityCandidates = await requestBuyinIdentityCandidatesFromMainWorld();
      const items = collectBuyinDarenList(limit, keyword, identityCandidates);
      const matchedItems = exactNameOnly
        ? items.filter((item) => normalizeInlineText(item.name).toLowerCase() === normalizedKeyword)
        : items.filter((item) => item.matched);
      const matchedItem = matchedItems.length === 1 ? matchedItems[0] : null;
      const selectedItem = matchedItem || items[0] || null;
    
      // 1. 搜索触发但列表没刷新：直接失败，不进错人。
      if (keyword && searchResult.searched && (!searchResult.changed || !searchResult.settled)) {
        return {
          kind: "search_not_ready",
          extensionVersion: extensionVersion,
          payload: {
            keyword,
            search: searchResult,
            count: items.length,
            items,
            message: `搜索“${keyword}”后列表未刷新（搜索按钮${searchResult.clicked ? "已点击" : "未点到"}），未能确认目标达人。当前列表第一项是“${selectedItem?.name || "未知"}”。请检查页面是否加载完成，或手动在达人广场搜索确认。`,
          },
        };
      }
    
      // 2. 列表刷新了，但没有唯一的可确认行：不进入可能错误的达人详情。
      if (keyword && searchResult.searched && items.length && !matchedItem) {
        const matchRequirement = exactNameOnly
          ? matchedItems.length > 1
            ? "返回了多个完全同名的达人"
            : "没有返回名称完全一致的达人"
          : "没有找到明显匹配的达人";
        return {
          kind: "search_mismatch",
          extensionVersion: extensionVersion,
          payload: {
            keyword,
            search: searchResult,
            count: items.length,
            items,
            message: `搜索“${keyword}”后列表已刷新，但${matchRequirement}（搜索按钮${searchResult.clicked ? "已点击" : "未点到"}）。当前列表第一项是“${selectedItem?.name || "未知"}”。请检查关键词是否正确。`,
          },
        };
      }
    
      // 3. 列表刷新了且有匹配项，用匹配项；没有 keyword 时用第一项。
      if (keyword && searchResult.searched && (searchResult.empty || !items.length)) {
        return {
          kind: "search_empty",
          extensionVersion: extensionVersion,
          payload: {
            keyword,
            search: searchResult,
            count: 0,
            items: [],
            message: `搜索“${keyword}”后没有返回任何达人结果，请检查抖音号/昵称是否输入正确。`,
          },
        };
      }
      return {
        kind: "search_list",
        extensionVersion: extensionVersion,
        payload: {
          keyword,
          search: searchResult,
          count: items.length,
          items,
          selectedItem,
        },
      };
    }
    
    async function captureBuyinCompetitor(payload = {}) {
      if (!isBuyinPage()) throw new Error("当前页面不是 buyin 页面");
      if (isBuyinLoginPage()) {
        return {
          kind: "login_required",
          extensionVersion: extensionVersion,
          loginRequired: true,
          errorCode: "SESSION_AUTH_EXPIRED",
          pageState: "actual_login",
          pageUrl: pageLocation.href,
          pageTitle: pageDocument.title,
          message: "精选联盟要求重新登录，请在绑定的独立浏览器会话中完成登录。",
        };
      }
      if (isBuyinAccessDenied()) {
        return {
          kind: "access_restricted",
          extensionVersion: extensionVersion,
          loginRequired: false,
          errorCode: "ACCOUNT_PERMISSION_DENIED",
          pageState: "access_denied",
          pageUrl: pageLocation.href,
          pageTitle: pageDocument.title,
          message: "当前账号没有精选联盟/达人广场访问权限；会话登录态未被判定为失效。",
        };
      }
      if (isBuyinWorkbenchMismatch()) {
        return {
          kind: "route_unavailable",
          extensionVersion: extensionVersion,
          loginRequired: false,
          errorCode: "TARGET_ROUTE_UNAVAILABLE",
          pageState: "workbench_mismatch",
          pageUrl: pageLocation.href,
          pageTitle: pageDocument.title,
          message: "当前账号工作台不支持达人广场路由；会话登录态未被判定为失效。",
        };
      }
      const keyword = normalizeInlineText(payload.keyword);
      const fallbackName = normalizeInlineText(payload.name);
      const targetKind = normalizeInlineText(payload.targetKind).toLowerCase();
      if (isBuyinDarenProfilePage()) {
        return collectBuyinProfileDetail(keyword, payload.profile || {});
      }
      if (!isBuyinDarenSquarePage()) {
        return {
          kind: "unsupported",
          extensionVersion: extensionVersion,
          pageUrl: pageLocation.href,
          pageTitle: pageDocument.title,
          message: "请打开 buyin 达人广场或达人详情页后再采集。",
        };
      }
    
      const primaryResult = await runBuyinSearchAndEvaluate(keyword);
      if (primaryResult.kind === "search_list") return primaryResult;
    
      // 数字抖音号优先精确匹配；部分页面不会回显该字段时，允许用工作台保存的
      // 达人名做“完全一致且唯一”的辅助确认，避免采集任意相似名称的第一条结果。
      if (targetKind === "creator" && ["search_mismatch", "search_empty"].includes(primaryResult.kind)) {
        let fallbackResult = null;
        if (fallbackName && fallbackName !== keyword) {
          fallbackResult = await runBuyinSearchAndEvaluate(fallbackName, { exactNameOnly: true });
          if (fallbackResult.kind === "search_list") {
            return {
              ...fallbackResult,
              payload: {
                ...fallbackResult.payload,
                fallbackFrom: keyword,
                fallbackBy: "exact_creator_name",
              },
            };
          }
        }
        const result = primaryResult.payload || {};
        const fallbackHadConcreteCandidates = fallbackResult?.kind === "search_mismatch";
        const retryableSearchEmpty = primaryResult.kind === "search_empty" && !fallbackHadConcreteCandidates;
        const nameHint = fallbackName
          ? `达人名“${fallbackName}”也未返回唯一的完全匹配结果。`
          : "请在工作台为该达人补充准确的达人名后重试。";
        return {
          kind: "creator_not_found",
          extensionVersion: extensionVersion,
          payload: {
            ...result,
            retryableSearchEmpty,
            diagnostic: {
              primarySearch: searchAttemptDiagnostic(primaryResult),
              fallbackSearch: fallbackResult ? searchAttemptDiagnostic(fallbackResult) : undefined,
            },
            message: `精选联盟按抖音号“${keyword}”未返回可确认的对应达人。${nameHint} 系统只会使用完全一致且唯一的达人名辅助确认。`,
          },
        };
      }
    
      // 旧目标缺少目标类型时沿用相同的严格达人名辅助确认，保持历史任务兼容。
      if (
        !targetKind &&
        fallbackName &&
        fallbackName !== keyword &&
        ["search_mismatch", "search_empty"].includes(primaryResult.kind)
      ) {
        const fallbackResult = await runBuyinSearchAndEvaluate(fallbackName, { exactNameOnly: true });
        if (fallbackResult.kind === "search_list") {
          return {
            ...fallbackResult,
            payload: {
              ...fallbackResult.payload,
              fallbackFrom: keyword,
              fallbackBy: "exact_creator_name",
            },
          };
        }
      }
    
      return primaryResult;
    }
    

    return { captureBuyinCompetitor };
  }

  return { create };
});
