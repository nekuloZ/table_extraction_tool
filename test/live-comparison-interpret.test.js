const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createLiveComparisonInterpretService,
  TEMPLATE_CONFIG,
} = require("../src/services/live-comparison-interpret-service");
const {
  isAdditiveMetric,
  buildMetricsSchema,
} = require("../src/domain/comparison-metric-schema");

function sheet(overrides = {}) {
  return {
    id: 1,
    business_date: "2026-06-24",
    room_name: "吹风机直播间",
    host_name: "刘洋",
    account_name: "大号",
    start_minute: 600,
    end_minute: 780,
    status: "completed",
    predecessor_sheet_id: null,
    final_metrics: {},
    calculated_metrics: {},
    normalized_metrics: {},
    ...overrides,
  };
}

function metrics(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}

test("interpret 服务需要 repository", () => {
  assert.throws(
    () => createLiveComparisonInterpretService(),
    /repository/
  );
});

test("缺少 template 返回 400", async () => {
  const service = createLiveComparisonInterpretService({
    repository: { listByBusinessDate: async () => [] },
  });
  await assert.rejects(
    async () => service.interpret({ params: { date: "2026-06-24" } }),
    { message: /缺少 template/ }
  );
});

test("无效 template 返回 400", async () => {
  const service = createLiveComparisonInterpretService({
    repository: { listByBusinessDate: async () => [] },
  });
  await assert.rejects(
    async () =>
      service.interpret({ template: "invalid", params: { date: "2026-06-24" } }),
    { message: /template 无效/ }
  );
});

test("无效 audience 返回 400", async () => {
  const service = createLiveComparisonInterpretService({
    repository: { listByBusinessDate: async () => [] },
  });
  await assert.rejects(
    async () =>
      service.interpret({
        template: "daily",
        params: { date: "2026-06-24" },
        audience: "manager",
      }),
    { message: /audience 必须是/ }
  );
});

test("daily 模板按主播分组并聚合GMV", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        final_metrics: metrics({
          liveRevenue: 8000,
          qianchuanSpend: 2000,
          dealPeople: 100,
        }),
      }),
      sheet({
        id: 2,
        host_name: "张三",
        final_metrics: metrics({
          liveRevenue: 4000,
          qianchuanSpend: 1000,
          dealPeople: 50,
        }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24", roomName: "吹风机直播间" },
    audience: "boss",
  });

  assert.equal(result.metadata.template, "daily");
  assert.equal(result.groups.length, 2);

  const liu = result.groups.find((g) => g.label === "刘洋");
  const zhang = result.groups.find((g) => g.label === "张三");

  assert.equal(liu.rank, 1);
  assert.equal(liu.metrics.liveRevenue.value, 8000);
  assert.equal(liu.metrics.paymentRoi.value, 4);
  assert.equal(zhang.rank, 2);
  assert.equal(zhang.metrics.liveRevenue.value, 4000);

  assert.equal(result.summary.liveRevenue, 12000);
  assert.equal(result.summary.qianchuanSpend, 3000);
});

test("直播数据源和千川数据源按数据单隔离", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        business_date: "2026-07-05",
        room_name: "吹风机直播间",
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 10000, qianchuanSpend: 2000 }),
      }),
      sheet({
        id: 2,
        business_date: "2026-07-05",
        room_name: "水泵直播间",
        host_name: "张三",
        schedule_entry_id: 102,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 5000 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 12,
        business_date: "2026-07-05",
        room_name: "水泵直播间",
        host_name: "张三",
        schedule_entry_id: 102,
        live_data_sheet_id: 2,
        status: "completed",
        final_metrics: metrics({ qianchuanSpend: 1000 }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });

  const liveResult = await service.interpret({
    template: "daily",
    params: { date: "2026-07-05" },
    audience: "operator",
  });
  const qianchuanResult = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-07-05" },
    audience: "operator",
  });

  assert.equal(liveResult.metadata.dataSource, "live_data_sheets");
  assert.equal(qianchuanResult.metadata.dataSource, "qianchuan_data_sheets");
  assert.equal(liveResult.groups.length, 2);
  assert.ok(liveResult.groups.some((group) => group.roomName === "吹风机直播间"));
  assert.equal(qianchuanResult.groups.length, 1);
  assert.equal(qianchuanResult.groups[0].roomName, "水泵直播间");
});

