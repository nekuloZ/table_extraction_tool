const {
  COMPARISON_SOURCES,
  aggregateSourceMetrics,
  assertSource,
} = require("../domain/comparison/source-metric-contracts");
const { buildLiveChainTree } = require("./comparison/live-chain-model");
const { normalizeProductScope, createProductResolver } = require("../domain/account-product-scope");
const { createAccountProductScopeReader } = require("./comparison/account-product-scope-reader");
const { projectScopeTree, productTotals, aggregateScopeMetrics, analysisTotals, scopeIdentityOptions } = require("./comparison/account-product-scope-model");
const { normalizeSegmentFilters } = require("../domain/comparison/segment-filters");

const DAY_MS = 24 * 60 * 60 * 1000;

function comparisonError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeDate(value, field) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw comparisonError(`${field} 格式应为 YYYY-MM-DD`);
  }
  const timestamp = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    throw comparisonError(`${field} 必须是有效日期`);
  }
  return date;
}

function utcDateTimestamp(date, field) {
  return Date.parse(`${normalizeDate(date, field)}T00:00:00.000Z`);
}

function equalPreviousCalendarRange({ startDate, endDate, maxDays = 31 } = {}) {
  const startAt = utcDateTimestamp(startDate, "startDate");
  const endAt = utcDateTimestamp(endDate, "endDate");
  if (startAt > endAt) {
    throw comparisonError("startDate 不能晚于 endDate");
  }
  const dayCount = Math.floor((endAt - startAt) / DAY_MS) + 1;
  if (!Number.isInteger(maxDays) || maxDays < 1) {
    throw new Error("maxDays 必须是正整数");
  }
  if (dayCount > maxDays) {
    throw comparisonError(`主播自比当前范围最多 ${maxDays} 个自然日`);
  }
  const baselineEndAt = startAt - DAY_MS;
  const baselineStartAt = baselineEndAt - (dayCount - 1) * DAY_MS;
  return {
    currentRange: {
      startDate: new Date(startAt).toISOString().slice(0, 10),
      endDate: new Date(endAt).toISOString().slice(0, 10),
      dayCount,
    },
    baselineRange: {
      startDate: new Date(baselineStartAt).toISOString().slice(0, 10),
      endDate: new Date(baselineEndAt).toISOString().slice(0, 10),
      dayCount,
    },
  };
}

function normalizeRoomId(value) {
  const roomId = Number(value);
  if (!Number.isInteger(roomId) || roomId < 1 || roomId > 5) {
    throw comparisonError("roomId 必须是 1 到 5 的直播间 ID");
  }
  return roomId;
}

function normalizeStreamerId(value) {
  if (value === undefined || value === null || value === "") return null;
  const streamerId = Number(value);
  if (!Number.isInteger(streamerId) || streamerId <= 0) {
    throw comparisonError("streamerId 必须是正整数");
  }
  return streamerId;
}

function normalizeAccountName(value) {
  if (value === undefined || value === null || value === "") return null;
  const accountName = String(value).trim();
  if (!accountName) return null;
  if (accountName.length > 120) {
    throw comparisonError("accountName 不能超过 120 个字符");
  }
  return accountName;
}

function mergeCoverage(target, source) {
  for (const key of Object.keys(target)) target[key] += Number(source?.[key] || 0);
  return target;
}

function coverageForAccounts(accounts) {
  const coverage = {
    included: 0,
    pending: 0,
    needs_review: 0,
    missing_source: 0,
    identity_unresolved: 0,
  };
  for (const account of accounts) {
    for (const date of account.dates) {
      for (const chain of date.chains) mergeCoverage(coverage, chain.coverage);
    }
  }
  return coverage;
}

function chainsForAccount(account) {
  return (account?.dates || []).flatMap((date) => date.chains || []);
}

function coverageForAccount(account) {
  const coverage = {
    included: 0,
    pending: 0,
    needs_review: 0,
    missing_source: 0,
    identity_unresolved: 0,
  };
  for (const chain of chainsForAccount(account)) mergeCoverage(coverage, chain.coverage);
  return coverage;
}

