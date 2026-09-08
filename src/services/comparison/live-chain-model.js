const {
  aggregateSourceMetrics,
  assertSource,
  readFinalSourceMetrics,
} = require("../../domain/comparison/source-metric-contracts");
const { toShanghaiDate } = require("../../db/time");
const { resolveComparisonAccountIdentity } = require("../../domain/comparison-account-identity");

function getField(sheet, snake, camel = snake) {
  return sheet?.[snake] ?? sheet?.[camel];
}

function normalizeDate(value) {
  if (value instanceof Date) {
    // PostgreSQL DATE 的上海零点可能落在前一 UTC 日，不能按 ISO 截日。
    return Number.isNaN(value.getTime()) ? "" : toShanghaiDate(value);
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

function occurrenceState(sheet) {
  const explicit = String(getField(sheet, "occurrence_state", "occurrenceState") || "");
  if (["waiting", "recorded", "not_started"].includes(explicit)) return explicit;
  const status = String(getField(sheet, "status") || "");
  if (status === "not_started") return "not_started";
  return status === "completed" || getField(sheet, "confirmed_at", "confirmedAt")
    ? "recorded"
    : "waiting";
}

function hasActualInput(sheet, state = occurrenceState(sheet)) {
  const explicit = getField(sheet, "has_actual_input", "hasActualInput");
  if (explicit !== undefined && explicit !== null) return Boolean(explicit);
  return state === "recorded";
}

function timeEvidenceForSheet({ occurrenceState: state, hasActualInput: hasActual, startAtMinute, endAtMinute }) {
  if (!Number.isFinite(startAtMinute) || !Number.isFinite(endAtMinute) || endAtMinute <= startAtMinute) {
    return { status: "unavailable", source: "" };
  }
  if (state === "recorded" && hasActual) {
    return { status: "verified", source: "recorded_data_sheet" };
  }
  return { status: "pending", source: "" };
}

function timeEvidenceForChain(sheets) {
  const evidence = sheets.map((sheet) => ({
    status: sheet.timeEvidenceStatus,
    source: sheet.timeEvidenceSource,
  }));
  if (evidence.length && evidence.every((item) => item.status === "verified")) {
    const sources = [...new Set(evidence.map((item) => item.source).filter(Boolean))];
    return { status: "verified", source: sources.join(",") };
  }
  if (evidence.some((item) => item.status === "pending")) {
    return { status: "pending", source: "" };
  }
  return { status: "unavailable", source: "" };
}

function normalizeSheet(source, sheet) {
  const accountIdentity = resolveComparisonAccountIdentity(sheet);
  const businessDate = normalizeDate(getField(sheet, "business_date", "businessDate"));
  const startMinute = Number(getField(sheet, "start_minute", "startMinute"));
  const endMinute = Number(getField(sheet, "end_minute", "endMinute"));
  const state = occurrenceState(sheet);
  const roomId = toInteger(getField(sheet, "room_id", "roomId"));
  const sourceSheetId = toInteger(getField(sheet, "id"));
  const streamerId = toInteger(
    getField(sheet, "actual_streamer_id", "actualStreamerId") ??
      getField(sheet, "streamer_id", "streamerId")
  );
  const normalizedStartAtMinute = absoluteMinute(businessDate, startMinute);
  const normalizedEndAtMinute = absoluteMinute(businessDate, endMinute);
  const actualInput = hasActualInput(sheet, state);
  const timeEvidence = timeEvidenceForSheet({
    occurrenceState: state,
    hasActualInput: actualInput,
    startAtMinute: normalizedStartAtMinute,
    endAtMinute: normalizedEndAtMinute,
  });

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
    ...accountIdentity,
    accountName: String(getField(sheet, "account_name", "accountName") || ""),
    accountDisplayName: String(
      (accountIdentity.accountId !== null && getField(sheet, "live_account_name", "liveAccountName")) ||
        (accountIdentity.accountId !== null && accountIdentity.accountIdentityStatus !== "mapping_conflict" &&
          getField(sheet, "comparison_account_name", "comparisonAccountName")) ||
        getField(sheet, "account_name", "accountName") ||
        ""
    ),
    hostName: String(
      getField(sheet, "actual_streamer_name_snapshot", "actualStreamerNameSnapshot") ||
        getField(sheet, "host_name", "hostName") ||
        ""
    ),
    streamerId,
    startMinute,
    endMinute,
    startAtMinute: normalizedStartAtMinute,
    endAtMinute: normalizedEndAtMinute,
    occurrenceState: state,
    hasActualInput: actualInput,
    timeEvidenceStatus: timeEvidence.status,
    timeEvidenceSource: timeEvidence.source,
    liveDataSheetId: toInteger(getField(sheet, "live_data_sheet_id", "liveDataSheetId")),
    status: String(getField(sheet, "status") || "pending"),
    metrics: readFinalSourceMetrics(source, sheet),
    rawSheet: sheet,
  };
}

function isActualTopologyCandidate(sheet) {
  return (
    sheet.occurrenceState === "recorded" ||
    (sheet.occurrenceState === "waiting" && sheet.hasActualInput)
  );
}

function coverageStatus(sheet) {
  if (sheet.status === "missing_source") return "missing_source";
  if (sheet.occurrenceState !== "recorded") return "pending";
  if (Object.keys(sheet.metrics).length > 0) return "included";
  return "needs_review";
}

function sourceSheetOutput(sheet) {
  return {
    source: sheet.source,
    sourceSheetId: sheet.sourceSheetId,
    scheduleEntryId: sheet.scheduleEntryId,
    businessDate: sheet.businessDate,
    roomId: sheet.roomId,
    roomName: sheet.roomName,
    accountId: sheet.accountId,
    comparisonAccountId: sheet.comparisonAccountId,
    mappedLiveAccountId: sheet.mappedLiveAccountId,
    accountIdentityStatus: sheet.accountIdentityStatus,
    accountName: sheet.accountName,
    accountDisplayName: sheet.accountDisplayName,
    hostName: sheet.hostName,
    streamerId: sheet.streamerId,
    startMinute: sheet.startMinute,
    endMinute: sheet.endMinute,
    timeEvidenceStatus: sheet.timeEvidenceStatus,
    timeEvidenceSource: sheet.timeEvidenceSource,
    liveDataSheetId: sheet.liveDataSheetId,
    topologyLiveSheetId: sheet.topologyLiveSheetId,
    predecessorLiveSheetId: sheet.predecessorLiveSheetId,
    occurrenceState: sheet.occurrenceState,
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
  const identity = sheet.accountId !== null ? `account:${sheet.accountId}`
    : sheet.comparisonAccountId != null ? `legacy:${sheet.comparisonAccountId}`
      : `name:${sheet.accountName}`;
  // 无正式身份的名称只用于房间内保留旧证据，不生成正式账号映射。
  return `${room}\u0000${identity}`;
}

function hostIdentityKey(sheet) {
  return sheet.streamerId === null
    ? `unresolved:${sheet.topologyLiveSheetId ?? sheet.sourceSheetId ?? "unknown"}`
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

function addNeighbor(graph, leftId, rightId) {
  if (!graph.has(leftId)) graph.set(leftId, new Set());
  if (!graph.has(rightId)) graph.set(rightId, new Set());
  graph.get(leftId).add(rightId);
  graph.get(rightId).add(leftId);
}

function connectedComponents(ids, graph) {
  const remaining = new Set(ids);
  const components = [];
  while (remaining.size) {
    const root = remaining.values().next().value;
    const component = new Set();
    const queue = [root];
    remaining.delete(root);
    while (queue.length) {
      const id = queue.shift();
      component.add(id);
      for (const neighbor of graph.get(id) || []) {
        if (!remaining.has(neighbor)) continue;
        remaining.delete(neighbor);
        queue.push(neighbor);
      }
    }
    components.push(component);
  }
  return components;
}

function buildTopologyForContext(sheets) {
  const candidates = sheets.filter(
    (sheet) =>
      sheet.sourceSheetId !== null &&
      isActualTopologyCandidate(sheet) &&
      sheet.startAtMinute !== null &&
      sheet.endAtMinute !== null &&
      sheet.endAtMinute > sheet.startAtMinute
  );
  const sheetById = new Map(candidates.map((sheet) => [sheet.sourceSheetId, sheet]));
  const allCandidateRelations = new Map();
  const incomingById = new Map();
  const outgoingById = new Map();
  const invalidRows = sheets.filter(
    (sheet) =>
      sheet.sourceSheetId !== null &&
      (!isActualTopologyCandidate(sheet) ||
        sheet.startAtMinute === null ||
        sheet.endAtMinute === null ||
        sheet.endAtMinute <= sheet.startAtMinute)
  );
  const invalid = new Set(invalidRows.map((sheet) => sheet.sourceSheetId));

  for (const sheet of candidates) {
    const incoming = candidates.filter(
      (candidate) => candidate.endAtMinute === sheet.startAtMinute
    );
    const outgoing = candidates.filter(
      (candidate) => candidate.startAtMinute === sheet.endAtMinute
    );
    incomingById.set(sheet.sourceSheetId, incoming);
    outgoingById.set(sheet.sourceSheetId, outgoing);
    for (const candidate of [...incoming, ...outgoing]) {
      addNeighbor(allCandidateRelations, sheet.sourceSheetId, candidate.sourceSheetId);
    }
    if (incoming.length > 1 || outgoing.length > 1) {
      invalid.add(sheet.sourceSheetId);
      for (const candidate of [...incoming, ...outgoing]) invalid.add(candidate.sourceSheetId);
    }
  }

  // 连通分量里出现分叉/多前序时，整条实际证据链都不能声称拓扑已确认。
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, neighbors] of allCandidateRelations) {
      if (!invalid.has(id) && [...neighbors].some((neighbor) => invalid.has(neighbor))) {
        invalid.add(id);
        changed = true;
      }
    }
  }

  const confirmedEdges = new Map();
  for (const sheet of candidates) {
    if (invalid.has(sheet.sourceSheetId)) continue;
    const incoming = (incomingById.get(sheet.sourceSheetId) || []).filter(
      (candidate) => !invalid.has(candidate.sourceSheetId)
    );
    const outgoing = (outgoingById.get(sheet.sourceSheetId) || []).filter(
      (candidate) => !invalid.has(candidate.sourceSheetId)
    );
    if (incoming.length === 1 && outgoing.length <= 1) {
      confirmedEdges.set(sheet.sourceSheetId, incoming[0].sourceSheetId);
    }
  }

  const childByParent = new Map();
  for (const [childId, parentId] of confirmedEdges) childByParent.set(parentId, childId);
  const confirmed = candidates.filter((sheet) => !invalid.has(sheet.sourceSheetId));
  const roots = confirmed.filter((sheet) => !confirmedEdges.has(sheet.sourceSheetId));
  const chains = [];
  const visited = new Set();

  for (const root of roots.sort(timelineSort)) {
    const chainSheets = [];
    let current = root;
    while (current && !visited.has(current.sourceSheetId)) {
      visited.add(current.sourceSheetId);
      chainSheets.push({
        ...current,
        predecessorLiveSheetId: confirmedEdges.get(current.sourceSheetId) || null,
      });
      current = sheetById.get(childByParent.get(current.sourceSheetId));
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
      sheets: [{ ...sheet, predecessorLiveSheetId: null }],
    });
  }

  const invalidIds = [...invalid].filter((id) => sheetById.has(id));
  for (const component of connectedComponents(invalidIds, allCandidateRelations)) {
    const chainSheets = [...component]
      .map((id) => ({ ...sheetById.get(id), predecessorLiveSheetId: null }))
      .sort(timelineSort);
    if (!chainSheets.length) continue;
    chains.push({
      chainId: `live-chain:unconfirmed:${chainSheets[0].sourceSheetId}`,
      topologyStatus: "topology_unconfirmed",
      sheets: chainSheets,
    });
  }

  for (const sheet of invalidRows) {
    chains.push({
      chainId: `live-chain:unconfirmed:${sheet.sourceSheetId}`,
      topologyStatus: "topology_unconfirmed",
      sheets: [{ ...sheet, predecessorLiveSheetId: null }],
    });
  }

  for (const sheet of sheets.filter((item) => item.sourceSheetId === null)) {
    chains.push({
      chainId: "live-chain:unconfirmed:unknown",
      topologyStatus: "topology_unconfirmed",
      sheets: [{ ...sheet, predecessorLiveSheetId: null }],
    });
  }

  return chains;
}

