import { accountProductScopeKey } from "../lib/accountProductScope.js";

// 本页共享请求/可用性范围；经营归属与指标仍由服务端计算。
export function singleProduct(value) {
  if (value === "unclassified") return value;
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? String(value) : "";
}

export function formalAccount(value) {
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

export function availabilityScope({ source, mode, startDate, endDate, productId, accountId }) {
  const product = singleProduct(productId);
  if (!product || !source || !mode || !startDate || !endDate) return null;
  return { source, mode, startDate, endDate, productId: product, accountId: formalAccount(accountId) };
}

export function scopeKey(scope) {
  return scope ? accountProductScopeKey(scope) : "";
}

export function isInactive(streamer) {
  return streamer?.isActive === false || streamer?.is_active === false;
}

export function periodStatus(value) {
  if (value?.status === "confirmed" && value.confirmedSessionCount > 0) return `已确认 ${value.confirmedSessionCount} 场`;
  if (!value || value.status === "none") return "无数据";
  return ({ missing_source: "待补录（缺本来源）", pending: "待补录", needs_review: "待核对", no_included_evidence: "待补录" })[value.reason] || "证据待核对";
}

export function candidateAvailability({ candidateId, mode, state, data, scopeReady }) {
  if (!scopeReady) return { tone: "muted", text: "待选择经营品与范围" };
  if (state === "loading") return { tone: "muted", text: "正在核对已确认场次…" };
  if (state === "error") return { tone: "danger", text: "数据状态读取失败，请重试" };
  if (state !== "success") return { tone: "muted", text: "等待核对场次" };
  const observed = data?.availabilityByStreamerId?.[candidateId];
  if (mode === "inter") return { tone: observed?.inter?.status === "confirmed" ? "success" : "warning", text: periodStatus(observed?.inter) };
  const self = observed?.self;
  return { tone: self?.comparisonEligible ? "success" : "warning", text: `当前：${periodStatus(self?.current)} · 上期：${periodStatus(self?.baseline)}` };
}

export function analysisRoster(streamers, { search = "", mode = "inter", availability = null } = {}) {
  const term = search.trim().toLocaleLowerCase();
  const observed = availability?.availabilityByStreamerId;
  const hasEvidence = item => {
    // 成功响应只列出观察到场次的 ID；未读取或读取失败时不做无数据过滤。
    if (!observed) return true;
    const value = observed[item.id];
    const hasPeriod = period => Boolean(period && period.status !== "none");
    return mode === "self"
      ? hasPeriod(value?.self?.current) || hasPeriod(value?.self?.baseline)
      : hasPeriod(value?.inter);
  };
  const priority = item => {
    const value = availability?.availabilityByStreamerId?.[item.id];
    return mode === "self"
      ? Number(value?.self?.current?.status === "confirmed") + Number(value?.self?.baseline?.status === "confirmed")
      : Number(value?.inter?.status === "confirmed");
  };
  return (streamers || []).filter(item => formalAccount(item.id) && hasEvidence(item) && (!term || `${item.name} ${item.id}`.toLocaleLowerCase().includes(term)))
    .slice().sort((a,b) => priority(b)-priority(a) || String(a.name).localeCompare(String(b.name),"zh-CN") || a.id-b.id);
}
