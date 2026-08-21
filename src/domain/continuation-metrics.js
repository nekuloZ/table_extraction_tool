function rounded(value) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function hasMetricValue(metric) {
  return metric?.value !== null && metric?.value !== undefined;
}

function hasContinuationValueRegression(
  currentMetrics,
  predecessorMetrics,
  cumulativeMetricKeys
) {
  for (const key of cumulativeMetricKeys) {
    const current = currentMetrics?.[key];
    const predecessor = predecessorMetrics?.[key];
    if (!hasMetricValue(current) || !hasMetricValue(predecessor)) {
      continue;
    }
    if (predecessor.value > current.value) {
      return true;
    }
  }
  return false;
}

function validateContinuationMetrics(
  currentMetrics,
  predecessorMetrics,
  cumulativeMetricKeys,
  { isContinuation = false } = {}
) {
  if (!isContinuation) return { valid: true, warnings: [] };
  const missingKeys = [];
  const regressedKeys = [];
  for (const key of cumulativeMetricKeys) {
    const current = currentMetrics?.[key];
    const predecessor = predecessorMetrics?.[key];
    // 不同采集版本可能尚未提供某个非核心累计字段。两场都没有该字段时，
    // 它不属于这条链的已采集累计集合；但一旦任一场给出了值，另一场缺失就
    // 不能静默跳过扣减。
    if (!hasMetricValue(current) && !hasMetricValue(predecessor)) continue;
    if (!hasMetricValue(current) || !hasMetricValue(predecessor)) {
      missingKeys.push(key);
      continue;
    }
    if (predecessor.value > current.value) regressedKeys.push(key);
  }
  if (!missingKeys.length && !regressedKeys.length) {
    return { valid: true, warnings: [] };
  }
  const warning = missingKeys.length
    ? {
        code: "continuation_cumulative_metric_missing",
        metricKeys: missingKeys,
        message: "接播累计指标不完整，不能进行部分扣减，请补齐当前场与前序场来源值",
      }
    : {
        code: "continuation_cumulative_metric_regressed",
        metricKeys: regressedKeys,
        message: "接播累计指标小于前序值，不能进行部分扣减，请人工核查来源数据",
      };
  return { valid: false, warnings: [warning] };
}

function applyContinuationDelta(
  currentMetrics,
  predecessorMetrics,
  cumulativeMetricKeys,
  { isContinuation = false, round = rounded } = {}
) {
  if (!isContinuation) return [];
  const validation = validateContinuationMetrics(
    currentMetrics,
    predecessorMetrics,
    cumulativeMetricKeys,
    { isContinuation }
  );
  if (!validation.valid) return validation.warnings;

  const warnings = [];
  for (const [key, current] of Object.entries(currentMetrics || {})) {
    if (!cumulativeMetricKeys.has(key)) continue;
    const predecessor = predecessorMetrics?.[key];
    if (!hasMetricValue(current) || !hasMetricValue(predecessor)) continue;

    current.value = round(current.value - predecessor.value);
    if (current.value < 0) {
      warnings.push({
        code: "negative_continuation_delta",
        metricKey: key,
        message: `${current.label || key}接播扣减后为负数，请人工确认`,
      });
    }
  }
  return warnings;
}

module.exports = {
  applyContinuationDelta,
  hasContinuationValueRegression,
  validateContinuationMetrics,
};
