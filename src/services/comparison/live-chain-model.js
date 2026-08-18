const {
  aggregateSourceMetrics,
  assertSource,
  readFinalSourceMetrics,
} = require("../../domain/comparison/source-metric-contracts");

function getField(sheet, snake, camel = snake) {
  return sheet?.[snake] ?? sheet?.[camel];
}

function normalizeDate(value) {
  // pg returns PostgreSQL DATE columns as JavaScript Date instances. String(Date)
  // yields a locale-formatted weekday instead of the ISO business date, which
  // makes the absolute timeline invalid and hides every database-backed chain.
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  }
  return String(value || "").slice(0, 10);
}

function toInteger(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function absoluteMinute(date, minute) {
  const start = Date.parse(`${date}T00:00:00Z`);
  const offset = Number(minute);
  return Number.isFinite(start) && Number.isFinite(offset)
    ? Math.floor(start / 60_000) + offset
    : null;
}

function normalizeSheet(source, sheet) {
  const businessDate = normalizeDate(getField(sheet, "business_date", "businessDate"));
  const startMinute = Number(getField(sheet, "start_minute", "startMinute"));
  const endMinute = Number(getField(sheet, "end_minute", "endMinute"));
  const roomId = toInteger(getField(sheet, "room_id", "roomId"));
  const sourceSheetId = toInteger(getField(sheet, "id"));
  const streamerId = toInteger(getField(sheet, "streamer_id", "streamerId"));

  return {
    source,
    sourceSheetId,
    scheduleEntryId: toInteger(getField(sheet, "schedule_entry_id", "scheduleEntryId")),
    businessDate,
    roomId,
    roomName: String(
      getField(sheet, "room_name_snapshot", "roomNameSnapshot") ||
        getField(sheet, "room_name", "roomName") ||
        ""
    ),
    accountName: String(getField(sheet, "account_name", "accountName") || ""),
    hostName: String(getField(sheet, "host_name", "hostName") || ""),
    streamerId,
    startMinute,
    endMinute,
    startAtMinute: absoluteMinute(businessDate, startMinute),
    endAtMinute: absoluteMinute(businessDate, endMinute),
    predecessorSheetId: toInteger(
      getField(sheet, "predecessor_sheet_id", "predecessorSheetId")
    ),
    liveDataSheetId: toInteger(
      getField(sheet, "live_data_sheet_id", "liveDataSheetId")
    ),
    status: String(getField(sheet, "status") || "pending"),
    metrics: readFinalSourceMetrics(source, sheet),
    rawSheet: sheet,
  };
}

function coverageStatus(sheet) {
  if (sheet.status === "missing_source") return "missing_source";
  if (sheet.status === "completed") {
    return Object.keys(sheet.metrics).length > 0 ? "included" : "needs_review";
  }
  if (sheet.status === "needs_review") return "needs_review";
  if (["pending", "processing", "waiting_predecessor"].includes(sheet.status)) {
    return "pending";
  }
  return "pending";
}

function sourceSheetOutput(sheet) {
  return {
    source: sheet.source,
    sourceSheetId: sheet.sourceSheetId,
    scheduleEntryId: sheet.scheduleEntryId,
    businessDate: sheet.businessDate,
    roomId: sheet.roomId,
    roomName: sheet.roomName,
    accountName: sheet.accountName,
    hostName: sheet.hostName,
    streamerId: sheet.streamerId,
    startMinute: sheet.startMinute,
    endMinute: sheet.endMinute,
    predecessorSheetId: sheet.sourcePredecessorSheetId,
    topologyLiveSheetId: sheet.topologyLiveSheetId,
    predecessorLiveSheetId: sheet.predecessorLiveSheetId,
    status: sheet.status,
    coverageStatus: coverageStatus(sheet),
    metrics: sheet.metrics,
  };
}

function timelineSort(left, right) {
  return (
    (left.startAtMinute ?? Infinity) - (right.startAtMinute ?? Infinity) ||
    (left.endAtMinute ?? Infinity) - (right.endAtMinute ?? Infinity) ||
    (left.sourceSheetId ?? Infinity) - (right.sourceSheetId ?? Infinity)
  );
}

function contextKey(sheet) {
  const room = sheet.roomId === null ? `name:${sheet.roomName}` : `id:${sheet.roomId}`;
  return `${room}\u0000${sheet.accountName}`;
}

function hostIdentityKey(sheet) {
  // 未确认身份不得因为同名而合并；每一张数据单单独保留为证据。
  return sheet.streamerId === null
    ? `unresolved:${sheet.sourceSheetId ?? `schedule:${sheet.scheduleEntryId ?? "unknown"}`}`
    : `streamer:${sheet.streamerId}`;
}

function buildHostSessions(source, sheets) {
  const sessions = [];
  let current = null;

  for (const sheet of sheets) {
    const identity = hostIdentityKey(sheet);
    const canContinue =
      current &&
      current.identityKey === identity &&
      current.lastTopologyLiveSheetId === sheet.predecessorLiveSheetId;
    if (!canContinue) {
      current = {
        identityKey: identity,
        streamerId: sheet.streamerId,
        hostName: sheet.hostName,
        startMinute: sheet.startMinute,
        endMinute: sheet.endMinute,
        startAtMinute: sheet.startAtMinute,
        endAtMinute: sheet.endAtMinute,
        lastTopologyLiveSheetId: sheet.topologyLiveSheetId,
        sheets: [],
      };
      sessions.push(current);
    }
    current.sheets.push(sheet);
    current.endMinute = sheet.endMinute;
    current.endAtMinute = sheet.endAtMinute;
    current.lastTopologyLiveSheetId = sheet.topologyLiveSheetId;
  }

  return sessions.map((session, index) => {
    const included = session.sheets.filter(
      (sheet) => coverageStatus(sheet) === "included"
    );
    return {
      hostSessionId: `${session.identityKey}:${session.startAtMinute}:${index + 1}`,
      streamerId: session.streamerId,
      hostName: session.hostName,
      identityStatus: session.streamerId === null ? "identity_unresolved" : "resolved",
      startMinute: session.startMinute,
      endMinute: session.endMinute,
      metrics: aggregateSourceMetrics(
        source,
        included.map((sheet) => sheet.rawSheet)
      ).metrics,
      sheets: session.sheets.map(sourceSheetOutput),
    };
  });
}

function sameTopologyContext(left, right) {
  return contextKey(left) === contextKey(right);
}

function findCycleIds(sheetsById, predecessorById) {
  const cycleIds = new Set();

  for (const sheetId of sheetsById.keys()) {
    const path = [];
    const indexById = new Map();
    let currentId = sheetId;
    while (predecessorById.has(currentId)) {
      if (indexById.has(currentId)) {
        for (const cycleId of path.slice(indexById.get(currentId))) {
          cycleIds.add(cycleId);
        }
        break;
      }
      indexById.set(currentId, path.length);
      path.push(currentId);
      currentId = predecessorById.get(currentId);
    }
  }

  return cycleIds;
}

// `predecessorSheetId` is the only business fact that may connect two
// segments. Clock adjacency only orders the result; it never creates a link.
function buildTopologyChains(sheets) {
  const sheetsWithoutActualRelation = sheets.filter(
    (sheet) => sheet.sourceSheetId === null
  );
  const sheetsById = new Map(
    sheets
      .filter((sheet) => sheet.sourceSheetId !== null)
      .map((sheet) => [sheet.sourceSheetId, sheet])
  );
  const predecessorById = new Map();
  const invalidIds = new Set();

  for (const sheet of sheets) {
    if (sheet.sourceSheetId === null || sheet.predecessorSheetId === null) continue;
    const predecessor = sheetsById.get(sheet.predecessorSheetId);
    const valid =
      predecessor &&
      predecessor.sourceSheetId !== sheet.sourceSheetId &&
      sameTopologyContext(predecessor, sheet) &&
      predecessor.endAtMinute !== null &&
      sheet.startAtMinute !== null &&
      predecessor.endAtMinute <= sheet.startAtMinute;
    if (!valid) {
      invalidIds.add(sheet.sourceSheetId);
      continue;
    }
    predecessorById.set(sheet.sourceSheetId, predecessor.sourceSheetId);
  }

  for (const cycleId of findCycleIds(sheetsById, predecessorById)) {
    invalidIds.add(cycleId);
  }

  const childrenById = new Map();
  for (const [sheetId, predecessorId] of predecessorById) {
    if (!childrenById.has(predecessorId)) childrenById.set(predecessorId, []);
    childrenById.get(predecessorId).push(sheetId);
  }
  for (const [predecessorId, childIds] of childrenById) {
    if (childIds.length > 1) {
      invalidIds.add(predecessorId);
      for (const childId of childIds) invalidIds.add(childId);
    }
  }

  // A child of an unconfirmed relationship cannot claim a confirmed root.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [sheetId, predecessorId] of predecessorById) {
      if (!invalidIds.has(sheetId) && invalidIds.has(predecessorId)) {
        invalidIds.add(sheetId);
        changed = true;
      }
    }
  }

  const confirmedChildrenById = new Map();
  for (const [sheetId, predecessorId] of predecessorById) {
    if (invalidIds.has(sheetId) || invalidIds.has(predecessorId)) continue;
    confirmedChildrenById.set(predecessorId, sheetId);
  }

  const confirmed = [...sheetsById.values()].filter(
    (sheet) => !invalidIds.has(sheet.sourceSheetId)
  );
  const roots = confirmed.filter(
    (sheet) => !predecessorById.has(sheet.sourceSheetId) || invalidIds.has(predecessorById.get(sheet.sourceSheetId))
  );
  const chains = [];
  const visited = new Set();

  for (const root of roots.sort(timelineSort)) {
    const chainSheets = [];
    let current = root;
    while (current && !visited.has(current.sourceSheetId)) {
      visited.add(current.sourceSheetId);
      chainSheets.push(current);
      current = sheetsById.get(confirmedChildrenById.get(current.sourceSheetId));
    }
    chains.push({
      chainId: `live-chain:${root.sourceSheetId}`,
      topologyStatus: "confirmed",
      sheets: chainSheets,
    });
  }

  for (const sheet of confirmed) {
    if (visited.has(sheet.sourceSheetId)) continue;
    chains.push({
      chainId: `live-chain:unconfirmed:${sheet.sourceSheetId}`,
      topologyStatus: "topology_unconfirmed",
      sheets: [sheet],
    });
  }

  for (const sheet of sheets.filter((item) => invalidIds.has(item.sourceSheetId)).sort(timelineSort)) {
    chains.push({
      chainId: `live-chain:unconfirmed:${sheet.sourceSheetId}`,
      topologyStatus: "topology_unconfirmed",
      sheets: [sheet],
    });
  }

  for (const sheet of sheetsWithoutActualRelation.sort(timelineSort)) {
    chains.push({
      chainId: `live-chain:unconfirmed:schedule:${sheet.scheduleEntryId ?? "unknown"}`,
      topologyStatus: "topology_unconfirmed",
      sheets: [sheet],
    });
  }

  return chains.sort((left, right) => timelineSort(left.sheets[0], right.sheets[0]));
}

