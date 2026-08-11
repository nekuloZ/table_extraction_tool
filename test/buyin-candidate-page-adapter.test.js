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

test("达人数字抖音号仅匹配 React 公开稳定身份字段，不匹配 uid、昵称或单元格片段", () => {
  function row({ uid, awemeId, cells }) {
    return {
      getAttribute: (name) => name === "data-row-key" ? uid : "",
      querySelector: () => null,
      querySelectorAll: (selector) => selector === "td" ? cells.map((textContent) => ({ textContent })) : [],
      __reactFiber$test: { memoizedProps: { record: { author_base: { uid, aweme_id: awemeId, nickname: "同名达人" } } } },
    };
  }
  const rows = [
    row({ uid: "uid-contains-61488535860", awemeId: "61488535860", cells: ["同名达人", "10万"] }),
    row({ uid: "61488535860", awemeId: "", cells: ["同名达人 61488535860", "20万"] }),
  ];
  const adapter = BuyinCandidatePageAdapter.create({
    document: { querySelectorAll: (selector) => selector.includes("tr") ? rows : [] },
    normalizeInlineText: (value) => String(value || "").trim(),
    imageUrlFromElement: () => "",
    isUsableImageUrl: () => false,
    normalizeImageUrl: (value) => value || "",
    buyinProfileUrl: (uid) => `https://buyin.example.test/${uid}`,
  });

  const candidates = adapter.collectBuyinDarenList(20, "61488535860");
  assert.deepEqual(candidates.map((candidate) => candidate.matched), [true, false]);
});
