export const COMPARISON_SOURCES = Object.freeze(["live", "qianchuan"]);

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function copyMetricMap(metrics = {}) {
  return Object.fromEntries(
    Object.entries(metrics || {}).map(([key, metric]) => [
      key,
      {
        label: metric?.label || key,
        kind: metric?.kind || "counter",
        value: numberOrNull(metric?.value),
      },
    ])
  );
}

function normalizeCoverage(coverage = {}) {
  return {
    included: numberOrNull(coverage.included) || 0,
    pending: numberOrNull(coverage.pending) || 0,
    needs_review: numberOrNull(coverage.needs_review) || 0,
    missing_source: numberOrNull(coverage.missing_source) || 0,
    identity_unresolved: numberOrNull(coverage.identity_unresolved) || 0,
  };
}

function normalizeSummaryItem(item = {}) {
  return {
    groupKey: item.groupKey || "",
    productId: item.productId ?? null,
    productName: item.productName || "",
    productStatus: item.productStatus || "",
    accountCount: numberOrNull(item.accountCount),
    chainIds: item.chainIds || [],
    sourceSheetIds: item.sourceSheetIds || [],
    topologyIds: item.topologyIds || [],
    accountId: numberOrNull(item.accountId),
    accountName: item.accountName || "",
    roomId: numberOrNull(item.roomId),
    roomName: item.roomName || "",
    chainCount: numberOrNull(item.chainCount) ?? item.chainIds?.length ?? 0,
    durationMinutes: numberOrNull(item.durationMinutes),
    coverage: normalizeCoverage(item.coverage),
    metrics: copyMetricMap(item.metrics),
  };
}

function normalizeSheet(sheet = {}) {
  return {
    groupKey: sheet.groupKey || "",
    productId: sheet.productId ?? null,
    inScope: sheet.inScope !== false,
    source: sheet.source || "",
    sourceSheetId: numberOrNull(sheet.sourceSheetId),
    scheduleEntryId: numberOrNull(sheet.scheduleEntryId),
    businessDate: sheet.businessDate || "",
    roomId: numberOrNull(sheet.roomId),
    roomName: sheet.roomName || "",
    accountId: numberOrNull(sheet.accountId),
    accountName: sheet.accountName || "",
    hostName: sheet.hostName || "",
    streamerId: numberOrNull(sheet.streamerId),
    startMinute: numberOrNull(sheet.startMinute),
    endMinute: numberOrNull(sheet.endMinute),
    timeEvidenceStatus: normalizeTimeEvidenceStatus(sheet.timeEvidenceStatus),
    timeEvidenceSource: sheet.timeEvidenceSource || "",
    topologyLiveSheetId: numberOrNull(sheet.topologyLiveSheetId),
    predecessorLiveSheetId: numberOrNull(sheet.predecessorLiveSheetId),
    status: sheet.status || "pending",
    coverageStatus: sheet.coverageStatus || "pending",
    metrics: copyMetricMap(sheet.metrics),
  };
}

function normalizeTimeEvidenceStatus(value) {
  return ["verified", "pending", "unavailable"].includes(value)
    ? value
    : "unavailable";
}

function normalizeHostSession(session = {}) {
  return {
    hostSessionId: session.hostSessionId || "",
    streamerId: numberOrNull(session.streamerId),
    hostName: session.hostName || "",
    identityStatus: session.identityStatus || "identity_unresolved",
    startMinute: numberOrNull(session.startMinute),
    endMinute: numberOrNull(session.endMinute),
    metrics: copyMetricMap(session.metrics),
    sheets: (session.sheets || []).map(normalizeSheet),
  };
}

