const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const LiveDashboardPageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "live-dashboard-page-adapter.js"
));

test("直播大屏页面适配器仅为当前页面选择对应 bridge", () => {
  const adapter = LiveDashboardPageAdapter.create({
    globalObject: { QianchuanDashboardBridge: { id: "qianchuan" } },
    isQianchuanDashboardPage: () => true,
    isCompassLiveDashboardPage: () => false,
  });

  assert.deepEqual(adapter.currentLiveDashboardBridge(), {
    bridge: { id: "qianchuan" },
    read: "readQianchuanDashboardSnapshot",
    shouldPublish: "shouldPublishQianchuanDashboardSnapshot",
  });
});
