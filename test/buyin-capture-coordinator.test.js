const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const BuyinCaptureCoordinator = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "buyin-capture-coordinator.js"
));

test("Buyin 采集协调器拒绝非 Buyin 页面，不创建猜测性结果", async () => {
  const coordinator = BuyinCaptureCoordinator.create({
    isBuyinPage: () => false,
  });

  await assert.rejects(coordinator.captureBuyinCompetitor({ keyword: "61488535860" }), /不是 buyin 页面/);
});
