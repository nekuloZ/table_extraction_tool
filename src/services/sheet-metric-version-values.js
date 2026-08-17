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

module.exports = {
  metricVersionBaseMetrics,
};
