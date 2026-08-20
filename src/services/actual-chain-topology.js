const {
  buildTopologyChains,
  normalizeSheet,
} = require("./comparison/live-chain-model");

function readField(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function topologyScopeFromRows({ rows = [], root, override = null } = {}) {
  const rootId = Number(readField(root, "id"));
  if (!Number.isInteger(rootId) || rootId <= 0) {
    return {
      topologyStatus: "topology_unconfirmed",
      chainRows: [],
      affectedRows: [],
      predecessor: null,
    };
  }
  const byId = new Map();
  for (const row of rows) {
    const id = Number(readField(row, "id"));
    if (Number.isInteger(id) && id > 0) byId.set(id, row);
  }
  const rootRow = { ...root, ...override };
  const normalizedRoot = normalizeSheet("live", rootRow);
  const rootIsNotStarted = normalizedRoot.occurrenceState === "not_started";
  // 本次提交的根节点在写入前也必须参与命令期拓扑，避免等写入后再找前序。
  // 未开播场次例外：它不属于实际直播链，下一场要作为新的链首重新计算。
  if (!rootIsNotStarted) {
    byId.set(rootId, { ...rootRow, has_actual_input: true });
  }
  const chains = buildTopologyChains(
    [...byId.values()].map((row) => normalizeSheet("live", row))
  );
  if (rootIsNotStarted) {
    const following = chains.filter((item) => {
      const first = item.sheets[0];
      return (
        first &&
        first.roomId === normalizedRoot.roomId &&
        first.roomName === normalizedRoot.roomName &&
        first.accountName === normalizedRoot.accountName &&
        first.startAtMinute === normalizedRoot.endAtMinute
      );
    });
    if (following.length === 1 && following[0].topologyStatus === "confirmed") {
      const followingRows = following[0].sheets
        .map((sheet) => byId.get(Number(sheet.sourceSheetId)))
        .filter(Boolean);
      return {
        topologyStatus: "confirmed",
        chainRows: [root, ...followingRows],
        affectedRows: [root, ...followingRows],
        predecessor: null,
      };
    }
    return {
      topologyStatus: following.length > 1 ? "topology_unconfirmed" : "confirmed",
      chainRows: [root],
      affectedRows: [root],
      predecessor: null,
    };
  }
  const chain = chains.find((item) =>
    item.sheets.some((sheet) => Number(sheet.sourceSheetId) === rootId)
  );
  if (!chain) {
    return {
      topologyStatus: "topology_unconfirmed",
      chainRows: [root],
      affectedRows: [root],
      predecessor: null,
    };
  }
  const chainRows = chain.sheets
    .map((sheet) => byId.get(Number(sheet.sourceSheetId)))
    .filter(Boolean);
  const rootIndex = chainRows.findIndex((row) => Number(readField(row, "id")) === rootId);
  if (chain.topologyStatus !== "confirmed" || rootIndex === -1) {
    return {
      topologyStatus: "topology_unconfirmed",
      chainRows,
      affectedRows: [root],
      predecessor: null,
    };
  }
  return {
    topologyStatus: "confirmed",
    chainRows,
    affectedRows: chainRows.slice(rootIndex),
    predecessor: rootIndex > 0 ? chainRows[rootIndex - 1] : null,
  };
}

async function loadActualTopologyScope(repository, rootSheetId, { override = null } = {}) {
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
    ? await repository.listActualTopologyCandidates(readField(root, "business_date"))
    : [root];
  return topologyScopeFromRows({ rows: candidates, root, override });
}

async function resolveActualTopologyLockIds({ repository, sheetId, override = null } = {}) {
  const scope = await loadActualTopologyScope(repository, sheetId, { override });
  return [...new Set(scope.chainRows.map((row) => Number(readField(row, "id"))).filter(Number.isInteger))];
}

module.exports = {
  loadActualTopologyScope,
  resolveActualTopologyLockIds,
  topologyScopeFromRows,
};
