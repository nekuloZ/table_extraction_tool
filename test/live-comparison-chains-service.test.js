const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveComparisonChainsService,
} = require("../src/services/live-comparison-chains-service");

function createService({ sheets = [], entries = [] } = {}) {
  const calls = [];
  const repository = {
    async listComparisonRange(params) {
      calls.push({ type: "source", params });
      return sheets;
    },
  };
  const scheduleRepository = {
    async listEntriesRange(...args) {
      calls.push({ type: "schedule", args });
      return entries;
    },
  };
  return {
    calls,
    service: createLiveComparisonChainsService({
      liveRepository: repository,
      qianchuanRepository: repository,
      scheduleRepository,
    }),
  };
}

test("chains 在数据库范围查询后保留缺失来源的排班证据", async () => {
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
    entries: [
      {
        id: 101,
        schedule_date: "2026-08-17",
        room_id: 2,
        room_name: "水泵直播间",
        account_name: "小号",
        host_name_snapshot: "刘洋",
        streamer_id: 8,
        start_minute: 600,
        end_minute: 720,
      },
      {
        id: 102,
        schedule_date: "2026-08-17",
        room_id: 2,
        room_name: "水泵直播间",
        account_name: "小号",
        host_name_snapshot: "张三",
        streamer_id: 9,
        start_minute: 720,
        end_minute: 840,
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
      streamerId: null,
    },
  });
  assert.deepEqual(calls[1], {
    type: "schedule",
    args: ["2026-08-17", "2026-08-18", 2],
  });
  assert.equal(result.coverage.included, 1);
  assert.equal(result.coverage.missing_source, 1);
  const chains = result.accounts[0].dates[0].chains;
  assert.equal(chains.length, 2);
  assert.equal(chains[1].topologyStatus, "topology_unconfirmed");
  assert.equal(chains[1].hostSessions[0].sheets[0].coverageStatus, "missing_source");
});

test("主播详情查询把 streamerId 传至来源查询，不回退主播姓名", async () => {
  const { service, calls } = createService();

  const result = await service.getStreamerSessions(42, {
    source: "qianchuan",
    startDate: "2026-08-01",
    endDate: "2026-08-03",
    roomId: 4,
  });

  assert.equal(result.streamerId, 42);
  assert.deepEqual(calls[0].params, {
    startDate: "2026-08-01",
    endDate: "2026-08-03",
    roomId: 4,
    streamerId: 42,
  });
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
          predecessor_sheet_id: 101,
          business_date: "2026-08-17",
          room_id: 2,
          room_name_snapshot: "水泵直播间",
          account_name: "小号",
          host_name: "张三",
          streamer_id: 9,
          start_minute: 780,
          end_minute: 900,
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
  const scheduleRepository = {
    async listEntriesRange(...args) {
      calls.push({ type: "schedule", args });
      return [
        { id: 201, room_id: 2, schedule_date: "2026-08-17", account_name: "小号" },
        { id: 202, room_id: 2, schedule_date: "2026-08-17", account_name: "小号" },
      ];
    },
  };
  const service = createLiveComparisonChainsService({
    liveRepository,
    qianchuanRepository,
    scheduleRepository,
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
      params: { startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, streamerId: null },
    },
    {
      type: "source",
      params: { startDate: "2026-08-17", endDate: "2026-08-17", roomId: 2, streamerId: null },
    },
  ]);
  const [chain] = result.accounts[0].dates[0].chains;
  assert.equal(chain.chainId, "live-chain:101");
  assert.equal(chain.topologyStatus, "confirmed");
  assert.equal(chain.metrics.qianchuanSpend.value, 300);
  assert.equal(chain.metrics.liveRevenue, undefined);
  assert.deepEqual(chain.segments.map((segment) => segment.sourceSheetId), [501, null]);
  assert.deepEqual(chain.segments.map((segment) => segment.coverageStatus), ["included", "missing_source"]);
});
