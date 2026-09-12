const { analysisTotalsWithQuality } = require("./account-product-scope-model");
const { sourceMetricDependencies, sourceMetricEvidence } = require("../../domain/comparison/source-metric-contracts");

const stableId = value => Number.isSafeInteger(value) && value > 0;
const emptyCoverage = () => ({ included: 0, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 });
const evidenceId = (source, id) => source + ":" + id;

// Pure projection of the two scopes already read in one transaction.
function projectPerformancePeriod(source, scope, evidenceById) {
  const tree = { accounts: scope.data.accounts };
  const accountNames = new Map(tree.accounts.filter(account=>stableId(account.accountId))
    .map(account=>[account.accountId,account.accountName]));
  const analysis = analysisTotalsWithQuality(source, tree, scope.sourceSheets, { active: false });
  const rows = new Map(scope.sourceSheets.map(row => [Number(row.id), row]));
  const seen = new Set(), missing = new Set();
  for (const account of tree.accounts) for (const date of account.dates) for (const chain of date.chains) {
    for (const segment of chain.segments) {
      if (!segment.inScope || seen.has(segment.topologyLiveSheetId)) continue;
      seen.add(segment.topologyLiveSheetId);
      const row = segment.sourceSheetId == null ? null : rows.get(Number(segment.sourceSheetId));
      if (!row) { missing.add(segment.topologyLiveSheetId); continue; }
      evidenceById[evidenceId(source, segment.sourceSheetId)] = {
        source, sourceSheetId: Number(segment.sourceSheetId),
        topologyLiveSheetId: segment.topologyLiveSheetId,
        liveDataSheetId: segment.liveDataSheetId ?? segment.topologyLiveSheetId,
        businessDate: segment.businessDate,
        startMinute: Number.isFinite(segment.startMinute) ? segment.startMinute : null,
        endMinute: Number.isFinite(segment.endMinute) ? segment.endMinute : null,
        accountId: stableId(segment.accountId) ? segment.accountId : null,
        accountName: accountNames.get(segment.accountId) || segment.accountDisplayName || segment.accountName || "",
        streamerId: stableId(segment.streamerId) ? segment.streamerId : null,
        hostName: segment.hostName || "",
        status: row.status, coverageStatus: segment.coverageStatus,
        ...sourceMetricEvidence(source, row),
      };
    }
  }
  const compact = bucket => ({
    metrics: bucket.metrics, durationMinutes: bucket.durationMinutes, durationQuality: bucket.durationQuality,
    effectiveDays: bucket.effectiveDays, coverage: { ...emptyCoverage(), ...bucket.coverage },
    evidenceIds: bucket.sourceSheetIds.map(id => evidenceId(source, id)),
    statisticEvidenceIds: bucket.statisticSourceSheetIds.map(id => evidenceId(source, id)),
    missingSourceTopologyIds: bucket.topologyIds.filter(id => missing.has(id)),
  });
  const hosts = new Map(), accounts = new Map();
  const coverage = emptyCoverage();
  const unresolved = { coverage: emptyCoverage(), evidenceIds: [], missingSourceTopologyIds: [] };
  for (const bucket of analysis.streamerTotals) {
    for (const [key, value] of Object.entries(bucket.coverage)) coverage[key] = (coverage[key] || 0) + value;
    if (stableId(bucket.streamerId)) hosts.set(bucket.streamerId, {
      name: bucket.hostName || "主播 #" + bucket.streamerId, period: compact(bucket),
    });
    else {
      for (const [key, value] of Object.entries(bucket.coverage)) unresolved.coverage[key] = (unresolved.coverage[key] || 0) + value;
      unresolved.evidenceIds.push(...bucket.sourceSheetIds.map(id => evidenceId(source,id)));
      unresolved.missingSourceTopologyIds.push(...bucket.topologyIds.filter(id => missing.has(id)));
    }
  }
  for (const bucket of analysis.streamerAccountTotals) {
    if (!stableId(bucket.streamerId)) continue;
    if (!accounts.has(bucket.streamerId)) accounts.set(bucket.streamerId, []);
    accounts.get(bucket.streamerId).push({
      accountId: bucket.accountId, accountName: accountNames.get(bucket.accountId) || bucket.accountName || "",
      key: bucket.groupKey, period: compact(bucket),
    });
  }
  return { hosts, accounts, unresolved, coverage: { ...coverage, topologyCount: seen.size,
    sourceCount: analysis.sourceSheetIds.length, statisticSourceCount: analysis.statisticSourceSheetIds.length } };
}

