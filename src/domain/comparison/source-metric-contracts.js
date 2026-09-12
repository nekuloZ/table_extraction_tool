const { LIVE_METRIC_REGISTRY } = require("../live-metric-registry");
const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("../qianchuan-metric-definitions");
const {
  deriveQianchuanHourlyValues,
  QIANCHUAN_HOURLY_METRIC_SOURCES,
} = require("../qianchuan-hourly-metrics");
const { numericValue } = require("../live-data-sheet-metrics");
const { ratioCalculation, calculationState, CALCULATION_STATUS } = require("../calculation-semantics");

const COMPARISON_SOURCES = Object.freeze(["live", "qianchuan"]);

// 直播对比只消费直播数据单自己的字段。消耗和 ROI 在直播数据单内有原生记录时，
// 仍属于直播来源；绝不通过千川数据单补值。
const LIVE_ADDITIVE_KEYS = Object.freeze([
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "cumulativeViewers",
  "exposureCount",
  "qianchuanSpend",
]);
const LIVE_LATEST_KEYS = Object.freeze(["onlineViewers"]);

const QIANCHUAN_ADDITIVE_KEYS = Object.freeze([
  "qianchuanSpend",
  "qianchuanGmv",
  "qianchuanTotalPaidAmount",
  "qianchuanNetRevenue",
  "qianchuanNetPaidAmount",
  "qianchuanTotalDealOrders",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanRefundOrders1h",
  "qianchuanLiveRefundAmount",
  "qianchuanExposureCount",
  "qianchuanViewers",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanComments",
  "qianchuanShares",
  "qianchuanTips",
  "qianchuanCouponAmount",
  "qianchuanPlatformSubsidy",
  "qianchuanPreSaleEstimate",
]);
const QIANCHUAN_LATEST_KEYS = Object.freeze(["qianchuanOnlineViewers"]);

// One dependency/formula definition for both legacy values and quality-aware values.
const LIVE_RATIOS = Object.freeze({
  revenuePerThousandViews: ["liveRevenue", "cumulativeViewers", 1000],
  gmvAverageOrderValue: ["liveRevenue", "dealPeople"],
  averageOrderValue: ["netRevenue", "dealPeople"],
  returnRate: ["refundAmount", "liveRevenue", 100],
  viewConversionRate: ["dealPeople", "cumulativeViewers", 100],
  exposureEntryRate: ["cumulativeViewers", "exposureCount", 100],
  paymentRoi: ["liveRevenue", "qianchuanSpend"],
  netRevenueRoi: ["netRevenue", "qianchuanSpend"],
  costPerThousandExposure: ["qianchuanSpend", "exposureCount", 1000],
});
const QIANCHUAN_RATIOS = Object.freeze({
  qianchuanPaymentRoi: ["qianchuanGmv", "qianchuanSpend"],
  qianchuanNetRevenueRoi: ["qianchuanNetRevenue", "qianchuanSpend"],
  qianchuanGpm: ["qianchuanGmv", "qianchuanViewers", 1000],
  qianchuanCostPerThousandExposure: ["qianchuanSpend", "qianchuanExposureCount", 1000],
  qianchuanRefundRate1h: ["qianchuanRefundAmount1h", "qianchuanGmv", 100],
  qianchuanLiveRefundRate: ["qianchuanLiveRefundAmount", "qianchuanGmv", 100],
  qianchuanExposureViewRate: ["qianchuanViewers", "qianchuanExposureCount", 100],
  qianchuanViewConversionRate: ["qianchuanTotalDealOrders", "qianchuanViewers", 100],
  qianchuanProductClickRate: ["qianchuanProductClicks", "qianchuanProductExposure", 100],
  qianchuanFanConversionRate: ["qianchuanNewFans", "qianchuanViewers", 100],
  qianchuanShareRate: ["qianchuanShares", "qianchuanViewers", 100],
  qianchuanAverageOrderValue: ["qianchuanGmv", "qianchuanTotalDealOrders"],
  qianchuanNetAverageOrderValue: ["qianchuanNetRevenue", "qianchuanNetDealOrders"],
  qianchuanTotalOrderCost: ["qianchuanSpend", "qianchuanTotalDealOrders"],
  qianchuanNetOrderCost: ["qianchuanSpend", "qianchuanNetDealOrders"],
});
const LIVE_HOURLY_SOURCES = Object.freeze({
  hourlyExposure: "exposureCount", hourlyViewers: "cumulativeViewers",
  hourlyOrders: "dealItems", hourlyOrderPeople: "dealPeople",
  hourlyGmv: "liveRevenue", hourlyNetRevenue: "netRevenue", hourlySpend: "qianchuanSpend",
});

