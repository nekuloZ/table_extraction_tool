const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  aggregateSourceMetrics,
  aggregateSourceMetricsWithQuality,
  readFinalSourceMetrics,
} = require("../src/domain/comparison/source-metric-contracts");
const { buildLiveChainTree, normalizeSheet } = require("../src/services/comparison/live-chain-model");

function sheet(overrides = {}) {
  return {
    id: 1,
    business_date: "2026-08-17",
    room_id: 2,
    room_name: "水泵直播间",
    account_name: "小号",
    host_name: "刘洋",
    streamer_id: 11,
    start_minute: 600,
    end_minute: 720,
    status: "completed",
    final_metrics: {},
    ...overrides,
  };
}

function metrics(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}

test("quality: partial net uses same-source pairs, never cross-pairs or hourly estimates", () => {
  const rows = [sheet({ final_metrics: metrics({ liveRevenue: 1000, refundAmount: 100 }) }),
    sheet({ id: 2, final_metrics: metrics({ liveRevenue: 1000 }) })];
  const before = structuredClone(rows);
  const m = aggregateSourceMetricsWithQuality("live", rows).metrics;
  assert.equal(m.liveRevenue.value, 2000);
  assert.equal(m.netRevenue.value, null);
  assert.equal(m.netRevenue.partialValue, 900);
  assert.equal(m.netRevenue.completeness, "partial");
  assert.deepEqual(m.netRevenue.coverage, { validSources: 1, expectedSources: 2 });
  assert.equal(m.hourlyNetRevenue.value, null);
  assert.equal(m.hourlyNetRevenue.partialValue, null);
  assert.equal(m.hourlyNetRevenue.calculationState.reasonCode, "missing_dependency");
  assert.deepEqual(rows, before);
  assert.equal(aggregateSourceMetrics("live", rows).metrics.netRevenue.value, 1900);
  const separate = aggregateSourceMetricsWithQuality("live", [
    sheet({ final_metrics: metrics({ liveRevenue: 1000 }) }),
    sheet({ id: 2, final_metrics: metrics({ refundAmount: 100 }) }),
  ]).metrics.netRevenue;
  assert.equal(separate.value, null);
  assert.equal(separate.partialValue, null);
  assert.equal(separate.completeness, "missing");
  assert.deepEqual(separate.coverage, { validSources: 0, expectedSources: 2 });
});

for (const missing of [undefined, null, "", "bad", NaN, Infinity, { value: null }, [], [1], { value: [] }]) {
  test(`quality: ${String(missing)} is missing; known partial zero survives`, () => {
    const m = aggregateSourceMetricsWithQuality("live", [
      sheet({ final_metrics: { liveRevenue: { value: 0 } } }),
      sheet({ id: 2, final_metrics: { liveRevenue: missing } }),
    ]).metrics;
    assert.equal(m.liveRevenue.value, null);
    assert.equal(m.liveRevenue.partialValue, 0);
    assert.equal(m.liveRevenue.completeness, "partial");
    assert.equal(m.refundAmount.value, null);
    assert.equal(m.refundAmount.partialValue, null);
    assert.equal(m.refundAmount.completeness, "missing");
  });
}

test("quality: full decimals and zero preserve legacy values and rounding", () => {
  for (const source of ["live", "qianchuan"]) {
    const keys = source === "live" ? ["liveRevenue", "refundAmount", "dealItems", "dealPeople", "cumulativeViewers", "exposureCount", "qianchuanSpend"]
      : ["qianchuanGmv", "qianchuanSpend", "qianchuanNetRevenue", "qianchuanTotalDealOrders", "qianchuanNetDealOrders", "qianchuanViewers", "qianchuanExposureCount"];
    const rows = [1, 2].map(id => sheet({ id, final_metrics: metrics(Object.fromEntries(keys.map((key, i) => [key, (i + id) * 0.123456]))) }));
    const old = aggregateSourceMetrics(source, rows);
    const actual = aggregateSourceMetricsWithQuality(source, rows);
    for (const [key, entry] of Object.entries(old.metrics)) assert.equal(actual.metrics[key].value, entry.value, key);
    assert.deepEqual(actual, aggregateSourceMetricsWithQuality(source, [...rows].reverse()));
    const zero = aggregateSourceMetricsWithQuality(source, [sheet({ final_metrics: metrics(Object.fromEntries(keys.map(key => [key, 0]))) })]);
    assert.equal(zero.metrics[source === "live" ? "netRevenue" : "qianchuanNetRevenue"].value, 0);
    const roi = zero.metrics[source === "live" ? "paymentRoi" : "qianchuanPaymentRoi"];
    assert.equal(roi.value, null);
    assert.equal(roi.calculationState.status, "not_computable");
    assert.equal(roi.calculationState.reasonCode, "zero_denominator");
  }
});

