const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveComparisonChainsService,
} = require("../src/services/live-comparison-chains-service");
const { buildLiveChainTree } = require("../src/services/comparison/live-chain-model");

function createService({ sheets = [] } = {}) {
  const calls = [];
  const repository = {
    async listComparisonRange(params) {
      calls.push({ type: "source", params });
      return sheets;
    },
  };
  return {
    calls,
    service: createLiveComparisonChainsService({
      liveRepository: repository,
      qianchuanRepository: repository,
    }),
  };
}

test("比较账号按归并后的稳定 ID 分组，链路仍保留历史原始名称", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      {
        id: 101,
        account_id: 535,
        comparison_account_name: "水泵小号",
        business_date: "2026-09-01",
        room_id: 2,
        room_name_snapshot: "水泵1组",
        account_name: "小号",
        start_minute: 600,
        end_minute: 720,
        occurrence_state: "recorded",
        status: "completed",
        final_metrics: { liveRevenue: { value: 100 } },
      },
      {
        id: 102,
        account_id: 535,
        comparison_account_name: "水泵小号",
        business_date: "2026-09-02",
        room_id: 2,
        room_name_snapshot: "水泵1组",
        account_name: "水泵小号",
        start_minute: 600,
        end_minute: 720,
        occurrence_state: "recorded",
        status: "completed",
        final_metrics: { liveRevenue: { value: 200 } },
      },
    ],
  });

  assert.equal(tree.accounts.length, 1);
  assert.equal(tree.accounts[0].accountId, 535);
  assert.equal(tree.accounts[0].accountName, "水泵小号");
  assert.deepEqual(
    tree.accounts[0].dates.flatMap((date) => date.chains).map((chain) => chain.accountName),
    ["小号", "水泵小号"]
  );
});

test("chains 只使用已确认的实际数据单，不再把排班伪造成缺失来源", async () => {
  const { service, calls } = createService({
    sheets: [
      {
        id: 10,
        schedule_entry_id: 101,
        business_date: "2026-08-17",
        room_id: 2,
        room_name_snapshot: "水泵直播间",
        account_name: "小号",
        host_name: "刘洋",
        streamer_id: 8,
        start_minute: 600,
        end_minute: 720,
        status: "completed",
        final_metrics: { liveRevenue: { value: 500 } },
      },
    ],
  });

  const result = await service.getChains({
    source: "live",
    startDate: "2026-08-17",
    endDate: "2026-08-17",
    roomId: 2,
  });

  assert.deepEqual(calls[0], {
    type: "source",
    params: {
      startDate: "2026-08-17",
      endDate: "2026-08-17",
      roomId: 2,
      accountName: null,
    },
  });
  assert.equal(result.coverage.included, 1);
  assert.equal(result.coverage.missing_source, 0);
  const chains = result.accounts[0].dates[0].chains;
  assert.equal(chains.length, 1);
  assert.equal(chains[0].topologyStatus, "confirmed");
});

