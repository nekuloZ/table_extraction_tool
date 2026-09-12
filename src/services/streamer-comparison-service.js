const {
  aggregateSourceMetrics,
  assertSource,
} = require("../domain/comparison/source-metric-contracts");
const {
  equalPreviousCalendarRange,
  metricComparison,
  normalizeStreamerId,
} = require("./live-comparison-chains-service");
const { normalizeProductScope } = require("../domain/account-product-scope");
const { buildPerformanceResponse } = require("./comparison/streamer-performance-model");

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
  if (Object.hasOwn(session || {}, "durationMinutes")) return session.durationMinutes;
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
        (chain.hostSessions || []).map((session) => {
          const identity = accountIdentity({ ...account, roomId: chain.roomId, roomName: chain.roomName });
          if (session.productId !== undefined) identity.accountKey = session.sheets[0]?.groupKey || identity.accountKey;
          return {
            ...session,
            ...identity,
            accountName: account.accountName,
            roomId: chain.roomId,
            roomName: chain.roomName,
            businessDate: session.businessDate || date.businessDate,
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
          };
        })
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

function isStableStreamerId(value) {
  return Number.isInteger(value) && value > 0;
}

// “已确认场次”只代表身份和来源证据均可复核的场次。历史中仍保留
// pending / missing_source 等行，但它们不能被计入可比较场次或可用性。
function isConfirmedHostSession(session) {
  return isStableStreamerId(session?.streamerId)
    && (session?.sheets || []).some((sheet) => sheet?.coverageStatus === "included");
}

function unavailableReason(sessions = []) {
  const coverage = sessions.reduce(
    (total, session) => addCoverage(total, session?.sheets),
    emptyCoverage()
  );
  if (coverage.missing_source) return "missing_source";
  if (coverage.needs_review) return "needs_review";
  if (coverage.pending) return "pending";
  return "no_included_evidence";
}

function observedAvailability(accounts = []) {
  const byStreamerId = new Map();
  for (const session of flattenHostSessions(accounts)) {
    if (!isStableStreamerId(session.streamerId)) continue;
    if (!byStreamerId.has(session.streamerId)) byStreamerId.set(session.streamerId, []);
    byStreamerId.get(session.streamerId).push(session);
  }

  return new Map([...byStreamerId].map(([streamerId, sessions]) => {
    const confirmedSessionCount = sessions.filter(isConfirmedHostSession).length;
    return [streamerId, confirmedSessionCount
      ? {
        status: "confirmed",
        confirmedSessionCount,
        reason: null,
      }
      : {
        status: "unavailable",
        confirmedSessionCount: null,
        reason: unavailableReason(sessions),
      }];
  }));
}

function noObservedAvailability() {
  return {
    status: "none",
    confirmedSessionCount: 0,
    reason: null,
  };
}

function availabilityResponseItem(streamerId, availability) {
  return {
    streamerId,
    inter: availability,
    self: null,
  };
}

function evidenceSegment(sheet = {}) {
  const sourceSheetId = Number(sheet.sourceSheetId);
  const rawLiveDataSheetId = sheet.liveDataSheetId;
  const rawTopologyLiveSheetId = sheet.topologyLiveSheetId;
  const liveDataSheetId = Number(rawLiveDataSheetId);
  const topologyLiveSheetId = Number(rawTopologyLiveSheetId);
  return {
    sourceSheetId: Number.isInteger(sourceSheetId) ? sourceSheetId : null,
    scheduleEntryId: Number.isInteger(sheet.scheduleEntryId) ? sheet.scheduleEntryId : null,
    coverageStatus: String(sheet.coverageStatus || "pending"),
    source: String(sheet.source || ""),
    businessDate: String(sheet.businessDate || ""),
    roomId: Number.isInteger(sheet.roomId) ? sheet.roomId : null,
    roomName: String(sheet.roomName || ""),
    accountId: Number.isInteger(sheet.accountId) ? sheet.accountId : null,
    accountName: String(sheet.accountName || ""),
    startMinute: Number.isFinite(sheet.startMinute) ? sheet.startMinute : null,
    endMinute: Number.isFinite(sheet.endMinute) ? sheet.endMinute : null,
    liveDataSheetId: Number.isInteger(liveDataSheetId) && liveDataSheetId > 0 ? liveDataSheetId : null,
    topologyLiveSheetId: Number.isInteger(topologyLiveSheetId) && topologyLiveSheetId > 0 ? topologyLiveSheetId : null,
  };
}