test("只使用 completed 状态的数据单", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        status: "completed",
        final_metrics: metrics({ liveRevenue: 8000 }),
      }),
      sheet({
        id: 2,
        host_name: "张三",
        account_name: "小小号",
        status: "needs_review",
        calculated_metrics: metrics({ liveRevenue: 4000 }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
  });

  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].label, "刘洋");
  assert.equal(result.metadata.excludedSheets.needsReview, 1);
  assert.deepEqual(result.metadata.accountNames, ["大号", "小小号"]);
  assert.deepEqual(result.metadata.accountNamesByRoom, {
    "吹风机直播间": ["大号", "小小号"],
  });
});

test("同主播多场次累加并重新计算衍生指标", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        start_minute: 600,
        end_minute: 720,
        final_metrics: metrics({
          
          liveRevenue: 5000,
          qianchuanSpend: 1000,
          dealPeople: 50,
          onlineViewers: 12,
        }),
      }),
      sheet({
        id: 2,
        host_name: "刘洋",
        start_minute: 720,
        end_minute: 840,
        final_metrics: metrics({
          
          liveRevenue: 3000,
          qianchuanSpend: 1000,
          dealPeople: 30,
          onlineViewers: 8,
        }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
  });

  const liu = result.groups[0];
  assert.equal(liu.metrics.liveRevenue.value, 8000);
  assert.equal(liu.metrics.qianchuanSpend.value, 2000);
  // Aggregate-level ROI uses aggregated base values
  assert.equal(liu.metrics.paymentRoi.value, 4);
  // Aggregate-level average order value uses aggregated liveRevenue / dealPeople
  assert.equal(liu.metrics.gmvAverageOrderValue.value, 100);
  // 下播人数是实时快照字段，按最后一场有效值展示，不做求和。
  assert.equal(liu.metrics.onlineViewers.value, 8);
  // 每个分组携带原始 sheet 快照，供前端图表使用
  assert.equal(liu.sheets.length, 2);
  assert.ok(liu.sheets.every((s) => Number.isInteger(s.id)));
  assert.equal(liu.sheets[0].metrics.onlineViewers.value, 12);
});

test("接播场次只读最终值，不做二次扣减", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        predecessor_sheet_id: 999,
        final_metrics: metrics({
          liveRevenue: 3000,
          qianchuanSpend: 500,
          dealPeople: 20,
        }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
  });

  const liu = result.groups[0];
  assert.equal(liu.metrics.liveRevenue.value, 3000);
  assert.equal(liu.continuationCount, 1);
});

test("hostRace 跨日期查询", async () => {
  const repository = {
    listByDateRange: async (startDate, endDate) => {
      assert.equal(startDate, "2026-06-18");
      assert.equal(endDate, "2026-06-24");
      return [
        sheet({
          id: 1,
          business_date: "2026-06-24",
          host_name: "刘洋",
          final_metrics: metrics({ liveRevenue: 8000, qianchuanSpend: 2000 }),
        }),
        sheet({
          id: 2,
          business_date: "2026-06-23",
          host_name: "刘洋",
          final_metrics: metrics({ liveRevenue: 6000, qianchuanSpend: 1500 }),
        }),
      ];
    },
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "hostRace",
    params: { endDate: "2026-06-24" },
  });

  assert.equal(result.metadata.template, "hostRace");
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].metrics.liveRevenue.value, 14000);
});