test("范围汇总按直播间和账号聚合基础字段，并重新计算比率与每小时效率", async () => {
  const { service } = createService({
    sheets: [
      {
        id: 101,
        schedule_entry_id: 101,
        business_date: "2026-08-17",
        room_id: 2,
        room_name_snapshot: "水泵直播间",
        account_name: "大号",
        start_minute: 600,
        end_minute: 720,
        status: "completed",
        final_metrics: {
          liveRevenue: { value: 100 }, refundAmount: { value: 20 }, dealPeople: { value: 2 },
          dealItems: { value: 3 }, cumulativeViewers: { value: 100 }, exposureCount: { value: 1000 },
        },
      },
      {
        id: 102,
        schedule_entry_id: 102,
        business_date: "2026-08-17",
        room_id: 2,
        room_name_snapshot: "水泵直播间",
        account_name: "大号",
        start_minute: 720,
        end_minute: 840,
        status: "completed",
        final_metrics: {
          liveRevenue: { value: 300 }, refundAmount: { value: 0 }, dealPeople: { value: 3 },
          dealItems: { value: 5 }, cumulativeViewers: { value: 100 }, exposureCount: { value: 1000 },
        },
      },
      {
        id: 103,
        schedule_entry_id: 103,
        business_date: "2026-08-17",
        room_id: 2,
        room_name_snapshot: "水泵直播间",
        account_name: "小号",
        start_minute: 840,
        end_minute: 960,
        status: "completed",
        final_metrics: {
          liveRevenue: { value: 100 }, refundAmount: { value: 0 }, dealPeople: { value: 1 },
          dealItems: { value: 1 }, cumulativeViewers: { value: 100 }, exposureCount: { value: 1000 },
        },
      },
    ],
  });

  const result = await service.getChains({
    source: "live", startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2,
  });

  assert.equal(result.summary.roomTotal.metrics.liveRevenue.value, 500);
  assert.equal(result.summary.roomTotal.metrics.returnRate.value, 4);
  assert.equal(result.summary.roomTotal.metrics.hourlyGmv.value, 83.3333);
  assert.equal(result.summary.roomTotal.chainCount, 2);

  const large = result.summary.accountTotals.find((account) => account.accountName === "大号");
  assert.equal(large.metrics.liveRevenue.value, 400);
  assert.equal(large.metrics.returnRate.value, 5);
  assert.equal(large.metrics.hourlyGmv.value, 100);
  assert.equal(large.chainCount, 1);
});

test("千川来源复用直播实际续播拓扑，但只返回自己的指标和缺失来源事实", async () => {
  const calls = [];
  const liveRepository = {
    async listComparisonRange(params) {
      calls.push({ type: "topology", params });
      return [
        {
          id: 101,
          schedule_entry_id: 201,
          business_date: "2026-08-17",
          room_id: 2,
          room_name_snapshot: "水泵直播间",
          account_name: "小号",
          host_name: "刘洋",
          streamer_id: 8,
          start_minute: 600,
          end_minute: 720,
          status: "completed",
          final_metrics: { liveRevenue: { value: 9999 } },
        },
        {
          id: 102,
          schedule_entry_id: 202,
          business_date: "2026-08-17",
          room_id: 2,
          room_name_snapshot: "水泵直播间",
          account_name: "小号",
          host_name: "张三",
          streamer_id: 9,
          start_minute: 720,
          end_minute: 840,
          status: "completed",
          final_metrics: { liveRevenue: { value: 8888 } },
        },
      ];
    },
  };
  const qianchuanRepository = {
    async listComparisonRange(params) {
      calls.push({ type: "source", params });
      return [
        {
          id: 501,
          live_data_sheet_id: 101,
          schedule_entry_id: 201,
          business_date: "2026-08-17",
          room_id: 2,
          room_name_snapshot: "水泵直播间",
          account_name: "小号",
          host_name: "刘洋",
          streamer_id: 8,
          start_minute: 600,
          end_minute: 720,
          status: "completed",
          final_metrics: {
            qianchuanSpend: { value: 300 },
            qianchuanGmv: { value: 1200 },
          },
        },
      ];
    },
  };
  const service = createLiveComparisonChainsService({
    liveRepository,
    qianchuanRepository,
  });

  const result = await service.getChains({
    source: "qianchuan",
    startDate: "2026-08-17",
    endDate: "2026-08-17",
    roomId: 2,
  });

  assert.deepEqual(calls.slice(0, 2), [
    {
      type: "topology",
      params: { startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, accountName: null },
    },
    {
      type: "source",
      params: { startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, accountName: null },
    },
  ]);
  const [chain] = result.accounts[0].dates[0].chains;
  assert.equal(chain.chainId, "live-chain:101");
  assert.equal(chain.topologyStatus, "confirmed");
  assert.equal(chain.metrics.qianchuanSpend.value, 300);
  assert.equal(chain.metrics.liveRevenue, undefined);
  assert.deepEqual(chain.segments.map((segment) => segment.sourceSheetId), [501, null]);
  assert.deepEqual(chain.segments.map((segment) => segment.coverageStatus), ["included", "missing_source"]);
  assert.equal(result.summary.roomTotal.metrics.qianchuanSpend.value, 300);
  assert.equal(result.summary.roomTotal.metrics.liveRevenue, undefined);
  assert.equal(result.summary.accountTotals[0].metrics.qianchuanGmv.value, 1200);
});