function identityTargetLiveSheetId(sheet = {}) {
  const liveDataSheetId = Number(sheet.liveDataSheetId);
  if (Number.isInteger(liveDataSheetId) && liveDataSheetId > 0) {
    return liveDataSheetId;
  }
  const topologyLiveSheetId = Number(sheet.topologyLiveSheetId);
  if (Number.isInteger(topologyLiveSheetId) && topologyLiveSheetId > 0) {
    return topologyLiveSheetId;
  }
  if (sheet.source === "live") {
    const sourceSheetId = Number(sheet.sourceSheetId);
    return Number.isInteger(sourceSheetId) && sourceSheetId > 0 ? sourceSheetId : null;
  }
  return null;
}

function identityUnresolvedItem(session, period = "current") {
  const sheets = (session.sheets || [])
    .filter((sheet) => !isStableStreamerId(sheet?.streamerId))
    .map((sheet) => ({
      ...evidenceSegment(sheet),
      identityTargetLiveSheetId: identityTargetLiveSheetId(sheet),
    }));
  return {
    key: `${period}:${session.accountKey}:${session.hostSessionId}`,
    period,
    hostSessionId: session.hostSessionId,
    businessDate: session.businessDate,
    roomId: session.roomId,
    roomName: session.roomName,
    accountId: session.accountId,
    accountName: session.accountName,
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    sheets,
  };
}

function identityUnresolvedForScope(scope, period = "current") {
  return flattenHostSessions(scope?.data?.accounts || [])
    .filter((session) => !isStableStreamerId(session?.streamerId))
    .map((session) => identityUnresolvedItem(session, period))
    .sort((left, right) =>
      absoluteSessionEnd(right.businessDate, right.endMinute) -
      absoluteSessionEnd(left.businessDate, left.endMinute) ||
      left.period.localeCompare(right.period)
    );
}