test("quality: latest valid is not summed; deduplicate IDs and exclude pending", () => {
  for (const source of ["live", "qianchuan"]) {
    const key = source === "live" ? "onlineViewers" : "qianchuanOnlineViewers";
    const rows = [sheet({ final_metrics: metrics({ [key]: 30 }), end_minute: 700 }),
      sheet({ id: 2, final_metrics: metrics({ [key]: 20 }), end_minute: 710 }),
      sheet({ id: 3, end_minute: 720 }),
      sheet({ id: 4, status: "pending", final_metrics: metrics({ [key]: 999 }) })];
    const result = aggregateSourceMetricsWithQuality(source, [...rows, rows[0]]);
    assert.equal(result.metrics[key].value, 20);
    assert.equal(result.metrics[key].aggregation, "latest_valid");
    assert.deepEqual(result.metrics[key].coverage, { validSources: 2, expectedSources: 3 });
    assert.equal(result.durationMinutes, 330);
    assert.deepEqual(result, aggregateSourceMetricsWithQuality(source, [...rows].reverse()));
  }
});

test("quality: unknown duration and empty/pending sets do not produce zero hours", () => {
  for (const time of [null, undefined, "", "bad"]) {
    const result = aggregateSourceMetricsWithQuality("live", [sheet({ start_minute: time, final_metrics: metrics({ liveRevenue: 100, refundAmount: 0 }) })]);
    assert.equal(result.durationMinutes, null);
    assert.equal(result.metrics.netRevenue.value, 100);
    assert.equal(result.metrics.hourlyNetRevenue.value, null);
    assert.equal(result.metrics.hourlyNetRevenue.calculationState.reasonCode, "missing_duration");
  }
  for (const rows of [[], [sheet({ status: "pending" })]]) {
    const empty = aggregateSourceMetricsWithQuality("live", rows);
    assert.equal(empty.durationMinutes, null);
    assert.equal(empty.metrics.liveRevenue.calculationState.reasonCode, "no_confirmed_sources");
    assert.deepEqual(empty.metrics.liveRevenue.coverage, { validSources: 0, expectedSources: 0 });
  }
});

