const { topologyScopeFromRows } = require("./actual-chain-topology");

function actualTopologyRow(row = {}) {
  const occurrenceState = row.occurrence_state ?? row.occurrenceState;
  const hasActualInput = row.has_actual_input ?? row.hasActualInput;
  // 生产仓库从父直播单联接这两个字段。内存仓库和旧行没有它们时，
  // 仅把非 not_started 的千川单视作可参与其自身累计链的已发生场次。
  return {
    ...row,
    occurrence_state:
      occurrenceState ?? (String(row.status || "") === "not_started" ? "not_started" : "recorded"),
    has_actual_input: hasActualInput ?? String(row.status || "") !== "not_started",
  };
}

// 千川单不再由排班直接组成链。它沿唯一父直播实际场次的时间拓扑，
// 但前序指标始终由千川单自身提供。
async function loadQianchuanTopologyScope(repository, rootSheetId) {
  const root = await repository.getSheet(rootSheetId);
  if (!root) {
    return {
      topologyStatus: "topology_unconfirmed",
      chainRows: [],
      affectedRows: [],
      predecessor: null,
    };
  }
  const candidates = repository.listActualTopologyCandidates
    ? await repository.listActualTopologyCandidates(root.business_date)
    : repository.listContinuationCandidates
      ? await repository.listContinuationCandidates(root.business_date)
      : [root];
  return topologyScopeFromRows({
    rows: candidates.map(actualTopologyRow),
    root: actualTopologyRow(root),
  });
}

function qianchuanTopologyFromRows({ rows = [], root } = {}) {
  return topologyScopeFromRows({
    rows: rows.map(actualTopologyRow),
    root: actualTopologyRow(root),
  });
}

module.exports = {
  loadQianchuanTopologyScope,
  qianchuanTopologyFromRows,
};
