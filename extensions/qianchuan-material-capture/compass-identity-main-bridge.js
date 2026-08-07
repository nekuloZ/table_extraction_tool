(function initCompassIdentityMainBridge() {
  // React 的榜单 record 只存在于页面主世界；content script 的隔离世界无法可靠读取
  // __reactFiber$*。桥只回传企业号选择所需的公开字段，不传页面状态或登录信息。
  const REQUEST_EVENT = "compass-identity-lookup-request";
  const RESPONSE_EVENT = "compass-identity-lookup-response";
  const REQUEST_ATTRIBUTE = "data-compass-identity-lookup-request";
  const RESPONSE_ATTRIBUTE = "data-compass-identity-lookup-response";
  const INSTALLED_KEY = "__qianchuanCompassIdentityMainBridgeInstalled";
  const REQUIRED_HEADERS = new Set(["排名", "账号", "品牌", "机构"]);

  if (window[INSTALLED_KEY]) return;
  window[INSTALLED_KEY] = true;

  function text(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function comparable(value) {
    return text(value).replace(/\s+/g, "").toLowerCase();
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function rankTable() {
    for (const table of Array.from(document.querySelectorAll("table"))) {
      const headers = Array.from(table.querySelectorAll("thead th, thead [role='columnheader']"))
        .map((cell) => text(cell.textContent))
        .filter(Boolean);
      if (headers.length && Array.from(REQUIRED_HEADERS).every((name) => headers.includes(name))) {
        return { table, headers };
      }
    }
    return null;
  }

  function accountFromCells(headers, row) {
    const cells = Array.from(row.querySelectorAll("td")).map((cell) => text(cell.textContent));
    const account = cells[headers.indexOf("账号")] || "";
    return {
      name: account.replace(/\s*粉丝数[:：].*$/u, "").trim(),
      followerCount: account.match(/粉丝数[:：]\s*([^\s]+)/u)?.[1] || "",
    };
  }

  function authorFromReactRow(row) {
    const seed = row.querySelector("button, a, td") || row;
    const fiberKey = Object.keys(seed || {}).find((key) => key.startsWith("__reactFiber$"));
    let fiber = fiberKey ? seed[fiberKey] : null;
    for (let depth = 0; fiber && depth < 24; depth += 1, fiber = fiber.return) {
      const author = fiber.memoizedProps?.record?.author;
      if (!author || typeof author !== "object") continue;
      const canonicalPlatformUid = text(author.author_id);
      if (!canonicalPlatformUid) continue;
      return {
        canonicalPlatformUid,
        shortId: text(author.short_id),
        name: text(author.nick_name),
        followerCount: text(author.fans_cnt),
      };
    }
    return null;
  }

  function readCandidates(accountName) {
    const current = rankTable();
    if (!current) return [];
    const expected = comparable(accountName);
    return Array.from(current.table.querySelectorAll("tbody tr"))
      .filter((row) => !row.classList.contains("aurora-table-measure-row"))
      .map((row) => {
        const visible = accountFromCells(current.headers, row);
        if (comparable(visible.name) !== expected) return null;
        const author = authorFromReactRow(row);
        if (!author?.canonicalPlatformUid) return null;
        return {
          ...author,
          name: author.name || visible.name,
          followerCount: author.followerCount || visible.followerCount,
        };
      })
      .filter(Boolean);
  }

  async function searchAndRead(accountName) {
    const query = text(accountName);
    const input = Array.from(document.querySelectorAll("input[type='text'], input:not([type])"))
      .find((item) => String(item.placeholder || "").includes("达人名"));
    if (!input) throw new Error("罗盘达人榜单未找到按达人名搜索框");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!setter) throw new Error("罗盘搜索框不可写入");
    setter.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));

    const startedAt = Date.now();
    while (Date.now() - startedAt < 12000) {
      await sleep(300);
      const candidates = readCandidates(query);
      if (candidates.length) return candidates;
      if (text(document.body?.innerText).includes("暂无数据")) return [];
    }
    return [];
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
    searchAndRead(request.accountName)
      .then((candidates) => publish({ requestId, candidates }))
      .catch((error) => publish({ requestId, error: error?.message || "罗盘企业号查询失败" }));
  });
})();