const qualityDependencies = {
  live: {
    revenuePerThousandViews: ["liveRevenue", "cumulativeViewers"],
    gmvAverageOrderValue: ["liveRevenue", "dealPeople"],
    averageOrderValue: ["liveRevenue", "refundAmount", "dealPeople"],
    returnRate: ["refundAmount", "liveRevenue"],
    viewConversionRate: ["dealPeople", "cumulativeViewers"],
    exposureEntryRate: ["cumulativeViewers", "exposureCount"],
    paymentRoi: ["liveRevenue", "qianchuanSpend"],
    netRevenueRoi: ["liveRevenue", "refundAmount", "qianchuanSpend"],
    costPerThousandExposure: ["qianchuanSpend", "exposureCount"],
    hourlyExposure: ["exposureCount"], hourlyViewers: ["cumulativeViewers"],
    hourlyOrders: ["dealItems"], hourlyOrderPeople: ["dealPeople"],
    hourlyGmv: ["liveRevenue"], hourlyNetRevenue: ["liveRevenue", "refundAmount"],
    hourlySpend: ["qianchuanSpend"],
  },
  qianchuan: {
    qianchuanPaymentRoi: ["qianchuanGmv", "qianchuanSpend"],
    qianchuanNetRevenueRoi: ["qianchuanNetRevenue", "qianchuanSpend"],
    qianchuanGpm: ["qianchuanGmv", "qianchuanViewers"],
    qianchuanCostPerThousandExposure: ["qianchuanSpend", "qianchuanExposureCount"],
    qianchuanRefundRate1h: ["qianchuanRefundAmount1h", "qianchuanGmv"],
    qianchuanLiveRefundRate: ["qianchuanLiveRefundAmount", "qianchuanGmv"],
    qianchuanExposureViewRate: ["qianchuanViewers", "qianchuanExposureCount"],
    qianchuanViewConversionRate: ["qianchuanTotalDealOrders", "qianchuanViewers"],
    qianchuanProductClickRate: ["qianchuanProductClicks", "qianchuanProductExposure"],
    qianchuanFanConversionRate: ["qianchuanNewFans", "qianchuanViewers"],
    qianchuanShareRate: ["qianchuanShares", "qianchuanViewers"],
    qianchuanAverageOrderValue: ["qianchuanGmv", "qianchuanTotalDealOrders"],
    qianchuanNetAverageOrderValue: ["qianchuanNetRevenue", "qianchuanNetDealOrders"],
    qianchuanTotalOrderCost: ["qianchuanSpend", "qianchuanTotalDealOrders"],
    qianchuanNetOrderCost: ["qianchuanSpend", "qianchuanNetDealOrders"],
    qianchuanHourlyGmv: ["qianchuanGmv"], qianchuanHourlyNetRevenue: ["qianchuanNetRevenue"],
    qianchuanHourlySpend: ["qianchuanSpend"], qianchuanHourlyExposure: ["qianchuanExposureCount"],
    qianchuanHourlyViewers: ["qianchuanViewers"], qianchuanHourlyOrders: ["qianchuanTotalDealOrders"],
    qianchuanHourlyNetOrders: ["qianchuanNetDealOrders"],
  },
};
for (const [source, cases] of Object.entries(qualityDependencies)) {
  const allFields = Object.fromEntries([...new Set(Object.values(cases).flat())].map(key => [key, 100]));
  for (const [key, dependencies] of Object.entries(cases)) {
    test("quality dependency matrix: " + source + "/" + key, () => {
      const complete = [sheet({ final_metrics: metrics(allFields) }), sheet({ id: 2, final_metrics: metrics(allFields) })];
      const old = aggregateSourceMetrics(source, complete).metrics[key];
      assert.equal(aggregateSourceMetricsWithQuality(source, complete).metrics[key].value, old.value);
      for (const missing of dependencies) {
        const fields = { ...allFields };
        delete fields[missing];
        const rows = [complete[0], sheet({ id: 2, final_metrics: metrics(fields) })];
        const entry = aggregateSourceMetricsWithQuality(source, rows).metrics[key];
        assert.equal(entry.value, null, missing);
        assert.equal(entry.partialValue, null, missing);
        assert.equal(entry.completeness, "partial", missing);
        assert.deepEqual(entry.coverage, { validSources: 1, expectedSources: 2 });
        assert.equal(entry.calculationState.status, "waiting_input");
        assert.equal(entry.calculationState.reasonCode, "missing_dependency");
      }
      if (!/hourly/i.test(key)) {
        const fields = { ...allFields, [dependencies.at(-1)]: 0 };
        const entry = aggregateSourceMetricsWithQuality(source, [sheet({ final_metrics: metrics(fields) })]).metrics[key];
        assert.equal(entry.value, null);
        assert.equal(entry.completeness, "complete");
        assert.equal(entry.calculationState.status, "not_computable");
        assert.equal(entry.calculationState.reasonCode, "zero_denominator");
      } else {
        const entry = aggregateSourceMetricsWithQuality(source, [complete[0], { ...complete[1], start_minute: null }]).metrics[key];
        assert.equal(entry.value, null);
        assert.equal(entry.partialValue, null);
        assert.equal(entry.calculationState.reasonCode, "missing_duration");
        assert.deepEqual(entry.coverage, { validSources: 1, expectedSources: 2 });
      }
    });
  }
}

