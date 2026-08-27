const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveComparisonChainsService,
} = require("../src/services/live-comparison-chains-service");
const {
  createStreamerComparisonService,
} = require("../src/services/streamer-comparison-service");
const goldenSamples = require("./fixtures/wave-3-historical-golden-samples.json");

function liveSheet({
  id,
  streamerId,
  hostName,
  start,
  end,
  predecessorSheetId = null,
  metrics = {},
  businessDate = "2026-08-17",
  roomId = 2,
  accountId = null,
  accountName = "小号",
}) {
  return {
    id,
    schedule_entry_id: id + 1000,
    predecessor_sheet_id: predecessorSheetId,
    business_date: businessDate,
    room_id: roomId,
    room_name_snapshot: "水泵直播间",
    account_id: accountId,
    account_name: accountName,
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
  const filterRange = (sheets, { startDate, endDate, roomId, accountName }) =>
    (sheets || []).filter((sheet) => {
      const date = String(sheet.business_date || sheet.businessDate || "").slice(0, 10);
      const sheetRoomId = Number(sheet.room_id ?? sheet.roomId);
      const sheetAccountName = String(sheet.account_name ?? sheet.accountName ?? "");
      return date >= startDate
        && date <= endDate
        && sheetRoomId === Number(roomId)
        && (!accountName || sheetAccountName === accountName);
    });
  const liveRepository = {
    async listComparisonRange(params) {
      calls.push({ type: "live", params });
      return filterRange(liveSheets, params);
    },
  };
  const qianchuanRepository = {
    async listComparisonRange(params) {
      calls.push({ type: "qianchuan", params });
      return filterRange(qianchuanSheets, params);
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
    focusStreamerId: 9, streamerIds: [8, 9],
  });

  assert.deepEqual(calls[0], {
    type: "live",
    params: { startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, accountName: null },
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(result.roster.map((item) => item.streamerId).sort((a, b) => a - b), [8, 9]);
  assert.equal(result.focusedProfile.metrics.liveRevenue.value, 200);
  assert.equal(result.history.length, 2);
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
    focusStreamerId: 8, streamerIds: [8, 9],
  });

  assert.deepEqual(result.roster.map((item) => item.streamerId), [8]);
  assert.equal(result.identityUnresolvedCount, 1);
  assert.equal(result.focusedProfile.metrics.qianchuanGmv.value, 500);
  assert.equal(result.focusedProfile.metrics.liveRevenue, undefined);
  assert.equal(result.focusedProfile.metrics.qianchuanCostPerThousandExposure.value, 100);
});

test("身份待确认按直播场次分组，并返回可编辑的实际数据单锚点", async () => {
  const first = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    metrics: { liveRevenue: { value: 100 }, dealPeople: { value: 1 }, dealItems: { value: 1 }, cumulativeViewers: { value: 100 }, exposureCount: { value: 1000 } },
  });
  const second = liveSheet({
    id: 102, streamerId: 9, hostName: "陈诺", start: 720, end: 840,
    metrics: { liveRevenue: { value: 120 }, dealPeople: { value: 2 }, dealItems: { value: 2 }, cumulativeViewers: { value: 120 }, exposureCount: { value: 1200 } },
  });
  const unresolved = liveSheet({
    id: 103, streamerId: null, hostName: "待确认", start: 840, end: 960,
    metrics: { liveRevenue: { value: 80 }, dealPeople: { value: 1 }, dealItems: { value: 1 }, cumulativeViewers: { value: 80 }, exposureCount: { value: 800 } },
  });
  const { service } = createService({ liveSheets: [first, second, unresolved] });

  const result = await service.getOverview({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8, 9],
  });

  assert.equal(result.identityUnresolvedCount, 1);
  assert.deepEqual(result.identityUnresolved, {
    sessionCount: 1,
    dataSheetCount: 1,
    items: [{
      key: result.identityUnresolved.items[0].key,
      period: "current",
      hostSessionId: result.identityUnresolved.items[0].hostSessionId,
      businessDate: "2026-08-17",
      roomId: 2,
      roomName: "水泵直播间",
      accountId: null,
      accountName: "小号",
      startMinute: 840,
      endMinute: 960,
      sheets: [{
        sourceSheetId: 103,
        scheduleEntryId: 1103,
        coverageStatus: "included",
        source: "live",
        businessDate: "2026-08-17",
        roomId: 2,
        roomName: "水泵直播间",
        accountId: null,
        accountName: "小号",
        startMinute: 840,
        endMinute: 960,
        liveDataSheetId: null,
        topologyLiveSheetId: 103,
        identityTargetLiveSheetId: 103,
      }],
    }],
  });
});

