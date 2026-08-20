const {
  buildTopologyChains,
  normalizeSheet,
} = require("./comparison/live-chain-model");

function addDays(date, delta) {
  const value = new Date(`${String(date).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) throw new Error("实际链重算日期无效");
  value.setUTCDate(value.getUTCDate() + Number(delta || 0));
  return value.toISOString().slice(0, 10);
}

function inRequestedRange(sheet, startDate, endDate) {
  const date = String(sheet.businessDate || "");
  return date >= startDate && date <= endDate;
}

function sourceMetricsPresent(sheet) {
  const raw = sheet.rawSheet || {};
  const normalized = raw.normalized_metrics ?? raw.normalizedMetrics ?? {};
  const source = raw.raw_metrics ?? raw.rawMetrics ?? {};
  return Boolean(
    (normalized && typeof normalized === "object" && Object.keys(normalized).length) ||
      (source && typeof source === "object" && Object.keys(source).length)
  );
}

function occurrenceState(sheet) {
  return String(sheet?.occurrence_state ?? sheet?.occurrenceState ?? "").trim();
}

function chainSummary(chain, startDate, endDate) {
  const sheetIds = chain.sheets
    .map((sheet) => Number(sheet.sourceSheetId))
    .filter(Number.isInteger);
  const recorded = chain.sheets.every(
    (sheet) => sheet.occurrenceState === "recorded"
  );
  const hasInvalidSource = chain.sheets.some((sheet) => !sourceMetricsPresent(sheet));
  const reasons = [];
  if (chain.topologyStatus !== "confirmed") reasons.push("topology_unconfirmed");
  if (!recorded) reasons.push("chain_not_recorded");
  if (hasInvalidSource) reasons.push("source_metrics_missing");
  return {
    chainId: chain.chainId,
    topologyStatus: chain.topologyStatus,
    sheetIds,
    businessDates: [...new Set(chain.sheets.map((sheet) => sheet.businessDate))],
    intersectsRequestedRange: chain.sheets.some((sheet) =>
      inRequestedRange(sheet, startDate, endDate)
    ),
    status: reasons.length ? "skipped" : "ready",
    reason: reasons[0] || null,
    reasons,
  };
}

/**
 * Build the release-task plan from explicit actual data-sheet rows only.
 * The caller supplies one-day boundary rows so cross-midnight chains are
 * included; this module never reads schedule/predecessor legacy fields.
 */
function buildActualChainRebuildPlan({ rows = [], startDate, endDate } = {}) {
  const normalizedStart = String(startDate || "").slice(0, 10);
  const normalizedEnd = String(endDate || normalizedStart).slice(0, 10);
  if (!normalizedStart || !normalizedEnd || normalizedStart > normalizedEnd) {
    throw new Error("实际链重算日期范围无效");
  }
  // 该脚本只回放已经形成的实际数据。waiting/not_started 是排班或直播中
  // 的数据单，不能作为历史实际链的端点，更不能把相邻的 recorded 链误判为分叉。
  const recordedRows = rows.filter((row) => occurrenceState(row) === "recorded");
  const topologyChains = buildTopologyChains(
    recordedRows.map((row) => normalizeSheet("live", row))
  );
  const chains = topologyChains
    .map((chain) => chainSummary(chain, normalizedStart, normalizedEnd))
    .filter((chain) => chain.intersectsRequestedRange);
  const ready = chains.filter((chain) => chain.status === "ready");
  const skipped = chains.filter((chain) => chain.status === "skipped");
  return {
    startDate: normalizedStart,
    endDate: normalizedEnd,
    topologyRange: {
      startDate: addDays(normalizedStart, -1),
      endDate: addDays(normalizedEnd, 1),
    },
    inspectedSheetCount: rows.length,
    recordedSheetCount: recordedRows.length,
    excludedNonRecordedSheetCount: rows.length - recordedRows.length,
    chainCount: chains.length,
    readyChainCount: ready.length,
    skippedChainCount: skipped.length,
    chains,
    ready,
    skipped,
  };
}

module.exports = {
  addDays,
  buildActualChainRebuildPlan,
  occurrenceState,
  sourceMetricsPresent,
};