function summarizeCoverage(sheets) {
  const result = {
    included: 0,
    pending: 0,
    needs_review: 0,
    missing_source: 0,
    identity_unresolved: 0,
  };
  for (const sheet of sheets) {
    result[coverageStatus(sheet)] += 1;
    if (sheet.streamerId === null) result.identity_unresolved += 1;
  }
  return result;
}

function sourceSheetsByKey(sourceSheets, field) {
  const index = new Map();
  for (const sheet of sourceSheets) {
    const value = sheet[field];
    if (value === null || value === undefined) continue;
    if (!index.has(value)) index.set(value, []);
    index.get(value).push(sheet);
  }
  return index;
}

function onlySource(index, key) {
  const candidates = index.get(key) || [];
  return candidates.length === 1 ? candidates[0] : null;
}

function missingSourceForTopology(source, topologySheet) {
  return {
    source,
    sourceSheetId: null,
    scheduleEntryId: topologySheet.scheduleEntryId,
    businessDate: topologySheet.businessDate,
    roomId: topologySheet.roomId,
    roomName: topologySheet.roomName,
    accountName: topologySheet.accountName,
    hostName: topologySheet.hostName,
    streamerId: topologySheet.streamerId,
    startMinute: topologySheet.startMinute,
    endMinute: topologySheet.endMinute,
    startAtMinute: topologySheet.startAtMinute,
    endAtMinute: topologySheet.endAtMinute,
    predecessorSheetId: null,
    liveDataSheetId: topologySheet.sourceSheetId,
    status: "missing_source",
    metrics: {},
    rawSheet: {},
  };
}

