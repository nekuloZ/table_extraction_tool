function round(value, digits = 6) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function compareSnapshots(current, previous) {
  if (!previous) return {};

  const comparison = {};
  const currentMetrics = current.metrics || {};
  const previousMetrics = previous.metrics || {};

  for (const [key, metric] of Object.entries(currentMetrics)) {
    const previousMetric = previousMetrics[key];
    if (!previousMetric) continue;
    if (!Number.isFinite(metric.value) || !Number.isFinite(previousMetric.value)) {
      continue;
    }

    const delta = round(metric.value - previousMetric.value);
    if (metric.kind === "ratio") {
      comparison[key] = {
        delta,
        growthRate: null,
        changeType: "percentage-point",
      };
      continue;
    }

    if (previousMetric.value === 0) {
      comparison[key] = {
        delta,
        growthRate: null,
        changeType: "new",
      };
      continue;
    }

    comparison[key] = {
      delta,
      growthRate: round(
        (delta / Math.abs(previousMetric.value)) * 100
      ),
      changeType: "growth",
    };
  }

  return comparison;
}

module.exports = {
  compareSnapshots,
  round,
};