test("accountRace 按账号分组", async () => {
  const repository = {
    listByDateRange: async (startDate, endDate) => {
      return [
        sheet({
          id: 1,
          business_date: "2026-06-24",
          host_name: "刘洋",
          account_name: "大号",
          final_metrics: metrics({ liveRevenue: 8000, qianchuanSpend: 2000 }),
        }),
        sheet({
          id: 2,
          business_date: "2026-06-23",
          host_name: "刘洋",
          account_name: "小号",
          final_metrics: metrics({ liveRevenue: 3000, qianchuanSpend: 1000 }),
        }),
      ];
    },
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "accountRace",
    params: { endDate: "2026-06-24" },
  });

  assert.equal(result.groups.length, 2);
  const big = result.groups.find((g) => g.label === "大号");
  const small = result.groups.find((g) => g.label === "小号");
  assert.equal(big.metrics.liveRevenue.value, 8000);
  assert.equal(small.metrics.liveRevenue.value, 3000);
});

test("无 completed 数据单返回空分组", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        status: "needs_review",
        calculated_metrics: metrics({ liveRevenue: 8000 }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
  });

  assert.equal(result.groups.length, 0);
  assert.equal(result.metadata.excludedSheets.needsReview, 1);
  assert.equal(result.summary, null);
});

test("weekOverWeek 自动查询上周同一天", async () => {
  const repository = {
    listByDateRange: async (startDate, endDate) => {
      assert.equal(startDate, "2026-06-17");
      assert.equal(endDate, "2026-06-24");
      return [
        sheet({
          id: 1,
          business_date: "2026-06-24",
          host_name: "刘洋",
          final_metrics: metrics({ liveRevenue: 8000 }),
        }),
        sheet({
          id: 2,
          business_date: "2026-06-17",
          host_name: "刘洋",
          final_metrics: metrics({ liveRevenue: 6000 }),
        }),
      ];
    },
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "weekOverWeek",
    params: { date: "2026-06-24" },
  });

  assert.equal(result.groups.length, 2);
  const currentWeek = result.groups.find((g) => g.label === "本周");
  const lastWeek = result.groups.find((g) => g.label === "上周");
  assert.equal(currentWeek.metrics.liveRevenue.value, 8000);
  assert.equal(lastWeek.metrics.liveRevenue.value, 6000);
});

test("异常检测标记最高/最低和显著偏离", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        final_metrics: metrics({
          
          liveRevenue: 8000,
          qianchuanSpend: 2000,
          refundAmount: 100,
          dealPeople: 100,
        }),
      }),
      sheet({
        id: 2,
        host_name: "张三",
        final_metrics: metrics({
          
          liveRevenue: 4000,
          qianchuanSpend: 1000,
          refundAmount: 2000,
          dealPeople: 50,
        }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  const liu = result.groups.find((g) => g.label === "刘洋");
  const zhang = result.groups.find((g) => g.label === "张三");

  assert.ok(liu.flags.includes("highestLiveRevenue"));
  assert.ok(zhang.flags.includes("lowestLiveRevenue"));

  const refundAnomaly = result.insights.facts.find(
    (f) => f.metric === "returnRate" && f.type === "anomaly"
  );
  assert.ok(refundAnomaly);
  assert.equal(refundAnomaly.group, "张三");

  assert.ok(result.insights.questions.length > 0);
});

test("audience 为 boss 时生成总览型问题", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        final_metrics: metrics({
          liveRevenue: 8000,
          qianchuanSpend: 2000,
        }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
    audience: "boss",
  });

  assert.ok(
    result.insights.questions.some((q) =>
      q.includes("GMV 最高")
    )
  );
});

test("响应包含指标口径元数据", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        final_metrics: metrics({ liveRevenue: 8000, qianchuanSpend: 2000 }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
  });

  assert.ok(result.metricsSchema.paymentRoi);
  assert.equal(result.metricsSchema.paymentRoi.formula, "直播间成交金额 / 千川消耗");
  assert.equal(result.metricsSchema.paymentRoi.unit, "multiple");
});

