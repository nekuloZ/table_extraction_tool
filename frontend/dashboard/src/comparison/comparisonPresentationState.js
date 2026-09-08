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

function validDate(value) {
  const date = typeof value === "string" ? value : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function dateRangeOf(value) {
  const startDate = value?.startDate;
  const endDate = value?.endDate;
  if (!validDate(startDate) || !validDate(endDate) || endDate < startDate) return null;
  return { startDate, endDate };
}

export function formatComparisonDateRange(range) {
  if (!range) return "周期待确认";
  const start = range.startDate.replace(/-/g, "/");
  const end = range.endDate.replace(/-/g, "/");
  return start === end ? start : `${start} — ${end}`;
}

function formatDuration(minutes) {
  if (!Number.isFinite(Number(minutes)) || Number(minutes) <= 0) {
    return "实际直播时长待补录";
  }
  return `实际直播 ${(Number(minutes) / 60).toFixed(1)} 小时`;
}

function scopePart(label, range, detail = "") {
  return {
    label,
    value: [formatComparisonDateRange(range), detail].filter(Boolean).join(" · "),
  };
}

export function createComparisonScope({
  startDate,
  endDate,
  availability,
  baseline,
  fallbackBaselineRange,
  currentDetail = "",
  unavailableText = "基准期不可用 · 展示本期值",
}) {
  const currentRange = dateRangeOf({ startDate, endDate });
  const comparable = availability === "available" || availability === "partial";
  const baselineRange = comparable
    ? dateRangeOf(baseline) || dateRangeOf(fallbackBaselineRange)
    : null;
  const canShowComparison = comparable && baselineRange !== null;
  const parts = [scopePart("本期", currentRange, currentDetail)];

  if (canShowComparison) {
    parts.push(scopePart("对比", baselineRange, "前一等长周期"));
  } else {
    parts.push({ label: "对比", value: unavailableText, tone: "muted" });
  }

  return {
    status: canShowComparison ? availability : "missing_baseline",
    showChange: canShowComparison,
    parts,
    ariaLabel: parts.map((part) => `${part.label} ${part.value}`).join("；"),
  };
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
export function createComparisonPresentation(data, viewState = {}, fallbackBaselineRange = null) {
  const source = data?.source === "qianchuan" ? "qianchuan" : "live";
  const groupedAccount = viewState.groupKey
    ? data?.summary?.accountTotals?.find(row => row.groupKey === viewState.groupKey) : null;
  const accountSelection = viewState.groupKey
    ? {account: groupedAccount || null, accountId: groupedAccount?.accountId ?? null, didFallback:false}
    : resolveEffectiveAccount(data, viewState.accountId);
  const accountId = accountSelection.accountId;
  const accountGroups = metricGroupsForSource(source);
  const accountComparison = viewState.groupKey
    ? data?.comparison?.accountTotals?.find(row => row.groupKey === viewState.groupKey) || null
    : accountId === null ? null : accountComparisonOf(data, accountId);
  const accountMetricGroupId = resolveAccountMetricGroupId(source, viewState.accountMetricGroupId);
  const overallAvailability = data?.comparisonAvailability?.status || "unavailable";
  const accountAvailability = accountComparison?.availability === "available"
    ? "available"
    : "missing_baseline";
  const account = accountSelection.account;
  const accountDetail = account
    ? `${account.chainCount || 0} 条直播链 · ${formatDuration(account.durationMinutes)}`
    : "当前范围暂无账号汇总";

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
      scope: createComparisonScope({
        startDate: data?.startDate,
        endDate: data?.endDate,
        availability: overallAvailability,
        baseline: data?.baseline,
        fallbackBaselineRange,
        currentDetail: formatDuration(data?.summary?.roomTotal?.durationMinutes),
      }),
    },
    account: {
      ...accountSelection,
      comparison: accountComparison,
      scope: account
        ? createComparisonScope({
          startDate: data?.startDate,
          endDate: data?.endDate,
          availability: accountAvailability,
          baseline: data?.baseline,
          fallbackBaselineRange,
          currentDetail: accountDetail,
          unavailableText: "该账号无可比基准 · 仅展示本期",
        })
        : createComparisonScope({
          startDate: data?.startDate,
          endDate: data?.endDate,
          availability: "missing_baseline",
          currentDetail: accountDetail,
          unavailableText: "当前范围暂无账号汇总",
        }),
    },
    accountMetricGroups: accountGroups,
    accountMetricGroupId,
    accountMetricRows: accountMetricRows(
      source,
      account,
      accountComparison,
      accountMetricGroupId
    ),
    accountPeriod: summaryView(
      source,
      account,
      accountComparison
    ),
  };
}
