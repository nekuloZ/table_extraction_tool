const {
  COMPARISON_SOURCES,
  aggregateSourceMetrics,
  assertSource,
} = require("../domain/comparison/source-metric-contracts");
const { buildLiveChainTree } = require("./comparison/live-chain-model");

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
  return date;
}

function addDays(date, amount) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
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

function firstHostName(entry) {
  if (entry.host_name_snapshot) return String(entry.host_name_snapshot);
  if (Array.isArray(entry.host_names)) return String(entry.host_names[0] || "");
  if (typeof entry.host_names === "string") {
    try {
      const names = JSON.parse(entry.host_names);
      if (Array.isArray(names)) return String(names[0] || "");
    } catch {
      return "";
    }
  }
  return "";
}

function toInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function missingSourceSheets({ source, sheets, topologySheets, expectedEntries }) {
  const existingScheduleIds = new Set(
    [...sheets, ...topologySheets]
      .map((sheet) => toInteger(sheet.schedule_entry_id ?? sheet.scheduleEntryId))
      .filter((id) => id !== null)
  );

  return expectedEntries
    .filter((entry) => !existingScheduleIds.has(toInteger(entry.id)))
    .map((entry) => ({
      id: null,
      schedule_entry_id: entry.id,
      business_date: entry.schedule_date,
      room_id: entry.room_id,
      room_name_snapshot: entry.room_name,
      account_name: entry.account_name || "",
      host_name: firstHostName(entry),
      streamer_id: entry.streamer_id ?? null,
      start_minute: entry.start_minute,
      end_minute: entry.end_minute,
      status: "missing_source",
      final_metrics: {},
      source,
    }));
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

// 汇总只使用当前来源的原始数据单行，再让 metric contract 重算比率与每小时指标。
// 不能把 chain 上已经派生的 ROI、比率或 hourly 指标再相加。
function buildRangeSummary({ source, tree, sourceSheets }) {
  const accountTotals = (tree.accounts || []).map((account) => {
    const accountSheets = sourceSheets.filter(
      (sheet) => rowAccountName(sheet) === account.accountName
    );
    const aggregate = aggregateSourceMetrics(source, accountSheets);
    return {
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

function requireComparisonRepository(repository, source) {
  if (!repository?.listComparisonRange) {
    throw comparisonError(`${source} comparison repository 未配置`, 503);
  }
}

function createLiveComparisonChainsService({
  liveRepository,
  qianchuanRepository,
  scheduleRepository,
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
    if (!scheduleRepository?.listEntriesRange) {
      throw comparisonError("schedule comparison repository 未配置", 503);
    }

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
    const [topologySheets, sheets, expectedEntries] = await Promise.all([
      topologyPromise,
      sourcePromise,
      scheduleRepository.listEntriesRange(
        normalizedStartDate,
        addDays(normalizedEndDate, 1),
        normalizedRoomId,
        normalizedAccountName
      ),
    ]);

    const sourceSheets = [
      ...(sheets || []),
      ...missingSourceSheets({
        source,
        sheets: sheets || [],
        topologySheets: topologySheets || [],
        expectedEntries: expectedEntries || [],
      }),
    ];
    const tree = buildLiveChainTree({
      source,
      topologySheets: topologySheets || [],
      sheets: sourceSheets,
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
      expectedEntries: expectedEntries || [],
    };
  }

  async function query(params) {
    const scope = await loadScope(params);
    return scope.data;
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
  missingSourceSheets,
  buildRangeSummary,
  normalizeAccountName,
  normalizeStreamerId,
};