function normalizeChain(chain = {}) {
  return {
    chainId: chain.chainId || "",
    source: chain.source || "",
    topologyStatus: chain.topologyStatus === "confirmed" ? "confirmed" : "topology_unconfirmed",
    businessDate: chain.businessDate || "",
    roomId: numberOrNull(chain.roomId),
    roomName: chain.roomName || "",
    accountId: numberOrNull(chain.accountId),
    accountName: chain.accountName || "",
    startMinute: numberOrNull(chain.startMinute),
    endMinute: numberOrNull(chain.endMinute),
    timeEvidenceStatus: normalizeTimeEvidenceStatus(chain.timeEvidenceStatus),
    timeEvidenceSource: chain.timeEvidenceSource || "",
    metrics: copyMetricMap(chain.metrics),
    coverage: normalizeCoverage(chain.coverage),
    segments: (chain.segments || []).map(normalizeSheet),
    hostSessions: (chain.hostSessions || []).map(normalizeHostSession),
  };
}

function normalizeAccounts(accounts = []) {
  return accounts.map((account) => ({
    accountId: numberOrNull(account.accountId),
    accountName: account.accountName || "",
    roomId: numberOrNull(account.roomId),
    roomName: account.roomName || "",
    dates: (account.dates || []).map((date) => ({
      businessDate: date.businessDate || "",
      chains: (date.chains || []).map(normalizeChain),
    })),
  }));
}

function normalizeAnalysisRow(item) {
  return { ...normalizeSummaryItem(item), streamerId:numberOrNull(item.streamerId), hostName:item.hostName || "",
    businessDate:item.businessDate || "", identityStatus:item.identityStatus || "identity_unresolved",
    statisticSourceSheetIds:item.statisticSourceSheetIds || [] };
}
function normalizeAnalysis(value) {
  if (value == null) return null;
  if (value.version !== 1 || !value.appliedFilters ||
      !["sourceSheetIds","statisticSourceSheetIds","streamerTotals","dailyAccountTotals","dailyStreamerTotals"].every(key=>Array.isArray(value[key]))) {
    throw new Error("分析接口尚未就绪：缺少必要字段，请更新服务端后重试。");
  }
  return {version:1,appliedFilters:{...value.appliedFilters},sourceSheetIds:value.sourceSheetIds,
    statisticSourceSheetIds:value.statisticSourceSheetIds,
    streamerTotals:value.streamerTotals.map(normalizeAnalysisRow),dailyAccountTotals:value.dailyAccountTotals.map(normalizeAnalysisRow),
    dailyStreamerTotals:value.dailyStreamerTotals.map(normalizeAnalysisRow)};
}
function normalizeScope(payload = {}, source) {
  return {
    analysis: normalizeAnalysis(payload.analysis),
    filterOptions: payload.filterOptions && Array.isArray(payload.filterOptions.accounts) && Array.isArray(payload.filterOptions.streamers)
      ? payload.filterOptions : null,
    ...(payload.appliedFilters ? {appliedFilters:{...payload.appliedFilters}} : {}),
    ...(Array.isArray(payload.sourceSheetIds) ? {sourceSheetIds:payload.sourceSheetIds} : {}),
    ...(Array.isArray(payload.filterExclusions) ? {filterExclusions:payload.filterExclusions} : {}),
    productId: payload.productId ?? null,
    accountId: numberOrNull(payload.accountId),
    products: payload.products || [],
    source,
    startDate: payload.startDate || "",
    endDate: payload.endDate || "",
    roomId: numberOrNull(payload.roomId),
    coverage: normalizeCoverage(payload.coverage),
    summary: {
      rangeTotal: payload.summary?.rangeTotal ? normalizeSummaryItem(payload.summary.rangeTotal) : null,
      productTotals: (payload.summary?.productTotals || []).map(normalizeSummaryItem),
      roomTotal: normalizeSummaryItem(payload.summary?.roomTotal),
      accountTotals: (payload.summary?.accountTotals || []).map(normalizeSummaryItem),
    },
    accounts: normalizeAccounts(payload.accounts),
  };
}

function normalizeMetricComparison(metric = {}) {
  return {
    currentValue: numberOrNull(metric.currentValue),
    baselineValue: numberOrNull(metric.baselineValue),
    delta: numberOrNull(metric.delta),
    changeRate: numberOrNull(metric.changeRate),
  };
}

