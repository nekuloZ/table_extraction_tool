function object(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function value(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function metricVersionBaseMetrics(version) {
  const direct = object(value(version, "base_metrics"));
  if (Object.keys(direct).length) return direct;
  const versionData = object(value(version, "version_data"));
  return object(versionData.baseMetrics || versionData.rawMetrics);
}

function hasSheetMetricValues(sheet) {
  return [
    "raw_metrics",
    "normalized_metrics",
    "calculated_metrics",
    "final_metrics",
    "manual_overrides",
  ].some((field) => Object.keys(object(value(sheet, field))).length > 0);
}

function hasMetricInputVersion(version) {
  const versionData = object(value(version, "version_data"));
  const inputVersionId = Number(
    value(version, "input_version_id") ?? versionData.sourceInputVersionId
  );
  return Number.isInteger(inputVersionId) && inputVersionId > 0;
}

/**
 * A live-context edit marks a sheet as having an actual occurrence, even when
 * no OCR, plugin, or manual metric input exists yet. In that state recalculating
 * is intentionally a no-op: there is no metric baseline to derive from.
 *
 * Do not use `has_actual_input` here. It records the actual occurrence context,
 * not exclusively metric input. Existing metric values or a source input version
 * remain evidence that a missing immutable baseline is unsafe and must be
 * reported instead of silently skipped.
 */
function isMetricRecalculationNoop({ sheet, version } = {}) {
  return !hasSheetMetricValues(sheet) && !hasMetricInputVersion(version);
}

module.exports = {
  hasMetricInputVersion,
  hasSheetMetricValues,
  isMetricRecalculationNoop,
  metricVersionBaseMetrics,
};