test("includeRawSheets 返回原始数据单", async () => {
  const repository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        final_metrics: metrics({ liveRevenue: 8000 }),
      }),
    ],
  };
  const service = createLiveComparisonInterpretService({ repository });
  const result = await service.interpret({
    template: "daily",
    params: { date: "2026-06-24" },
    options: { includeRawSheets: true },
  });

  assert.ok(Array.isArray(result.rawSheets));
  assert.equal(result.rawSheets.length, 1);
  assert.equal(result.rawSheets[0].hostName, "刘洋");
});

test("comparison-metric-schema 正确定义可加指标和元数据", () => {
  assert.ok(isAdditiveMetric("liveRevenue"));
  assert.ok(isAdditiveMetric("dealPeople"));
  assert.ok(!isAdditiveMetric("paymentRoi"));
  assert.ok(!isAdditiveMetric("onlineViewers"));

  const schema = buildMetricsSchema(["paymentRoi", "returnRate", "onlineViewers"]);
  assert.equal(schema.paymentRoi.higherIsBetter, true);
  assert.equal(schema.returnRate.higherIsBetter, false);
  assert.equal(schema.paymentRoi.additive, false);
  assert.equal(schema.onlineViewers.unit, "counter");
});

test("TEMPLATE_CONFIG 包含五种模板", () => {
  assert.ok(TEMPLATE_CONFIG.daily);
  assert.ok(TEMPLATE_CONFIG.hostRace);
  assert.ok(TEMPLATE_CONFIG.accountRace);
  assert.ok(TEMPLATE_CONFIG.weekOverWeek);
  assert.ok(TEMPLATE_CONFIG.qianchuanOperator);
  assert.equal(TEMPLATE_CONFIG.daily.showTotalCard, true);
  assert.equal(TEMPLATE_CONFIG.hostRace.showTotalCard, false);
});

test("qianchuanOperator 模板只用千川数据单指标并按主播聚合", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 999999 }),
      }),
      sheet({
        id: 2,
        host_name: "张三",
        schedule_entry_id: 102,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 999999 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 11,
        host_name: "刘洋",
        schedule_entry_id: 101,
        live_data_sheet_id: 1,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 2000,
          qianchuanGmv: 10000,
          qianchuanNetRevenue: 8000,
          qianchuanRefundAmount1h: 500,
          qianchuanViewers: 2000,
          qianchuanOnlineViewers: 6,
          qianchuanTotalDealOrders: 100,
        }),
      }),
      sheet({
        id: 12,
        host_name: "张三",
        schedule_entry_id: 102,
        live_data_sheet_id: 2,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 1000,
          qianchuanGmv: 5000,
          qianchuanNetRevenue: 3500,
          qianchuanRefundAmount1h: 200,
          qianchuanViewers: 1000,
          qianchuanOnlineViewers: 9,
          qianchuanTotalDealOrders: 50,
        }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  assert.equal(result.metadata.template, "qianchuanOperator");
  assert.equal(result.groups.length, 2);

  const liu = result.groups.find((g) => g.label === "刘洋");
  assert.equal(liu.metrics.liveRevenue, undefined);
  assert.equal(liu.metrics.qianchuanSpend.value, 2000);
  assert.equal(liu.metrics.qianchuanPaymentRoi.value, 5);
  assert.equal(liu.metrics.qianchuanNetRevenueRoi.value, 4);
  assert.equal(liu.metrics.qianchuanGpm.value, 5000);
  assert.equal(liu.metrics.qianchuanRefundRate1h.value, 5);
  assert.equal(liu.metrics.qianchuanViewConversionRate.value, 5);
  assert.equal(liu.metrics.qianchuanOnlineViewers.value, 6);

  assert.equal(result.summary.liveRevenue, undefined);
  assert.equal(result.summary.qianchuanGmv, 15000);
  assert.equal(result.summary.qianchuanSpend, 3000);
  assert.equal(result.summary.qianchuanPaymentRoi, 5);
  assert.equal(result.summary.qianchuanOnlineViewers, 9);

  assert.ok(Array.isArray(result.dailyTrends));
  assert.equal(result.dailyTrends.length, 1);
  assert.equal(result.dailyTrends[0].gmv, 15000);
});