function comparePeriods(current, baseline, compareMetrics) {
  const comparisons = compareMetrics(current?.metrics || {}, baseline?.metrics || {});
  for (const entry of Object.values(comparisons)) {
    if (!Number.isFinite(entry.delta)) entry.delta = null;
    if (!Number.isFinite(entry.changeRate)) entry.changeRate = null;
  }
  return { current: current || null, baseline: baseline || null,
    availability: current && baseline ? "available" : current ? "missing_baseline" : "missing_current",
    comparisonMetrics: comparisons };
}

function alignAccounts(currentRows, baselineRows, compareMetrics) {
  // Unknown IDs get per-period evidence entries, never name-based alignment.
  const key = (row, period) => stableId(row.accountId) ? "account:" + row.accountId : period + ":" + row.key;
  const current = new Map(currentRows.map(row => [key(row,"current"),row]));
  const baseline = new Map(baselineRows.map(row => [key(row,"baseline"),row]));
  return [...new Set([...current.keys(), ...baseline.keys()])].map(accountKey => {
    const now = current.get(accountKey), before = baseline.get(accountKey), reference = now || before;
    return { accountKey, accountId: reference.accountId, accountName: reference.accountName,
      alignmentStatus: stableId(reference.accountId) ? "account_id" : "identity_unresolved",
      ...comparePeriods(now?.period, before?.period, compareMetrics) };
  });
}

function performanceAccountOptions(currentScope, baselineScope) {
  const options = new Map();
  for (const [period, scope] of [["current",currentScope],["baseline",baselineScope]]) {
    for (const account of scope.data.accounts) for (const date of account.dates) for (const chain of date.chains) {
      for (const segment of chain.segments) {
        if (!segment.inScope || !stableId(segment.accountId)) continue;
        const id = segment.accountId;
        if (!options.has(id)) options.set(id, {id,
          name: account.accountName || segment.accountDisplayName || segment.accountName || "账号 #"+id,
          current: false, baseline: false});
        options.get(id)[period] = true;
      }
    }
  }
  return [...options.values()].sort((a,b)=>a.id-b.id);
}

// Preserve chain context; only the selected account's in-scope segments enter any aggregate.
function filterPerformanceAccount(scope, accountId) {
  if (accountId === null) return scope;
  return {...scope, data:{...scope.data, accounts:scope.data.accounts.map(account=>({
    ...account, dates:account.dates.map(date=>({...date, chains:date.chains.map(chain=>({
      ...chain, segments:chain.segments.map(segment=>({...segment,
        inScope:Boolean(segment.inScope && segment.accountId === accountId)})),
    }))})),
  }))}};
}

function buildPerformanceResponse({ source, productId, accountId = null, ranges, currentScope, baselineScope, compareMetrics }) {
  const accountOptions = performanceAccountOptions(currentScope, baselineScope);
  const evidenceById = {};
  const current = projectPerformancePeriod(source, filterPerformanceAccount(currentScope, accountId), evidenceById);
  const baseline = projectPerformancePeriod(source, filterPerformanceAccount(baselineScope, accountId), evidenceById);
  const ids = [...new Set([...current.hosts.keys(), ...baseline.hosts.keys()])].sort((a,b)=>a-b);
  const accountBreakdowns = {};
  const streamers = ids.map(streamerId => {
    const now = current.hosts.get(streamerId), before = baseline.hosts.get(streamerId);
    const currentAccounts = current.accounts.get(streamerId) || [], baselineAccounts = baseline.accounts.get(streamerId) || [];
    const currentIds = new Set(currentAccounts.map(row=>row.accountId));
    const baselineIds = new Set(baselineAccounts.map(row=>row.accountId));
    const accountIdentityUnresolved = [...currentIds,...baselineIds].some(id=>!stableId(id));
    const compositionChanged = accountIdentityUnresolved ? null
      : currentIds.size !== baselineIds.size || [...currentIds].some(id=>!baselineIds.has(id));
    accountBreakdowns[streamerId] = alignAccounts(currentAccounts, baselineAccounts, compareMetrics);
    return { streamerId, name: (now || before).name, compositionChanged, accountIdentityUnresolved,
      ...comparePeriods(now?.period, before?.period, compareMetrics) };
  });
  return { version: 1,
    scope: { source, productId, productName: currentScope.data.products?.find(p=>Number(p.id)===productId)?.name || "",
      accountId, accountName: accountOptions.find(account=>account.id===accountId)?.name || "",
      currentRange: ranges.currentRange, baselineRange: ranges.baselineRange,
      summaryBasis: "confirmed_sources", comparisonBasis: "previous_equal_calendar_period" },
    periodCoverage: { current: current.coverage, baseline: baseline.coverage },
    streamers, accountOptions, accountBreakdowns, evidenceById, metricDependencies: sourceMetricDependencies(source),
    identityUnresolved: { current: current.unresolved, baseline: baseline.unresolved },
  };
}

module.exports = { buildPerformanceResponse };