test("账号范围只传给实际数据单拓扑查询", async () => {
  const { service, calls } = createService({ liveSheets: [] });
  await service.getOverview({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    accountName: "大号", streamerIds: [8, 9],
  });

  assert.deepEqual(calls[0].params, {
    startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, accountName: "大号",
  });
  assert.equal(calls.length, 1);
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
  assert.equal(result.history.length, 4);
  assert.deepEqual(
    [...new Set(result.history.map((item) => item.streamerId))].sort((left, right) => left - right),
    [30001, 30002]
  );
  assert.equal(result.breakdowns.accounts.length, 2);
  assert.ok(result.breakdowns.slots.length >= 2);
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
  const focusedHistory = result.history.find((item) => item.streamerId === 30001);
  assert.ok(focusedHistory);
  assert.equal(focusedHistory.chain.hostSessions.length, 1);
  assert.equal(focusedHistory.chain.startMinute, 960);
  assert.equal(focusedHistory.chain.endMinute, 1067);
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
    streamerIds: [30001, 30002],
  });

  assert.equal(result.focusedProfile.coverage.missing_source, 1);
  assert.equal(result.focusedProfile.metrics.qianchuanGmv, undefined);
  assert.equal(result.focusedProfile.metrics.liveRevenue, undefined);
  assert.equal(result.history[0].coverage.missing_source, 1);
  assert.equal(result.history[0].chain.topologyStatus, "confirmed");
});

test("W3-STREAMER-SELECT-01：查看主播与合法的对比名单可独立定位", async () => {
  const sample = historicalSample("W3-HIST-01");
  const service = createHistoricalService(sample);

  const result = await service.getOverview({
    source: sample.source,
    startDate: sample.historicalDate,
    endDate: sample.historicalDate,
    roomId: 1,
    focusStreamerId: 30002,
    streamerIds: [30001, 30002],
  });

  assert.equal(result.focusedProfile.streamerId, 30002);
  assert.deepEqual(result.selectedProfiles.map((profile) => profile.streamerId), [30001, 30002]);
});

test("主播对比保留当前范围无场次的已选身份，并只返回有证据主播的历史", async () => {
  const first = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    metrics: { liveRevenue: { value: 100 }, dealPeople: { value: 2 }, dealItems: { value: 2 } },
  });
  const { service } = createService({ liveSheets: [first] });

  const result = await service.getOverview({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    focusStreamerId: 9, streamerIds: [8, 9],
  });

  assert.deepEqual(result.selectedProfiles.map((profile) => profile.streamerId), [8]);
  assert.deepEqual(result.missingSelectedStreamerIds, [9]);
  assert.equal(result.focusedProfile, null);
  assert.deepEqual(result.history.map((item) => item.streamerId), [8]);
});

test("主播自比按服务端等长上一周期返回两期指标、账号拆分与历史证据", async () => {
  const baseline = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-16", accountId: 7001,
    metrics: { liveRevenue: { value: 100 }, dealPeople: { value: 2 }, dealItems: { value: 2 } },
  });
  const current = liveSheet({
    id: 102, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-17", accountId: 7001,
    metrics: { liveRevenue: { value: 120 }, dealPeople: { value: 3 }, dealItems: { value: 4 } },
  });
  const { service, calls } = createService({ liveSheets: [baseline, current] });

  const result = await service.getOverview({
    mode: "self", source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    focusStreamerId: 8, streamerIds: [8],
  });

  assert.deepEqual(result.comparison, {
    kind: "previous_period",
    currentRange: { startDate: "2026-08-17", endDate: "2026-08-17", dayCount: 1 },
    baselineRange: { startDate: "2026-08-16", endDate: "2026-08-16", dayCount: 1 },
    availability: { status: "available" },
  });
  assert.equal(result.selectedProfiles[0].metrics.liveRevenue.value, 120);
  assert.equal(result.selectedProfiles[0].baselineMetrics.liveRevenue.value, 100);
  assert.equal(result.selectedProfiles[0].comparisonMetrics.liveRevenue.delta, 20);
  assert.equal(result.selectedProfiles[0].comparisonMetrics.liveRevenue.changeRate, 20);
  assert.equal(result.breakdowns.accounts.length, 1);
  assert.equal(result.breakdowns.accounts[0].accountKey, "room:2:account:7001");
  assert.equal(result.breakdowns.accounts[0].alignmentStatus, "account_id");
  assert.deepEqual(result.history.map((item) => item.period), ["current", "baseline"]);
  assert.equal(new Set(result.history.map((item) => item.historyKey)).size, 2);
  assert.deepEqual(result.breakdowns.slotExcluded, {
    current: { count: 0, reasons: { missing_start_time: 0 } },
    baseline: { count: 0, reasons: { missing_start_time: 0 } },
  });
  assert.deepEqual(calls.map((call) => call.params.startDate), ["2026-08-17", "2026-08-16"]);
});

