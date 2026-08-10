// 同行类目页面适配器：只读取平台目录和当前店铺类目叶子，禁止回传原始响应或页面文本。
(function initCompetitorCategoryPageAdapter(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CompetitorCategoryPageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createCompetitorCategoryPageAdapterApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      fetch: fetchImpl = globalThis.fetch,
      isBuyinPage,
      isBuyinLoginPage,
      isCompassCompetitorRankPage,
      isCompassLoginPage,
      categoryPathSeparator,
      categoryCatalogMaxNodes: CATEGORY_CATALOG_MAX_NODES,
      buyinCategoryCatalogAttempts: BUYIN_CATEGORY_CATALOG_ATTEMPTS,
      buyinCategoryCatalogRetryMs: BUYIN_CATEGORY_CATALOG_RETRY_MS,
      compassCategoryCapabilityAttempts: COMPASS_CATEGORY_CAPABILITY_ATTEMPTS,
      compassCategoryCapabilityRetryMs: COMPASS_CATEGORY_CAPABILITY_RETRY_MS,
    } = dependencies;

    function categoryText(value) {
      return String(value || "").trim();
    }
    
    function categoryValue(node) {
      if (!node || typeof node !== "object") return "";
      return categoryText(
        node.value || node.id || node.cate_id || node.category_id || node.categoryId ||
        node.cateId || node.categoryCode || node.code
      );
    }
    
    function categoryLabel(node) {
      if (!node || typeof node !== "object") return "";
      return categoryText(
        node.label || node.name || node.cate_name || node.category_name || node.categoryName ||
        node.cateName || node.title
      );
    }
    
    function categoryChildren(node) {
      if (!node || typeof node !== "object") return [];
      return [
        node.children,
        node.child_list,
        node.children_list,
        node.sub_categories,
        node.sub_category_list,
        node.category_children,
        node.category_list,
      ]
        .find((value) => Array.isArray(value)) || [];
    }
    
    // 精选联盟只提供完整目录。此处从同源接口读取后立即归一化为节点，绝不把
    // 原始响应、Cookie 或页面文本传给终端和服务端。
    function normalizeBuyinCategoryNodes(value, { parentId = null, level = 1, output = [], seen = new Set() } = {}) {
      if (!Array.isArray(value)) return output;
      for (const candidate of value) {
        // 深层递归到达上限后会返回到父级循环；必须在追加前再次检查，
        // 否则每层父级都会多写一个节点，导致服务端拒绝超过统一安全上限的目录快照。
        if (output.length >= CATEGORY_CATALOG_MAX_NODES) return output;
        const id = categoryValue(candidate);
        const name = categoryLabel(candidate);
        if (!id || !name || seen.has(id)) continue;
        seen.add(id);
        output.push({ id, parentId, name, level });
        normalizeBuyinCategoryNodes(categoryChildren(candidate), {
          parentId: id,
          level: level + 1,
          output,
          seen,
        });
      }
      return output;
    }
    
    function buyinCategoryTreeScore(nodes) {
      const normalized = normalizeBuyinCategoryNodes(nodes);
      if (!normalized.length) return 0;
      // 接口响应同时包含排序、筛选等数组。完整目录节点多且存在父子关系，
      // 不能继续沿用“找到第一个像类目的数组就返回”的脆弱判断。
      const branchCount = normalized.filter((node) => node.parentId).length;
      return normalized.length + branchCount * 100;
    }
    
    function findBuyinCategoryRoot(value, depth = 0, candidates = []) {
      if (depth > 8 || !value) return candidates;
      if (Array.isArray(value)) {
        if (value.some((item) => categoryValue(item) && categoryLabel(item))) {
          candidates.push(value);
        }
        for (const item of value) findBuyinCategoryRoot(item, depth + 1, candidates);
        return candidates;
      }
      if (typeof value !== "object") return candidates;
      for (const child of Object.values(value)) findBuyinCategoryRoot(child, depth + 1, candidates);
      return candidates;
    }
    
    function bestBuyinCategoryRoot(value) {
      return findBuyinCategoryRoot(value)
        .map((nodes) => ({ nodes, score: buyinCategoryTreeScore(nodes) }))
        .sort((left, right) => right.score - left.score)[0]?.nodes || [];
    }
    
    function delayCategoryCatalogRetry() {
      return new Promise((resolve) => setTimeout(resolve, BUYIN_CATEGORY_CATALOG_RETRY_MS));
    }
    
    async function collectBuyinCategoryCatalog() {
      if (!isBuyinPage() || isBuyinLoginPage()) throw new Error("精选联盟未处于已登录页面");
      let lastError = null;
      for (let attempt = 1; attempt <= BUYIN_CATEGORY_CATALOG_ATTEMPTS; attempt += 1) {
        try {
          const response = await fetchImpl("/square_pc_api/square/filter?type=1&req_scene=1", {
            credentials: "include",
            headers: { accept: "application/json" },
          });
          if (!response.ok) throw new Error(`精选联盟类目目录请求失败 (${response.status})`);
          const root = bestBuyinCategoryRoot(await response.json());
          const nodes = normalizeBuyinCategoryNodes(root);
          if (!nodes.length) throw new Error("精选联盟未返回可识别的类目目录");
          return { source: "buyin_daren_square", nodes };
        } catch (error) {
          lastError = error;
          if (attempt < BUYIN_CATEGORY_CATALOG_ATTEMPTS) await delayCategoryCatalogRetry();
        }
      }
      throw lastError || new Error("精选联盟类目目录读取失败");
    }
    
    // 电商罗盘只负责当前店铺的范围。Aurora 级联控件在收起时会移除菜单项，
    // 因此必须从展开后的、已选中的 menuitemcheckbox 读取平台节点 ID。
    // 这里只输出最后一级叶子，不上传 DOM 或账户信息。
    function compassCategoryLeafId() {
      const selectedPathKeys = [...pageDocument.querySelectorAll("li[role='menuitemcheckbox'][aria-checked='true'][data-path-key]")]
        .map((node) => categoryText(node.getAttribute("data-path-key")))
        .filter((value) => value.includes(categoryPathSeparator));
      const pathKey = selectedPathKeys.sort((left, right) => right.length - left.length)[0] || "";
      return pathKey.split(categoryPathSeparator).map(categoryText).filter(Boolean).at(-1) || "";
    }
    
    function readCompassCategoryCapability() {
      if (!isCompassCompetitorRankPage() || isCompassLoginPage()) throw new Error("电商罗盘未处于已登录达人榜单页");
      const leafId = compassCategoryLeafId();
      if (!leafId) throw new Error("电商罗盘未读取到店铺类目范围");
      return {
        source: "compass_rank_talent",
        state: "category_confirmed",
        supportedLeafIds: [leafId],
        checkedAt: new Date().toISOString(),
      };
    }
    
    async function openCompassCategoryMenuIfNeeded() {
      const input = pageDocument.querySelector("#_manual__category[role='combobox']");
      if (!input) throw new Error("电商罗盘类目控件尚未加载");
      if (input.getAttribute("aria-expanded") === "true") return false;
    
      const trigger = input.closest(".aurora-cascader") || input.parentElement;
      trigger?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      trigger?.click();
      await new Promise((resolve) => setTimeout(resolve, 120));
      return true;
    }
    
    function closeCompassCategoryMenu() {
      pageDocument.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    }
    
    async function collectCompassCategoryCapability() {
      let lastError = null;
      // 罗盘是 SPA；tabs.onUpdated 的 complete 早于级联类目控件的挂载。
      // 等待实际 DOM，而不是仅凭页面地址就把这次确认标记为失败。
      for (let attempt = 1; attempt <= COMPASS_CATEGORY_CAPABILITY_ATTEMPTS; attempt += 1) {
        let openedByCollector = false;
        try {
          if (!compassCategoryLeafId()) openedByCollector = await openCompassCategoryMenuIfNeeded();
          return readCompassCategoryCapability();
        } catch (error) {
          lastError = error;
          if (attempt < COMPASS_CATEGORY_CAPABILITY_ATTEMPTS) {
            await new Promise((resolve) => setTimeout(resolve, COMPASS_CATEGORY_CAPABILITY_RETRY_MS));
          }
        } finally {
          if (openedByCollector) closeCompassCategoryMenu();
        }
      }
      throw lastError || new Error("电商罗盘未读取到店铺类目范围");
    }
    

    return { collectBuyinCategoryCatalog, collectCompassCategoryCapability };
  }

  return { create };
});
