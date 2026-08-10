(function initBuyinIdentityMainBridge() {
  // Buyin 列表行的 React record 在 content script 隔离世界不可稳定读取。
  // 只回传当前行公开的达人标识和昵称，不传页面状态、登录态或其他账户数据。
  const REQUEST_EVENT = "buyin-identity-lookup-request";
  const RESPONSE_EVENT = "buyin-identity-lookup-response";
  const REQUEST_ATTRIBUTE = "data-buyin-identity-lookup-request";
  const RESPONSE_ATTRIBUTE = "data-buyin-identity-lookup-response";
  const INSTALLED_KEY = "__qianchuanBuyinIdentityMainBridgeInstalled";

  if (window[INSTALLED_KEY]) return;
  window[INSTALLED_KEY] = true;

  function text(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function authorRecordFromFiber(fiber, rowKey) {
    for (let depth = 0; fiber && depth < 32; depth += 1, fiber = fiber.return) {
      const candidates = [
        fiber.memoizedProps?.record,
        fiber.pendingProps?.record,
        fiber.memoizedProps,
        fiber.pendingProps,
      ];
      for (const record of candidates) {
        const authorBase = record?.author_base;
        if (!authorBase || typeof authorBase !== "object") continue;
        if (rowKey && text(authorBase.uid) && text(authorBase.uid) !== rowKey) continue;
        return record;
      }
    }
    return null;
  }

  function authorRecordFromRow(row, rowKey) {
    const seeds = [row, ...row.querySelectorAll("*")];
    for (const seed of seeds) {
      const fiberKey = Object.keys(seed || {}).find((key) => key.startsWith("__reactFiber$"));
      const record = authorRecordFromFiber(fiberKey ? seed[fiberKey] : null, rowKey);
      if (record) return record;
    }
    return null;
  }

  function candidateFromRow(row) {
    const rowKey = text(row.getAttribute("data-row-key"));
    if (!rowKey) return null;
    const record = authorRecordFromRow(row, rowKey);
    const authorBase = record?.author_base || {};
    const visibleName = text(
      row.querySelector(".index-module__title___MZNea, .auxo-dorami-info-card-title-content span")?.textContent
    );
    const identityValues = [
      authorBase.aweme_id,
      authorBase.awemeId,
      authorBase.unique_id,
      authorBase.short_id,
      authorBase.douyin_id,
      authorBase.account_id,
      authorBase.author_id,
      record?.aweme_id,
      record?.awemeId,
      record?.unique_id,
      record?.short_id,
      record?.account_id,
      record?.author_id,
    ].map(text).filter(Boolean);
    return {
      rowKey,
      uid: text(authorBase.uid || rowKey),
      awemeId: text(authorBase.aweme_id || authorBase.awemeId || record?.aweme_id || record?.awemeId),
      douyinAccountId: identityValues[0] || "",
      identityValues: Array.from(new Set(identityValues)),
      name: visibleName || text(authorBase.nickname),
    };
  }

  function publish(payload) {
    document.documentElement?.setAttribute(RESPONSE_ATTRIBUTE, JSON.stringify(payload));
    document.dispatchEvent(new CustomEvent(RESPONSE_EVENT));
  }

  document.addEventListener(REQUEST_EVENT, () => {
    let request = {};
    try {
      request = JSON.parse(document.documentElement?.getAttribute(REQUEST_ATTRIBUTE) || "{}");
    } catch {}
    const requestId = text(request.requestId);
    if (!requestId) return;
    const candidates = Array.from(document.querySelectorAll("tr.auxo-table-row, tr"))
      .map(candidateFromRow)
      .filter(Boolean);
    publish({ requestId, candidates });
  });
})();