test("主播自比上一周期为空时保留当前范围数据，不伪造差值", async () => {
  const current = liveSheet({
    id: 102, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-17", accountId: 7001,
    metrics: { liveRevenue: { value: 120 }, dealPeople: { value: 3 }, dealItems: { value: 4 } },
  });
  const { service } = createService({ liveSheets: [current] });

  const result = await service.getOverview({
    mode: "self", source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8],
  });

  assert.deepEqual(result.comparison.availability, { status: "missing_baseline", reason: "baseline_empty" });
  assert.equal(result.selectedProfiles[0].metrics.liveRevenue.value, 120);
  assert.equal(result.selectedProfiles[0].baselineMetrics.liveRevenue, undefined);
  assert.equal(result.selectedProfiles[0].comparisonMetrics.liveRevenue.delta, null);
  assert.deepEqual(result.history.map((item) => item.period), ["current"]);
});

test("主播自比当前期为空时保留上一周期账号与历史证据，不伪造差值", async () => {
  const baseline = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-16", accountId: 7001,
    metrics: { liveRevenue: { value: 100 }, dealPeople: { value: 2 }, dealItems: { value: 2 } },
  });
  const { service } = createService({ liveSheets: [baseline] });

  const result = await service.getOverview({
    mode: "self", source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8],
  });

  assert.deepEqual(result.comparison.availability, { status: "unavailable", reason: "current_empty" });
  assert.deepEqual(result.currentEmptySelectedStreamerIds, [8]);
  assert.equal(result.selectedProfiles[0].metrics.liveRevenue, undefined);
  assert.equal(result.selectedProfiles[0].baselineMetrics.liveRevenue.value, 100);
  assert.equal(result.selectedProfiles[0].comparisonMetrics.liveRevenue.delta, null);
  assert.equal(result.breakdowns.accounts[0].availability.reason, "current_empty");
  assert.deepEqual(result.history.map((item) => item.period), ["baseline"]);
});

test("主播自比仅在双方缺少账号 ID 时回退同直播间同账号名，冲突身份不合并", async () => {
  const current = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-17", accountId: 7001,
    metrics: { liveRevenue: { value: 120 }, dealPeople: { value: 2 }, dealItems: { value: 2 } },
  });
  const baseline = liveSheet({
    id: 102, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-16", accountId: 7002,
    metrics: { liveRevenue: { value: 100 }, dealPeople: { value: 2 }, dealItems: { value: 2 } },
  });
  const { service } = createService({ liveSheets: [current, baseline] });

  const conflicted = await service.getOverview({
    mode: "self", source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8],
  });
  assert.equal(conflicted.breakdowns.accounts.length, 2);
  assert.ok(conflicted.breakdowns.accounts.every((item) => item.alignmentStatus === "identity_conflict"));
  assert.ok(conflicted.breakdowns.accounts.every((item) => item.comparisonMetrics.liveRevenue.delta === null));

  const fallbackCurrent = { ...current, id: 201, account_id: null };
  const fallbackBaseline = { ...baseline, id: 202, account_id: null };
  const fallback = await createService({ liveSheets: [fallbackCurrent, fallbackBaseline] }).service.getOverview({
    mode: "self", source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8],
  });
  assert.equal(fallback.breakdowns.accounts.length, 1);
  assert.equal(fallback.breakdowns.accounts[0].alignmentStatus, "fallback_room_name");
  assert.equal(fallback.breakdowns.accounts[0].comparisonMetrics.liveRevenue.delta, 20);
});