function sourceNode(source, topologySheet, sourceSheet) {
  const selected = sourceSheet || missingSourceForTopology(source, topologySheet);
  return {
    ...topologySheet,
    source,
    sourceSheetId: selected.sourceSheetId,
    sourcePredecessorSheetId: selected.predecessorSheetId,
    status: selected.status,
    metrics: selected.metrics,
    rawSheet: selected.rawSheet,
    topologyLiveSheetId: topologySheet.sourceSheetId,
    predecessorLiveSheetId: topologySheet.predecessorSheetId,
  };
}

function outputChain(source, topologyChain, sheets) {
  const first = topologyChain.sheets[0];
  const last = topologyChain.sheets.at(-1);
  const included = sheets.filter((sheet) => coverageStatus(sheet) === "included");
  return {
    chainId: topologyChain.chainId,
    source,
    topologyStatus: topologyChain.topologyStatus,
    businessDate: first.businessDate,
    roomId: first.roomId,
    roomName: first.roomName,
    accountName: first.accountName,
    startMinute: first.startMinute,
    endMinute: last.endMinute,
    segments: sheets.map(sourceSheetOutput),
    metrics: aggregateSourceMetrics(
      source,
      included.map((sheet) => sheet.rawSheet)
    ).metrics,
    coverage: summarizeCoverage(sheets),
    hostSessions: buildHostSessions(source, sheets),
  };
}

