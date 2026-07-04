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

function applyContinuationDelta(
  currentMetrics,
  predecessorMetrics,
  cumulativeMetricKeys,
  { isContinuation = false, forceContinuation = false, round = rounded } = {}
) {
  if (!isContinuation) return [];
  if (
    !forceContinuation &&
    hasContinuationValueRegression(
      currentMetrics,
      predecessorMetrics,
      cumulativeMetricKeys
    )
  ) {
    return [];
  }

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
};