// 汇总只使用当前来源的原始数据单行，再让 metric contract 重算比率与每小时指标。
// 不能把 chain 上已经派生的 ROI、比率或 hourly 指标再相加。
function buildRangeSummary({ source, tree, sourceSheets }) {
  const rowsById = new Map(sourceSheets.map(sheet => [Number(sheet.id), sheet]));
  const accountTotals = (tree.accounts || []).map((account) => {
    // 链模型已统一正式身份。按来源单 ID 取数，不能再按同名猜测归属。
    const sourceIds = new Set(chainsForAccount(account)
      .flatMap(chain => chain.segments || [])
      .map(sheet => sheet.sourceSheetId)
      .filter(id => id !== null && id !== undefined)
      .map(Number));
    const accountSheets = [...sourceIds].map(id => rowsById.get(id)).filter(Boolean);
    const aggregate = aggregateSourceMetrics(source, accountSheets);
    return {
      accountId: account.accountId,
      accountName: account.accountName,
      roomId: account.roomId,
      roomName: account.roomName,
      chainCount: chainsForAccount(account).length,
      coverage: coverageForAccount(account),
      durationMinutes: aggregate.durationMinutes,
      metrics: aggregate.metrics,
    };
  });
  const aggregate = aggregateSourceMetrics(source, sourceSheets);

  return {
    roomTotal: {
      roomId: tree.accounts?.[0]?.roomId ?? null,
      roomName: tree.accounts?.[0]?.roomName || "",
      chainCount: accountTotals.reduce((total, account) => total + account.chainCount, 0),
      coverage: coverageForAccounts(tree.accounts || []),
      durationMinutes: aggregate.durationMinutes,
      metrics: aggregate.metrics,
    },
    accountTotals,
  };
}

function metricComparison(currentMetrics = {}, baselineMetrics = {}) {
  const keys = new Set([
    ...Object.keys(currentMetrics || {}),
    ...Object.keys(baselineMetrics || {}),
  ]);
  return Object.fromEntries([...keys].map((key) => {
    const current = currentMetrics?.[key]?.value == null ? NaN : Number(currentMetrics[key].value);
    const baseline = baselineMetrics?.[key]?.value == null ? NaN : Number(baselineMetrics[key].value);
    const hasCurrent = Number.isFinite(current);
    const hasBaseline = Number.isFinite(baseline);
    const delta = hasCurrent && hasBaseline ? current - baseline : null;
    const changeRate = delta !== null && baseline !== 0 ? (delta / Math.abs(baseline)) * 100 : null;
    return [key, {
      currentValue: hasCurrent ? current : null,
      baselineValue: hasBaseline ? baseline : null,
      delta,
      changeRate,
    }];
  }));
}

function buildComparison(current = {}, baseline = null) {
  if (!baseline) return null;
  const baselineAccounts = new Map(
    (baseline.summary?.accountTotals || [])
      .filter((account) => Number.isInteger(account.accountId))
      .map((account) => [account.accountId, account])
  );
  return {
    roomTotal: {
      metrics: metricComparison(
        current.summary?.roomTotal?.metrics,
        baseline.summary?.roomTotal?.metrics
      ),
    },
    accountTotals: (current.summary?.accountTotals || []).map((account) => {
      const baselineAccount = baselineAccounts.get(account.accountId) || null;
      return {
        accountId: account.accountId,
        accountName: account.accountName,
        availability: baselineAccount ? "available" : "missing_baseline",
        metrics: metricComparison(account.metrics, baselineAccount?.metrics),
      };
    }),
  };
}

function buildProductComparison(current, baseline) {
  if (!baseline) return null;
  const compareRows = (currentRows, baselineRows, key) => {
    const before = new Map(baselineRows.map(row => [row[key], row]));
    const now = new Map(currentRows.map(row => [row[key], row]));
    return [...new Set([...now.keys(), ...before.keys()])].map(id => {
      const a = now.get(id), b = before.get(id);
      return { [key]: id, accountId: (a || b).accountId, productId: (a || b).productId,
        ...((a || b).streamerId !== undefined ? { streamerId: (a || b).streamerId } : {}),
        availability: !a ? "missing_current" : !b ? "missing_baseline" : "available",
        metrics: metricComparison(a?.metrics, b?.metrics),
        currentDurationMinutes: a?.durationMinutes ?? null, baselineDurationMinutes: b?.durationMinutes ?? null,
        ...(key === "productId" ? {
          currentAccountCount: a?.accountCount ?? 0, baselineAccountCount: b?.accountCount ?? 0,
          compositionChanged: JSON.stringify((a?.accounts || []).map(r => r.groupKey).sort()) !==
            JSON.stringify((b?.accounts || []).map(r => r.groupKey).sort()),
        } : {}) };
    });
  };
  return {
    rangeTotal: { metrics: metricComparison(current.summary.rangeTotal.metrics, baseline.summary.rangeTotal.metrics) },
    productTotals: compareRows(current.summary.productTotals, baseline.summary.productTotals, "productId"),
    accountTotals: compareRows(current.summary.accountTotals, baseline.summary.accountTotals, "groupKey"),
    ...(current.analysis && baseline.analysis ? {
      streamerTotals: compareRows(current.analysis.streamerTotals, baseline.analysis.streamerTotals, "groupKey"),
    } : {}),
  };
}