function buildChainsForContext(source, topologySheets, sourceSheets) {
  const bySourceId = sourceSheetsByKey(sourceSheets, "sourceSheetId");
  const byLiveSheetId = sourceSheetsByKey(sourceSheets, "liveDataSheetId");
  const byScheduleEntryId = sourceSheetsByKey(sourceSheets, "scheduleEntryId");
  const topologyByScheduleEntryId = sourceSheetsByKey(topologySheets, "scheduleEntryId");
  const usedSourceSheets = new Set();

  const chains = buildTopologyChains(topologySheets).map((topologyChain) => {
    const mappedSheets = topologyChain.sheets.map((topologySheet) => {
      let selected = null;
      if (source === "live") {
        selected = onlySource(bySourceId, topologySheet.sourceSheetId);
      } else {
        selected = onlySource(byLiveSheetId, topologySheet.sourceSheetId);
        if (!selected && (topologyByScheduleEntryId.get(topologySheet.scheduleEntryId) || []).length === 1) {
          selected = onlySource(byScheduleEntryId, topologySheet.scheduleEntryId);
        }
      }
      if (selected) usedSourceSheets.add(selected);
      return sourceNode(source, topologySheet, selected);
    });
    return outputChain(source, topologyChain, mappedSheets);
  });

  return { chains, usedSourceSheets };
}

function addChain(accountMap, chain) {
  const accountKey = `${chain.roomId ?? `name:${chain.roomName}`}\u0000${chain.accountName}`;
  if (!accountMap.has(accountKey)) {
    accountMap.set(accountKey, {
      accountName: chain.accountName,
      roomId: chain.roomId,
      roomName: chain.roomName,
      dates: new Map(),
    });
  }
  const account = accountMap.get(accountKey);
  if (!account.dates.has(chain.businessDate)) account.dates.set(chain.businessDate, []);
  account.dates.get(chain.businessDate).push(chain);
}

function buildLiveChainTree({ source, sheets = [], topologySheets = sheets } = {}) {
  assertSource(source);
  const topologyContexts = new Map();
  const sourceContexts = new Map();

  for (const rawSheet of topologySheets) {
    const sheet = normalizeSheet("live", rawSheet);
    if (sheet.startAtMinute === null || sheet.endAtMinute === null) continue;
    const key = contextKey(sheet);
    if (!topologyContexts.has(key)) topologyContexts.set(key, []);
    topologyContexts.get(key).push(sheet);
  }
  for (const rawSheet of sheets) {
    const sheet = normalizeSheet(source, rawSheet);
    if (sheet.startAtMinute === null || sheet.endAtMinute === null) continue;
    const key = contextKey(sheet);
    if (!sourceContexts.has(key)) sourceContexts.set(key, []);
    sourceContexts.get(key).push(sheet);
  }

  const accountMap = new Map();
  const usedSourceSheets = new Set();
  for (const [key, sheetsInContext] of topologyContexts) {
    const result = buildChainsForContext(
      source,
      sheetsInContext.sort(timelineSort),
      sourceContexts.get(key) || []
    );
    for (const chain of result.chains) addChain(accountMap, chain);
    for (const sourceSheet of result.usedSourceSheets) usedSourceSheets.add(sourceSheet);
  }

  // A source row without a trustworthy live topology remains visible, but it
  // must not be joined by time or made eligible for the comparison matrix.
  for (const sheetsInContext of sourceContexts.values()) {
    for (const sourceSheet of sheetsInContext) {
      if (usedSourceSheets.has(sourceSheet)) continue;
      const node = {
        ...sourceSheet,
        sourcePredecessorSheetId: sourceSheet.predecessorSheetId,
        topologyLiveSheetId: null,
        predecessorLiveSheetId: null,
      };
      addChain(
        accountMap,
        outputChain(
          source,
          {
            chainId: `live-chain:unconfirmed:source:${sourceSheet.sourceSheetId ?? `schedule:${sourceSheet.scheduleEntryId ?? "unknown"}`}`,
            topologyStatus: "topology_unconfirmed",
            sheets: [node],
          },
          [node]
        )
      );
    }
  }

  const accounts = [...accountMap.values()]
    .map((account) => ({
      accountName: account.accountName,
      roomId: account.roomId,
      roomName: account.roomName,
      dates: [...account.dates.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([businessDate, chains]) => ({ businessDate, chains })),
    }))
    .sort((left, right) => left.accountName.localeCompare(right.accountName));

  return { source, accounts };
}

module.exports = {
  buildTopologyChains,
  buildLiveChainTree,
  coverageStatus,
  normalizeSheet,
};