test("quality: dependency-local failures and native qianchuan net remain isolated", () => {
  const fields = { liveRevenue: 1000, refundAmount: 100, dealPeople: 10, cumulativeViewers: 200, qianchuanSpend: 50 };
  const withoutViewers = { ...fields }; delete withoutViewers.cumulativeViewers;
  let m = aggregateSourceMetricsWithQuality("live", [sheet({ final_metrics: metrics(fields) }), sheet({ id: 2, final_metrics: metrics(withoutViewers) })]).metrics;
  assert.equal(m.netRevenue.value, 1800);
  assert.equal(m.viewConversionRate.value, null);
  const withoutSpend = { ...fields }; delete withoutSpend.qianchuanSpend;
  m = aggregateSourceMetricsWithQuality("live", [sheet({ final_metrics: metrics(fields) }), sheet({ id: 2, final_metrics: metrics(withoutSpend) })]).metrics;
  assert.equal(m.viewConversionRate.value, 5);
  assert.equal(m.paymentRoi.value, null);
  m = aggregateSourceMetricsWithQuality("qianchuan", [sheet({ final_metrics: metrics({ qianchuanNetRevenue: 30, qianchuanGmv: 100, qianchuanLiveRefundAmount: 50, liveRevenue: 9999 }) }),
    sheet({ id: 2, final_metrics: metrics({ qianchuanGmv: 100, qianchuanLiveRefundAmount: 50 }) })]).metrics;
  assert.equal(m.qianchuanNetRevenue.value, null);
  assert.equal(m.qianchuanNetRevenue.partialValue, 30);
  assert.equal(m.qianchuanHourlyNetRevenue.value, null);
  assert.equal(m.liveRevenue, undefined);
});

test("quality: paired net preserves aggregate precision and rejects overflow", () => {
  const rows = [1, 2].map(id => sheet({ id, final_metrics: metrics({ liveRevenue: 0.00004, refundAmount: 0 }) }));
  const partial = aggregateSourceMetricsWithQuality("live", [...rows, sheet({ id: 3 })]).metrics.netRevenue;
  assert.equal(partial.partialValue, 0.0001); // per-segment rounding would incorrectly give 0
  assert.equal(aggregateSourceMetricsWithQuality("live", rows).metrics.netRevenue.value, 0.0001);
  const huge = aggregateSourceMetricsWithQuality("live", [sheet({ final_metrics: metrics({ liveRevenue: Number.MAX_VALUE, refundAmount: 0 }) })]);
  assert.equal(huge.metrics.liveRevenue.value, null);
  assert.equal(huge.metrics.liveRevenue.calculationState.reasonCode, "non_finite_result");
  assert.equal(huge.metrics.netRevenue.value, null);
  assert.doesNotMatch(JSON.stringify(huge), /Infinity|NaN/);
});

test("quality: blank numeric strings do not become zero or actual duration", () => {
  const result = aggregateSourceMetricsWithQuality("live", [sheet({ start_minute: "  ", final_metrics: { liveRevenue: { value: " \t" } } })]);
  assert.equal(result.metrics.liveRevenue.value, null);
  assert.equal(result.metrics.liveRevenue.completeness, "missing");
  assert.equal(result.durationMinutes, null);
});

test("直播来源聚合直播数据单自身的消耗和 ROI，不读取千川数据单", () => {
  const result = aggregateSourceMetrics("live", [
    sheet({
      final_metrics: metrics({
        liveRevenue: 1200,
        refundAmount: 120,
        dealPeople: 12,
        exposureCount: 6000,
        qianchuanSpend: 100,
      }),
    }),
    sheet({
      id: 2,
      start_minute: 720,
      end_minute: 840,
      final_metrics: metrics({
        liveRevenue: 1800,
        refundAmount: 180,
        dealPeople: 18,
        exposureCount: 9000,
        qianchuanSpend: 200,
      }),
    }),
  ]);

  assert.equal(result.source, "live");
  assert.equal(result.metrics.liveRevenue.value, 3000);
  assert.equal(result.metrics.qianchuanSpend.value, 300);
  assert.equal(result.metrics.netRevenue.value, 2700);
  assert.equal(result.metrics.paymentRoi.value, 10);
  assert.equal(result.metrics.netRevenueRoi.value, 9);
  assert.equal(result.metrics.costPerThousandExposure.value, 20);
  assert.equal(result.metrics.hourlySpend.value, 75);

  const values = readFinalSourceMetrics(
    "live",
    sheet({ final_metrics: metrics({ qianchuanSpend: 999 }) })
  );
  assert.equal(values.qianchuanSpend.value, 999);
});

