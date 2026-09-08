import { accountProductScopeKey } from "../lib/accountProductScope.js";

export const MAX_COMPARISON_VIEW_CONTEXTS = 20;

export function comparisonViewContextKey({ source, roomId, startDate, endDate, productId, accountId, baselineStartDate, baselineEndDate } = {}) {
  const legacy = [source || "live", roomId || "", startDate || "", endDate || ""];
  return productId !== undefined || accountId !== undefined
    ? accountProductScopeKey({ source, productId, accountId, startDate, endDate, baselineStartDate, baselineEndDate }) : legacy.join("|");
}

export function createComparisonViewState(value = {}) {
  const rawAccountId = value.accountId;
  const accountId = rawAccountId === null || rawAccountId === undefined || rawAccountId === ""
    ? null
    : Number(rawAccountId);
  return {
    accountId: Number.isInteger(accountId) ? accountId : null,
    accountMetricGroupId: typeof value.accountMetricGroupId === "string" && value.accountMetricGroupId
      ? value.accountMetricGroupId
      : "business",
    chainMetricGroupId: typeof value.chainMetricGroupId === "string" && value.chainMetricGroupId
      ? value.chainMetricGroupId
      : typeof value.groupId === "string" && value.groupId
        ? value.groupId
        : "business",
    chainViewMode: ["auto", "timeline", "matrix"].includes(value.chainViewMode)
      ? value.chainViewMode
      : "auto",
    selectedChainIds: [...new Set((Array.isArray(value.selectedChainIds) ? value.selectedChainIds : [])
      .filter((id) => typeof id === "string" && id)
      .slice(-4))],
    focusChainId: typeof value.focusChainId === "string" ? value.focusChainId : "",
  };
}

function availableAccountIds(data) {
  return new Set((data?.accounts || [])
    .map((account) => Number(account.accountId))
    .filter(Number.isInteger));
}

function availableChainIds(data) {
  return new Set((data?.accounts || []).flatMap((account) => (
    (account.dates || []).flatMap((date) => (date.chains || []).map((chain) => chain.chainId))
  )).filter(Boolean));
}

export function restoreComparisonViewState(value, data) {
  const state = createComparisonViewState(value);
  const accounts = availableAccountIds(data);
  const chains = availableChainIds(data);
  const selectedChainIds = state.selectedChainIds.filter((chainId) => chains.has(chainId));
  const focusChainId = selectedChainIds.includes(state.focusChainId)
    ? state.focusChainId
    : selectedChainIds.at(-1) || "";
  return {
    ...state,
    accountId: accounts.has(state.accountId) ? state.accountId : null,
    selectedChainIds,
    focusChainId,
  };
}

export function rememberComparisonViewState(cache, key, value) {
  if (!(cache instanceof Map) || !key) return cache;
  cache.delete(key);
  cache.set(key, createComparisonViewState(value));
  while (cache.size > MAX_COMPARISON_VIEW_CONTEXTS) {
    cache.delete(cache.keys().next().value);
  }
  return cache;
}
