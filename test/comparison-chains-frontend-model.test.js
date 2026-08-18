const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const modelUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison", "chainsModel.js")
).href;

test("chains 前端模型只保留服务端返回的来源指标，不在浏览器派生或跨源兜底", async () => {
  const { normalizeComparisonChains } = await import(modelUrl);
  const result = normalizeComparisonChains({
    source: "live",
    roomId: 2,
    accounts: [
      {
        accountName: "小号",
        dates: [
          {
            businessDate: "2026-08-17",
            chains: [
              {
                chainId: "live:2:小号:1",
                topologyStatus: "confirmed",
                metrics: { liveRevenue: { label: "GMV", kind: "currency", value: 100 } },
                segments: [{ sourceSheetId: 100, topologyLiveSheetId: 80, predecessorLiveSheetId: 79 }],
                hostSessions: [],
              },
            ],
          },
        ],
      },
    ],
  });

  const metrics = result.accounts[0].dates[0].chains[0].metrics;
  assert.equal(metrics.liveRevenue.value, 100);
  assert.equal(metrics.qianchuanSpend, undefined);
  assert.equal(metrics.paymentRoi, undefined);
  assert.equal(result.accounts[0].dates[0].chains[0].topologyStatus, "confirmed");
  assert.deepEqual(result.accounts[0].dates[0].chains[0].segments[0], {
    source: "",
    sourceSheetId: 100,
    scheduleEntryId: null,
    businessDate: "",
    roomId: null,
    roomName: "",
    accountName: "",
    hostName: "",
    streamerId: null,
    startMinute: null,
    endMinute: null,
    predecessorSheetId: null,
    topologyLiveSheetId: 80,
    predecessorLiveSheetId: 79,
    status: "pending",
    coverageStatus: "pending",
    metrics: {},
  });
});