function normalizeComparison(comparison = null) {
  if (!comparison) return null;
  return {
    streamerTotals:(comparison.streamerTotals || []).map(item=>({...normalizeComparisonItem(item),streamerId:numberOrNull(item.streamerId)})),
    rangeTotal: comparison.rangeTotal ? normalizeComparisonItem(comparison.rangeTotal) : null,
    productTotals: (comparison.productTotals || []).map(normalizeComparisonItem),
    roomTotal: {
      metrics: Object.fromEntries(Object.entries(comparison.roomTotal?.metrics || {}).map(([key, metric]) => [
        key,
        normalizeMetricComparison(metric),
      ])),
    },
    accountTotals: (comparison.accountTotals || []).map((account) => ({
      ...normalizeComparisonItem(account),
      accountId: numberOrNull(account.accountId),
      accountName: account.accountName || "",
      availability: account.availability || "missing_baseline",
      metrics: Object.fromEntries(Object.entries(account.metrics || {}).map(([key, metric]) => [
        key,
        normalizeMetricComparison(metric),
      ])),
    })),
  };
}

function normalizeComparisonItem(item = {}) {
  return {
    groupKey: item.groupKey || "", productId: item.productId ?? null,
    availability: item.availability || "available",
    compositionChanged: Boolean(item.compositionChanged),
    currentAccountCount: numberOrNull(item.currentAccountCount),
    baselineAccountCount: numberOrNull(item.baselineAccountCount),
    currentDurationMinutes: numberOrNull(item.currentDurationMinutes),
    baselineDurationMinutes: numberOrNull(item.baselineDurationMinutes),
    metrics: Object.fromEntries(Object.entries(item.metrics || {}).map(([key,value]) => [key,normalizeMetricComparison(value)])),
  };
}

export function normalizeComparisonChains(payload = {}, {requireAnalysis = false} = {}) {
  if (requireAnalysis && (!payload.analysis || (payload.baseline && !payload.baseline.analysis))) {
    throw new Error("分析接口尚未就绪：缺少必要字段，请更新服务端后重试。");
  }
  const source = COMPARISON_SOURCES.includes(payload.source)
    ? payload.source
    : "live";
  const current = normalizeScope(payload, source);
  return {
    ...current,
    streamerId: numberOrNull(payload.streamerId),
    baseline: payload.baseline ? normalizeScope(payload.baseline, source) : null,
    comparisonAvailability: {
      status: ["available", "missing_baseline", "partial", "unavailable"].includes(payload.comparisonAvailability?.status)
        ? payload.comparisonAvailability.status
        : "unavailable",
      reason: payload.comparisonAvailability?.reason || "",
    },
    comparison: normalizeComparison(payload.comparison),
  };
}

export function metricValue(metrics, key) {
  return numberOrNull(metrics?.[key]?.value);
}

// 总计直接使用服务端结果；展开与场次选择不参与金额运算。
export function productComparisonRows(data) {
  const current = new Map((data?.summary?.productTotals || []).map(p => [p.productId,p]));
  const baseline = new Map((data?.baseline?.summary?.productTotals || []).map(p => [p.productId,p]));
  const names = new Map((data?.products || []).map(p => [Number(p.id),p.name]));
  return [...new Set([...current.keys(),...baseline.keys()])].map(productId => ({
    productId, productName: names.get(productId) || "未分类",
    current: current.get(productId) || null, baseline: baseline.get(productId) || null,
    comparison: data?.comparison?.productTotals?.find(p => p.productId === productId) || null,
    accounts: (data?.summary?.accountTotals || []).filter(a => a.productId === productId),
  }));
}

export function rangePresentationData(data) {
  return {...data, summary:{...data.summary,roomTotal:{...data.summary.rangeTotal,roomName:"当前品与账号范围"}},
    comparison:data.comparison ? {...data.comparison,roomTotal:data.comparison.rangeTotal} : null};
}

// Only restrict the chain picker. Server-derived summaries and chain metrics stay untouched.
export function filterChainAccounts(data, accountIds = null) {
  if (!data || accountIds === null) return data;
  const selected = new Set(accountIds.map(String));
  return {...data, accounts:(data.accounts || []).filter(account => selected.has(String(account.accountId)))};
}