test("千川来源只消费千川 contract，并自动计算千次曝光成本", () => {
  const result = aggregateSourceMetrics("qianchuan", [
    sheet({
      final_metrics: metrics({
        qianchuanSpend: 300,
        qianchuanGmv: 1200,
        qianchuanExposureCount: 6000,
        qianchuanViewers: 400,
        qianchuanTotalDealOrders: 12,
        qianchuanNetDealOrders: 10,
        liveRevenue: 9999,
      }),
    }),
  ]);

  assert.equal(result.metrics.liveRevenue, undefined);
  assert.equal(result.metrics.qianchuanPaymentRoi.value, 4);
  assert.equal(result.metrics.qianchuanCostPerThousandExposure.value, 50);
  assert.equal(result.metrics.qianchuanTotalOrderCost.value, 25);
  assert.equal(result.metrics.qianchuanNetOrderCost.value, 30);
  assert.equal(result.metrics.qianchuanHourlyGmv.value, 600);
  assert.equal(result.metrics.qianchuanHourlySpend.value, 150);
});

test("范围对比不把零分母伪造成零结果", () => {
  const live = aggregateSourceMetrics("live", [
    sheet({
      final_metrics: metrics({
        liveRevenue: 0,
        refundAmount: 0,
        dealPeople: 0,
      }),
    }),
  ]);
  const qianchuan = aggregateSourceMetrics("qianchuan", [
    sheet({
      final_metrics: metrics({
        qianchuanGmv: 0,
        qianchuanNetRevenue: 0,
        qianchuanTotalDealOrders: 0,
        qianchuanNetDealOrders: 0,
        qianchuanRefundAmount1h: 0,
        qianchuanLiveRefundAmount: 0,
      }),
    }),
  ]);

  assert.equal(live.metrics.gmvAverageOrderValue, undefined);
  assert.equal(live.metrics.averageOrderValue, undefined);
  assert.equal(live.metrics.returnRate, undefined);
  assert.equal(qianchuan.metrics.qianchuanAverageOrderValue, undefined);
  assert.equal(qianchuan.metrics.qianchuanNetAverageOrderValue, undefined);
  assert.equal(qianchuan.metrics.qianchuanRefundRate1h, undefined);
});

test("千川对比不保留按排班号回退关联的旧规则", () => {
  const reader = fs.readFileSync(
    path.join(__dirname, "..", "src", "services", "comparison", "sheet-metric-reader.js"),
    "utf8"
  );

  assert.doesNotMatch(reader, /qianchuanByScheduleId/);
  assert.doesNotMatch(reader, /joinLiveAndQianchuanSheets/);
  assert.doesNotMatch(reader, /getQianchuanActiveMetrics/);
});

test("同账号、同直播间且实际时间严格相接的接播合并；有空档则拆链", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 1, host_name: "刘洋", streamer_id: 11, start_minute: 600, end_minute: 720 }),
      sheet({ id: 2, host_name: "张三", streamer_id: 12, start_minute: 720, end_minute: 840 }),
      sheet({ id: 3, host_name: "刘洋", streamer_id: 11, start_minute: 960, end_minute: 1080 }),
      sheet({ id: 4, host_name: "刘洋", streamer_id: 11, start_minute: 1080, end_minute: 1200 }),
    ],
  });

  const chains = tree.accounts[0].dates[0].chains;
  assert.equal(chains.length, 2);
  assert.equal(chains[0].hostSessions.length, 2);
  assert.equal(chains[1].hostSessions.length, 1);
  assert.deepEqual(
    chains[1].hostSessions[0].sheets.map((item) => item.sourceSheetId),
    [3, 4]
  );
});

test("实际时间相接不依赖 predecessorSheetId", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 11, start_minute: 600, end_minute: 720 }),
      sheet({ id: 12, start_minute: 720, end_minute: 840 }),
    ],
  });

  const chains = tree.accounts[0].dates[0].chains;
  assert.deepEqual(chains.map((chain) => chain.chainId), ["live-chain:11"]);
  assert.equal(chains[0].topologyStatus, "confirmed");
  assert.deepEqual(chains[0].segments.map((item) => item.sourceSheetId), [11, 12]);
});