test("主播自比限制 31 个自然日并对千川固定执行两期的四次范围查询", async () => {
  const { service } = createService({ liveSheets: [] });
  await assert.rejects(
    service.getOverview({
      mode: "self", source: "live", startDate: "2026-07-01", endDate: "2026-08-01", roomId: 2,
      streamerIds: [8],
    }),
    (error) => error?.status === 400 && /最多 31 个自然日/.test(error.message)
  );
  await assert.rejects(
    service.getOverview({
      mode: "self", source: "live", startDate: "2026-02-31", endDate: "2026-02-31", roomId: 2,
      streamerIds: [8],
    }),
    (error) => error?.status === 400 && /有效日期/.test(error.message)
  );

  const current = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-17", accountId: 7001,
  });
  const baseline = { ...current, id: 102, business_date: "2026-08-16" };
  const qianCurrent = {
    ...current, id: 501, live_data_sheet_id: 101,
    final_metrics: { qianchuanGmv: { value: 120 } },
  };
  const qianBaseline = {
    ...baseline, id: 502, live_data_sheet_id: 102,
    final_metrics: { qianchuanGmv: { value: 100 } },
  };
  const fixture = createService({
    liveSheets: [current, baseline],
    qianchuanSheets: [qianCurrent, qianBaseline],
  });
  await fixture.service.getOverview({
    mode: "self", source: "qianchuan", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8],
  });
  assert.equal(fixture.calls.filter((call) => call.type === "live").length, 2);
  assert.equal(fixture.calls.filter((call) => call.type === "qianchuan").length, 2);
});

test("主播对比服务端严格要求 inter 为 2–4 位、self 为 1 位", async () => {
  const { service } = createService({ liveSheets: [] });
  await assert.rejects(
    service.getOverview({
      source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
      streamerIds: [8],
    }),
    (error) => error?.status === 400 && /2–4/.test(error.message)
  );
  await assert.rejects(
    service.getOverview({
      mode: "self", source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
      streamerIds: [8, 9],
    }),
    (error) => error?.status === 400 && /1 位主播/.test(error.message)
  );
});

test("availability 只把 stable streamerId + included 证据计为已确认，并保留不可用原因", async () => {
  const included = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    metrics: { liveRevenue: { value: 100 } },
  });
  const needsReview = liveSheet({
    id: 102, streamerId: 9, hostName: "陈诺", start: 720, end: 840,
    metrics: {},
  });
  const { service } = createService({ liveSheets: [included, needsReview] });

  const result = await service.getAvailability({
    source: "live", mode: "inter", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
  });

  assert.deepEqual(result.availabilityByStreamerId[8].inter, {
    status: "confirmed", confirmedSessionCount: 1, reason: null,
  });
  assert.deepEqual(result.availabilityByStreamerId[9].inter, {
    status: "unavailable", confirmedSessionCount: null, reason: "needs_review",
  });
  assert.equal(result.availabilityByStreamerId[10], undefined);
});

test("主播自比 availability 同时返回两期，只有两期 confirmed 才可开始对比", async () => {
  const baseline = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-16", metrics: { liveRevenue: { value: 100 } },
  });
  const current = liveSheet({
    id: 102, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    businessDate: "2026-08-17", metrics: { liveRevenue: { value: 120 } },
  });
  const { service } = createService({ liveSheets: [baseline, current] });

  const result = await service.getAvailability({
    source: "live", mode: "self", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
  });

  assert.equal(result.availabilityByStreamerId[8].self.current.status, "confirmed");
  assert.equal(result.availabilityByStreamerId[8].self.baseline.status, "confirmed");
  assert.equal(result.availabilityByStreamerId[8].self.comparisonEligible, true);
  assert.deepEqual(result.scope.baselineRange, {
    startDate: "2026-08-16", endDate: "2026-08-16", dayCount: 1,
  });
});

test("历史场次返回显式 evidenceSegments，不把无来源段伪装为可打开数据单", async () => {
  const first = liveSheet({
    id: 101, streamerId: 8, hostName: "刘洋", start: 600, end: 720,
    metrics: { liveRevenue: { value: 100 } },
  });
  const second = liveSheet({
    id: 102, streamerId: 9, hostName: "陈诺", start: 720, end: 840,
    metrics: { liveRevenue: { value: 200 } },
  });
  const { service } = createService({ liveSheets: [first, second] });
  const result = await service.getOverview({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
    streamerIds: [8, 9],
  });
  const segment = result.history[0].evidenceSegments[0];
  assert.equal(segment.coverageStatus, "included");
  assert.ok(Number.isInteger(segment.sourceSheetId));
  assert.equal(segment.source, "live");
});
