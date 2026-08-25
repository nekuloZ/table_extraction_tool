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
    accountId: numberOrNull(item.accountId),
    accountName: item.accountName || "",
    roomId: numberOrNull(item.roomId),
    roomName: item.roomName || "",
    chainCount: numberOrNull(item.chainCount) || 0,
    durationMinutes: numberOrNull(item.durationMinutes) || 0,
    coverage: normalizeCoverage(item.coverage),
    metrics: copyMetricMap(item.metrics),
  };
}

function normalizeSheet(sheet = {}) {
  return {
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

function normalizeScope(payload = {}, source) {
  return {
    source,
    startDate: payload.startDate || "",
    endDate: payload.endDate || "",
    roomId: numberOrNull(payload.roomId),
    coverage: normalizeCoverage(payload.coverage),
    summary: {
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
    roomTotal: {
      metrics: Object.fromEntries(Object.entries(comparison.roomTotal?.metrics || {}).map(([key, metric]) => [
        key,
        normalizeMetricComparison(metric),
      ])),
    },
    accountTotals: (comparison.accountTotals || []).map((account) => ({
      accountId: numberOrNull(account.accountId),
      accountName: account.accountName || "",
      availability: account.availability === "available" ? "available" : "missing_baseline",
      metrics: Object.fromEntries(Object.entries(account.metrics || {}).map(([key, metric]) => [
        key,
        normalizeMetricComparison(metric),
      ])),
    })),
  };
}

export function normalizeComparisonChains(payload = {}) {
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
