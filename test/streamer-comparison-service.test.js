const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveComparisonChainsService,
} = require("../src/services/live-comparison-chains-service");
const {
  createStreamerComparisonService,
} = require("../src/services/streamer-comparison-service");
const goldenSamples = require("./fixtures/wave-3-historical-golden-samples.json");

function liveSheet({ id, streamerId, hostName, start, end, predecessorSheetId = null, metrics = {} }) {
  return {
    id,
    schedule_entry_id: id + 1000,
    predecessor_sheet_id: predecessorSheetId,
    business_date: "2026-08-17",
    room_id: 2,
    room_name_snapshot: "水泵直播间",
    account_name: "小号",
    host_name: hostName,
    streamer_id: streamerId,
    start_minute: start,
    end_minute: end,
    status: "completed",
    final_metrics: metrics,
  };
}

function createService({ liveSheets, qianchuanSheets = [], entries = [] }) {
  const calls = [];
  const liveRepository = {
    async listComparisonRange(params) {
      calls.push({ type: "live", params });
      return liveSheets;
    },
  };
  const qianchuanRepository = {
    async listComparisonRange(params) {
      calls.push({ type: "qianchuan", params });
      return qianchuanSheets;
    },
  };
  const scheduleRepository = {
    async listEntriesRange(...args) {
      calls.push({ type: "schedule", args });
      return entries;
    },
  };
  const chainsService = createLiveComparisonChainsService({
    liveRepository,
    qianchuanRepository,
    scheduleRepository,
  });
  return {
    calls,
    service: createStreamerComparisonService({ chainsService }),
  };
}

function historicalSample(sampleId) {
  const sample = goldenSamples.samples.find((item) => item.sampleId === sampleId);
  assert.ok(sample, `缺少历史黄金样本 ${sampleId}`);
  return sample;
}

function createHistoricalService(sample) {
  return createService({
    liveSheets: sample.topologyLiveSheets || sample.sourceSheets,
    qianchuanSheets: sample.source === "qianchuan" ? sample.sourceSheets : [],
    entries: sample.scheduleEntries,
  }).service;
}

test("主播对比先构建完整接播链，再按 stable streamerId 聚合", async () => {
  const first = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    metrics: { liveRevenue: { value: 100 }, dealPeople: { value: 2 }, dealItems: { value: 2 }, cumulativeViewers: { value: 100 }, exposureCount: { value: 1000 } },
  });
  const second = liveSheet({
    id: 102, streamerId: 9, hostName: "陈诺", start: 720, end: 840, predecessorSheetId: 101,
    metrics: { liveRevenue: { value: 200 }, dealPeople: { value: 4 }, dealItems: { value: 5 }, cumulativeViewers: { value: 200 }, exposureCount: { value: 2000 } },
  });
  const { service, calls } = createService({ liveSheets: [first, second] });

  const result = await service.getOverview({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    focusStreamerId: 9, streamerIds: [9],
  });

  assert.deepEqual(calls[0], {
    type: "live",
    params: { startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, accountName: null },
  });
  assert.deepEqual(calls[1], {
    type: "schedule",
    args: ["2026-08-17", "2026-08-18", 2, null],
  });
  assert.deepEqual(result.roster.map((item) => item.streamerId).sort((a, b) => a - b), [8, 9]);
  assert.equal(result.focusedProfile.metrics.liveRevenue.value, 200);
  assert.equal(result.history.length, 1);
  assert.deepEqual(
    result.history[0].chain.hostSessions.map((session) => session.streamerId),
    [8, 9]
  );
  assert.equal(result.history[0].sourceSheetIds[0], 102);
});

test("千川来源不回退直播字段，身份未确认不进入主播名册", async () => {
  const first = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    metrics: { liveRevenue: { value: 9999 } },
  });
  const unresolved = liveSheet({
    id: 102, streamerId: null, hostName: "同名待确认", start: 720, end: 840,
    metrics: { liveRevenue: { value: 8888 } },
  });
  const qian = {
    ...first,
    id: 501,
    live_data_sheet_id: 101,
    final_metrics: { qianchuanSpend: { value: 100 }, qianchuanGmv: { value: 500 }, qianchuanExposureCount: { value: 1000 } },
  };
  const { service } = createService({ liveSheets: [first, unresolved], qianchuanSheets: [qian] });

  const result = await service.getOverview({
    source: "qianchuan", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    focusStreamerId: 8,
  });

  assert.deepEqual(result.roster.map((item) => item.streamerId), [8]);
  assert.equal(result.identityUnresolvedCount, 1);
  assert.equal(result.focusedProfile.metrics.qianchuanGmv.value, 500);
  assert.equal(result.focusedProfile.metrics.liveRevenue, undefined);
  assert.equal(result.focusedProfile.metrics.qianchuanCostPerThousandExposure.value, 100);
});

