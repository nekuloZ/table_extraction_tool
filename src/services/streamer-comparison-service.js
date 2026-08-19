const {
  aggregateSourceMetrics,
  assertSource,
} = require("../domain/comparison/source-metric-contracts");
const {
  normalizeStreamerId,
} = require("./live-comparison-chains-service");

function comparisonError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeStreamerIds(value) {
  const values = (Array.isArray(value) ? value : [value])
    .flatMap((item) => String(item ?? "").split(","))
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => normalizeStreamerId(item));
  const result = [...new Set(values)];
  if (result.length > 4) {
    throw comparisonError("主播对比最多选择 4 位主播");
  }
  return result;
}

function durationMinutes(session) {
  const start = Number(session?.startMinute);
  const end = Number(session?.endMinute);
  return Number.isFinite(start) && Number.isFinite(end) && end > start
    ? end - start
    : 0;
}

function emptyCoverage() {
  return {
    included: 0,
    pending: 0,
    needs_review: 0,
    missing_source: 0,
    identity_unresolved: 0,
  };
}

function addCoverage(total, sheets = []) {
  for (const sheet of sheets) {
    const status = String(sheet?.coverageStatus || "pending");
    if (Object.hasOwn(total, status)) total[status] += 1;
    if (sheet?.streamerId === null) total.identity_unresolved += 1;
  }
  return total;
}

function absoluteSessionEnd(businessDate, endMinute) {
  const day = Date.parse(`${String(businessDate || "").slice(0, 10)}T00:00:00Z`);
  const minute = Number(endMinute);
  return Number.isFinite(day) && Number.isFinite(minute)
    ? day + minute * 60_000
    : -Infinity;
}

function flattenHostSessions(accounts = []) {
  return accounts.flatMap((account) =>
    (account.dates || []).flatMap((date) =>
      (date.chains || []).flatMap((chain) =>
        (chain.hostSessions || []).map((session) => ({
          ...session,
          accountName: account.accountName,
          roomId: account.roomId,
          roomName: account.roomName,
          businessDate: date.businessDate,
          chain: {
            chainId: chain.chainId,
            topologyStatus: chain.topologyStatus,
            startMinute: chain.startMinute,
            endMinute: chain.endMinute,
            hostSessions: (chain.hostSessions || []).map((host) => ({
              hostSessionId: host.hostSessionId,
              streamerId: host.streamerId,
              hostName: host.hostName,
              identityStatus: host.identityStatus,
              startMinute: host.startMinute,
              endMinute: host.endMinute,
              sheetCount: (host.sheets || []).length,
            })),
          },
        }))
      )
    )
  );
}

function sourceRowsForSession(session, sourceRowsById) {
  const rows = [];
  const seen = new Set();
  for (const sheet of session.sheets || []) {
    const sourceSheetId = Number(sheet?.sourceSheetId);
    if (!Number.isInteger(sourceSheetId) || seen.has(sourceSheetId)) continue;
    const row = sourceRowsById.get(sourceSheetId);
    if (!row) continue;
    seen.add(sourceSheetId);
    rows.push(row);
  }
  return rows;
}

function buildGroups({ source, accounts, sourceSheets }) {
  const sourceRowsById = new Map(
    (sourceSheets || [])
      .map((sheet) => [Number(sheet?.id), sheet])
      .filter(([id]) => Number.isInteger(id))
  );
  const groups = new Map();
  const unresolvedSessions = [];

  for (const session of flattenHostSessions(accounts)) {
    if (!Number.isInteger(session.streamerId) || session.streamerId <= 0) {
      unresolvedSessions.push(session);
      continue;
    }
    if (!groups.has(session.streamerId)) {
      groups.set(session.streamerId, {
        streamerId: session.streamerId,
        name: session.hostName || `主播 #${session.streamerId}`,
        sessions: [],
        sourceRows: [],
        sourceRowIds: new Set(),
      });
    }
    const group = groups.get(session.streamerId);
    if (session.hostName) group.name = session.hostName;
    group.sessions.push(session);
    for (const row of sourceRowsForSession(session, sourceRowsById)) {
      const id = Number(row?.id);
      if (!Number.isInteger(id) || group.sourceRowIds.has(id)) continue;
      group.sourceRowIds.add(id);
      group.sourceRows.push(row);
    }
  }

  const profiles = [...groups.values()].map((group) => {
    const aggregate = aggregateSourceMetrics(source, group.sourceRows);
    const latestSession = [...group.sessions].sort((left, right) =>
      absoluteSessionEnd(right.businessDate, right.endMinute) -
      absoluteSessionEnd(left.businessDate, left.endMinute)
    )[0];
    return {
      streamerId: group.streamerId,
      name: group.name,
      sessionCount: group.sessions.length,
      durationMinutes: aggregate.durationMinutes,
      latestBusinessDate: latestSession?.businessDate || "",
      coverage: group.sessions.reduce(
        (total, session) => addCoverage(total, session.sheets),
        emptyCoverage()
      ),
      metrics: aggregate.metrics,
      sessions: group.sessions,
    };
  });

  profiles.sort((left, right) =>
    left.name.localeCompare(right.name, "zh-CN") || left.streamerId - right.streamerId
  );
  return { profiles, unresolvedSessions };
}