function assertSource(source) {
  if (!COMPARISON_SOURCES.includes(source)) {
    throw new Error(`未知对比数据来源: ${source}`);
  }
}

function getField(sheet, snake, camel = snake) {
  return sheet?.[snake] ?? sheet?.[camel];
}

function finalMetricsOf(sheet) {
  const metrics = getField(sheet, "final_metrics", "finalMetrics");
  return metrics && typeof metrics === "object" ? metrics : {};
}

function metricDefinition(source, key) {
  if (source === "live") {
    return LIVE_METRIC_REGISTRY.metricDefinitionMap[key] || null;
  }
  return QIANCHUAN_METRIC_DEFINITION_MAP[key] || null;
}

function metric(key, value, source) {
  const definition = metricDefinition(source, key) || {};
  return {
    label: definition.label || key,
    kind: definition.kind || "counter",
    value,
  };
}

function rounded(value) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function ratio(numerator, denominator, multiplier = 1) {
  return ratioCalculation({
    numerator,
    denominator,
    multiplier,
    round: rounded,
  }).value;
}

function absoluteEndKey(sheet) {
  const date = String(getField(sheet, "business_date", "businessDate") || "").slice(0, 10);
  const startOfDay = Date.parse(`${date}T00:00:00Z`);
  const endMinute = Number(getField(sheet, "end_minute", "endMinute"));
  if (!Number.isFinite(startOfDay) || !Number.isFinite(endMinute)) return -Infinity;
  return startOfDay + endMinute * 60_000;
}

function sourceMetricKeys(source) {
  assertSource(source);
  if (source === "live") {
    return Object.keys(LIVE_METRIC_REGISTRY.metricDefinitionMap);
  }
  return Object.keys(QIANCHUAN_METRIC_DEFINITION_MAP);
}

function readFinalSourceMetrics(source, sheet, { strict = false } = {}) {
  assertSource(source);
  const finalMetrics = finalMetricsOf(sheet);
  const result = {};

  for (const key of sourceMetricKeys(source)) {
    const raw = finalMetrics[key]?.value ?? finalMetrics[key];
    const value = strict ? qualityNumericValue(raw) : numericValue(raw);
    if (Number.isFinite(value)) result[key] = metric(key, value, source);
  }
  return result;
}

function addMetrics(source, sheets, keys) {
  const totals = {};
  const present = new Set();

  for (const sheet of sheets) {
    const values = readFinalSourceMetrics(source, sheet);
    for (const key of keys) {
      const value = numericValue(values[key]?.value);
      if (!Number.isFinite(value)) continue;
      totals[key] = (totals[key] || 0) + value;
      present.add(key);
    }
  }

  return Object.fromEntries(
    [...present].map((key) => [key, metric(key, rounded(totals[key]), source)])
  );
}

function latestMetrics(source, sheets, keys) {
  const latest = {};
  const latestKeys = {};

  for (const sheet of sheets) {
    const values = readFinalSourceMetrics(source, sheet);
    const sortKey = absoluteEndKey(sheet);
    for (const key of keys) {
      const value = numericValue(values[key]?.value);
      if (!Number.isFinite(value) || sortKey < (latestKeys[key] ?? -Infinity)) {
        continue;
      }
      latestKeys[key] = sortKey;
      latest[key] = metric(key, value, source);
    }
  }

  return latest;
}

