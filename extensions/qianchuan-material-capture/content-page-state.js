// 页面状态识别：只根据当前 URL、标题和可见文本判断页面类型、登录状态与绑定范围。
(function initContentPageState(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ContentPageState = api;
})(typeof globalThis === "object" ? globalThis : self, function createContentPageStateApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      URL: UrlImplementation = globalThis.URL,
    } = dependencies;

    function isQianchuanMaterialPage() {
      return (
        pageLocation.hostname === "qianchuan.jinritemai.com" &&
        pageLocation.pathname.startsWith("/uni-prom/detail")
      );
    }

    function isQianchuanDashboardPage() {
      return (
        pageLocation.hostname === "qianchuan.jinritemai.com" &&
        pageLocation.pathname.startsWith("/board-next")
      );
    }

    function isCompassLiveDashboardPage() {
      return (
        pageLocation.hostname === "compass.jinritemai.com" &&
        pageLocation.pathname.startsWith("/screen/live/talent")
      );
    }

    function isQianchuanCapturePage() {
      return (
        isQianchuanMaterialPage() ||
        isQianchuanDashboardPage() ||
        isCompassLiveDashboardPage()
      );
    }

    function isShopBusinessPage() {
      return pageLocation.hostname === "fxg.jinritemai.com";
    }

    function isLiveDashboardRuntimePage(sourceType, pageUrl = pageLocation.href) {
      try {
        const url = new UrlImplementation(String(pageUrl || ""));
        if (sourceType === "compass") {
          return (
            url.protocol === "https:" &&
            url.hostname === "compass.jinritemai.com" &&
            url.pathname.startsWith("/screen/live/talent")
          );
        }
        if (sourceType === "qianchuan") {
          return (
            url.protocol === "https:" &&
            url.hostname === "qianchuan.jinritemai.com" &&
            url.pathname.startsWith("/board-next")
          );
        }
        return (
          sourceType === "shop" &&
          url.protocol === "https:" &&
          url.hostname === "fxg.jinritemai.com"
        );
      } catch {
        return false;
      }
    }

    function isManagedDataConnectionPage() {
      return [
        "compass.jinritemai.com",
        "qianchuan.jinritemai.com",
        "buyin.jinritemai.com",
        "fxg.jinritemai.com",
      ].includes(pageLocation.hostname);
    }

    function captureContextText(value) {
      return String(value || "")
        .toLowerCase()
        .replace(/\s+/g, "")
        .replace(/[|·•:：/\\()[\]{}]/g, "");
    }

    function sameNonEmptySearchParam(current, target, key) {
      const currentValue = current.searchParams.get(key);
      const targetValue = target.searchParams.get(key);
      return Boolean(currentValue) && currentValue === targetValue;
    }

    function sameCompassAccountScope(currentUrl, boundUrl) {
      try {
        const current = new UrlImplementation(currentUrl);
        const target = new UrlImplementation(boundUrl);
        if (current.hostname !== target.hostname) return false;
        const sameAnchor =
          sameNonEmptySearchParam(current, target, "anchorId") ||
          sameNonEmptySearchParam(current, target, "anchor_id");
        const sameAccount =
          sameNonEmptySearchParam(current, target, "aavid") ||
          sameNonEmptySearchParam(current, target, "account_id");
        return sameAnchor || sameAccount;
      } catch {
        return false;
      }
    }

    function captureContextSnapshot(expected = {}) {
      const url = new UrlImplementation(pageLocation.href);
      const bodyText = captureContextText(pageDocument.body?.innerText || "");
      const titleText = captureContextText(pageDocument.title || "");
      const visibleText = bodyText + titleText;
      const roomName = String(expected.roomName || "").trim();
      const accountName = String(expected.accountName || "").trim();
      const boundPageUrl = String(expected.pageUrl || "").trim();
      const liveRoomId =
        url.searchParams.get("live_room_id") ||
        url.searchParams.get("liveRoomId") ||
        url.searchParams.get("room_id") ||
        url.searchParams.get("roomId") ||
        "";
      const anchorId = url.searchParams.get("anchorId") || url.searchParams.get("anchor_id") || "";
      const accountId = url.searchParams.get("aavid") || url.searchParams.get("account_id") || "";
      const roomMatched = !roomName || visibleText.includes(captureContextText(roomName));
      const hasAccountParams = Boolean(anchorId || accountId);
      const accountMatched =
        !accountName ||
        visibleText.includes(captureContextText(accountName)) ||
        (boundPageUrl && sameCompassAccountScope(url.href, boundPageUrl)) ||
        (!boundPageUrl && hasAccountParams);
      const profileId = isQianchuanDashboardPage()
        ? "qianchuan_dashboard"
        : isCompassLiveDashboardPage()
          ? "compass_live_dashboard"
          : isQianchuanMaterialPage()
            ? "qianchuan_material"
            : "";
      return {
        profileId,
        pageUrl: pageLocation.href,
        pageTitle: pageDocument.title,
        pageReady: pageDocument.readyState !== "loading" && Boolean(pageDocument.body),
        liveRoomId,
        anchorId,
        accountId,
        contextKey: [profileId, liveRoomId, anchorId, accountId].filter(Boolean).join("|"),
        scope: {
          roomMatched,
          accountMatched,
          scopeMatched: roomMatched && accountMatched,
        },
      };
    }

    function isBuyinPage() {
      return pageLocation.hostname === "buyin.jinritemai.com";
    }

    function isBuyinDarenSquarePage() {
      return isBuyinPage() && pageLocation.pathname.startsWith("/dashboard/servicehall/daren-square");
    }

    function isBuyinDarenProfilePage() {
      return isBuyinPage() && pageLocation.pathname.startsWith("/dashboard/servicehall/daren-profile");
    }

    function isCompassPage() {
      return pageLocation.hostname === "compass.jinritemai.com";
    }

    function isCompassCompetitorRankPage() {
      return isCompassPage() && pageLocation.pathname.startsWith("/shop/chance/rank-talent");
    }

    function isCompassLoginPage() {
      return (
        isCompassPage() &&
        (/login|passport/i.test(pageLocation.href) || pageDocument.title.includes("登录"))
      );
    }

    function isBuyinLoginPage() {
      return /login|passport/i.test(pageLocation.href) || pageDocument.title.includes("登录");
    }

    function isBuyinWorkbenchMismatch() {
      const bodyText = pageDocument.body?.innerText || "";
      return bodyText.includes("该链接不属于作者工作台") && bodyText.includes("确认重新登录");
    }

    function isBuyinAccessDenied() {
      const bodyText = pageDocument.body?.innerText || "";
      return (
        bodyText.includes("您已被关闭推广") ||
        bodyText.includes("暂未入驻达人广场") ||
        bodyText.includes("无法使用平台功能")
      );
    }

    return {
      captureContextSnapshot,
      isBuyinAccessDenied,
      isBuyinDarenProfilePage,
      isBuyinDarenSquarePage,
      isBuyinLoginPage,
      isBuyinPage,
      isBuyinWorkbenchMismatch,
      isCompassCompetitorRankPage,
      isCompassLiveDashboardPage,
      isCompassLoginPage,
      isCompassPage,
      isLiveDashboardRuntimePage,
      isManagedDataConnectionPage,
      isQianchuanCapturePage,
      isQianchuanDashboardPage,
      isQianchuanMaterialPage,
      isShopBusinessPage,
      sameCompassAccountScope,
    };
  }

  return { create };
});
