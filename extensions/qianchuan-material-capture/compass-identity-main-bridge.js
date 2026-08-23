(function initCompassIdentityMainBridge() {
  // React 的榜单 record 只存在于页面主世界；content script 的隔离世界无法可靠读取
  // __reactFiber$*。桥只回传企业号选择所需的公开字段，不传页面状态或登录信息。
  const REQUEST_EVENT = "compass-identity-lookup-request";
  const RESPONSE_EVENT = "compass-identity-lookup-response";
  const REQUEST_ATTRIBUTE = "data-compass-identity-lookup-request";
  const RESPONSE_ATTRIBUTE = "data-compass-identity-lookup-response";
  const INSTALLED_KEY = "__qianchuanCompassIdentityMainBridgeInstalled";
  const HANDLER_KEY = "__qianchuanCompassIdentityMainBridgeHandler";
  const BRIDGE_VERSION = "0.2.41";
  const REQUIRED_HEADERS = new Set(["排名", "账号", "品牌", "机构"]);

  if (window[INSTALLED_KEY] === BRIDGE_VERSION) return;
  if (typeof window[HANDLER_KEY] === "function") {
    document.removeEventListener(REQUEST_EVENT, window[HANDLER_KEY]);
  }
  window[INSTALLED_KEY] = BRIDGE_VERSION;

  function text(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function comparable(value) {
    return text(value).replace(/[\s\u00a0]/g, "").toLowerCase();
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

  function authorFromReactRow(row, visible) {
    // 榜单的 React fiber 会落在不同层级的单元格或其子节点，不能只取第一格。
    // 逐节点向上寻找 record.author，避免“列表可见却没有候选 ID”。
    const seeds = [row, ...row.querySelectorAll("*")];
    for (const seed of seeds) {
      const fiberKey = Object.keys(seed || {}).find((key) => key.startsWith("__reactFiber$"));
      let fiber = fiberKey ? seed[fiberKey] : null;
      for (let depth = 0; fiber && depth < 24; depth += 1, fiber = fiber.return) {
        const author = fiber.memoizedProps?.record?.author;
        if (!author || typeof author !== "object") continue;
        const canonicalPlatformUid = text(author.author_id);
        if (!canonicalPlatformUid) continue;
        const candidate = {
          canonicalPlatformUid,
          shortId: text(author.short_id),
          name: text(author.nick_name),
          followerCount: text(author.fans_cnt),
        };
        // React fiber 可能在表格嵌套节点上沿用父组件的 record。只接受与当前
        // 可见账号行一致的数据，防止把其它榜单行的 Author ID 错配进候选列表。
        if (comparable(candidate.name) !== comparable(visible.name)) continue;
        return candidate;
      }
    }
    return null;
  }

  function readCandidates() {
    const current = rankTable();
    if (!current) return [];
    return Array.from(current.table.querySelectorAll("tbody tr"))
      .filter((row) => !row.classList.contains("aurora-table-measure-row"))
      .map((row, rowIndex) => {
        const visible = accountFromCells(current.headers, row);
        if (!visible.name) return null;
        const author = authorFromReactRow(row, visible);
        if (!author?.canonicalPlatformUid) return null;
        return {
          ...author,
          name: visible.name,
          followerCount: visible.followerCount || author.followerCount,
          // 执行期必须用 Author ID 绑定到这一个可见行，不能在隔离世界再按同名推断。
          rowIndex,
        };
      })
      .filter(Boolean);
  }

  function rankTableSignature() {
    const current = rankTable();
    if (!current) return "";
    return Array.from(current.table.querySelectorAll("tbody tr"))
      .filter((row) => !row.classList.contains("aurora-table-measure-row"))
      .map((row) => text(row.innerText))
      .filter(Boolean)
      .join("\n");
  }

  async function waitForRankResultsSettled(beforeSignature, timeoutMs = 12000) {
    const startedAt = Date.now();
    let signature = beforeSignature;
    let changedAt = 0;
    while (Date.now() - startedAt < timeoutMs) {
      await sleep(250);
      const nextSignature = rankTableSignature();
      if (nextSignature !== signature) {
        signature = nextSignature;
        changedAt = Date.now();
      }
      // 罗盘会先清空旧榜单、再异步渲染新数据。只在新表格稳定一段时间后读取，
      // 避免输入刚完成就把上一轮搜索结果回传给工作台。
      if (signature && changedAt && Date.now() - changedAt >= 800) return true;
      if (changedAt && text(document.body?.innerText).includes("暂无数据")) return true;
    }
    return false;
  }

  async function searchAndRead(accountName) {
    const query = text(accountName);
    const input = Array.from(document.querySelectorAll("input[type='text'], input:not([type])"))
      .find((item) => String(item.placeholder || "").includes("达人名"));
    if (!input) throw new Error("罗盘达人榜单未找到按达人名搜索框");
    const currentCandidates = readCandidates();
    // 采集流程已经在隔离世界完成过一次相同名称搜索。重复提交相同 query 时，
    // 罗盘会保留原 DOM，结果签名不会变化；已读取到 Author ID 时直接复用当前候选。
    if (
      comparable(input.value) === comparable(query) &&
      currentCandidates.some((candidate) => comparable(candidate.name) === comparable(query))
    ) {
      return currentCandidates;
    }
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!setter) throw new Error("罗盘搜索框不可写入");
    const beforeSignature = rankTableSignature();
    setter.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // 等待 React 接收 input 事件及页面的防抖逻辑完成，再触发搜索。
    await sleep(700);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
    if (!await waitForRankResultsSettled(beforeSignature)) {
      throw new Error("罗盘搜索结果未刷新完成，请稍后重试");
    }
    return readCandidates();
  }

  function publish(payload) {
    document.documentElement?.setAttribute(RESPONSE_ATTRIBUTE, JSON.stringify(payload));
    document.dispatchEvent(new CustomEvent(RESPONSE_EVENT));
  }

  const handleLookupRequest = () => {
    let request = {};
    try {
      request = JSON.parse(document.documentElement?.getAttribute(REQUEST_ATTRIBUTE) || "{}");
    } catch {}
    const requestId = text(request.requestId);
    if (!requestId) return;
    searchAndRead(request.accountName)
      .then((candidates) => publish({ requestId, candidates }))
      .catch((error) => publish({ requestId, error: error?.message || "罗盘企业号查询失败" }));
  };
  window[HANDLER_KEY] = handleLookupRequest;
  document.addEventListener(REQUEST_EVENT, handleLookupRequest);
})();
