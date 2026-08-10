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
