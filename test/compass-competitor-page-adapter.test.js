const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const CompassCompetitorPageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "compass-competitor-page-adapter.js"
));

function createAdapter({ isRankPage }) {
  return CompassCompetitorPageAdapter.create({
    document: { querySelectorAll: () => [] },
    location: { href: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    normalizeInlineText: (value) => String(value || "").trim(),
    isCompassCompetitorRankPage: () => isRankPage,
  });
}

test("罗盘同行适配器在错误页面或缺少企业号时不触发 DOM 搜索", async () => {
  assert.deepEqual(
    await createAdapter({ isRankPage: false }).captureCompassCompetitor({ name: "店铺 A" }),
    {
      errorCode: "page_context_lost",
      errorMessage: "同行任务未打开商家视角罗盘的市场-达人榜单页面",
    }
  );

  assert.deepEqual(
    await createAdapter({ isRankPage: true }).captureCompassCompetitor({ douyinAccountId: "61488535860" }),
    {
      errorCode: "target_name_required",
      errorMessage: "企业号需要填写与罗盘榜单完全一致的账号名；罗盘不支持按纯数字抖音号搜索",
    }
  );
});

test("企业号执行只匹配人工确认的罗盘 Author ID，不按同名回退", async () => {
  const cell = (textContent) => ({ textContent });
  const row = {
    querySelectorAll(selector) {
      if (selector === "td") return [cell("1"), cell("同名店 粉丝数：12万"), cell("品牌"), cell("机构")];
      return [];
    },
    querySelector() { return null; },
    __reactFiber$test: { memoizedProps: { record: { author: {
      author_id: "author-right", nick_name: "同名店", fans_cnt: "12万",
    } } } },
  };
  const adapter = CompassCompetitorPageAdapter.create({
    document: { querySelectorAll: () => [] },
    normalizeInlineText: (value) => String(value || "").trim(),
    cellText: (element) => String(element?.textContent || "").trim(),
    imageUrlFromElement: () => "",
  });

  assert.equal(
    adapter.compassTargetMatchesRow({ douyinAccountId: "author-other", name: "同名店" }, row, ["排名", "账号", "品牌", "机构"]).matched,
    false
  );
  assert.equal(
    adapter.compassTargetMatchesRow({ douyinAccountId: "author-right", name: "另一名称" }, row, ["排名", "账号", "品牌", "机构"]).matched,
    true
  );
});
