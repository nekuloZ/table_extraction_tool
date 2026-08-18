export const COMPARISON_SOURCES = Object.freeze(["live", "qianchuan"]);

function numberOrNull(value) {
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
    accountName: sheet.accountName || "",
    hostName: sheet.hostName || "",
    streamerId: numberOrNull(sheet.streamerId),
    startMinute: numberOrNull(sheet.startMinute),
    endMinute: numberOrNull(sheet.endMinute),
    predecessorSheetId: numberOrNull(sheet.predecessorSheetId),
    topologyLiveSheetId: numberOrNull(sheet.topologyLiveSheetId),
    predecessorLiveSheetId: numberOrNull(sheet.predecessorLiveSheetId),
    status: sheet.status || "pending",
    coverageStatus: sheet.coverageStatus || "pending",
    metrics: copyMetricMap(sheet.metrics),
  };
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
    accountName: chain.accountName || "",
    startMinute: numberOrNull(chain.startMinute),
    endMinute: numberOrNull(chain.endMinute),
    metrics: copyMetricMap(chain.metrics),
    coverage: normalizeCoverage(chain.coverage),
    segments: (chain.segments || []).map(normalizeSheet),
    hostSessions: (chain.hostSessions || []).map(normalizeHostSession),
  };
}

export function normalizeComparisonChains(payload = {}) {
  const source = COMPARISON_SOURCES.includes(payload.source)
    ? payload.source
    : "live";
  return {
    source,
    startDate: payload.startDate || "",
    endDate: payload.endDate || "",
    roomId: numberOrNull(payload.roomId),
    streamerId: numberOrNull(payload.streamerId),
    coverage: normalizeCoverage(payload.coverage),
    summary: {
      roomTotal: normalizeSummaryItem(payload.summary?.roomTotal),
      accountTotals: (payload.summary?.accountTotals || []).map(normalizeSummaryItem),
    },
    accounts: (payload.accounts || []).map((account) => ({
      accountName: account.accountName || "",
      roomId: numberOrNull(account.roomId),
      roomName: account.roomName || "",
      dates: (account.dates || []).map((date) => ({
        businessDate: date.businessDate || "",
        chains: (date.chains || []).map(normalizeChain),
      })),
    })),
  };
}

export function metricValue(metrics, key) {
  return numberOrNull(metrics?.[key]?.value);
}
