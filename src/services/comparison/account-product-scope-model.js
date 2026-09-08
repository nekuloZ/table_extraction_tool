const { aggregateSourceMetrics } = require("../../domain/comparison/source-metric-contracts");
const { businessDate, matchesProductScope } = require("../../domain/account-product-scope");


function aggregateScopeMetrics(source, rows) {
  const normalized = rows.map(row => ({ ...row, business_date: businessDate(row) }));
  const result = aggregateSourceMetrics(source, normalized);
  const included = normalized.filter(row => row.status === "completed");
  const missingDuration = !included.length || included.some(row => {
    const start = row.start_minute ?? row.startMinute, end = row.end_minute ?? row.endMinute;
    return start == null || end == null || !Number.isFinite(Number(start)) ||
      !Number.isFinite(Number(end)) || Number(end) <= Number(start);
  });
  if (missingDuration) {
    result.durationMinutes = null;
    for (const key of Object.keys(result.metrics)) {
      if (/^(hourly|qianchuanHourly)/.test(key)) delete result.metrics[key];
    }
  }
  return result;
}

// 链先完整构建，再投影统计纳入段；前序保留在 segments/evidenceSheets 中。
function projectScopeTree({ tree, source, sourceSheets, topologySheets, resolve, scope, startDate, endDate }) {
  const selected = new Map();
  for (const row of topologySheets) {
    const identity = resolve(row), date = businessDate(row);
    if (date >= startDate && date <= endDate && matchesProductScope(identity, scope)) selected.set(Number(row.id), identity);
  }
  const sourceById = new Map(sourceSheets.map(row => [Number(row.id), row]));
  const selectedSourceIds = new Set();
  const accounts = [];
  const productGroups = new Map();
  for (const account of tree.accounts) {
    const dates = [];
    for (const date of account.dates) {
      const chains = [];
      for (const chain of date.chains) {
        // 已有数值不代表已确认；覆盖状态必须与 completed-only 统计一致。
        const scopeSegments = chain.segments.map(segment => segment.coverageStatus === "included" &&
          sourceById.get(Number(segment.sourceSheetId))?.status !== "completed"
          ? { ...segment, coverageStatus: "needs_review" } : segment);
        const selectedSegments = scopeSegments.filter(s => selected.has(Number(s.topologyLiveSheetId ?? s.liveDataSheetId ?? s.sourceSheetId)));
        if (!selectedSegments.length) continue;
        const segments = scopeSegments.map(s => {
          const identity = selected.get(Number(s.topologyLiveSheetId ?? s.liveDataSheetId ?? s.sourceSheetId));
          if (identity) {
            if (s.sourceSheetId != null) selectedSourceIds.add(Number(s.sourceSheetId));
            if (!productGroups.has(identity.groupKey)) productGroups.set(identity.groupKey, {
              ...identity, accountName: account.accountName, sourceIds: new Set(), topologyIds: new Set(),
              chainIds: new Set(), coverage: {}, roomIds: new Set(),
            });
            const group = productGroups.get(identity.groupKey);
            group.topologyIds.add(Number(s.topologyLiveSheetId ?? s.sourceSheetId));
            group.chainIds.add(chain.chainId);
            group.roomIds.add(s.roomId);
            group.coverage[s.coverageStatus] = (group.coverage[s.coverageStatus] || 0) + 1;
            if (s.streamerId == null) group.coverage.identity_unresolved = (group.coverage.identity_unresolved || 0) + 1;
            if (s.sourceSheetId != null) group.sourceIds.add(Number(s.sourceSheetId));
          }
          return { ...s, inScope: Boolean(identity), ...(identity || {}) };
        });
        const segmentByTopologyId = new Map(segments.map(s => [s.topologyLiveSheetId, s]));
        const includedRows = selectedSegments.map(s => sourceById.get(Number(s.sourceSheetId))).filter(Boolean);
        const coverage = {};
        for (const s of selectedSegments) coverage[s.coverageStatus] = (coverage[s.coverageStatus] || 0) + 1;
        coverage.identity_unresolved = selectedSegments.filter(s => s.streamerId == null).length;
        const hostSessions = chain.hostSessions.flatMap(host => {
          const sheets = host.sheets.filter(s => selected.has(Number(s.topologyLiveSheetId ?? s.liveDataSheetId ?? s.sourceSheetId)))
            .map(s => segmentByTopologyId.get(s.topologyLiveSheetId));
          if (!sheets.length) return [];
          const rows = sheets.map(s => sourceById.get(Number(s.sourceSheetId))).filter(Boolean);
          const aggregate = aggregateScopeMetrics(source, rows);
          return [{ ...host, productId: scope.productId, businessDate: sheets[0].businessDate, sheets, evidenceSheets: segments,
            durationMinutes: aggregate.durationMinutes,
            startMinute: sheets[0].startMinute, endMinute: sheets.at(-1).endMinute +
              (Date.parse(sheets.at(-1).businessDate) - Date.parse(sheets[0].businessDate)) / 60000,
            metrics: aggregate.metrics }];
        });
        chains.push({ ...chain, segments, hostSessions, coverage,
          metrics: aggregateScopeMetrics(source, includedRows).metrics });
      }
      if (chains.length) dates.push({ ...date, chains });
    }
    if (dates.length) accounts.push({ ...account, dates });
  }
  const rows = [...selectedSourceIds].map(id => sourceById.get(id)).filter(Boolean);
  const groups = [...productGroups.values()].map(group => {
    const groupRows = [...group.sourceIds].map(id => sourceById.get(id)).filter(Boolean);
    return { groupKey: group.groupKey, productId: group.productId, accountId: group.accountId,
      accountName: group.accountName, productStatus: group.productStatus, coverage: group.coverage,
      roomIds: [...group.roomIds], chainIds: [...group.chainIds], topologyIds: [...group.topologyIds],
      sourceSheetIds: [...group.sourceIds], ...aggregateScopeMetrics(source, groupRows) };
  });
  return { tree: { ...tree, accounts }, sourceSheets: rows.map(row => ({ ...row, business_date: businessDate(row) })), groups };
}

function productTotals(source, groups, sourceSheets, products) {
  const byId = new Map(sourceSheets.map(row => [Number(row.id), row]));
  const names = new Map(products.map(p => [Number(p.id), p.name]));
  const grouped = new Map();
  for (const account of groups) {
    if (!grouped.has(account.productId)) grouped.set(account.productId, []);
    grouped.get(account.productId).push(account);
  }
  return [...grouped].map(([productId, accounts]) => {
    const ids = new Set(accounts.flatMap(a => a.sourceSheetIds));
    const rows = [...ids].map(id => byId.get(id)).filter(Boolean);
    return { productId, productName: names.get(productId) || "未分类", accounts,
      accountCount: new Set(accounts.map(a => a.accountId).filter(id => id != null)).size,
      sourceSheetIds: [...ids], ...aggregateScopeMetrics(source, rows) };
  });
}
module.exports = { projectScopeTree, productTotals, aggregateScopeMetrics };