test("实际时间有空档即使历史 predecessorSheetId 存在也必须拆链", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 21, start_minute: 600, end_minute: 720 }),
      sheet({ id: 22, predecessor_sheet_id: 21, start_minute: 780, end_minute: 900 }),
    ],
  });

  const chains = tree.accounts[0].dates[0].chains;
  assert.deepEqual(chains.map((chain) => chain.chainId), ["live-chain:21", "live-chain:22"]);
  assert.deepEqual(chains.map((chain) => chain.topologyStatus), ["confirmed", "confirmed"]);
});

test("历史 predecessorSheetId 不参与实际时间拓扑", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 31, start_minute: 600, end_minute: 720 }),
      sheet({ id: 32, predecessor_sheet_id: 999, start_minute: 720, end_minute: 840 }),
    ],
  });

  const chains = tree.accounts[0].dates[0].chains;
  assert.equal(chains.length, 1);
  assert.equal(chains[0].topologyStatus, "confirmed");
  assert.deepEqual(chains[0].segments.map((item) => item.sourceSheetId), [31, 32]);
});

test("同一实际结束点出现多条候选接播时整条证据标为 topology_unconfirmed", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 61, start_minute: 600, end_minute: 720 }),
      sheet({ id: 62, start_minute: 720, end_minute: 840 }),
      sheet({ id: 63, start_minute: 720, end_minute: 900 }),
    ],
  });

  const [chain] = tree.accounts[0].dates[0].chains;
  assert.equal(chain.topologyStatus, "topology_unconfirmed");
  assert.deepEqual(chain.segments.map((item) => item.sourceSheetId), [61, 62, 63]);
});

test("not_started 不参与实际链，等待但已录入实际数据仍可用于采纳前拓扑", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 71, start_minute: 600, end_minute: 720, occurrence_state: "not_started", status: "not_started" }),
      sheet({ id: 72, start_minute: 720, end_minute: 840, occurrence_state: "waiting", has_actual_input: true, status: "pending" }),
    ],
  });

  const [chain] = tree.accounts[0].dates[0].chains;
  assert.equal(chain.chainId, "live-chain:72");
  assert.equal(chain.coverage.pending, 1);
});

test("跨午夜链保留开始业务日期且时段不被截断", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({
        id: 41,
        business_date: "2026-08-17",
        start_minute: 1320,
        end_minute: 1560,
      }),
    ],
  });

  const date = tree.accounts[0].dates[0];
  assert.equal(date.businessDate, "2026-08-17");
  assert.equal(date.chains[0].startMinute, 1320);
  assert.equal(date.chains[0].endMinute, 1560);
  assert.equal(date.chains[0].topologyStatus, "confirmed");
});

test("PostgreSQL DATE 返回 Date 实例时仍保留场次链", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({
        id: 51,
        business_date: new Date("2026-08-18T00:00:00.000Z"),
        start_minute: 360,
        end_minute: 510,
      }),
    ],
  });

  assert.equal(tree.accounts.length, 1);
  assert.equal(tree.accounts[0].dates[0].businessDate, "2026-08-18");
  assert.equal(tree.accounts[0].dates[0].chains[0].chainId, "live-chain:51");
});