function comparisonAvailability(currentScope, baselineScope, requested) {
  if (!requested) {
    return { status: "unavailable", reason: "baseline_not_requested" };
  }
  if (!currentScope.sourceSheets.length) {
    return { status: "unavailable", reason: "current_empty" };
  }
  if (!baselineScope.sourceSheets.length) {
    return { status: "missing_baseline", reason: "baseline_empty" };
  }
  if (currentScope.data.productId !== undefined) {
    const before = new Set(baselineScope.data.summary.accountTotals.map(row => row.groupKey));
    return currentScope.data.summary.accountTotals.some(row => !before.has(row.groupKey))
      ? { status: "partial", reason: "account_product_baseline_incomplete" } : { status: "available" };
  }
  const currentIds = (currentScope.data.summary?.accountTotals || [])
    .map((account) => account.accountId)
    .filter(Number.isInteger);
  const baselineIds = new Set((baselineScope.data.summary?.accountTotals || [])
    .map((account) => account.accountId)
    .filter(Number.isInteger));
  if (!currentIds.length || currentIds.some((accountId) => !baselineIds.has(accountId))) {
    return { status: "partial", reason: "account_baseline_incomplete" };
  }
  return { status: "available" };
}

function baselineRange(params = {}) {
  const hasStart = params.baselineStartDate !== undefined && params.baselineStartDate !== null && params.baselineStartDate !== "";
  const hasEnd = params.baselineEndDate !== undefined && params.baselineEndDate !== null && params.baselineEndDate !== "";
  if (!hasStart && !hasEnd) return null;
  if (!hasStart || !hasEnd) {
    throw comparisonError("baselineStartDate 和 baselineEndDate 必须同时提供");
  }
  const startDate = normalizeDate(params.baselineStartDate, "baselineStartDate");
  const endDate = normalizeDate(params.baselineEndDate, "baselineEndDate");
  if (startDate > endDate) {
    throw comparisonError("baselineStartDate 不能晚于 baselineEndDate");
  }
  return { startDate, endDate };
}

function requireComparisonRepository(repository, source) {
  if (!repository?.listComparisonRange) {
    throw comparisonError(`${source} comparison repository 未配置`, 503);
  }
}