test("账号范围被完整传给拓扑、来源与排班查询", async () => {
  const { service, calls } = createService({ liveSheets: [] });
  await service.getOverview({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    accountName: "大号",
  });

  assert.deepEqual(calls[0].params, {
    startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, accountName: "大号",
  });
  assert.deepEqual(calls[1].args, ["2026-08-17", "2026-08-18", 2, "大号"]);
});

test("缺少或未知来源按可行动的 400 返回，不泄露为内部错误", async () => {
  const { service } = createService({ liveSheets: [] });

  await assert.rejects(
    service.getOverview({
      startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    }),
    (error) => error?.status === 400 && /未知对比数据来源/.test(error.message)
  );
});

test("W3-HIST-01：脱敏历史接播链先完整保留，再归集为主播档案与接班场次", async () => {
  const sample = historicalSample("W3-HIST-01");
  const service = createHistoricalService(sample);

  const result = await service.getOverview({
    source: sample.source,
    startDate: sample.historicalDate,
    endDate: sample.historicalDate,
    roomId: 1,
    focusStreamerId: 30001,
    streamerIds: [30001, 30002],
  });

  assert.deepEqual(result.selectedProfiles.map((profile) => profile.streamerId), [30001, 30002]);
  assert.equal(result.focusedProfile.sessionCount, 2);
  assert.equal(result.focusedProfile.metrics.liveRevenue.value, 6122);
  assert.equal(result.history.length, 2);
  assert.ok(result.history.every((item) => item.chain.hostSessions.length === 4));
  assert.deepEqual(
    result.history[0].chain.hostSessions.map((session) => session.streamerId),
    [30001, 30002, 30001, 30002]
  );
});

test("W3-HIST-02：脱敏历史同日下播后重开样本保留为两个可比较主播档案", async () => {
  const sample = historicalSample("W3-HIST-02");
  const service = createHistoricalService(sample);

  const result = await service.getOverview({
    source: sample.source,
    startDate: sample.historicalDate,
    endDate: sample.historicalDate,
    roomId: 1,
    focusStreamerId: 30001,
    streamerIds: [30001, 30002],
  });

  assert.deepEqual(result.selectedProfiles.map((profile) => profile.streamerId), [30001, 30002]);
  assert.equal(result.focusedProfile.sessionCount, 1);
  assert.equal(result.history[0].chain.hostSessions.length, 1);
  assert.equal(result.history[0].chain.startMinute, 960);
  assert.equal(result.history[0].chain.endMinute, 1067);
});

test("W3-HIST-03：脱敏历史千川缺失样本保留主播链证据，但不回退直播指标", async () => {
  const sample = historicalSample("W3-HIST-03");
  const service = createHistoricalService(sample);

  const result = await service.getOverview({
    source: sample.source,
    startDate: sample.historicalDate,
    endDate: sample.historicalDate,
    roomId: 1,
    focusStreamerId: 30001,
  });

  assert.equal(result.focusedProfile.coverage.missing_source, 1);
  assert.equal(result.focusedProfile.metrics.qianchuanGmv, undefined);
  assert.equal(result.focusedProfile.metrics.liveRevenue, undefined);
  assert.equal(result.history[0].coverage.missing_source, 1);
  assert.equal(result.history[0].chain.topologyStatus, "confirmed");
});

test("W3-STREAMER-SELECT-01：查看主播与对比名单彼此独立", async () => {
  const sample = historicalSample("W3-HIST-01");
  const service = createHistoricalService(sample);

  const result = await service.getOverview({
    source: sample.source,
    startDate: sample.historicalDate,
    endDate: sample.historicalDate,
    roomId: 1,
    focusStreamerId: 30001,
    streamerIds: [30002],
  });

  assert.equal(result.focusedProfile.streamerId, 30001);
  assert.deepEqual(result.selectedProfiles.map((profile) => profile.streamerId), [30002]);
});
