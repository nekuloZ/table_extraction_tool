import { METRIC_META, metricGroupsForSource } from "./comparisonMetricSchema.js";

export const DEFAULT_ACCOUNT_METRIC_GROUP_ID = "business";

const SUMMARY_LAYOUTS = Object.freeze({
  live: Object.freeze({
    primary: ["liveRevenue", "netRevenue"],
    pairs: [
      ["dealPeople", "dealItems"],
      ["exposureCount", "cumulativeViewers"],
      ["exposureEntryRate", "viewConversionRate"],
      ["refundAmount", "returnRate"],
      ["qianchuanSpend", "costPerThousandExposure"],
      ["paymentRoi", "netRevenueRoi"],
    ],
  }),
  qianchuan: Object.freeze({
    primary: ["qianchuanSpend", "qianchuanPaymentRoi"],
    pairs: [
      ["qianchuanCostPerThousandExposure", "qianchuanNetRevenueRoi"],
      ["qianchuanTotalOrderCost", "qianchuanNetOrderCost"],
      ["qianchuanGmv", "qianchuanNetRevenue"],
      ["qianchuanTotalDealOrders", "qianchuanNetDealOrders"],
    ],
  }),
});

function asAccountId(value) {
  const candidate = Number(value);
  return Number.isInteger(candidate) ? candidate : null;
}

function accountTotalsOf(data) {
  return (data?.summary?.accountTotals || []).filter(
    (account) => asAccountId(account?.accountId) !== null
  );
}

function accountComparisonOf(data, accountId) {
  return (data?.comparison?.accountTotals || []).find(
    (account) => asAccountId(account?.accountId) === accountId
  ) || null;
}

function metricEntry(metrics, comparisonMetrics, key) {
  const [label, kind] = METRIC_META[key] || [key, "counter"];
  return {
    key,
    label,
    metric: metrics?.[key] || { label, kind, value: null },
    comparison: comparisonMetrics?.[key] || null,
  };
}

function metricPair(metrics, comparisonMetrics, keys) {
  return {
    key: keys.join("-"),
    left: metricEntry(metrics, comparisonMetrics, keys[0]),
    right: metricEntry(metrics, comparisonMetrics, keys[1]),
  };
}

function summaryView(source, summary, comparison) {
  const layout = SUMMARY_LAYOUTS[source] || SUMMARY_LAYOUTS.live;
  const metrics = summary?.metrics || {};
  const comparisonMetrics = comparison?.metrics || {};
  return {
    primary: metricPair(metrics, comparisonMetrics, layout.primary),
    pairs: layout.pairs.map((keys) => metricPair(metrics, comparisonMetrics, keys)),
  };
}

export function resolveAccountMetricGroupId(source, requestedGroupId) {
  const groups = metricGroupsForSource(source);
  return groups.some((group) => group.id === requestedGroupId)
    ? requestedGroupId
    : DEFAULT_ACCOUNT_METRIC_GROUP_ID;
}

export function resolveEffectiveAccount(data, requestedAccountId) {
  const accounts = accountTotalsOf(data);
  const requestedId = asAccountId(requestedAccountId);
  const account = accounts.find((item) => item.accountId === requestedId) || accounts[0] || null;

  return {
    account,
    accountId: account ? asAccountId(account.accountId) : null,
    didFallback: Boolean(account) && asAccountId(account.accountId) !== requestedId,
  };
}

export function accountMetricRows(source, account, comparison, groupId) {
  const group = metricGroupsForSource(source).find((item) => item.id === groupId) || null;
  const metrics = account?.metrics || {};
  const comparisonMetrics = comparison?.metrics || {};
  const items = (group?.fields || []).map((key) => metricEntry(metrics, comparisonMetrics, key));
  const rows = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push({
      key: `${group?.id || "metrics"}-${index}`,
      left: items[index],
      right: items[index + 1] || null,
    });
  }
  return rows;
}

/**
 * 页面展示模型只消费后端已聚合的数据和当前交互状态。
 * 它不重算指标，避免不同卡片出现不同口径。
 */
export function createComparisonPresentation(data, viewState = {}) {
  const source = data?.source === "qianchuan" ? "qianchuan" : "live";
  const accountSelection = resolveEffectiveAccount(data, viewState.accountId);
  const accountId = accountSelection.accountId;
  const accountGroups = metricGroupsForSource(source);

  return {
    source,
    accountTotals: accountTotalsOf(data),
    overall: {
      summary: data?.summary?.roomTotal || null,
      comparison: data?.comparison?.roomTotal || null,
      availability: data?.comparisonAvailability || { status: "unavailable", reason: "" },
      startDate: data?.startDate || "",
      endDate: data?.endDate || "",
      view: summaryView(source, data?.summary?.roomTotal, data?.comparison?.roomTotal),
    },
    account: {
      ...accountSelection,
      comparison: accountId === null ? null : accountComparisonOf(data, accountId),
    },
    accountMetricGroups: accountGroups,
    accountMetricGroupId: resolveAccountMetricGroupId(source, viewState.accountMetricGroupId),
    accountMetricRows: accountMetricRows(
      source,
      accountSelection.account,
      accountId === null ? null : accountComparisonOf(data, accountId),
      resolveAccountMetricGroupId(source, viewState.accountMetricGroupId)
    ),
    accountPeriod: summaryView(
      source,
      accountSelection.account,
      accountId === null ? null : accountComparisonOf(data, accountId)
    ),
  };
}