function deriveLiveMetrics(base, durationMinutes) {
  const value = (key) => numericValue(base[key]?.value);
  const liveRevenue = value("liveRevenue");
  const refundAmount = value("refundAmount");
  const netRevenue =
    Number.isFinite(liveRevenue) && Number.isFinite(refundAmount)
      ? rounded(liveRevenue - refundAmount)
      : null;
  const derived = {};
  const set = (key, result) => {
    if (Number.isFinite(result)) derived[key] = metric(key, result, "live");
  };

  set("netRevenue", netRevenue);
  for (const [key, [numerator, denominator, multiplier]] of Object.entries(LIVE_RATIOS)) {
    set(key, ratio(numerator === "netRevenue" ? netRevenue : value(numerator), value(denominator), multiplier));
  }

  const hours = Number(durationMinutes) / 60;
  if (Number.isFinite(hours) && hours > 0) {
    for (const [key, baseKey] of Object.entries(LIVE_HOURLY_SOURCES)) {
      const baseValue = baseKey === "netRevenue" ? netRevenue : value(baseKey);
      if (Number.isFinite(baseValue)) set(key, rounded(baseValue / hours));
    }
  }

  return derived;
}

function deriveQianchuanMetrics(base, durationMinutes = 0) {
  const value = (key) => numericValue(base[key]?.value);
  const derived = {};
  const set = (key, result) => {
    if (Number.isFinite(result)) derived[key] = metric(key, result, "qianchuan");
  };

  for (const [key, [numerator, denominator, multiplier]] of Object.entries(QIANCHUAN_RATIOS)) {
    set(key, ratio(value(numerator), value(denominator), multiplier));
  }

  for (const [key, value] of Object.entries(
    deriveQianchuanHourlyValues(base, durationMinutes)
  )) {
    set(key, value);
  }
  return derived;
}

function durationMinutes(sheet) {
  const start = Number(getField(sheet, "start_minute", "startMinute"));
  const end = Number(getField(sheet, "end_minute", "endMinute"));
  return Number.isFinite(start) && Number.isFinite(end) && end > start
    ? end - start
    : 0;
}

function aggregateSourceMetrics(source, sheets = []) {
  assertSource(source);
  const includedSheets = sheets.filter((sheet) => String(sheet?.status || "") === "completed");
  const duration = includedSheets.reduce(
    (total, sheet) => total + durationMinutes(sheet),
    0
  );
  const additiveKeys =
    source === "live" ? LIVE_ADDITIVE_KEYS : QIANCHUAN_ADDITIVE_KEYS;
  const latestKeys =
    source === "live" ? LIVE_LATEST_KEYS : QIANCHUAN_LATEST_KEYS;
  const base = {
    ...addMetrics(source, includedSheets, additiveKeys),
    ...latestMetrics(source, includedSheets, latestKeys),
  };
  const derived =
    source === "live"
      ? deriveLiveMetrics(base, duration)
      : deriveQianchuanMetrics(base, duration);

  return {
    source,
    durationMinutes: duration,
    metrics: { ...base, ...derived },
  };
}

