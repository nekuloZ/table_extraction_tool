const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const BuyinSearchPageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "buyin-search-page-adapter.js"
));

test("Buyin 搜索适配器空关键词不读取页面或触发搜索", async () => {
  const adapter = BuyinSearchPageAdapter.create({
    normalizeInlineText: (value) => String(value || "").trim(),
  });

  assert.deepEqual(await adapter.runBuyinSearch("  "), {
    searched: false,
    keyword: "",
  });
});

test("Buyin 搜索短暂空态后出现结果时，等待稳定列表而不误判无结果", async () => {
  let clock = 0;
  let searchStartedAt = null;
  const input = {
    tagName: "INPUT",
    type: "text",
    isConnected: true,
    placeholder: "搜索达人",
    getAttribute() { return ""; },
    closest() { return { textContent: "搜索达人" }; },
    scrollIntoView() {},
    focus() {},
  };
  const searchButton = {
    isConnected: true,
    disabled: false,
    getAttribute() { return ""; },
  };
  const pageDocument = {
    readyState: "complete",
    title: "达人广场",
    body: { innerText: "达人广场" },
    querySelector() { return null; },
    querySelectorAll(selector) {
      if (selector === "input") return [input];
      if (selector.includes("empty") || selector.includes("Empty")) {
        const elapsed = searchStartedAt === null ? 0 : clock - searchStartedAt;
        return elapsed < 1250 ? [{ textContent: "暂无数据" }] : [];
      }
      return [];
    },
  };
  const adapter = BuyinSearchPageAdapter.create({
    document: pageDocument,
    location: { href: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square" },
    now: () => clock,
    wait: async (milliseconds) => { clock += milliseconds; },
    normalizeInlineText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    isVisible: () => true,
    findTextAction: (label) => label === "搜索" ? searchButton : null,
    setNativeInputValue() {},
    waitForInputValueSettled: async () => true,
    dispatchKeyboardEnter() {},
    clickElement(element) {
      if (element === searchButton) searchStartedAt = clock;
      return true;
    },
    collectBuyinDarenList() {
      const elapsed = searchStartedAt === null ? 0 : clock - searchStartedAt;
      return elapsed >= 1250
        ? [{ uid: "u-1", name: "水泵店", awemeId: "61488535860", douyinAccountId: "61488535860", matched: true }]
        : [];
    },
  });

  const result = await adapter.runBuyinSearch("61488535860");

  assert.equal(result.changed, true);
  assert.equal(result.settled, true);
  assert.equal(result.empty, false);
  assert.equal(result.timedOut, false);
  assert.equal(result.itemCount, 1);
  assert.equal(result.firstItemDouyinAccountId, "61488535860");
});