for (const source of ["live", "qianchuan"]) {
  for (const [instant, expectedDate] of [
    ["2026-09-09T15:59:59.999Z", "2026-09-09"],
    ["2026-09-09T16:00:00.000Z", "2026-09-10"],
    ["2026-09-10T00:00:00.000Z", "2026-09-10"],
    ["2026-09-30T16:00:00.000Z", "2026-10-01"],
    ["2026-12-31T16:00:00.000Z", "2027-01-01"],
    ["2028-02-28T16:00:00.000Z", "2028-02-29"],
    ["2028-02-29T16:00:00.000Z", "2028-03-01"],
  ]) {
    test(`${source} Date 与日期字符串按上海业务日等价：${instant}`, () => {
      const inputDate = new Date(instant);
      const raw = sheet({ business_date: inputDate, start_minute: 1320, end_minute: 1560 });
      const { rawSheet, ...actual } = normalizeSheet(source, raw);
      const { rawSheet: ignored, ...expected } = normalizeSheet(
        source, { ...raw, business_date: expectedDate }
      );
      assert.equal(actual.businessDate, expectedDate);
      assert.deepEqual(actual, expected);
      assert.equal(actual.endAtMinute - actual.startAtMinute, 240);
      assert.equal(rawSheet, raw);
      assert.equal(inputDate.toISOString(), instant);
      assert.equal(normalizeSheet(source, {
        ...raw, business_date: undefined, businessDate: inputDate,
      }).businessDate, expectedDate);
    });
  }

  test(`${source} 空或无效 Date 保留不可用时间，不抛异常或补今天`, () => {
    for (const business_date of [null, undefined, "", new Date(NaN)]) {
      const normalized = normalizeSheet(source, sheet({ business_date }));
      assert.equal(normalized.businessDate, "");
      assert.equal(normalized.startAtMinute, null);
      assert.equal(normalized.endAtMinute, null);
      assert.equal(normalized.timeEvidenceStatus, "unavailable");
    }
  });

  for (const [instant, businessDate] of [
    ["2026-09-09T16:00:00.000Z", "2026-09-10"],
    ["2026-09-30T16:00:00.000Z", "2026-10-01"],
    ["2026-12-31T16:00:00.000Z", "2027-01-01"],
  ]) {
    test(`${source} Date/字符串混合跨夜接播不拆链或改变来源金额：${businessDate}`, () => {
      const topologySheets = [
        sheet({ id: 81, business_date: new Date(instant), start_minute: 1320, end_minute: 1440,
          final_metrics: metrics({ liveRevenue: 100 }) }),
        sheet({ id: 82, business_date: businessDate, start_minute: 1440, end_minute: 1560,
          final_metrics: metrics({ liveRevenue: 200 }) }),
      ];
      const sourceSheets = source === "live" ? topologySheets : topologySheets.map((row, i) => ({
        ...row, id: 181 + i, live_data_sheet_id: row.id,
        final_metrics: metrics({ qianchuanGmv: (i + 1) * 10, liveRevenue: 9999 }),
      }));
      const before = structuredClone({ topologySheets, sourceSheets });
      const tree = buildLiveChainTree({ source, topologySheets, sheets: sourceSheets });
      const stringTree = buildLiveChainTree({ source,
        topologySheets: topologySheets.map(row => ({ ...row, business_date: businessDate })),
        sheets: sourceSheets.map(row => ({ ...row, business_date: businessDate })),
      });
      assert.deepEqual(tree, stringTree);
      assert.equal(tree.accounts.length, 1);
      assert.equal(tree.accounts[0].dates.length, 1);
      const date = tree.accounts[0].dates[0];
      assert.equal(date.businessDate, businessDate);
      assert.equal(date.chains.length, 1);
      const [chain] = date.chains;
      assert.equal(chain.topologyStatus, "confirmed");
      assert.equal(chain.startMinute, 1320);
      assert.equal(chain.endMinute, 1560);
      assert.equal(chain.hostSessions.length, 1);
      assert.deepEqual(chain.segments.map(row => row.topologyLiveSheetId), [81, 82]);
      assert.deepEqual(chain.segments.map(row => row.predecessorLiveSheetId), [null, 81]);
      assert.deepEqual(chain.segments.map(row => row.sourceSheetId), source === "live" ? [81, 82] : [181, 182]);
      assert.equal(chain.metrics[source === "live" ? "liveRevenue" : "qianchuanGmv"].value, source === "live" ? 300 : 30);
      assert.equal(chain.metrics[source === "live" ? "qianchuanGmv" : "liveRevenue"], undefined);
      assert.deepEqual({ topologySheets, sourceSheets }, before);
    });
  }
}

test("身份未确认场次保留证据，不与同名主播自动合并", () => {
  const tree = buildLiveChainTree({
    source: "live",
    sheets: [
      sheet({ id: 1, streamer_id: null, host_name: "小李", start_minute: 600, end_minute: 720 }),
      sheet({ id: 2, predecessor_sheet_id: 1, streamer_id: null, host_name: "小李", start_minute: 720, end_minute: 840 }),
    ],
  });

  const chain = tree.accounts[0].dates[0].chains[0];
  assert.equal(chain.coverage.identity_unresolved, 2);
  assert.equal(chain.hostSessions.length, 2);
  assert.equal(chain.hostSessions[0].identityStatus, "identity_unresolved");
});
