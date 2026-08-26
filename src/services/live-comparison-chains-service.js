const {
  COMPARISON_SOURCES,
  aggregateSourceMetrics,
  assertSource,
} = require("../domain/comparison/source-metric-contracts");
const { buildLiveChainTree } = require("./comparison/live-chain-model");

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

function rowAccountName(row) {
  return String(row?.account_name ?? row?.accountName ?? "");
}

function rowAccountId(row) {
  const value = Number(row?.account_id ?? row?.accountId);
  return Number.isInteger(value) && value > 0 ? value : null;
}

// 汇总只使用当前来源的原始数据单行，再让 metric contract 重算比率与每小时指标。
// 不能把 chain 上已经派生的 ROI、比率或 hourly 指标再相加。
function buildRangeSummary({ source, tree, sourceSheets }) {
  const accountTotals = (tree.accounts || []).map((account) => {
    const accountSheets = sourceSheets.filter(
      (sheet) => account.accountId === null
        ? rowAccountName(sheet) === account.accountName
        : rowAccountId(sheet) === account.accountId
    );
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
    const current = Number(currentMetrics?.[key]?.value);
    const baseline = Number(baselineMetrics?.[key]?.value);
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
  liveRepository,
  qianchuanRepository,
} = {}) {
  function sourceRepository(source) {
    assertSource(source);
    const repository = source === "live" ? liveRepository : qianchuanRepository;
    requireComparisonRepository(repository, source);
    return repository;
  }

  async function loadScope({ source, startDate, endDate, roomId, accountName = null }) {
    assertSource(source);
    const normalizedStartDate = normalizeDate(startDate, "startDate");
    const normalizedEndDate = normalizeDate(endDate, "endDate");
    if (normalizedStartDate > normalizedEndDate) {
      throw comparisonError("startDate 不能晚于 endDate");
    }
    const normalizedRoomId = normalizeRoomId(roomId);
    const normalizedAccountName = normalizeAccountName(accountName);
    const repository = sourceRepository(source);
    requireComparisonRepository(liveRepository, "live topology");
    const topologyPromise = liveRepository.listComparisonRange({
      startDate: normalizedStartDate,
      endDate: normalizedEndDate,
      roomId: normalizedRoomId,
      accountName: normalizedAccountName,
    });
    const sourcePromise = source === "live"
      ? topologyPromise
      : repository.listComparisonRange({
        startDate: normalizedStartDate,
        endDate: normalizedEndDate,
        roomId: normalizedRoomId,
        accountName: normalizedAccountName,
      });
    const [topologySheets, sheets] = await Promise.all([
      topologyPromise,
      sourcePromise,
    ]);
    const tree = buildLiveChainTree({
      source,
      topologySheets: topologySheets || [],
      sheets: sheets || [],
    });
    const data = {
      source,
      startDate: normalizedStartDate,
      endDate: normalizedEndDate,
      roomId: normalizedRoomId,
      accountName: normalizedAccountName,
      coverage: coverageForAccounts(tree.accounts),
      summary: buildRangeSummary({
        source,
        tree,
        sourceSheets: sheets || [],
      }),
      accounts: tree.accounts,
    };
    return {
      data,
      sourceSheets: sheets || [],
      topologySheets: topologySheets || [],
    };
  }

  async function query(params) {
    const baseline = baselineRange(params);
    const currentPromise = loadScope(params);
    const baselinePromise = baseline
      ? loadScope({
        ...params,
        startDate: baseline.startDate,
        endDate: baseline.endDate,
      })
      : null;
    const currentScope = await currentPromise;
    const baselineScope = baselinePromise ? await baselinePromise : null;
    const availability = comparisonAvailability(currentScope, baselineScope, Boolean(baseline));
    return {
      ...currentScope.data,
      baseline: baselineScope?.data || null,
      comparisonAvailability: availability,
      comparison: buildComparison(currentScope.data, baselineScope?.data || null),
    };
  }

  return {
    query,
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
