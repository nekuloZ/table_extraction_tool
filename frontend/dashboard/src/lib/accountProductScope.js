// 仅统一请求身份，不缓存指标；服务端仍是归品与金额的唯一事实源。
export const ACCOUNT_PRODUCT_TOPICS = ["account-products", "comparison", "schedule", "streamers", "live-data", "qianchuan-data"];

export function accountProductScopeKey(scope = {}) {
  return JSON.stringify([
    scope.source || "live", String(scope.productId ?? "all"),
    scope.accountId == null || scope.accountId === "" ? "" : String(scope.accountId),
    scope.startDate || "", scope.endDate || "",
    scope.baselineStartDate || "", scope.baselineEndDate || "", scope.mode || "",
  ]);
}
