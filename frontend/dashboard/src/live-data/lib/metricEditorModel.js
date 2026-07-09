function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

const BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
  "onlineViewers",
];

const CUMULATIVE_METRIC_KEYS = new Set(
  BASE_METRIC_KEYS.filter((key) => key !== "onlineViewers")
);

function rounded(value) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function cloneMetric(metric, fallbackValue = null) {
  if (metric && typeof metric === "object" && !Array.isArray(metric)) {
    return { ...metric };
  }
  return { value: fallbackValue };
}

function metricValue(metrics = {}, key) {
  return finiteNumber(metrics?.[key]?.value);
}

function applySourceOverrides(sourceMetrics = {}, overrides = {}) {
  const result = {};
  for (const key of BASE_METRIC_KEYS) {
    if (sourceMetrics[key]) result[key] = cloneMetric(sourceMetrics[key]);
  }
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!BASE_METRIC_KEYS.includes(key)) continue;
    result[key] = {
      ...(result[key] || cloneMetric(sourceMetrics[key])),
      value,
    };
  }
  return result;
}

function deriveMetrics(metrics = {}, durationHours = 0) {
  const derived = {};
  const value = (key) =>
    key === "netRevenue"
      ? metricValue(derived, key)
      : metricValue(metrics, key);
  const from = (key) => cloneMetric(metrics[key]);
  const setRatio = (key, numerator, denominator, multiplier = 1) => {
    if (
      finiteNumber(numerator) === null ||
      finiteNumber(denominator) === null ||
      Number(denominator) === 0
    ) {
      return;
    }
    derived[key] = {
      ...from(key),
      value: rounded((Number(numerator) / Number(denominator)) * multiplier),
    };
  };

  const liveRevenue = value("liveRevenue");
  const refundAmount = value("refundAmount");
  if (liveRevenue !== null && refundAmount !== null) {
    derived.netRevenue = {
      label: "净成交金额",
      kind: "currency",
      value: rounded(liveRevenue - refundAmount),
    };
  }

  setRatio("revenuePerThousandViews", value("liveRevenue"), value("cumulativeViewers"), 1000);
  setRatio("gmvAverageOrderValue", value("liveRevenue"), value("dealPeople"));
  setRatio("averageOrderValue", value("netRevenue"), value("dealPeople"));
  setRatio("returnRate", value("refundAmount"), value("liveRevenue"), 100);
  setRatio("viewConversionRate", value("dealPeople"), value("cumulativeViewers"), 100);
  setRatio("exposureEntryRate", value("cumulativeViewers"), value("exposureCount"), 100);
  setRatio("paymentRoi", value("liveRevenue"), value("qianchuanSpend"));
  setRatio("netRevenueRoi", value("netRevenue"), value("qianchuanSpend"));

  if (durationHours > 0) {
    const hourlySources = {
      hourlyExposure: "exposureCount",
      hourlyViewers: "cumulativeViewers",
      hourlyOrders: "dealItems",
      hourlyOrderPeople: "dealPeople",
      hourlyGmv: "liveRevenue",
      hourlyNetRevenue: "netRevenue",
      hourlySpend: "qianchuanSpend",
    };
    for (const [targetKey, sourceKey] of Object.entries(hourlySources)) {
      const sourceValue = value(sourceKey);
      if (sourceValue !== null) {
        derived[targetKey] = {
          label: targetKey,
          value: rounded(sourceValue / durationHours),
        };
      }
    }
  }

  return derived;
}

function durationHours(sheet = {}) {
  const start = finiteNumber(sheet.startMinute);
  const end = finiteNumber(sheet.endMinute);
  if (start === null || end === null || end <= start) return 0;
  return (end - start) / 60;
}

function applyContinuationDelta(currentMetrics = {}, predecessorMetrics = {}) {
  const result = {};
  for (const [key, metric] of Object.entries(currentMetrics)) {
    result[key] = cloneMetric(metric);
  }
  if (!Object.keys(predecessorMetrics || {}).length) return result;

  const hasRegression = [...CUMULATIVE_METRIC_KEYS].some((key) => {
    const current = metricValue(result, key);
    const predecessor = metricValue(predecessorMetrics, key);
    return current !== null && predecessor !== null && predecessor > current;
  });
  if (hasRegression) return result;

  for (const key of CUMULATIVE_METRIC_KEYS) {
    const current = metricValue(result, key);
    const predecessor = metricValue(predecessorMetrics, key);
    if (current === null || predecessor === null) continue;
    result[key] = {
      ...result[key],
      value: rounded(current - predecessor),
    };
  }
  return result;
}