function confirmedUniqueSheets(sheets) {
  const seen = new Set();
  return sheets.filter(sheet => {
    if (sheet?.status !== "completed") return false;
    // Missing IDs are not an identity; don't collapse unrelated anonymous inputs.
    if (sheet.id == null) return true;
    const id = String(sheet.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function qualityNumericValue(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  return numericValue(value);
}

function knownDuration(sheet) {
  const start = qualityNumericValue(getField(sheet, "start_minute", "startMinute"));
  const end = qualityNumericValue(getField(sheet, "end_minute", "endMinute"));
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? end - start : null;
}

function qualityValue({ value, validSources, expectedSources, aggregation,
  partialValue = null, missingReason = "missing_dependency", failureReason = "non_finite_result" }) {
  const complete = expectedSources > 0 &&
    (aggregation === "latest_valid" ? validSources > 0 : validSources === expectedSources);
  const usable = complete && Number.isFinite(value);
  return {
    value: usable ? value : null,
    partialValue: !complete && Number.isFinite(partialValue) ? partialValue : null,
    completeness: complete ? "complete" : validSources ? "partial" : "missing",
    coverage: { validSources, expectedSources },
    aggregation,
    calculationState: usable ? calculationState(CALCULATION_STATUS.COMPUTED)
      : complete ? calculationState(CALCULATION_STATUS.NOT_COMPUTABLE, failureReason)
      : calculationState(CALCULATION_STATUS.WAITING_INPUT, expectedSources ? missingReason : "no_confirmed_sources"),
  };
}

// No API is switched here. Callers must carry null values and quality together.
function aggregateSourceMetricsWithQuality(source, sheets = []) {
  assertSource(source);
  const rows = confirmedUniqueSheets(sheets);
  const values = rows.map(row => readFinalSourceMetrics(source, row, { strict: true }));
  const durations = rows.map(knownDuration);
  const expectedSources = rows.length;
  const durationQuality = qualityValue({
    value: durations.reduce((sum, duration) => sum + (duration ?? 0), 0),
    validSources: durations.filter(Number.isFinite).length, expectedSources,
    aggregation: "sum", missingReason: "missing_duration",
  });
  const duration = durationQuality.value;
  const additiveKeys = source === "live" ? LIVE_ADDITIVE_KEYS : QIANCHUAN_ADDITIVE_KEYS;
  const latestKeys = source === "live" ? LIVE_LATEST_KEYS : QIANCHUAN_LATEST_KEYS;
  const result = {};
  for (const key of [...additiveKeys, ...latestKeys]) {
    const latest = latestKeys.includes(key);
    let total = 0, validSources = 0, latestValue = null, latestEnd = -Infinity;
    values.forEach((metrics, index) => {
      const value = metrics[key]?.value;
      if (!Number.isFinite(value)) return;
      validSources += 1;
      total += value;
      if (latest) {
        const end = absoluteEndKey(rows[index]);
        if (end >= latestEnd) { latestEnd = end; latestValue = value; }
      }
    });
    result[key] = { ...metric(key, null, source), ...qualityValue({
      value: latest ? latestValue : rounded(total), validSources, expectedSources,
      aggregation: latest ? "latest_valid" : "sum",
      partialValue: !latest && validSources ? rounded(total) : null,
    }) };
  }
  const derived = source === "live" ? deriveLiveMetrics(result, duration) : deriveQianchuanMetrics(result, duration);
  if (source === "live") {
    let validSources = 0, revenue = 0, refund = 0;
    for (const metrics of values) {
      if (!Number.isFinite(metrics.liveRevenue?.value) || !Number.isFinite(metrics.refundAmount?.value)) continue;
      validSources += 1;
      revenue += metrics.liveRevenue.value;
      refund += metrics.refundAmount.value;
    }
    // Same formula and aggregate rounding as complete samples, on paired sources only.
    const partialNet = deriveLiveMetrics({
      liveRevenue: { value: rounded(revenue) }, refundAmount: { value: rounded(refund) },
    }, null).netRevenue?.value;
    result.netRevenue = { ...metric("netRevenue", null, source), ...qualityValue({
      value: derived.netRevenue?.value, validSources, expectedSources, aggregation: "paired_sum",
      partialValue: validSources ? partialNet : null,
    }) };
  }
  const ratios = source === "live" ? LIVE_RATIOS : QIANCHUAN_RATIOS;
  const hourly = source === "live" ? LIVE_HOURLY_SOURCES : QIANCHUAN_HOURLY_METRIC_SOURCES;
  const metricDependencies = sourceMetricDependencies(source);
  for (const key of [...Object.keys(ratios), ...Object.keys(hourly)]) {
    const isHourly = Object.hasOwn(hourly, key);
    const dependencyKeys = isHourly ? [hourly[key]] : ratios[key].slice(0, 2);
    const nativeKeys = metricDependencies[key].filter(dependency => dependency !== "durationMinutes");
    let validSources = 0;
    values.forEach((metrics, index) => {
      if (nativeKeys.every(dependency => Number.isFinite(metrics[dependency]?.value)) &&
          (!isHourly || Number.isFinite(durations[index]))) validSources += 1;
    });
    const missingMetrics = dependencyKeys.some(dependency => result[dependency].completeness !== "complete");
    const denominator = isHourly ? duration : result[ratios[key][1]]?.value;
    result[key] = { ...metric(key, null, source), ...qualityValue({
      value: derived[key]?.value, validSources, expectedSources, aggregation: "derived",
      missingReason: isHourly && !missingMetrics && duration === null ? "missing_duration" : "missing_dependency",
      failureReason: denominator === 0 ? "zero_denominator" : "non_finite_result",
    }) };
    if (result[key].calculationState.status !== CALCULATION_STATUS.COMPUTED) {
      result[key].calculationState.dependencyKeys = isHourly ? [...nativeKeys, "durationMinutes"] : nativeKeys;
    }
  }
  return { source, durationMinutes: duration, durationQuality, metrics: result };
}

// Compact evidence uses the same native dependencies as aggregation, never another formula.
function sourceMetricDependencies(source) {
  assertSource(source);
  const additive = source === "live" ? LIVE_ADDITIVE_KEYS : QIANCHUAN_ADDITIVE_KEYS;
  const latest = source === "live" ? LIVE_LATEST_KEYS : QIANCHUAN_LATEST_KEYS;
  const ratios = source === "live" ? LIVE_RATIOS : QIANCHUAN_RATIOS;
  const hourly = source === "live" ? LIVE_HOURLY_SOURCES : QIANCHUAN_HOURLY_METRIC_SOURCES;
  const expand = keys => [...new Set(keys.flatMap(key => source === "live" && key === "netRevenue"
    ? ["liveRevenue", "refundAmount"] : [key]))];
  return { ...Object.fromEntries([...additive, ...latest].map(key => [key, [key]])),
    ...(source === "live" ? {netRevenue: expand(["netRevenue"])} : {}),
    ...Object.fromEntries(Object.entries(ratios).map(([key, deps]) => [key, expand(deps.slice(0, 2))])),
    ...Object.fromEntries(Object.entries(hourly).map(([key, base]) => [key, [...expand([base]), "durationMinutes"]])),
    durationMinutes: ["durationMinutes"], effectiveDays: [],
  };
}

function sourceMetricEvidence(source, sheet) {
  const values = readFinalSourceMetrics(source, sheet, {strict: true});
  const native = source === "live" ? [...LIVE_ADDITIVE_KEYS, ...LIVE_LATEST_KEYS]
    : [...QIANCHUAN_ADDITIVE_KEYS, ...QIANCHUAN_LATEST_KEYS];
  return {missingFields: native.filter(key => !Number.isFinite(values[key]?.value)),
    durationMissing: knownDuration(sheet) === null};
}

module.exports = {
  sourceMetricDependencies,
  sourceMetricEvidence,
  COMPARISON_SOURCES,
  LIVE_ADDITIVE_KEYS,
  LIVE_LATEST_KEYS,
  QIANCHUAN_ADDITIVE_KEYS,
  QIANCHUAN_LATEST_KEYS,
  aggregateSourceMetrics,
  aggregateSourceMetricsWithQuality,
  assertSource,
  deriveLiveMetrics,
  deriveQianchuanMetrics,
  readFinalSourceMetrics,
  sourceMetricKeys,
};