test("qianchuanOperator 千川未完成时不展示直播数据兜底", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 10000 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 11,
        host_name: "刘洋",
        schedule_entry_id: 101,
        live_data_sheet_id: 1,
        status: "needs_review",
        final_metrics: metrics({ qianchuanSpend: 2000 }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  assert.equal(result.groups.length, 0);
  assert.equal(result.metadata.totalSheets, 0);
  assert.equal(result.summary, null);
});

test("qianchuanOperator 只从千川 final_metrics 取指标", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 10000 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 11,
        host_name: "刘洋",
        schedule_entry_id: 101,
        live_data_sheet_id: 1,
        status: "completed",
        normalized_metrics: metrics({ qianchuanSpend: 2000 }),
        final_metrics: {},
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  assert.equal(result.groups.length, 0);
  assert.equal(result.metadata.totalSheets, 0);
  assert.equal(result.summary, null);
});

test("qianchuanOperator 可要求只展示已匹配千川数据单的场次", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        room_name: "吹风机直播间",
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 10000 }),
      }),
      sheet({
        id: 2,
        room_name: "水泵直播间",
        host_name: "张三",
        schedule_entry_id: 102,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 5000 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 12,
        room_name: "水泵直播间",
        host_name: "张三",
        schedule_entry_id: 102,
        live_data_sheet_id: 2,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 1000,
          qianchuanGmv: 5000,
          qianchuanNetRevenue: 3500,
        }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
    options: { requireQianchuanData: true, includeRawSheets: true },
  });

  assert.equal(result.metadata.requireQianchuanData, true);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].label, "张三");
  assert.equal(result.groups[0].roomName, "水泵直播间");
  assert.equal(result.groups[0].metrics.qianchuanSpend.value, 1000);
  assert.equal(result.rawSheets.length, 1);
  assert.equal(result.rawSheets[0].roomName, "水泵直播间");
  assert.equal(result.rawSheets[0].liveDataSheetId, 2);
  assert.equal(result.rawSheets[0].metrics.liveRevenue, undefined);
  assert.equal(result.rawSheets[0].metrics.qianchuanSpend.value, 1000);
});

test("qianchuanOperator 默认只展示已匹配千川数据单的场次", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        room_name: "吹风机直播间",
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({
          liveRevenue: 10000,
          qianchuanSpend: 2000,
        }),
      }),
      sheet({
        id: 2,
        room_name: "水泵直播间",
        host_name: "张三",
        schedule_entry_id: 102,
        status: "completed",
        final_metrics: metrics({ liveRevenue: 5000 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 12,
        room_name: "水泵直播间",
        host_name: "张三",
        schedule_entry_id: 102,
        live_data_sheet_id: 2,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 1000,
          qianchuanGmv: 5000,
          qianchuanNetRevenue: 3500,
        }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
    options: { includeRawSheets: true },
  });

  assert.equal(result.metadata.requireQianchuanData, true);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].label, "张三");
  assert.equal(result.groups[0].roomName, "水泵直播间");
  assert.equal(result.groups[0].metrics.qianchuanSpend.value, 1000);
  assert.equal(result.rawSheets.length, 1);
  assert.equal(result.rawSheets[0].roomName, "水泵直播间");
  assert.equal(result.rawSheets[0].metrics.liveRevenue, undefined);
});

