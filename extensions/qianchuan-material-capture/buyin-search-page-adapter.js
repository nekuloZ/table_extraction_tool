// Buyin 达人广场搜索适配器：只等待页面、触发搜索并确认结果列表已稳定。
(function initBuyinSearchPageAdapter(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BuyinSearchPageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createBuyinSearchPageAdapterApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      wait,
      normalizeInlineText,
      isVisible,
      findTextAction,
      setNativeInputValue,
      waitForInputValueSettled,
      dispatchKeyboardEnter,
      clickElement,
      collectBuyinDarenList,
      now = () => Date.now(),
    } = dependencies;

    function buyinSearchCandidateText(element) {
      const wrapper = element.closest?.(
        ".auxo-input-affix-wrapper, .auxo-select, .auxo-form-item, .auxo-space, td, div"
      );
      return normalizeInlineText(
        [
          element.placeholder,
          element.getAttribute("aria-label"),
          element.getAttribute("title"),
          element.getAttribute("data-placeholder"),
          wrapper?.textContent,
        ].join(" ")
      );
    }

    function findBuyinSearchInput() {
      const selectors = [
        'input[placeholder*="搜索"]',
        'input[placeholder*="达人"]',
        'input[placeholder*="昵称"]',
        'input[placeholder*="关键词"]',
        'input[aria-label*="搜索"]',
        'input[role="combobox"]',
        "textarea",
        '[contenteditable="true"]',
        ".auxo-select-selection-search-input",
        ".auxo-input",
        "input",
      ];
      const elements = selectors.flatMap((selector) => Array.from(pageDocument.querySelectorAll(selector)));
      const visibleCandidates = Array.from(new Set(elements)).filter((element) => {
        const tagName = element.tagName?.toLowerCase();
        if (tagName === "input" && element.type === "hidden") return false;
        return isVisible(element) || element.id === "rc_select_0";
      });
      const idInput = pageDocument.querySelector("#rc_select_0, [id^='rc_select_']");
      const candidates =
        idInput && !visibleCandidates.includes(idInput)
          ? [idInput, ...visibleCandidates.filter((input) => input !== idInput)]
          : visibleCandidates;
      return candidates.find((element) => /搜索|达人|请输入|昵称|关键词|厂商/.test(buyinSearchCandidateText(element))) || candidates[0] || null;
    }

    function buyinSearchDebugText() {
      return normalizeInlineText(
        [
          `url=${pageLocation.href}`,
          `title=${pageDocument.title}`,
          `ready=${pageDocument.readyState}`,
          `inputs=${pageDocument.querySelectorAll("input").length}`,
          `rows=${pageDocument.querySelectorAll("tr[data-row-key]").length}`,
          normalizeInlineText(pageDocument.body?.innerText || "").slice(0, 160),
        ].join(" | ")
      );
    }

    function findBuyinSearchButton() {
      return ["搜索", "查询"].map(findTextAction).find(Boolean) || null;
    }

    // 页面 `complete` 不代表 Buyin 的 React 搜索区已经可用。先等输入框和按钮
    // 同时稳定，避免把关键词写进旧页面实例后立刻触发上一轮搜索。
    async function waitForBuyinSearchPageReady(timeoutMs = 20000) {
      const startedAt = now();
      let stableSince = 0;
      while (now() - startedAt < timeoutMs) {
        const input = findBuyinSearchInput();
        const button = findBuyinSearchButton();
        const ready =
          pageDocument.readyState !== "loading" &&
          Boolean(input?.isConnected) &&
          Boolean(button?.isConnected) &&
          !button.disabled &&
          button.getAttribute("aria-disabled") !== "true";
        if (ready) {
          if (!stableSince) stableSince = now();
          if (now() - stableSince >= 800) return input;
        } else {
          stableSince = 0;
        }
        await wait(120);
      }
      return null;
    }

    async function waitForBuyinSearchButton(timeoutMs = 8000) {
      const startedAt = now();
      while (now() - startedAt < timeoutMs) {
        const button = findBuyinSearchButton();
        if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") return button;
        await wait(120);
      }
      return null;
    }

    function findBuyinSearchDropdownItem(keyword) {
      const keywordLower = normalizeInlineText(keyword).toLowerCase();
      const selectors = [
        ".auxo-select-item",
        ".ant-select-item",
        ".auxo-select-dropdown-menu-item",
        ".ant-select-dropdown-menu-item",
        "[class*='select-item-option']",
      ];
      const items = selectors.flatMap((selector) => Array.from(pageDocument.querySelectorAll(selector)));
      return Array.from(new Set(items)).find((item) => {
        if (!isVisible(item)) return false;
        const text = normalizeInlineText(item.textContent).toLowerCase();
        return text && text.includes(keywordLower);
      }) || null;
    }

    function buyinListSignature() {
      return collectBuyinDarenList(20).map((item) => `${item.uid}:${item.name}`).join("|");
    }

    function buyinSearchIsEmpty() {
      const candidates = Array.from(
        pageDocument.querySelectorAll(".auxo-empty, .ant-empty, [class*='empty'], [class*='Empty']")
      );
      return candidates.some((element) => {
        if (!isVisible(element)) return false;
        return /暂无数据|未找到.*达人|没有相关达人/.test(normalizeInlineText(element.textContent));
      });
    }

    async function waitForBuyinSearchResult(previousSignature, timeoutMs = 12000) {
      const startedAt = now();
      let currentSignature = previousSignature;
      let changedAt = 0;
      let emptySince = 0;
      while (now() - startedAt < timeoutMs) {
        await wait(250);
        if (buyinSearchIsEmpty()) {
          // Buyin 搜索会先清空旧列表并短暂渲染“暂无数据”，随后才填入异步结果。
          // 因此空态不能作为早退条件；只有整个等待窗口仍持续为空，才认定无结果。
          if (!emptySince) emptySince = now();
          continue;
        }
        emptySince = 0;
        const nextSignature = buyinListSignature();
        if (nextSignature && nextSignature !== previousSignature) {
          if (nextSignature !== currentSignature) {
            currentSignature = nextSignature;
            changedAt = now();
          }
          // 列表会经历清空、骨架、首行和完整行的多次渲染；最后一次变化后
          // 再静默 1 秒，才允许读取候选与点击详情。
          if (changedAt && now() - changedAt >= 1000) {
            return { changed: true, empty: false, settled: true, timedOut: false, waitedMs: now() - startedAt };
          }
        }
      }
      const emptyStable = emptySince && now() - emptySince >= 900;
      return {
        changed: Boolean(emptyStable),
        empty: Boolean(emptyStable),
        settled: Boolean(emptyStable),
        timedOut: true,
        waitedMs: now() - startedAt,
      };
    }

    async function runBuyinSearch(keyword) {
      const safeKeyword = normalizeInlineText(keyword);
      if (!safeKeyword) return { searched: false, keyword: "" };
      const input = await waitForBuyinSearchPageReady();
      if (!input) throw new Error(`达人广场搜索区尚未准备完成：${buyinSearchDebugText()}`);

      async function attemptSearch() {
        const previousSignature = buyinListSignature();
        input.scrollIntoView({ block: "center", inline: "center" });
        input.focus();
        setNativeInputValue(input, "");
        if (!await waitForInputValueSettled(input, "")) {
          return { searched: true, keyword: safeKeyword, clicked: false, changed: false, settled: false, empty: false, inputReady: false, itemCount: 0 };
        }
        setNativeInputValue(input, safeKeyword);
        const inputReady = await waitForInputValueSettled(input, safeKeyword);
        if (!inputReady) {
          return {
            searched: true,
            keyword: safeKeyword,
            clicked: false,
            changed: false,
            settled: false,
            empty: false,
            matched: false,
            inputReady: false,
            firstItemName: "",
            firstItemUid: "",
            firstItemAwemeId: "",
            firstItemDouyinAccountId: "",
            itemCount: 0,
          };
        }

        // Buyin 会对输入做异步防抖；输入稳定后再留出一小段时间，让查询状态进入页面模型。
        await wait(650);
        dispatchKeyboardEnter(input);
        await wait(450);
        const dropdownItem = findBuyinSearchDropdownItem(safeKeyword);
        const dropdownClicked = dropdownItem ? clickElement(dropdownItem) : false;
        const searchButton = await waitForBuyinSearchButton();
        const clicked = dropdownClicked || clickElement(searchButton);
        const result = await waitForBuyinSearchResult(previousSignature);
        const items = collectBuyinDarenList(5, safeKeyword);
        const matched = items.some((item) => item.matched);
        return {
          searched: true,
          keyword: safeKeyword,
          clicked,
          changed: result.changed,
          settled: result.settled,
          empty: result.empty,
          timedOut: result.timedOut,
          waitedMs: result.waitedMs,
          matched,
          firstItemName: items[0]?.name || "",
          firstItemUid: items[0]?.uid || "",
          firstItemAwemeId: items[0]?.awemeId || "",
          firstItemDouyinAccountId: items[0]?.douyinAccountId || "",
          itemCount: items.length,
        };
      }

      const firstAttempt = await attemptSearch();
      // 搜索触发后，以结果列表（或空态）稳定为准；抖音号字段名不固定，matched 只作提示。
      if (firstAttempt.changed && firstAttempt.settled) return firstAttempt;

      // 首次列表未更新时重试一次，常用于 Ant Design Select 搜索未真正触发的情况
      await wait(800);
      return attemptSearch();
    }

    return { runBuyinSearch };
  }

  return { create };
});