function identityUnresolvedSummary(items = []) {
  const dataSheetIds = new Set();
  for (const item of items) {
    for (const sheet of item.sheets || []) {
      const dataSheetId = Number(sheet.identityTargetLiveSheetId);
      if (Number.isInteger(dataSheetId) && dataSheetId > 0) {
        dataSheetIds.add(dataSheetId);
      }
    }
  }
  return {
    sessionCount: items.length,
    dataSheetCount: dataSheetIds.size,
    items,
  };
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

function historyItem(session, period = "current") {
  const evidenceSegments = (session.sheets || []).map(evidenceSegment);
  return {
    historyKey: `${period}:${session.accountKey}:${session.hostSessionId}`,
    period,
    hostSessionId: session.hostSessionId,
    streamerId: session.streamerId,
    hostName: session.hostName,
    businessDate: session.businessDate,
    accountId: session.accountId,
    accountKey: session.accountKey,
    accountName: session.accountName,
    roomId: session.roomId,
    roomName: session.roomName,
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    durationMinutes: durationMinutes(session),
    sourceSheetIds: evidenceSegments
      .map((segment) => segment.sourceSheetId)
      .filter((id) => Number.isInteger(id)),
    scheduleEntryIds: evidenceSegments
      .map((segment) => segment.scheduleEntryId)
      .filter((id) => Number.isInteger(id)),
    coverage: addCoverage(emptyCoverage(), session.sheets),
    evidenceSegments,
    metrics: session.metrics,
    chain: session.chain,
    contextEvidenceSegments: (session.evidenceSheets || session.sheets || []).map(evidenceSegment),
    sheets: session.sheets,
  };
}

function normalizeComparisonMode(value) {
  if (value === undefined || value === null || value === "") return "inter";
  if (value === "inter" || value === "self") return value;
  throw comparisonError("mode 必须是 inter 或 self");
}

function accountIdentity({ accountId, roomId, roomName, accountName } = {}) {
  const candidateAccountId = Number(accountId);
  const stableAccountId = Number.isInteger(candidateAccountId) && candidateAccountId > 0
    ? candidateAccountId
    : null;
  const candidateRoomId = Number(roomId);
  const roomKey = Number.isInteger(candidateRoomId) && candidateRoomId > 0
    ? `room:${candidateRoomId}`
    : `room-name:${String(roomName || "")}`;
  const normalizedName = String(accountName || "未标注账号");
  const accountFallbackKey = `${roomKey}:name:${normalizedName}`;
  return {
    accountId: stableAccountId,
    accountKey: stableAccountId === null
      ? accountFallbackKey
      : `${roomKey}:account:${stableAccountId}`,
    accountFallbackKey,
    accountIdentityKind: stableAccountId === null ? "fallback_room_name" : "account_id",
  };
}

function appendBreakdownSession(group, session, sourceRowsById) {
  group.sessions.push(session);
  for (const row of sourceRowsForSession(session, sourceRowsById)) {
    const id = Number(row?.id);
    if (!Number.isInteger(id) || group.sourceRowIds.has(id)) continue;
    group.sourceRowIds.add(id);
    group.sourceRows.push(row);
  }
}

function breakdownItem(source, group) {
  const aggregate = aggregateSourceMetrics(source, group.sourceRows);
  return {
    ...group.identity,
    sessionCount: group.sessions.length,
    durationMinutes: aggregate.durationMinutes,
    coverage: group.sessions.reduce(
      (total, session) => addCoverage(total, session.sheets),
      emptyCoverage()
    ),
    metrics: aggregate.metrics,
  };
}

function buildBreakdowns({ source, accounts, sourceSheets, streamerIds }) {
  const sourceRowsById = new Map(
    (sourceSheets || [])
      .map((sheet) => [Number(sheet?.id), sheet])
      .filter(([id]) => Number.isInteger(id))
  );
  const selectedIds = new Set(streamerIds || []);
  const accountGroups = new Map();
  const slotGroups = new Map();
  const slotExcluded = {
    count: 0,
    reasons: { missing_start_time: 0 },
  };

  for (const session of flattenHostSessions(accounts)) {
    if (!selectedIds.has(session.streamerId)) continue;
    const streamerId = session.streamerId;
    const name = session.hostName || `主播 #${streamerId}`;
    const accountName = session.accountName || "未标注账号";
    const accountGroupKey = `${streamerId}:${session.accountKey}`;
    if (!accountGroups.has(accountGroupKey)) {
      accountGroups.set(accountGroupKey, {
        identity: {
          streamerId,
          name,
          accountId: session.accountId,
          accountName,
          accountKey: session.accountKey,
          accountFallbackKey: session.accountFallbackKey,
          alignmentStatus: session.accountIdentityKind,
        },
        sessions: [],
        sourceRows: [],
        sourceRowIds: new Set(),
      });
    }
    appendBreakdownSession(accountGroups.get(accountGroupKey), session, sourceRowsById);

    const startMinute = Number(session.startMinute);
    if (!Number.isFinite(startMinute)) {
      slotExcluded.count += 1;
      slotExcluded.reasons.missing_start_time += 1;
      continue;
    }
    const slotStartMinute = Math.floor(startMinute / 120) * 120;
    const slotKey = `${streamerId}:${slotStartMinute}`;
    if (!slotGroups.has(slotKey)) {
      slotGroups.set(slotKey, {
        identity: {
          streamerId,
          name,
          slotStartMinute,
          slotEndMinute: slotStartMinute + 120,
        },
        sessions: [],
        sourceRows: [],
        sourceRowIds: new Set(),
      });
    }
    appendBreakdownSession(slotGroups.get(slotKey), session, sourceRowsById);
  }

  const sortByIdentity = (left, right) =>
    left.name.localeCompare(right.name, "zh-CN") ||
    left.streamerId - right.streamerId ||
    String(left.accountName || "").localeCompare(String(right.accountName || ""), "zh-CN") ||
    Number(left.slotStartMinute || 0) - Number(right.slotStartMinute || 0);
  return {
    accounts: [...accountGroups.values()]
      .map((group) => breakdownItem(source, group))
      .sort(sortByIdentity),
    slots: [...slotGroups.values()]
      .map((group) => breakdownItem(source, group))
      .sort(sortByIdentity),
    slotExcluded,
  };
}

function profileMap(profiles = []) {
  return new Map(profiles.map((profile) => [profile.streamerId, profile]));
}

function periodAvailability(current, baseline) {
  if (current && baseline) return { status: "available" };
  if (current) return { status: "missing_baseline", reason: "baseline_empty" };
  if (baseline) return { status: "unavailable", reason: "current_empty" };
  return { status: "unavailable", reason: "no_evidence" };
}

function comparePeriodItem(current, baseline, overrides = {}) {
  const reference = current || baseline || {};
  return {
    ...reference,
    ...overrides,
    sessionCount: current?.sessionCount ?? null,
    baselineSessionCount: baseline?.sessionCount ?? null,
    durationMinutes: current?.durationMinutes ?? null,
    baselineDurationMinutes: baseline?.durationMinutes ?? null,
    coverage: {
      current: current?.coverage || emptyCoverage(),
      baseline: baseline?.coverage || emptyCoverage(),
    },
    metrics: current?.metrics || {},
    baselineMetrics: baseline?.metrics || {},
    comparisonMetrics: metricComparison(current?.metrics || {}, baseline?.metrics || {}),
    availability: periodAvailability(current, baseline),
  };
}

function accountFallbackKey(item) {
  return item?.accountFallbackKey || accountIdentity(item).accountFallbackKey;
}

function unmatchedAccountAlignment(item, oppositeItems = []) {
  const sameFallback = oppositeItems.filter(
    (candidate) => accountFallbackKey(candidate) === accountFallbackKey(item)
  );
  if (!sameFallback.length) return item.accountIdentityKind || item.alignmentStatus || "account_id";
  const hasAccountId = Number.isInteger(item.accountId);
  if (hasAccountId && sameFallback.some((candidate) => Number.isInteger(candidate.accountId))) {
    return "identity_conflict";
  }
  return "identity_incomplete";
}

function alignAccountBreakdowns(currentItems = [], baselineItems = []) {
  const unusedBaseline = new Set(baselineItems);
  const rows = [];

  for (const current of currentItems) {
    let baseline = null;
    for (const candidate of unusedBaseline) {
      const sameAccountId = Number.isInteger(current.accountId)
        && current.accountId === candidate.accountId;
      const sameFallbackWithoutIds = current.accountId === null
        && candidate.accountId === null
        && accountFallbackKey(current) === accountFallbackKey(candidate);
      if (sameAccountId || sameFallbackWithoutIds) {
        baseline = candidate;
        break;
      }
    }
    if (baseline) {
      unusedBaseline.delete(baseline);
      rows.push(comparePeriodItem(current, baseline, {
        alignmentStatus: current.accountId === null ? "fallback_room_name" : "account_id",
      }));
      continue;
    }
    rows.push(comparePeriodItem(current, null, {
      alignmentStatus: unmatchedAccountAlignment(current, baselineItems),
    }));
  }

  for (const baseline of unusedBaseline) {
    rows.push(comparePeriodItem(null, baseline, {
      alignmentStatus: unmatchedAccountAlignment(baseline, currentItems),
    }));
  }

  return rows.sort((left, right) =>
    String(left.name || "").localeCompare(String(right.name || ""), "zh-CN") ||
    Number(left.streamerId || 0) - Number(right.streamerId || 0) ||
    String(left.accountName || "").localeCompare(String(right.accountName || ""), "zh-CN") ||
    String(left.accountKey || "").localeCompare(String(right.accountKey || ""), "zh-CN")
  );
}

function alignSlotBreakdowns(currentItems = [], baselineItems = []) {
  const currentByKey = new Map(
    currentItems.map((item) => [`${item.streamerId}:${item.slotStartMinute}`, item])
  );
  const baselineByKey = new Map(
    baselineItems.map((item) => [`${item.streamerId}:${item.slotStartMinute}`, item])
  );
  const keys = new Set([...currentByKey.keys(), ...baselineByKey.keys()]);
  return [...keys].map((key) => comparePeriodItem(
    currentByKey.get(key) || null,
    baselineByKey.get(key) || null,
    { alignmentStatus: "slot_start" }
  )).sort((left, right) =>
    String(left.name || "").localeCompare(String(right.name || ""), "zh-CN") ||
    Number(left.streamerId || 0) - Number(right.streamerId || 0) ||
    Number(left.slotStartMinute || 0) - Number(right.slotStartMinute || 0)
  );
}

function historyForProfiles(profiles = [], period) {
  return profiles.flatMap((profile) => profile.sessions || []).map((session) => historyItem(session, period));
}

function scopeSummary(scope) {
  return {
    startDate: scope.data.startDate,
    endDate: scope.data.endDate,
    roomId: scope.data.roomId,
    accountName: scope.data.accountName,
    productId: scope.data.productId,
    accountId: scope.data.accountId,
  };
}

function accountNames(...scopes) {
  return [...new Set(scopes.flatMap((scope) =>
    (scope?.data?.accounts || []).map((account) => String(account.accountName || "").trim())
  ).filter(Boolean))].sort((left, right) => left.localeCompare(right, "zh-CN"));
}

function assertSelectionForMode(mode, selectedIds) {
  if (mode === "self" && selectedIds.length !== 1) {
    throw comparisonError("主播自比必须选择 1 位主播");
  }
  if (mode === "inter" && (selectedIds.length < 2 || selectedIds.length > 4)) {
    throw comparisonError("主播对比必须选择 2–4 位主播");
  }
}

function availabilityScope({ source, mode, scope, currentRange, baselineRange = null }) {
  return {
    roomId: scope.data.roomId,
    source,
    mode,
    productId: scope.data.productId,
    accountId: scope.data.accountId,
    currentRange,
    baselineRange,
  };
}

function assertSingleProduct(productId, roomId) {
  // 旧单房间调用暂保留；新范围不混全部经营品。
  if (productId === "all" || (productId === undefined && (roomId == null || roomId === ""))) {
    throw comparisonError("主播对比必须选择单一经营品");
  }
}

function createStreamerComparisonService({ chainsService } = {}) {
  if (!chainsService?.loadScope || !chainsService?.loadScopes) {
    throw comparisonError("streamer comparison chainsService 未配置", 503);
  }

  async function getPerformance(params = {}) {
    const allowed = ["source", "productId", "startDate", "endDate", "accountId"];
    if (!params || typeof params !== "object" || Array.isArray(params) ||
        Object.keys(params).some(key => !allowed.includes(key))) {
      throw comparisonError("performance 仅支持 source、productId、startDate、endDate、accountId");
    }
    const { source, productId, startDate, endDate } = params;
    let accountId = null;
    if (Object.hasOwn(params, "accountId")) {
      const value = params.accountId;
      if (!["string","number"].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) ||
          !Number.isSafeInteger(Number(value))) throw comparisonError("accountId 必须为正整数");
      accountId = Number(value);
    }
    if (!["live","qianchuan"].includes(source)) throw comparisonError("source 必须为 live 或 qianchuan");
    if (typeof startDate !== "string" || typeof endDate !== "string") throw comparisonError("必须提供起止日期");
    const product = normalizeProductScope({ productId }).productId;
    if (!Number.isSafeInteger(product) || product <= 0) throw comparisonError("必须选择单一经营品");
    const ranges = equalPreviousCalendarRange({ startDate, endDate, maxDays: 31 });
    const scopes = await chainsService.loadScopes({ source, productId: product, startDate, endDate },
      [ranges.currentRange, ranges.baselineRange]);
    if (!Array.isArray(scopes) || scopes.length !== 2 || scopes.some(scope =>
      !Array.isArray(scope?.data?.accounts) || !Array.isArray(scope?.sourceSheets))) {
      throw comparisonError("performance 两期数据读取不完整", 503);
    }
    return buildPerformanceResponse({ source, productId: product, accountId, ranges,
      currentScope: scopes[0], baselineScope: scopes[1], compareMetrics: metricComparison });
  }

  async function getOverview({
    source,
    startDate,
    endDate,
    roomId,
    accountName = null,
    productId,
    accountId,
    focusStreamerId = null,
    streamerIds = [],
    mode = "inter",
  } = {}) {
    if (source !== "live" && source !== "qianchuan") {
      throw comparisonError(`未知对比数据来源: ${source}`);
    }
    assertSource(source);
    assertSingleProduct(productId, roomId);
    const comparisonMode = normalizeComparisonMode(mode);
    const requestedFocusId = normalizeStreamerId(focusStreamerId);
    const requestedIds = normalizeStreamerIds(streamerIds);
    const selectedIds = comparisonMode === "self" && !requestedIds.length && requestedFocusId
      ? [requestedFocusId]
      : requestedIds;
    assertSelectionForMode(comparisonMode, selectedIds);

    const scopeParams = {
      source,
      startDate,
      endDate,
      roomId,
      accountName, productId, accountId,
    };
    if (comparisonMode === "self") {
      const ranges = equalPreviousCalendarRange({ startDate, endDate, maxDays: 31 });
      const [currentScope, baselineScope] = await chainsService.loadScopes(scopeParams, [ranges.currentRange, ranges.baselineRange]);
      const currentProfiles = buildGroups({
        source,
        accounts: currentScope.data.accounts,
        sourceSheets: currentScope.sourceSheets,
      }).profiles;
      const baselineProfiles = buildGroups({
        source,
        accounts: baselineScope.data.accounts,
        sourceSheets: baselineScope.sourceSheets,
      }).profiles;
      const currentById = profileMap(currentProfiles);
      const baselineById = profileMap(baselineProfiles);
      const selectedProfiles = selectedIds
        .map((streamerId) => {
          const current = currentById.get(streamerId) || null;
          const baseline = baselineById.get(streamerId) || null;
          return current || baseline
            ? comparePeriodItem(current, baseline, { streamerId })
            : null;
        })
        .filter(Boolean);
      const currentSelectedProfiles = selectedIds
        .map((streamerId) => currentById.get(streamerId))
        .filter(Boolean);
      const baselineSelectedProfiles = selectedIds
        .map((streamerId) => baselineById.get(streamerId))
        .filter(Boolean);
      const currentBreakdowns = buildBreakdowns({
        source,
        accounts: currentScope.data.accounts,
        sourceSheets: currentScope.sourceSheets,
        streamerIds: selectedIds,
      });
      const baselineBreakdowns = buildBreakdowns({
        source,
        accounts: baselineScope.data.accounts,
        sourceSheets: baselineScope.sourceSheets,
        streamerIds: selectedIds,
      });
      const history = [
        ...historyForProfiles(currentSelectedProfiles, "current"),
        ...historyForProfiles(baselineSelectedProfiles, "baseline"),
      ].sort((left, right) =>
        absoluteSessionEnd(right.businessDate, right.endMinute) -
        absoluteSessionEnd(left.businessDate, left.endMinute) ||
        left.period.localeCompare(right.period)
      );
      const rosterIds = new Set([...currentById.keys(), ...baselineById.keys()]);
      const selectedProfile = selectedProfiles[0] || null;
      const identityUnresolved = identityUnresolvedSummary([
        ...identityUnresolvedForScope(currentScope, "current"),
        ...identityUnresolvedForScope(baselineScope, "baseline"),
      ]);

      return {
        mode: comparisonMode,
        source,
        scope: scopeSummary(currentScope),
        coverage: currentScope.data.coverage,
        periodCoverage: {
          current: currentScope.data.coverage,
          baseline: baselineScope.data.coverage,
        },
        identityUnresolved,
        identityUnresolvedCount: identityUnresolved.sessionCount,
        accounts: accountNames(currentScope, baselineScope),
        roster: [...rosterIds]
          .map((streamerId) => rosterItem(comparePeriodItem(
            currentById.get(streamerId) || null,
            baselineById.get(streamerId) || null,
            { streamerId }
          )))
          .sort((left, right) =>
            left.name.localeCompare(right.name, "zh-CN") || left.streamerId - right.streamerId
          ),
        selectedProfiles,
        missingSelectedStreamerIds: selectedIds.filter(
          (streamerId) => !currentById.has(streamerId) && !baselineById.has(streamerId)
        ),
        currentEmptySelectedStreamerIds: selectedIds.filter(
          (streamerId) => !currentById.has(streamerId)
        ),
        focusedProfile: selectedProfile,
        comparison: {
          kind: "previous_period",
          currentRange: ranges.currentRange,
          baselineRange: ranges.baselineRange,
          availability: selectedProfile?.availability || periodAvailability(null, null),
        },
        breakdowns: {
          accounts: alignAccountBreakdowns(
            currentBreakdowns.accounts,
            baselineBreakdowns.accounts
          ),
          slots: alignSlotBreakdowns(
            currentBreakdowns.slots,
            baselineBreakdowns.slots
          ),
          slotExcluded: {
            current: currentBreakdowns.slotExcluded,
            baseline: baselineBreakdowns.slotExcluded,
          },
        },
        history,
      };
    }

    const scope = await chainsService.loadScope(scopeParams);
    const { profiles } = buildGroups({
      source,
      accounts: scope.data.accounts,
      sourceSheets: scope.sourceSheets,
    });
    const byId = new Map(profiles.map((profile) => [profile.streamerId, profile]));
    const focusId = requestedFocusId ?? profiles[0]?.streamerId ?? null;

    if (focusId !== null && !byId.has(focusId) && !requestedIds.includes(focusId)) {
      throw comparisonError("focusStreamerId 不在当前筛选范围内");
    }

    const selectedIdsForInter = [...selectedIds];
    const focusedProfile = focusId === null ? null : byId.get(focusId);
    const selectedProfiles = selectedIdsForInter
      .map((streamerId) => byId.get(streamerId))
      .filter(Boolean);
    const historyProfiles = selectedProfiles.length
      ? selectedProfiles
      : focusedProfile
        ? [focusedProfile]
        : [];
    const history = historyProfiles
      .flatMap((profile) => profile.sessions || [])
      .map(historyItem)
      .sort((left, right) =>
        absoluteSessionEnd(right.businessDate, right.endMinute) -
        absoluteSessionEnd(left.businessDate, left.endMinute)
      );
    const breakdowns = buildBreakdowns({
      source,
      accounts: scope.data.accounts,
      sourceSheets: scope.sourceSheets,
      streamerIds: historyProfiles.map((profile) => profile.streamerId),
    });
    const identityUnresolved = identityUnresolvedSummary(
      identityUnresolvedForScope(scope)
    );

    return {
      mode: comparisonMode,
      source,
      scope: scopeSummary(scope),
      coverage: scope.data.coverage,
      identityUnresolved,
      identityUnresolvedCount: identityUnresolved.sessionCount,
      accounts: accountNames(scope),
      roster: profiles.map(rosterItem),
      selectedProfiles,
      missingSelectedStreamerIds: selectedIdsForInter.filter((streamerId) => !byId.has(streamerId)),
      focusedProfile: focusedProfile || null,
      breakdowns,
      history,
    };
  }

  async function getAvailability({
    source,
    startDate,
    endDate,
    roomId,
    accountName = null,
    productId,
    accountId,
    mode = "inter",
  } = {}) {
    if (source !== "live" && source !== "qianchuan") {
      throw comparisonError(`未知对比数据来源: ${source}`);
    }
    assertSource(source);
    assertSingleProduct(productId, roomId);
    const comparisonMode = normalizeComparisonMode(mode);
    const scopeParams = { source, startDate, endDate, roomId, accountName, productId, accountId };

    if (comparisonMode === "self") {
      const ranges = equalPreviousCalendarRange({ startDate, endDate, maxDays: 31 });
      const [currentScope, baselineScope] = await chainsService.loadScopes(scopeParams, [ranges.currentRange, ranges.baselineRange]);
      const currentByStreamerId = observedAvailability(currentScope.data.accounts);
      const baselineByStreamerId = observedAvailability(baselineScope.data.accounts);
      const streamerIds = new Set([
        ...currentByStreamerId.keys(),
        ...baselineByStreamerId.keys(),
      ]);
      const availabilityByStreamerId = Object.fromEntries([...streamerIds].map((streamerId) => {
        const current = currentByStreamerId.get(streamerId) || noObservedAvailability();
        const baseline = baselineByStreamerId.get(streamerId) || noObservedAvailability();
        return [streamerId, {
          streamerId,
          inter: null,
          self: {
            current,
            baseline,
            comparisonEligible: current.status === "confirmed"
              && baseline.status === "confirmed"
              && current.confirmedSessionCount > 0
              && baseline.confirmedSessionCount > 0,
          },
        }];
      }));
      const identityUnresolved = identityUnresolvedSummary([
        ...identityUnresolvedForScope(currentScope, "current"),
        ...identityUnresolvedForScope(baselineScope, "baseline"),
      ]);
      return {
        scope: availabilityScope({
          source,
          mode: comparisonMode,
          scope: currentScope,
          currentRange: ranges.currentRange,
          baselineRange: ranges.baselineRange,
        }),
        identityUnresolved,
        identityUnresolvedCount: identityUnresolved.sessionCount,
        availabilityByStreamerId,
      };
    }

    const scope = await chainsService.loadScope(scopeParams);
    const byStreamerId = observedAvailability(scope.data.accounts);
    const identityUnresolved = identityUnresolvedSummary(
      identityUnresolvedForScope(scope)
    );
    return {
      scope: availabilityScope({
        source,
        mode: comparisonMode,
        scope,
        currentRange: { startDate, endDate },
      }),
      identityUnresolved,
      identityUnresolvedCount: identityUnresolved.sessionCount,
      availabilityByStreamerId: Object.fromEntries([...byStreamerId].map(
        ([streamerId, availability]) => [
          streamerId,
          availabilityResponseItem(streamerId, availability),
        ]
      )),
    };
  }

  return { getOverview, getAvailability, getPerformance };
}

module.exports = {
  createStreamerComparisonService,
  normalizeStreamerIds,
  buildGroups,
  buildBreakdowns,
  isConfirmedHostSession,
  observedAvailability,
};
