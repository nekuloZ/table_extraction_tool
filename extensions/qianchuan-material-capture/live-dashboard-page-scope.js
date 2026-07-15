(function initLiveDashboardPageScope(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardPageScope = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardPageScope() {
  function parsePageUrl(value) {
    try {
      return new URL(String(value || ""));
    } catch (_error) {
      return null;
    }
  }

  function sameNonEmptySearchParam(current, target, key) {
    const currentValue = current.searchParams.get(key);
    const targetValue = target.searchParams.get(key);
    return Boolean(currentValue) && currentValue === targetValue;
  }

  function sameQianchuanDashboardUrl(left, right) {
    const current = parsePageUrl(left);
    const target = parsePageUrl(right);
    if (!current || !target || current.hostname !== target.hostname || current.pathname !== target.pathname) {
      return false;
    }
    const roomMatched = sameNonEmptySearchParam(current, target, "live_room_id");
    const anchorMatched = sameNonEmptySearchParam(current, target, "anchorId");
    const accountMatched = sameNonEmptySearchParam(current, target, "aavid");
    const hasAdvertiser = Boolean(current.searchParams.get("aavid") || target.searchParams.get("aavid"));
    // A Qianchuan dashboard must not share a runtime executor with another advertiser in the same room.
    return hasAdvertiser ? accountMatched && (roomMatched || anchorMatched) : roomMatched || anchorMatched;
  }

  function sameCompassLiveDashboardUrl(left, right) {
    const current = parsePageUrl(left);
    const target = parsePageUrl(right);
    if (!current || !target || current.hostname !== target.hostname || current.pathname !== target.pathname) {
      return false;
    }
    const roomMatched = sameNonEmptySearchParam(current, target, "live_room_id");
    const anchorMatched = sameNonEmptySearchParam(current, target, "anchorId");
    const accountMatched = sameNonEmptySearchParam(current, target, "aavid");
    return roomMatched || (anchorMatched && accountMatched);
  }

  function sameDashboardPageUrl(sourceType, left, right) {
    if (sourceType === "qianchuan") return sameQianchuanDashboardUrl(left, right);
    if (sourceType === "compass") return sameCompassLiveDashboardUrl(left, right);
    return false;
  }

  return {
    sameQianchuanDashboardUrl,
    sameCompassLiveDashboardUrl,
    sameDashboardPageUrl,
  };
});