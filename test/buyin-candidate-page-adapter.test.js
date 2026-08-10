const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const BuyinCandidatePageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "buyin-candidate-page-adapter.js"
));

test("Buyin 候选适配器在空列表时返回空候选，不猜测达人身份", () => {
  const adapter = BuyinCandidatePageAdapter.create({
    document: { querySelectorAll: () => [] },
    normalizeInlineText: (value) => String(value || "").trim(),
  });

  assert.deepEqual(adapter.collectBuyinDarenList(20, "61488535860"), []);
});