function createLiveComparisonChainsService({
  pool,
  productRepository,
  liveRepository,
  qianchuanRepository,
} = {}) {
  function sourceRepository(source) {
    assertSource(source);
    const repository = source === "live" ? liveRepository : qianchuanRepository;
    requireComparisonRepository(repository, source);
    return repository;
  }

  const readScopes = pool ? createAccountProductScopeReader({
    pool, liveRepository, qianchuanRepository, productRepository,
  }) : null;

  async function loadScopes(params, ranges = [{ startDate: params.startDate, endDate: params.endDate }]) {
    if (!COMPARISON_SOURCES.includes(params.source)) throw comparisonError("未知对比数据来源: " + params.source);
    sourceRepository(params.source);
    requireComparisonRepository(liveRepository, "live topology");
    const scope = normalizeProductScope(params);
    const filters = normalizeSegmentFilters(params, scope);
    const roomId = params.roomId == null || params.roomId === "" ? null : normalizeRoomId(params.roomId);
    const accountName = normalizeAccountName(params.accountName);
    const normalizedRanges = ranges.map(range => {
      const startDate = normalizeDate(range.startDate, "startDate");
      const endDate = normalizeDate(range.endDate, "endDate");
      if (startDate > endDate) throw comparisonError("startDate 不能晚于 endDate");
      if (filters.active && (Date.parse(endDate) - Date.parse(startDate)) / DAY_MS >= 31) {
        throw comparisonError("筛选范围最多 31 天");
      }
      return { startDate, endDate };
    });
    const productMode = filters.active || params.productId !== undefined || params.accountId != null || params.groupKey !== undefined || roomId === null;
    let snapshot;
    if (readScopes) {
      snapshot = await readScopes({ ...params, roomId, accountName }, normalizedRanges);
    } else {
      // 仅保留既有 repository-only 调用；新归品查询必须配置一致快照，不能静默降级。
      if (productMode) throw comparisonError("account product scope reader 未配置", 503);
      const scopes = [];
      for (const range of normalizedRanges) {
        const query = { ...range, roomId, accountName };
        const topologySheets = await liveRepository.listComparisonRange(query);
        const sourceSheets = params.source === "live" ? topologySheets
          : await qianchuanRepository.listComparisonRange(query);
        scopes.push({ ...range, topologySheets: topologySheets || [], sourceSheets: sourceSheets || [] });
      }
      snapshot = { products: [], periods: [], scopes };
    }
    if (typeof scope.productId === "number" && !snapshot.products.some(p => Number(p.id) === scope.productId)) {
      throw comparisonError("经营品不存在", 404);
    }
    // snapshot 已提交并释放连接 -> 完整链证据 -> 业务日期/品/账号纳入集合 -> 指标重算。
    const resolve = createProductResolver(snapshot.periods);
    return snapshot.scopes.map(raw => {
      const tree = buildLiveChainTree({ source: params.source, topologySheets: raw.topologySheets, sheets: raw.sourceSheets });
      const projected = readScopes ? projectScopeTree({
        tree, source: params.source, sourceSheets: raw.sourceSheets, topologySheets: raw.topologySheets,
        resolve, scope, filters, startDate: raw.startDate, endDate: raw.endDate,
      }) : { tree, sourceSheets: raw.sourceSheets, groups: [] };
      const summary = buildRangeSummary({ source: params.source, tree: projected.tree, sourceSheets: projected.sourceSheets });
      if (productMode) {
        summary.rangeTotal = { ...summary.roomTotal, roomId: null, roomName: "",
          ...aggregateScopeMetrics(params.source, projected.sourceSheets) };
        summary.accountTotals = projected.groups;
        summary.productTotals = productTotals(params.source, projected.groups, projected.sourceSheets, snapshot.products);
      }
      return {
        data: { source: params.source, startDate: raw.startDate, endDate: raw.endDate, roomId, accountName,
          ...(productMode ? { ...scope, products: snapshot.products,
            filterOptions: scopeIdentityOptions({ tree, topologySheets: raw.topologySheets, resolve, scope, filters,
              startDate: raw.startDate, endDate: raw.endDate }),
            analysis: analysisTotals(params.source, projected.tree, projected.sourceSheets, filters) } : {}),
          ...(filters.active ? { appliedFilters: filters, sourceSheetIds: projected.sourceSheets.map(row => Number(row.id)), filterExclusions: projected.filterExclusions } : {}),
          coverage: coverageForAccounts(projected.tree.accounts), summary, accounts: projected.tree.accounts },
        sourceSheets: projected.sourceSheets, topologySheets: raw.topologySheets,
      };
    });
  }

  async function loadScope(params) {
    return (await loadScopes(params))[0];
  }

  async function query(params) {
    const baseline = baselineRange(params);
    const ranges = [{ startDate: params.startDate, endDate: params.endDate }, ...(baseline ? [baseline] : [])];
    const [currentScope, baselineScope] = await loadScopes(params, ranges);
    const comparison = currentScope.data.productId !== undefined
      ? buildProductComparison(currentScope.data, baselineScope?.data)
      : buildComparison(currentScope.data, baselineScope?.data || null);
    return {
      ...currentScope.data, baseline: baselineScope?.data || null,
      comparisonAvailability: comparisonAvailability(currentScope, baselineScope, Boolean(baseline)),
      comparison,
    };
  }

  return {
    query,
    loadScopes,
    loadScope,
    async getChains(params) {
      return query(params);
    },
  };
}

module.exports = {
  createLiveComparisonChainsService,
  buildRangeSummary,
  buildComparison,
  comparisonAvailability,
  metricComparison,
  baselineRange,
  equalPreviousCalendarRange,
  normalizeDate,
  normalizeAccountName,
  normalizeStreamerId,
};
