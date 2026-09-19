import {
  buildDemoComparisonChains,
  buildDemoStreamerComparisonOverview,
  buildDemoStreamerAvailability,
} from "./comparisonChains";

// 仅供视觉验证的显式虚构归属；不从房间、名称或历史场次推断品。
export const DEMO_OPERATING_PRODUCTS = [{ id: 901, name: "演示经营品", isActive: true }];
export const DEMO_ACCOUNT_PRODUCT_PERIODS = [
  { accountId: 1, productId: 901, startDate: "0001-01-01", endDate: null },
];
const period = DEMO_ACCOUNT_PRODUCT_PERIODS[0];
const GROUP = { productId: period.productId, accountId: period.accountId,
  groupKey: `product:${period.productId}:account:${period.accountId}` };

function included({ productId, accountId, groupKey }) {
  return (!productId || productId === "all" || Number(productId) === GROUP.productId)
    && (!accountId || Number(accountId) === GROUP.accountId)
    && (!groupKey || groupKey === GROUP.groupKey);
}

// 旧样本只提供虚构指标/证据形状；账号身份显式替换为字典中的正式 ID。
function identity(value) {
  if (Array.isArray(value)) return value.map(identity);
  if (!value || typeof value !== "object") return value;
  const result = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, identity(item)]));
  if ("accountId" in result) result.accountId = GROUP.accountId;
  if ("accountKey" in result) result.accountKey = GROUP.groupKey;
  if ("accountFallbackKey" in result) delete result.accountFallbackKey;
  return result;
}

export function buildDemoProductChains(scope) {
  const data = identity(buildDemoComparisonChains({ ...scope, roomId: 3 }));
  const hasData = included(scope);
  const period = (summary, businessDate, idOffset = 0) => {
    // Explicit synthetic response shape, not a second implementation of statistics.
    const accounts = hasData ? data.accounts.map(account => ({ ...account, ...GROUP,
      dates: account.dates.map(date => ({ ...date, businessDate,
        chains: date.chains.map(chain => {
          const hostSessions = chain.hostSessions.map(host => ({ ...host,
            sheets: host.sheets.map(sheet => ({ ...sheet, ...GROUP, businessDate, inScope: true,
              sourceSheetId: sheet.sourceSheetId + idOffset,
              topologyLiveSheetId: sheet.sourceSheetId + idOffset,
              predecessorLiveSheetId: sheet.predecessorSheetId == null ? null : sheet.predecessorSheetId + idOffset,
              timeEvidenceStatus: "verified", timeEvidenceSource: "recorded_data_sheet" })),
          }));
          return { ...chain, ...GROUP, businessDate, chainId: chain.chainId + ":" + businessDate,
            hostSessions, segments: hostSessions.flatMap(host => host.sheets) };
        }),
      })),
    })) : [];
    const chains = accounts.flatMap(account => account.dates.flatMap(date => date.chains));
    const segments = chains.flatMap(chain => chain.segments);
    const sourceSheetIds = segments.map(sheet => sheet.sourceSheetId);
    const accountTotals = hasData ? summary.accountTotals.map(row => ({ ...row, ...GROUP,
      sourceSheetIds, chainIds: chains.map(chain => chain.chainId) })) : [];
    const streamerTotals = chains.flatMap(chain => chain.hostSessions.map(host => ({
      productId: GROUP.productId, groupKey: `${GROUP.productId}:streamer:${host.streamerId}`,
      streamerId: host.streamerId, hostName: host.hostName, identityStatus: "resolved",
      durationMinutes: host.endMinute - host.startMinute, metrics: host.metrics,
      sourceSheetIds: host.sheets.map(sheet => sheet.sourceSheetId),
      statisticSourceSheetIds: host.sheets.map(sheet => sheet.sourceSheetId),
      chainIds: [chain.chainId], coverage: { included: host.sheets.length },
    })));
    const rangeTotal = hasData ? { ...summary.roomTotal, accountCount: 1 }
      : { metrics: {}, chainCount: 0, durationMinutes: 0, accountCount: 0 };
    return {
      accounts,
      summary: { rangeTotal,
        productTotals: hasData ? [{ ...rangeTotal, productId: GROUP.productId }] : [], accountTotals },
      analysis: { version: 1, appliedFilters: { active: false }, sourceSheetIds,
        statisticSourceSheetIds: sourceSheetIds, streamerTotals,
        dailyAccountTotals: accountTotals.map(row => ({ ...row, businessDate, groupKey: row.groupKey + ":" + businessDate })),
        dailyStreamerTotals: streamerTotals.map(row => ({ ...row, businessDate, groupKey: row.groupKey + ":" + businessDate })),
      },
    };
  };
  return {
    ...data, roomId: null, products: DEMO_OPERATING_PRODUCTS,
    ...period(data.summary, data.endDate),
    baseline: { ...data.baseline, roomId: null, ...period(data.baseline.summary, data.baseline.endDate, 100) },
    comparison: {
      rangeTotal: hasData ? data.comparison.roomTotal : null,
      productTotals: hasData ? [{ ...data.comparison.roomTotal, productId: GROUP.productId }] : [],
      accountTotals: hasData ? data.comparison.accountTotals.map(row => ({ ...row, ...GROUP })) : [],
    },
  };
}

export function buildDemoProductStreamerOverview(scope) {
  const data = identity(buildDemoStreamerComparisonOverview({ ...scope, roomId: 3 }));
  return {
    ...data,
    scope: { ...data.scope, roomId: null, productId: scope.productId, accountId: scope.accountId || null },
    ...(!included(scope) ? {
      roster: [], selectedProfiles: [], focusedProfile: null, history: [],
      breakdowns: { ...data.breakdowns, accounts: [], slots: [] },
    } : {}),
  };
}

export function buildDemoProductStreamerAvailability(scope) {
  const data = buildDemoStreamerAvailability({ ...scope, roomId: 3 });
  return {
    ...data,
    scope: { ...data.scope, roomId: null, productId: scope.productId, accountId: scope.accountId || null },
    availabilityByStreamerId: included(scope) ? data.availabilityByStreamerId : {},
  };
}
