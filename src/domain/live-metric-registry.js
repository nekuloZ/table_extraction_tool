const { METRIC_DEFINITIONS } = require("./metric-definitions");
const { createMetricRegistry } = require("./metric-registry");

const LIVE_INPUT_MODULES = new Set(["core", "raw-only", "realtime"]);

const LIVE_METRIC_REGISTRY = createMetricRegistry({
  domain: "live",
  schemaVersion: "live-v1",
  definitions: METRIC_DEFINITIONS,
  inputMetricKeys: METRIC_DEFINITIONS.filter((definition) =>
    LIVE_INPUT_MODULES.has(definition.module)
  ).map((definition) => definition.key),
  calculatedMetricKeys: METRIC_DEFINITIONS.filter((definition) =>
    ["derived", "performance", "hourly"].includes(definition.module)
  ).map((definition) => definition.key),
  completionRequiredKeys: METRIC_DEFINITIONS.filter(
    (definition) => definition.module === "core"
  ).map((definition) => definition.key),
});

module.exports = {
  LIVE_METRIC_REGISTRY,
};
