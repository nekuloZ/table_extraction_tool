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