test("范围 API 同时返回基准、稳定账号身份与后端计算的变化", async () => {
  const calls = [];
  const repository = {
    async listComparisonRange(params) {
      calls.push(params);
      const liveRevenue = params.startDate === "2026-08-16" ? 300 : 120;
      return [{
        id: params.startDate === "2026-08-16" ? 201 : 101,
        account_id: 41,
        business_date: params.startDate,
        room_id: 2,
        room_name_snapshot: "水泵直播间",
        account_name: "大号",
        start_minute: 600,
        end_minute: 720,
        status: "completed",
        final_metrics: {
          liveRevenue: { value: liveRevenue },
          refundAmount: { value: params.startDate === "2026-08-16" ? 30 : 24 },
          exposureCount: { value: params.startDate === "2026-08-16" ? 3000 : 4000 },
          qianchuanSpend: { value: params.startDate === "2026-08-16" ? 30 : 20 },
        },
      }];
    },
  };
  const service = createLiveComparisonChainsService({
    liveRepository: repository,
    qianchuanRepository: repository,
  });

  const result = await service.getChains({
    source: "live",
    startDate: "2026-08-16",
    endDate: "2026-08-22",
    baselineStartDate: "2026-08-09",
    baselineEndDate: "2026-08-15",
    roomId: 2,
  });

  assert.deepEqual(calls, [
    { startDate: "2026-08-16", endDate: "2026-08-22", roomId: 2, accountName: null },
    { startDate: "2026-08-09", endDate: "2026-08-15", roomId: 2, accountName: null },
  ]);
  assert.equal(result.accounts[0].accountId, 41);
  assert.equal(result.baseline.accounts[0].accountId, 41);
  assert.equal(result.comparisonAvailability.status, "available");
  assert.equal(result.comparison.accountTotals[0].metrics.liveRevenue.delta, 180);
  assert.equal(result.summary.roomTotal.metrics.paymentRoi.value, 10);
  assert.equal(result.summary.roomTotal.metrics.netRevenueRoi.value, 9);
  assert.equal(result.summary.roomTotal.metrics.costPerThousandExposure.value, 10);
  assert.equal(result.comparison.roomTotal.metrics.paymentRoi.delta, 4);
  assert.equal(result.comparison.roomTotal.metrics.netRevenueRoi.delta, 4.2);
  assert.equal(result.comparison.roomTotal.metrics.costPerThousandExposure.delta, 5);
});

test("千川缺少基准时明确返回 missing_baseline，不伪造零变化", async () => {
  const repository = {
    async listComparisonRange(params) {
      if (params.startDate === "2026-08-09") return [];
      return [{
        id: 301,
        account_id: 51,
        business_date: "2026-08-16",
        room_id: 2,
        room_name_snapshot: "水泵直播间",
        account_name: "小号",
        start_minute: 600,
        end_minute: 720,
        status: "completed",
        final_metrics: { qianchuanSpend: { value: 20 } },
      }];
    },
  };
  const service = createLiveComparisonChainsService({
    liveRepository: repository,
    qianchuanRepository: repository,
  });

  const result = await service.getChains({
    source: "qianchuan",
    startDate: "2026-08-16",
    endDate: "2026-08-22",
    baselineStartDate: "2026-08-09",
    baselineEndDate: "2026-08-15",
    roomId: 2,
  });

  assert.equal(result.comparisonAvailability.status, "missing_baseline");
  assert.equal(result.comparison.roomTotal.metrics.qianchuanSpend.delta, null);
  assert.equal(result.baseline.summary.roomTotal.metrics.qianchuanSpend, undefined);
});
