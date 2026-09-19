// Buyin 达人详情适配器：只读取公开概览、场景筛选和分页表格。
(function initBuyinProfilePageAdapter(root, factory) {
  const api = factory(typeof module === "object" && module.exports
    ? require("./competitor-profile-url") : root.CompetitorProfileUrl);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BuyinProfilePageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createBuyinProfilePageAdapterApi(profileUrlContract) {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      URL: UrlImplementation = globalThis.URL,
      wait,
      normalizeInlineText,
      isVisible,
      closestClickable,
      clickElement,
      collectBuyinProfileAvatar,
      extensionVersion,
      buyinMetricValues,
      buyinTargetMetrics,
      buyinSceneTableMaxPages,
    } = dependencies;

    function buyinUidFromLocation() {
      try {
        return new UrlImplementation(pageLocation.href).searchParams.get("uid") || "";
      } catch {
        return "";
      }
    }
    
    function isInvalidBuyinProfileName(value) {
      const text = normalizeInlineText(value);
      return (
        !text ||
        text === "达人主页" ||
        text === "达人昵称" ||
        text === "达人名称" ||
        text === "达人名" ||
        text === "详情" ||
        text === "添加达人库" ||
        text === "在线沟通" ||
        /^(巨量百应(?:Buyin)?|Buyin|抖音电商[·・ ]*精选联盟)$/i.test(text.replace(/\s/g, "")) ||
        /^(首页|推商品|找达人|管合作|看数据)$/.test(text) ||
        /粉丝|履约分|带货评价|关联企业|签约机构|达人简介/.test(text)
      );
    }
    
    function inferBuyinProfileName(allowDocumentTitle = true) {
      const selectors = [
        '[class*="info-card"] [class*="title"]',
        '[class*="info-wrapper"] [class*="title"]',
        ".auxo-dorami-info-card-title-content span",
        ".index-module__title___MZNea",
        "h1",
        "h2",
      ];
      const candidates = selectors
        .flatMap((selector) => Array.from(pageDocument.querySelectorAll(selector)))
        .map((element) => normalizeInlineText(element.textContent))
        .filter((text) => !isInvalidBuyinProfileName(text));
      if (candidates[0]) return candidates[0];
    
      const infoText =
        pageDocument.querySelector('[class*="info-card"]')?.innerText ||
        pageDocument.querySelector('[class*="info-wrapper"]')?.innerText ||
        "";
      const line = String(infoText)
        .split(/\n+/)
        .map(normalizeInlineText)
        .find((text) => !isInvalidBuyinProfileName(text) && text.length <= 40);
      if (line) return line;
    
      if (!allowDocumentTitle) return "";
      const title = normalizeInlineText(pageDocument.title).replace(/[-_].*$/, "");
      return isInvalidBuyinProfileName(title) ? "" : title;
    }
    
    function collectBuyinOverview() {
      const overview = {};
      const matchItems = Array.from(
        pageDocument.querySelectorAll(
          '[class*="index-module__match-data-item"], [class*="index-module__match-data-highlight"]'
        )
      );
      overview.match = matchItems.map((element) => normalizeInlineText(element.textContent)).filter(Boolean);
      const cards = Array.from(
        pageDocument.querySelectorAll('[class*="index-module__detail-data-container"]')
      );
      overview.cards = cards.map((card) => {
        const title = card.querySelector(".card-title");
        const num = card.querySelector('[class*="index-module__detail-data-num"]');
        const desc = card.querySelector('[class*="index-module__detail-data-desc"]');
        return {
          title: normalizeInlineText(title?.textContent),
          num: normalizeInlineText(num?.textContent),
          desc: normalizeInlineText(desc?.textContent),
        };
      });
      overview.baseInfo = Array.from(
        pageDocument.querySelectorAll('[class*="auxo-dorami-info-card"]')
      )
        .map((element) => normalizeInlineText(element.textContent))
        .filter((text) => text.length > 0 && text.length < 300);
      return overview;
    }
    
    function findBuyinSceneAnalysisTab() {
      const selectors = ['[role="tab"]', "a", "button"];
      const candidates = selectors.flatMap((selector) =>
        Array.from(pageDocument.querySelectorAll(selector))
      );
      const visibleCandidates = Array.from(new Set(candidates)).filter(isVisible);
      return (
        visibleCandidates.find(
          (element) => normalizeInlineText(element.textContent) === "场景分析"
        ) ||
        visibleCandidates.find((element) =>
          normalizeInlineText(element.textContent).includes("场景分析")
        ) ||
        null
      );
    }
    
    async function waitForBuyinSceneAnalysisTab(timeoutMs = 15000) {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        const tab = findBuyinSceneAnalysisTab();
        if (tab) return tab;
        await wait(500);
      }
      return null;
    }
    
    function buyinProfileDebugText() {
      const visibleTabs = Array.from(pageDocument.querySelectorAll('[role="tab"], button'))
        .map((element) => normalizeInlineText(element.textContent))
        .filter(Boolean)
        .slice(0, 12)
        .join(" / ");
      return normalizeInlineText(
        [
          `url=${pageLocation.href}`,
          `title=${pageDocument.title}`,
          `ready=${pageDocument.readyState}`,
          `tabs=${visibleTabs || "-"}`,
          normalizeInlineText(pageDocument.body?.innerText || "").slice(0, 160),
        ].join(" | ")
      );
    }
    
    async function waitForBuyinSceneAnalysisReady(timeoutMs = 15000) {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        const pageText = normalizeInlineText(pageDocument.body?.innerText || "");
        const hasLiveSelector = Boolean(
          pageDocument.querySelector('input[type="radio"][value="2"]')
        );
        if (hasLiveSelector && pageText.includes("数据详情")) return true;
        await wait(500);
      }
      return false;
    }
    
    async function clickBuyinSceneAnalysis() {
      const tab = await waitForBuyinSceneAnalysisTab();
      if (!tab) {
        throw new Error(`未找到场景分析 tab：${buyinProfileDebugText()}`);
      }
      clickElement(tab);
      const ready = await waitForBuyinSceneAnalysisReady();
      if (!ready) {
        throw new Error(`场景分析区域未加载完成：${buyinProfileDebugText()}`);
      }
    }
    
    function findBuyinLiveSceneRadio() {
      return Array.from(pageDocument.querySelectorAll('input[type="radio"]')).find(
        (radio) =>
          radio.value === "2" &&
          normalizeInlineText(radio.closest("label")?.textContent) === "直播"
      );
    }
    
    async function selectBuyinLiveSceneType() {
      const startedAt = Date.now();
      while (Date.now() - startedAt < 12000) {
        const radio = findBuyinLiveSceneRadio();
        if (radio?.checked) {
          await wait(1000);
          return true;
        }
        if (radio) {
          clickElement(radio.closest("label") || radio);
          await wait(2000);
          const refreshed = findBuyinLiveSceneRadio();
          if (refreshed?.checked) return true;
        }
        await wait(500);
      }
      throw new Error(`未能切换到直播场景分析：${buyinProfileDebugText()}`);
    }
    
    function buyinMetricCheckbox(value) {
      return Array.from(pageDocument.querySelectorAll('input[type="checkbox"]')).find(
        (checkbox) => checkbox.value === value
      );
    }
    
    function buyinCheckedMetricValues() {
      return buyinMetricValues.filter((value) => buyinMetricCheckbox(value)?.checked);
    }
    
    async function selectBuyinTargetMetrics() {
      const clickBox = (checkbox) => {
        const label = checkbox.closest("label");
        const inner =
          checkbox.parentElement &&
          checkbox.parentElement.querySelector(".auxo-checkbox-inner");
        clickElement(label || inner || checkbox);
      };
      for (let round = 0; round < 6; round += 1) {
        let changed = 0;
        for (const value of buyinMetricValues) {
          if (buyinTargetMetrics.includes(value)) continue;
          const checkbox = buyinMetricCheckbox(value);
          if (checkbox?.checked) {
            clickBox(checkbox);
            changed += 1;
            await wait(500);
          }
        }
        for (const value of buyinTargetMetrics) {
          const checkbox = buyinMetricCheckbox(value);
          if (checkbox && !checkbox.checked) {
            clickBox(checkbox);
            changed += 1;
            await wait(700);
          }
        }
        const checked = buyinCheckedMetricValues();
        const targetReady = buyinTargetMetrics.every((value) => checked.includes(value));
        const extraChecked = checked.some((value) => !buyinTargetMetrics.includes(value));
        if (targetReady && !extraChecked) break;
        if (changed === 0) break;
        await wait(500);
      }
      await wait(1500);
    }
    
    function collectBuyinSceneTable() {
      const tables = Array.from(pageDocument.querySelectorAll("table"));
      const dataTable = tables.reduce((best, table) => {
        const rows = table.querySelectorAll("tbody tr").length;
        return rows > (best ? best.rows : 0) ? { element: table, rows } : best;
      }, null);
      if (!dataTable) return { headers: [], rowCount: 0, rows: [], element: null };
      const table = dataTable.element;
      const headers = Array.from(table.querySelectorAll("thead th, th")).map((header) =>
        normalizeInlineText(header.textContent)
      );
      const rows = Array.from(table.querySelectorAll("tbody tr"))
        .map((row) =>
          Array.from(row.querySelectorAll("td")).map((cell) =>
            normalizeInlineText(cell.textContent)
          )
        )
        .filter((row) => row.length > 1 && !row.join("").includes("暂无数据"));
      return { headers, rowCount: rows.length, rows, element: table };
    }
    
    function buyinSceneTableSignature(tableData = collectBuyinSceneTable()) {
      return tableData.rows
        .map((row) => row.join("\u0001"))
        .join("\u0002");
    }
    
    function isDisabledBuyinPaginationElement(element) {
      if (!element) return true;
      const disabledScope = element.closest?.(
        '[aria-disabled="true"], .auxo-pagination-disabled, .ant-pagination-disabled, [class*="disabled"]'
      );
      return (
        element.disabled ||
        element.getAttribute("aria-disabled") === "true" ||
        element.classList.contains("auxo-pagination-disabled") ||
        /disabled/i.test(element.className || "") ||
        Boolean(disabledScope)
      );
    }
    
    function paginationScoreFromTable(pagination, tableElement) {
      if (!tableElement) return 0;
      const tableRect = tableElement.getBoundingClientRect();
      const rect = pagination.getBoundingClientRect();
      const tableCenter = (tableRect.left + tableRect.right) / 2;
      const paginationCenter = (rect.left + rect.right) / 2;
      const beforePenalty = rect.bottom < tableRect.top ? 100000 : 0;
      return (
        beforePenalty +
        Math.abs(rect.top - tableRect.bottom) +
        Math.abs(paginationCenter - tableCenter) / 10
      );
    }
    
    function buyinSceneTablePaginationScopes(tableElement = null) {
      const paginations = Array.from(
        pageDocument.querySelectorAll(
          ".auxo-pagination, .ant-pagination, [class*='pagination']"
        )
      )
        .filter(isVisible)
        .sort(
          (a, b) =>
            paginationScoreFromTable(a, tableElement) -
            paginationScoreFromTable(b, tableElement)
        );
      return paginations.length ? paginations : [pageDocument];
    }
    
    function findBuyinSceneTableNextButton(tableElement = null) {
      const scopes = buyinSceneTablePaginationScopes(tableElement);
      const selectors = [
        ".auxo-pagination-next",
        ".ant-pagination-next",
        '[title="下一页"]',
        '[aria-label="Next Page"]',
        '[aria-label*="下一页"]',
        "button",
        "li",
      ];
    
      for (const scope of scopes) {
        const candidates = selectors.flatMap((selector) =>
          Array.from(scope.querySelectorAll(selector))
        );
        const next = Array.from(new Set(candidates)).find((element) => {
          if (!isVisible(element)) return false;
          const text = normalizeInlineText(element.textContent);
          const label = normalizeInlineText(
            [
              element.getAttribute("aria-label"),
              element.getAttribute("title"),
              element.getAttribute("class"),
            ].join(" ")
          );
          return (
            (text === "下一页" ||
              text === ">" ||
              text === "›" ||
              /下一页|Next|pagination-next/.test(label)) &&
            !isDisabledBuyinPaginationElement(element) &&
            !isDisabledBuyinPaginationElement(closestClickable(element))
          );
        });
        if (next) return closestClickable(next);
      }
      return null;
    }
    
    function findBuyinSceneTablePageButton(tableElement = null, pageNumber = 1) {
      const scopes = buyinSceneTablePaginationScopes(tableElement);
      const itemSelectors = [
        `.auxo-pagination-item-${pageNumber}`,
        `.ant-pagination-item-${pageNumber}`,
        `[title="${pageNumber}"]`,
      ];
    
      for (const scope of scopes) {
        const candidates = itemSelectors.flatMap((selector) =>
          Array.from(scope.querySelectorAll(selector))
        );
        const item = Array.from(new Set(candidates)).find((element) => {
          if (!isVisible(element)) return false;
          if (/active/i.test(element.className || "")) return false;
          return normalizeInlineText(element.textContent) === String(pageNumber);
        });
        if (!item || isDisabledBuyinPaginationElement(item)) continue;
        return closestClickable(item.querySelector("a,button") || item);
      }
      return null;
    }
    
    async function waitForBuyinSceneTableChange(previousSignature, timeoutMs = 10000) {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        await wait(500);
        const current = buyinSceneTableSignature();
        if (current && current !== previousSignature) return true;
      }
      return false;
    }
    
    async function resetBuyinSceneTableToFirstPage() {
      const current = collectBuyinSceneTable();
      const firstButton = findBuyinSceneTablePageButton(current.element, 1);
      if (!firstButton) return false;
      const previousSignature = buyinSceneTableSignature(current);
      clickElement(firstButton);
      return waitForBuyinSceneTableChange(previousSignature, 8000);
    }
    
    async function collectBuyinSceneTablePages(maxPages = buyinSceneTableMaxPages) {
      const pages = [];
      const rows = [];
      const rowKeys = new Set();
      let headers = [];
      let completeness = "complete";
      let completenessReason = "last_page";
      const pageLimit = Math.max(1, Number(maxPages) || 1);

      await resetBuyinSceneTableToFirstPage();

      for (let pageIndex = 0; pageIndex < pageLimit; pageIndex += 1) {
        const current = collectBuyinSceneTable();
        if (current.headers.length) headers = current.headers;
        const newRows = current.rows.filter((row) => {
          const key = row.join("\u0001");
          if (!key || rowKeys.has(key)) return false;
          rowKeys.add(key);
          return true;
        });
        rows.push(...newRows);
        pages.push({
          pageIndex: pageIndex + 1,
          rowCount: current.rows.length,
          newRowCount: newRows.length,
        });
    
        const nextButton = findBuyinSceneTableNextButton(current.element);
        if (!nextButton || isDisabledBuyinPaginationElement(nextButton)) break;
        if (pageIndex + 1 >= pageLimit) {
          completeness = "incomplete";
          completenessReason = "page_limit";
          break;
        }
        const previousSignature = buyinSceneTableSignature(current);
        clickElement(nextButton);
        const changed = await waitForBuyinSceneTableChange(previousSignature);
        if (!changed) {
          completeness = "incomplete";
          completenessReason = "page_transition_timeout";
          break;
        }
      }

      return {
        headers,
        rowCount: rows.length,
        rows,
        pageCount: pages.length,
        pages,
        completeness,
        completenessReason,
      };
    }
    
    async function collectBuyinProfileDetail(keyword = "", sourceProfile = {}) {
      const uid = buyinUidFromLocation();
      if (!uid) throw new Error("当前达人详情页缺少 uid");
      const sourceProfileUrl = sourceProfile.profileUrl || sourceProfile.profile_url || "";
      const expectedUid = String(sourceProfile.uid || "").trim() ||
        (sourceProfileUrl.match(/[?&]uid=([^&]+)/)?.[1] || "");
      if (expectedUid && expectedUid !== uid) {
        throw new Error(
          `达人详情页 uid 不匹配：搜索结果是 ${expectedUid}，当前页面是 ${uid}，可能打开了错误的达人页，请重试。`
        );
      }
      const sourceName = normalizeInlineText(sourceProfile.name);
      const inferredName = inferBuyinProfileName();
      const opened = {
        uid,
        profileUrl: sourceProfile.profileUrl || sourceProfile.profile_url || pageLocation.href,
        name: isInvalidBuyinProfileName(sourceName) ? inferredName : sourceName,
        summary: normalizeInlineText(sourceProfile.summary),
        followerCount: normalizeInlineText(sourceProfile.followerCount || sourceProfile.summary),
        avatar: collectBuyinProfileAvatar(sourceProfile, uid),
        // 抖音号是跨采集稳定的达人身份；buyin uid 每次会话轮换，不能作为档案归属键。
        douyinAccountId: normalizeInlineText(sourceProfile.douyinAccountId),
      };
      const overview = collectBuyinOverview();
      await clickBuyinSceneAnalysis();
      await selectBuyinLiveSceneType();
      await selectBuyinTargetMetrics();
      const sceneTable = await collectBuyinSceneTablePages();
      return {
        kind: "profile_detail",
        extensionVersion: extensionVersion,
        payload: {
          keyword: normalizeInlineText(keyword),
          opened,
          overview,
          sceneTable,
        },
      };
    }
    

    function readProfileMetadata(expectedPageUid, requireAvatar = false) {
      const page = profileUrlContract?.parseNavigationProfileUrl(pageLocation.href);
      if (!page || typeof expectedPageUid !== "string" || !expectedPageUid || page.uid !== expectedPageUid) {
        throw Object.assign(new Error("最终达人主页与定位结果不一致"), { code: "PROFILE_CONFIRMATION_PAGE_MISMATCH" });
      }
      const cards = Array.from(pageDocument.querySelectorAll('.auxo-dorami-info-card-wrapper'))
        .filter(card => typeof isVisible !== 'function' || isVisible(card));
      if (cards.length !== 1) throw Object.assign(new Error("账号资料卡尚未就绪或存在多个候选"), { code: "PROFILE_METADATA_NOT_READY" });
      const card = cards[0];
      const name = normalizeInlineText(card.querySelector('.auxo-dorami-info-card-title-content .auxo-dorami-atom-text')?.textContent);
      if (isInvalidBuyinProfileName(name)) throw Object.assign(new Error("达人主页资料尚未加载"), { code: "PROFILE_METADATA_NOT_READY" });
      // Do not pass a search result as fallback: these values must come from the open page.
      const image = card.querySelector('.auxo-dorami-info-card-avatar img:not([data-author-level])');
      let avatar = '';
      // Only the avatar slot in this same card is authoritative; never use title suffix badges or page-wide images.
      for (const value of [image?.currentSrc, image?.getAttribute('src'), image?.getAttribute('data-src')]) {
        if (!value) continue;
        try {
          const candidate = new UrlImplementation(value, pageLocation.href);
          if (['https:', 'http:'].includes(candidate.protocol) && !candidate.username && !candidate.password
            && !/empty|placeholder/i.test(candidate.pathname)) { avatar = candidate.href; break; }
        } catch (_) {}
      }
      if (requireAvatar && !avatar) throw Object.assign(new Error("达人主页头像尚未加载"), { code: "PROFILE_METADATA_NOT_READY" });
      return { pageUid: page.uid, profileUrl: page.profileUrl, name, avatar };
    }

    return { collectBuyinProfileDetail, readProfileMetadata };
  }

  return { create };
});
