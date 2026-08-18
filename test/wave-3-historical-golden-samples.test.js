const assert = require("node:assert/strict");
const test = require("node:test");

const goldenSamples = require("./fixtures/wave-3-historical-golden-samples.json");
const {
  createLiveComparisonChainsService,
} = require("../src/services/live-comparison-chains-service");

function createService(sample) {
  const sourceRepository = {
    async listComparisonRange() {
      return sample.sourceSheets;
    },
  };
  const liveRepository = {
    async listComparisonRange() {
      return sample.topologyLiveSheets || sample.sourceSheets;
    },
  };
  const scheduleRepository = {
    async listEntriesRange() {
      return sample.scheduleEntries;
    },
  };
  return createLiveComparisonChainsService({
    liveRepository,
    qianchuanRepository: sourceRepository,
    scheduleRepository,
  });
}

async function querySample(sampleId) {
  const sample = goldenSamples.samples.find((item) => item.sampleId === sampleId);
  assert.ok(sample, `缺少历史黄金样本 ${sampleId}`);
  const result = await createService(sample).getChains({
    source: sample.source,
    startDate: sample.historicalDate,
    endDate: sample.historicalDate,
    roomId: 1,
  });
  return { sample, result };
}

test("W3-HIST-01：脱敏真实连续接播样本合并为一条直播链，并聚合 finalMetrics", async () => {
  const { sample, result } = await querySample("W3-HIST-01");
  const chains = result.accounts[0].dates[0].chains;

  assert.deepEqual(result.coverage, sample.expectedCoverage);
  assert.equal(chains.length, 1);
  assert.equal(chains[0].startMinute, 480);
  assert.equal(chains[0].endMinute, 960);
  assert.equal(chains[0].hostSessions.length, 4);
  assert.equal(chains[0].metrics.liveRevenue.value, 15075);
  assert.equal(chains[0].metrics.netRevenue.value, 14481);
  assert.equal(chains[0].metrics.qianchuanSpend, undefined);
  assert.deepEqual(
    chains[0].hostSessions.flatMap((session) => session.sheets.map((sheet) => sheet.sourceSheetId)),
    [10001, 10002, 10003, 10004]
  );
});

test("W3-HIST-02：脱敏真实同日停播后重开样本必须拆成两条可比较直播链", async () => {
  const { sample, result } = await querySample("W3-HIST-02");
  const chains = result.accounts[0].dates[0].chains;

  assert.deepEqual(result.coverage, sample.expectedCoverage);
  assert.equal(chains.length, 2);
  assert.deepEqual(
    chains.map((chain) => [chain.startMinute, chain.endMinute, chain.metrics.liveRevenue.value]),
    [
      [960, 1067, 4287],
      [1200, 1440, 12136],
    ]
  );
});

test("W3-HIST-03：脱敏真实千川缺失来源保留为 missing_source，不能回退读取已完成直播数据", async () => {
  const { sample, result } = await querySample("W3-HIST-03");
  const chains = result.accounts[0].dates[0].chains;

  assert.deepEqual(sample.pairedLiveStatuses, ["completed", "completed"]);
  assert.deepEqual(result.coverage, sample.expectedCoverage);
  assert.equal(chains.length, 2);
  assert.ok(chains.every((chain) => chain.topologyStatus === "confirmed"));
  assert.ok(chains.every((chain) => chain.metrics.qianchuanSpend === undefined));
  assert.ok(chains.every((chain) => chain.metrics.liveRevenue === undefined));
  assert.deepEqual(
    chains.flatMap((chain) =>
      chain.hostSessions.flatMap((session) => session.sheets.map((sheet) => sheet.coverageStatus))
    ),
    ["missing_source", "missing_source"]
  );
});
