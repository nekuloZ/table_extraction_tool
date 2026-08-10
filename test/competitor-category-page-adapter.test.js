const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const CompetitorCategoryPageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "competitor-category-page-adapter.js"
));

test("同行类目适配器在 Buyin 未登录时不读取目录接口", async () => {
  const adapter = CompetitorCategoryPageAdapter.create({
    isBuyinPage: () => false,
    isBuyinLoginPage: () => false,
  });

  await assert.rejects(adapter.collectBuyinCategoryCatalog(), /未处于已登录页面/);
});
