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
    summary: {
      roomTotal: {
        chainCount: 2,
        durationMinutes: 240,
        coverage: { included: 2 },
        metrics: {
          liveRevenue: { label: "GMV", kind: "currency", value: 300 },
          qianchuanSpend: { label: "投放消耗", kind: "currency", value: 30 },
          paymentRoi: { label: "整体 ROI", kind: "multiple", value: 10 },
        },
      },
      accountTotals: [{
        accountId: 41,
        accountName: "小号",
        chainCount: 2,
        durationMinutes: 240,
        coverage: { included: 2 },
        metrics: {
          liveRevenue: { label: "GMV", kind: "currency", value: 300 },
          qianchuanSpend: { label: "投放消耗", kind: "currency", value: 30 },
          paymentRoi: { label: "整体 ROI", kind: "multiple", value: 10 },
        },
      }],
    },
    accounts: [
      {
        accountId: 41,
        accountName: "小号",
        dates: [
          {
            businessDate: "2026-08-17",
            chains: [
              {
                chainId: "live:2:小号:1",
                accountId: 41,
                topologyStatus: "confirmed",
                timeEvidenceStatus: "verified",
                metrics: {
                  liveRevenue: { label: "GMV", kind: "currency", value: 100 },
                  qianchuanSpend: { label: "投放消耗", kind: "currency", value: 10 },
                  paymentRoi: { label: "整体 ROI", kind: "multiple", value: 10 },
                },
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
  assert.equal(metrics.qianchuanSpend.value, 10);
  assert.equal(metrics.paymentRoi.value, 10);
  assert.equal(result.summary.roomTotal.metrics.liveRevenue.value, 300);
  assert.equal(result.summary.roomTotal.metrics.qianchuanSpend.value, 30);
  assert.equal(result.summary.accountTotals[0].accountName, "小号");
  assert.equal(result.summary.accountTotals[0].accountId, 41);
  assert.equal(result.summary.accountTotals[0].metrics.liveRevenue.value, 300);
  assert.equal(result.accounts[0].dates[0].chains[0].topologyStatus, "confirmed");
  assert.equal(result.accounts[0].dates[0].chains[0].timeEvidenceStatus, "verified");
  assert.deepEqual(result.accounts[0].dates[0].chains[0].segments[0], {
    groupKey: "",
    productId: null,
    inScope: true,
    source: "",
    sourceSheetId: 100,
    scheduleEntryId: null,
    businessDate: "",
    roomId: null,
    roomName: "",
    accountId: null,
    accountName: "",
    hostName: "",
    streamerId: null,
    startMinute: null,
    endMinute: null,
    timeEvidenceStatus: "unavailable",
    timeEvidenceSource: "",
    topologyLiveSheetId: 80,
    predecessorLiveSheetId: 79,
    status: "pending",
    coverageStatus: "pending",
    metrics: {},
  });
});

test("chains 前端模型保留服务端的基准和差异，不在浏览器补零", async () => {
  const { normalizeComparisonChains } = await import(modelUrl);
  const result = normalizeComparisonChains({
    source: "qianchuan",
    comparisonAvailability: { status: "missing_baseline", reason: "baseline_empty" },
    summary: { roomTotal: {}, accountTotals: [] },
    accounts: [],
    baseline: { startDate: "2026-08-09", endDate: "2026-08-15", summary: { roomTotal: {}, accountTotals: [] }, accounts: [] },
    comparison: {
      roomTotal: { metrics: { qianchuanSpend: { currentValue: 20, baselineValue: null, delta: null, changeRate: null } } },
      accountTotals: [],
    },
  });

  assert.equal(result.comparisonAvailability.status, "missing_baseline");
  assert.equal(result.baseline.startDate, "2026-08-09");
  assert.equal(result.comparison.roomTotal.metrics.qianchuanSpend.delta, null);
});
