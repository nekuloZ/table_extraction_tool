const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const BuyinProfilePageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "buyin-profile-page-adapter.js"
));

test("Buyin 详情适配器缺少 uid 时不读取或切换页面数据", async () => {
  const adapter = BuyinProfilePageAdapter.create({
    location: { href: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile" },
    URL,
  });

  await assert.rejects(adapter.collectBuyinProfileDetail(), /缺少 uid/);
});
