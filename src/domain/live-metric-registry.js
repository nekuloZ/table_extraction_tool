const { METRIC_DEFINITIONS } = require("./metric-definitions");
const { createMetricRegistry } = require("./metric-registry");

// OCR 仍可保留完整原文指标，但数据单只公开真实插件来源和可复算的字段。
const LIVE_SHEET_METRIC_DEFINITIONS = METRIC_DEFINITIONS.filter(
  (definition) =>
    definition.module !== "raw-only" && definition.sheetVisible !== false
);
const LIVE_INPUT_MODULES = new Set(["core", "realtime"]);

const LIVE_METRIC_REGISTRY = createMetricRegistry({
  domain: "live",
  schemaVersion: "live-v1",
  definitions: LIVE_SHEET_METRIC_DEFINITIONS,
  inputMetricKeys: LIVE_SHEET_METRIC_DEFINITIONS.filter((definition) =>
    LIVE_INPUT_MODULES.has(definition.module)
  ).map((definition) => definition.key),
  calculatedMetricKeys: LIVE_SHEET_METRIC_DEFINITIONS.filter((definition) =>
    ["derived", "performance", "hourly"].includes(definition.module)
  ).map((definition) => definition.key),
  completionRequiredKeys: LIVE_SHEET_METRIC_DEFINITIONS.filter(
    (definition) => definition.module === "core"
  ).map((definition) => definition.key),
});

module.exports = {
  LIVE_SHEET_METRIC_DEFINITIONS,
  LIVE_METRIC_REGISTRY,
};
