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
  const period = (summary) => {
    const rangeTotal = hasData ? { ...summary.roomTotal, accountCount: 1 }
      : { metrics: {}, chainCount: 0, durationMinutes: 0, accountCount: 0 };
    return {
      rangeTotal,
      productTotals: hasData ? [{ ...rangeTotal, productId: GROUP.productId }] : [],
      accountTotals: hasData ? summary.accountTotals.map(row => ({ ...row, ...GROUP })) : [],
    };
  };
  return {
    ...data, roomId: null, products: DEMO_OPERATING_PRODUCTS,
    summary: period(data.summary),
    baseline: { ...data.baseline, roomId: null, summary: period(data.baseline.summary) },
    accounts: hasData ? data.accounts.map(row => ({ ...row, ...GROUP })) : [],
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