test("qianchuanOperator 支持字符串/BigInt 形式的关联 ID", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: "1",
        host_name: "刘洋",
        schedule_entry_id: "101",
        status: "completed",
        final_metrics: metrics({ liveRevenue: 10000 }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: "11",
        host_name: "刘洋",
        schedule_entry_id: "101",
        live_data_sheet_id: "1",
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 2000,
          qianchuanGmv: 10000,
          qianchuanNetRevenue: 8000,
          qianchuanRefundAmount1h: 500,
          qianchuanViewers: 2000,
        }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  assert.equal(result.metadata.interpretableSheets, 1);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].label, "刘洋");
  assert.equal(result.groups[0].metrics.qianchuanSpend.value, 2000);
});

test("qianchuanOperator 只派生千川字段效率指标", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "刘洋",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({
          liveRevenue: 10000,
          dealPeople: 100,
          cumulativeViewers: 5000,
          exposureCount: 50000,
        }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 11,
        host_name: "刘洋",
        schedule_entry_id: 101,
        live_data_sheet_id: 1,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 2000,
          qianchuanNetRevenue: 8000,
          qianchuanRefundAmount1h: 500,
          qianchuanViewers: 2000,
          qianchuanGmv: 10000,
          qianchuanTotalDealOrders: 150,
          qianchuanNetDealOrders: 120,
          qianchuanProductExposure: 3000,
          qianchuanProductClicks: 300,
          qianchuanNewFans: 100,
          qianchuanShares: 50,
        }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  const g = result.groups[0];
  assert.equal(g.metrics.exposureEntryRate, undefined);
  assert.equal(g.metrics.viewConversionRate, undefined);
  assert.equal(g.metrics.gmvAverageOrderValue, undefined);
  assert.equal(g.metrics.qianchuanPaymentRoi.value, 5);
  assert.equal(g.metrics.qianchuanGpm.value, 5000);
  assert.equal(g.metrics.qianchuanViewConversionRate.value, 7.5);
  assert.equal(g.metrics.qianchuanProductClickRate.value, 10);
  assert.equal(g.metrics.qianchuanFanConversionRate.value, 5);
  assert.equal(g.metrics.qianchuanShareRate.value, 2.5);
  assert.equal(g.metrics.qianchuanNetOrderAverageValue.value, 66.67);
});

test("qianchuanOperator 有千川单但净成交字段缺失时不回退直播净成交", async () => {
  const liveRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 1,
        host_name: "卢家博",
        schedule_entry_id: 101,
        status: "completed",
        final_metrics: metrics({
          liveRevenue: 5674,
          refundAmount: 348,
          netRevenue: 5501,
          qianchuanSpend: 1834.58,
        }),
      }),
      sheet({
        id: 2,
        host_name: "卢家博",
        schedule_entry_id: 102,
        status: "completed",
        final_metrics: metrics({
          liveRevenue: 7307,
          refundAmount: 734,
          netRevenue: 6846,
          qianchuanSpend: 1831.23,
        }),
      }),
    ],
  };
  const qianchuanRepository = {
    listByBusinessDate: async () => [
      sheet({
        id: 11,
        host_name: "卢家博",
        schedule_entry_id: 101,
        live_data_sheet_id: 1,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 1834.58,
          qianchuanGmv: 5674,
          qianchuanNetRevenue: 5303,
        }),
      }),
      sheet({
        id: 12,
        host_name: "卢家博",
        schedule_entry_id: 102,
        live_data_sheet_id: 2,
        status: "completed",
        final_metrics: metrics({
          qianchuanSpend: 1831.23,
          qianchuanGmv: 7307,
        }),
      }),
    ],
  };

  const service = createLiveComparisonInterpretService({
    liveRepository,
    qianchuanRepository,
  });
  const result = await service.interpret({
    template: "qianchuanOperator",
    params: { date: "2026-06-24" },
    audience: "operator",
  });

  const g = result.groups[0];
  assert.equal(g.metrics.qianchuanSpend.value, 3665.81);
  assert.equal(g.metrics.qianchuanNetRevenue.value, 5303);
  assert.equal(g.metrics.qianchuanNetRevenueRoi.value, 1.45);
  assert.equal(g.metrics.netRevenue, undefined);
});