// 实际账号、实际直播间、实际时间严格相接才是接播。排班与历史 predecessor
// 只作审计，不参与此处的运行时拓扑。
function buildTopologyChains(sheets) {
  const contexts = new Map();
  for (const sheet of sheets) {
    const key = contextKey(sheet);
    if (!contexts.has(key)) contexts.set(key, []);
    contexts.get(key).push(sheet);
  }
  return [...contexts.values()]
    .flatMap(buildTopologyForContext)
    .sort((left, right) => timelineSort(left.sheets[0], right.sheets[0]));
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
    ...topologySheet,
    source,
    sourceSheetId: null,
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
    status: selected.status,
    metrics: selected.metrics,
    rawSheet: selected.rawSheet,
    topologyLiveSheetId: topologySheet.sourceSheetId,
    predecessorLiveSheetId: topologySheet.predecessorLiveSheetId || null,
  };
}

function outputChain(source, topologyChain, sheets) {
  const first = topologyChain.sheets[0];
  const last = topologyChain.sheets.at(-1);
  const included = sheets.filter((sheet) => coverageStatus(sheet) === "included");
  const timeEvidence = timeEvidenceForChain(sheets);
  return {
    chainId: topologyChain.chainId,
    source,
    topologyStatus: topologyChain.topologyStatus,
    businessDate: first.businessDate,
    roomId: first.roomId,
    roomName: first.roomName,
    accountId: first.accountId,
    comparisonAccountId: first.comparisonAccountId,
    accountName: first.accountName,
    accountDisplayName: first.accountDisplayName,
    startMinute: first.startMinute,
    endMinute: last.endMinute,
    segments: sheets.map(sourceSheetOutput),
    metrics: aggregateSourceMetrics(
      source,
      included.map((sheet) => sheet.rawSheet)
    ).metrics,
    coverage: summarizeCoverage(sheets),
    timeEvidenceStatus: timeEvidence.status,
    timeEvidenceSource: timeEvidence.source,
    hostSessions: buildHostSessions(source, sheets),
  };
}