export function hasDraftOverride(draftOverrides = {}, key) {
  return Object.prototype.hasOwnProperty.call(draftOverrides || {}, key);
}

export function buildDraftFinalMetrics(
  sheet = {},
  draftOverrides = {},
  predecessor = null
) {
  const sourceMetrics = applySourceOverrides(
    sheet.normalizedMetrics || sheet.calculatedMetrics || {},
    draftOverrides
  );
  const predecessorSource = predecessor
    ? applySourceOverrides(
        predecessor.normalizedMetrics || predecessor.calculatedMetrics || {},
        predecessor.manualOverrides || {}
      )
    : null;
  const baseMetrics = sheet.predecessorSheetId
    ? applyContinuationDelta(sourceMetrics, predecessorSource)
    : sourceMetrics;

  return {
    ...baseMetrics,
    ...deriveMetrics(baseMetrics, durationHours(sheet)),
  };
}

export function buildNextDraftOverrides(
  draftOverrides = {},
  key,
  rawValue,
  calculatedValue
) {
  const next = { ...(draftOverrides || {}) };
  const inputValue = typeof rawValue === "string" ? rawValue.trim() : rawValue;
  const shouldClear =
    inputValue === "" || inputValue === null || inputValue === undefined;

  if (shouldClear) {
    delete next[key];
    return next;
  }

  const number = Number(inputValue);
  const calculatedNumber = finiteNumber(calculatedValue);
  if (!Number.isFinite(number) || number === calculatedNumber) {
    delete next[key];
    return next;
  }

  next[key] = number;
  return next;
}

export function buildPredecessorValue(predecessor = null, key) {
  if (!predecessor || !CUMULATIVE_METRIC_KEYS.has(key)) return null;
  return metricValue(
    applySourceOverrides(
      predecessor.normalizedMetrics || predecessor.calculatedMetrics || {},
      predecessor.manualOverrides || {}
    ),
    key
  );
}

export function buildMetricSourceLabel({ meta = {}, isAdjusted, isContinuation }) {
  if (meta.computed) return "自动";
  if (meta.manual) return "人工录入";
  if (isAdjusted) return "已修正";
  if (isContinuation) return "接播扣减";
  return "OCR";
}

export function buildMetricAuditSteps({
  normalizedValue,
  calculatedValue,
  predecessorValue,
  isContinuation,
  isAdjusted,
  isComputed,
  correctedSourceValue,
}) {
  const steps = [];

  if (finiteNumber(normalizedValue) !== null) {
    steps.push({
      label: isContinuation ? "OCR 累计值" : "OCR 识别值",
      value: normalizedValue,
    });
  }

  if (
    isAdjusted &&
    finiteNumber(correctedSourceValue) !== null &&
    finiteNumber(correctedSourceValue) !== finiteNumber(normalizedValue)
  ) {
    steps.push({
      label: isContinuation ? "修正累计值" : "修正识别值",
      value: correctedSourceValue,
    });
  }

  if (predecessorValue !== null && finiteNumber(predecessorValue) !== null) {
    steps.push({ label: "前序确认值", value: predecessorValue });
  }

  if (
    finiteNumber(calculatedValue) !== null &&
    (isContinuation || isAdjusted || isComputed)
  ) {
    steps.push({ label: "系统计算值", value: calculatedValue });
  }

  return steps;
}

export function buildMetricAuditModel({
  sheet = {},
  key,
  meta = {},
  draftOverrides,
  predecessor = null,
}) {
  const normalizedValue = sheet.normalizedMetrics?.[key]?.value;
  const calculatedValue =
    sheet.finalMetrics?.[key]?.value ?? sheet.calculatedMetrics?.[key]?.value;
  const isContinuation = Boolean(sheet.predecessorSheetId);
  const predecessorValue = buildPredecessorValue(predecessor, key);
  const isAdjusted = hasDraftOverride(draftOverrides, key);
  const correctedSourceValue = metricValue(
    applySourceOverrides(sheet.normalizedMetrics || {}, draftOverrides),
    key
  );

  return {
    normalizedValue,
    calculatedValue,
    correctedSourceValue,
    isContinuation,
    predecessorValue,
    isAdjusted,
    sourceLabel: buildMetricSourceLabel({ meta, isAdjusted, isContinuation }),
    auditSteps: buildMetricAuditSteps({
      normalizedValue,
      calculatedValue,
      predecessorValue,
      isContinuation,
      isAdjusted,
      isComputed: Boolean(meta.computed),
      correctedSourceValue,
    }),
  };
}