function rosterItem(profile) {
  return {
    streamerId: profile.streamerId,
    name: profile.name,
    sessionCount: profile.sessionCount,
    durationMinutes: profile.durationMinutes,
    latestBusinessDate: profile.latestBusinessDate,
    coverage: profile.coverage,
  };
}

function historyItem(session) {
  return {
    hostSessionId: session.hostSessionId,
    streamerId: session.streamerId,
    hostName: session.hostName,
    businessDate: session.businessDate,
    accountName: session.accountName,
    roomId: session.roomId,
    roomName: session.roomName,
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    durationMinutes: durationMinutes(session),
    sourceSheetIds: (session.sheets || [])
      .map((sheet) => sheet.sourceSheetId)
      .filter((id) => Number.isInteger(id)),
    scheduleEntryIds: (session.sheets || [])
      .map((sheet) => sheet.scheduleEntryId)
      .filter((id) => Number.isInteger(id)),
    coverage: addCoverage(emptyCoverage(), session.sheets),
    metrics: session.metrics,
    chain: session.chain,
    sheets: session.sheets,
  };
}

function createStreamerComparisonService({ chainsService } = {}) {
  if (!chainsService?.loadScope) {
    throw new Error("streamer comparison chainsService 未配置");
  }

  async function getOverview({
    source,
    startDate,
    endDate,
    roomId,
    accountName = null,
    focusStreamerId = null,
    streamerIds = [],
  } = {}) {
    if (source !== "live" && source !== "qianchuan") {
      throw comparisonError(`未知对比数据来源: ${source}`);
    }
    assertSource(source);
    const requestedFocusId = normalizeStreamerId(focusStreamerId);
    const requestedIds = normalizeStreamerIds(streamerIds);
    const scope = await chainsService.loadScope({
      source,
      startDate,
      endDate,
      roomId,
      accountName,
    });
    const { profiles } = buildGroups({
      source,
      accounts: scope.data.accounts,
      sourceSheets: scope.sourceSheets,
    });
    const byId = new Map(profiles.map((profile) => [profile.streamerId, profile]));
    const focusId = requestedFocusId ?? profiles[0]?.streamerId ?? null;

    if (focusId !== null && !byId.has(focusId)) {
      throw comparisonError("focusStreamerId 不在当前筛选范围内");
    }
    for (const streamerId of requestedIds) {
      if (!byId.has(streamerId)) {
        throw comparisonError("streamerIds 包含当前筛选范围外的主播");
      }
    }

    const selectedIds = requestedIds.length ? [...requestedIds] : focusId === null ? [] : [focusId];
    if (focusId !== null && !selectedIds.includes(focusId)) {
      if (selectedIds.length >= 4) {
        throw comparisonError("当前聚焦主播必须包含在最多 4 位对比主播中");
      }
      selectedIds.unshift(focusId);
    }
    const focusedProfile = focusId === null ? null : byId.get(focusId);
    const history = (focusedProfile?.sessions || [])
      .map(historyItem)
      .sort((left, right) =>
        absoluteSessionEnd(right.businessDate, right.endMinute) -
        absoluteSessionEnd(left.businessDate, left.endMinute)
      );

    return {
      source,
      scope: {
        startDate: scope.data.startDate,
        endDate: scope.data.endDate,
        roomId: scope.data.roomId,
        accountName: scope.data.accountName,
      },
      coverage: scope.data.coverage,
      identityUnresolvedCount: scope.data.coverage?.identity_unresolved || 0,
      accounts: [...new Set(
        (scope.data.accounts || [])
          .map((account) => String(account.accountName || "").trim())
          .filter(Boolean)
      )].sort((left, right) => left.localeCompare(right, "zh-CN")),
      roster: profiles.map(rosterItem),
      selectedProfiles: selectedIds.map((streamerId) => byId.get(streamerId)),
      focusedProfile: focusedProfile || null,
      history,
    };
  }

  return { getOverview };
}

module.exports = {
  createStreamerComparisonService,
  normalizeStreamerIds,
  buildGroups,
};