function buildChainsForContext(source, topologySheets, sourceSheets) {
  const bySourceId = sourceSheetsByKey(sourceSheets, "sourceSheetId");
  const byLiveSheetId = sourceSheetsByKey(sourceSheets, "liveDataSheetId");
  const usedSourceSheets = new Set();

  const chains = buildTopologyChains(topologySheets).map((topologyChain) => {
    const mappedSheets = topologyChain.sheets.map((topologySheet) => {
      const selected = source === "live"
        ? onlySource(bySourceId, topologySheet.sourceSheetId)
        : onlySource(byLiveSheetId, topologySheet.sourceSheetId);
      if (selected) usedSourceSheets.add(selected);
      return sourceNode(source, topologySheet, selected);
    });
    return outputChain(source, topologyChain, mappedSheets);
  });

  return { chains, usedSourceSheets };
}

function addChain(accountMap, chain) {
  const accountKey = chain.accountId === null
    ? contextKey(chain)
    : `id:${chain.accountId}`;
  if (!accountMap.has(accountKey)) {
    accountMap.set(accountKey, {
      accountId: chain.accountId,
      accountName: chain.accountDisplayName,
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
    if (!isActualTopologyCandidate(sheet)) continue;
    const key = contextKey(sheet);
    if (!topologyContexts.has(key)) topologyContexts.set(key, []);
    topologyContexts.get(key).push(sheet);
  }
  for (const rawSheet of sheets) {
    const sheet = normalizeSheet(source, rawSheet);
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

  // 千川仅按 live_data_sheet_id 绑定；无法映射到实际直播数据单的行不能参加比较。
  for (const sheetsInContext of sourceContexts.values()) {
    for (const sourceSheet of sheetsInContext) {
      if (usedSourceSheets.has(sourceSheet) || source === "live") continue;
      const node = {
        ...sourceSheet,
        topologyLiveSheetId: null,
        predecessorLiveSheetId: null,
      };
      addChain(
        accountMap,
        outputChain(
          source,
          {
            chainId: `live-chain:unconfirmed:source:${sourceSheet.sourceSheetId ?? "unknown"}`,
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
      accountId: account.accountId,
      accountName: account.accountName,
      roomId: account.roomId,
      roomName: account.roomName,
      dates: [...account.dates.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([businessDate, chains]) => ({
          businessDate,
          chains: chains.sort((left, right) => left.startMinute - right.startMinute),
        })),
    }))
    .sort((left, right) => left.accountName.localeCompare(right.accountName));

  return { source, accounts };
}

module.exports = {
  buildTopologyChains,
  buildLiveChainTree,
  coverageStatus,
  hasActualInput,
  isActualTopologyCandidate,
  normalizeSheet,
  occurrenceState,
  timeEvidenceForChain,
  timeEvidenceForSheet,
};
