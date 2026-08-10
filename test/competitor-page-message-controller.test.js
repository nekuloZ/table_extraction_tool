const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const CompetitorPageMessageController = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "competitor-page-message-controller.js"
));

test("同行页面消息分派器忽略非同行消息", () => {
  const controller = CompetitorPageMessageController.create();

  assert.equal(controller.handle({ type: "QIANCHUAN_CAPTURE_CONTEXT_PING" }, () => {}), false);
});

test("同行页面消息分派器保持 Buyin ping 响应合同", () => {
  const controller = CompetitorPageMessageController.create({
    document: { title: "达人广场" },
    location: { href: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square" },
    isBuyinPage: () => true,
    isBuyinDarenSquarePage: () => true,
    isBuyinDarenProfilePage: () => false,
    isBuyinLoginPage: () => false,
  });
  let response;

  assert.equal(controller.handle({ type: "BUYIN_COMPETITOR_PING" }, (data) => { response = data; }), true);
  assert.deepEqual(response, {
    ok: true,
    pageUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
    pageTitle: "达人广场",
    isBuyinPage: true,
    isBuyinDarenSquarePage: true,
    isBuyinDarenProfilePage: false,
    isLoginPage: false,
  });
});
