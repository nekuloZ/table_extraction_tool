const { toShanghaiDate } = require("../db/time");
const { resolveComparisonAccountIdentity } = require("./comparison-account-identity");

function invalid(field) {
  throw Object.assign(new Error(field + " 必须是有效的稳定 ID"), { status: 400, expose: true });
}
function positiveId(value, field) {
  if (!["string","number"].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value))) invalid(field);
  return Number(value);
}
function normalizeProductScope({ productId = "all", accountId = null, groupKey } = {}) {
  const scope = {
    productId: ["all", "unclassified"].includes(productId) ? productId : positiveId(productId, "productId"),
    accountId: accountId == null ? null : positiveId(accountId, "accountId"),
  };
  if (groupKey !== undefined) {
    const match = typeof groupKey === "string" && /^(unclassified|[1-9]\d*):(account|unresolved):([1-9]\d*)$/.exec(groupKey);
    if (!match) invalid("groupKey");
    const groupProduct = match[1] === "unclassified" ? match[1] : positiveId(match[1], "groupKey");
    const groupId = positiveId(match[3], "groupKey");
    if ((match[2] === "unresolved" && groupProduct !== "unclassified") ||
        (scope.productId !== "all" && scope.productId !== groupProduct) ||
        (scope.accountId != null && (match[2] !== "account" || groupId !== scope.accountId))) invalid("groupKey");
    scope.groupKey = groupKey;
  }
  return scope;
}
function businessDate(row) {
  const value = row.business_date ?? row.businessDate;
  return value instanceof Date ? (Number.isNaN(value.getTime()) ? "" : toShanghaiDate(value)) : String(value || "").slice(0,10);
}
// 每账号排序一次，逐单二分匹配；不按名称、房间或当前品推断历史。
function createProductResolver(periods = []) {
  const byAccount = new Map();
  for (const period of periods) {
    const id = Number(period.accountId);
    if (!byAccount.has(id)) byAccount.set(id, []);
    byAccount.get(id).push(period);
  }
  for (const rows of byAccount.values()) rows.sort((a,b) => a.startDate.localeCompare(b.startDate));
  return row => {
    const identity = resolveComparisonAccountIdentity(row);
    const date = businessDate(row);
    let productId = "unclassified";
    let reason = identity.accountId == null ? "account_unresolved" :
      identity.accountIdentityStatus === "mapping_conflict" ? "account_conflict" : "period_missing";
    if (identity.accountId != null && identity.accountIdentityStatus !== "mapping_conflict") {
      const periods = byAccount.get(identity.accountId) || [];
      let low = 0, high = periods.length;
      while (low < high) { const middle = (low + high) >>> 1;
        if (periods[middle].startDate <= date) low = middle + 1; else high = middle; }
      const match = periods[low - 1];
      if (match && (!match.endDate || match.endDate >= date)) { productId = Number(match.productId); reason = null; }
    }
    const accountKey = identity.accountId == null
      ? "unresolved:" + String(row.live_data_sheet_id ?? row.topologyLiveSheetId ?? row.id ?? row.sourceSheetId)
      : "account:" + identity.accountId;
    return { ...identity, businessDate: date, productId, productStatus: reason,
      groupKey: String(productId) + ":" + accountKey };
  };
}
function matchesProductScope(identity, scope) {
  return (scope.productId === "all" || identity.productId === scope.productId)
    && (scope.accountId == null || identity.accountId === scope.accountId)
    && (scope.groupKey == null || identity.groupKey === scope.groupKey);
}
function groupProductRows(rows, resolve) {
  const groups = new Map(), seen = new Set();
  for (const row of rows) {
    if (seen.has(String(row.id))) continue;
    seen.add(String(row.id));
    const identity = resolve(row);
    if (!groups.has(identity.groupKey)) groups.set(identity.groupKey, { ...identity, rows: [] });
    groups.get(identity.groupKey).rows.push(row);
  }
  return groups;
}
module.exports = { normalizeProductScope, createProductResolver, matchesProductScope, groupProductRows, businessDate };
