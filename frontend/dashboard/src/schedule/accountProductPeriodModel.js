import { addDays } from "../lib/date.js";

export function periodSummary(periods, today) {
  const sorted = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  return {
    current: sorted.find(row => row.startDate <= today && (!row.endDate || row.endDate >= today)) || null,
    next: sorted.find(row => row.startDate > today) || null,
  };
}
export function periodRows(periods, today) {
  const sorted = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const rows = [];
  sorted.forEach((row, index) => {
    const previous = sorted[index - 1];
    if (previous?.endDate && previous.endDate < row.startDate && addDays(previous.endDate, 1) < row.startDate) {
      rows.push({ startDate: addDays(previous.endDate, 1), endDate: addDays(row.startDate, -1), status: "未分类", gap: true });
    }
    rows.push({ ...row, status: row.startDate > today ? "待生效" : row.endDate && row.endDate < today ? "历史" : "当前" });
  });
  return rows;
}
export function matchesAccount(account, snapshot, search, product, today) {
  const query = search.trim().toLocaleLowerCase("zh-CN");
  if (query && !String(account.displayName).toLocaleLowerCase("zh-CN").includes(query) && !String(account.id).includes(query)) return false;
  if (product === "all") return true;
  // 读取失败不伪装为未配置；调用方另行展示读取失败计数。
  if (!snapshot) return false;
  const current = periodSummary(snapshot.periods, today).current;
  return product === "unconfigured" ? !current : String(current?.productId) === product;
}
export function operationFromDraft(draft) {
  const operation = { type: draft.type, startDate: draft.startDate };
  if (["replace", "clear"].includes(draft.type)) operation.endDate = draft.endDate;
  if (["replace", "switch"].includes(draft.type)) operation.productId = Number(draft.productId);
  return operation;
}
export function newOperationId(cryptoProvider = globalThis.crypto) {
  if (cryptoProvider.randomUUID) return cryptoProvider.randomUUID();
  const bytes = cryptoProvider.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(n => n.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function saveResultUncertain(error) {
  return !error?.status || error.status >= 500 || [408, 429].includes(error.status);
}
const messages = {
  PRODUCT_REVISION_CONFLICT: "配置已被更新。草稿已保留，请重新预览后再确认。",
  PRODUCT_PERIOD_FUTURE_CONFLICT: "所选开始日期及之后已有配置。请核对下方冲突段；如需修改已知日期范围，请使用“历史维护 → 修正历史归属”。",
  PRODUCT_PERIOD_NO_PREDECESSOR: "没有相邻的前段可延续，不能取消换品。可用“清除这段归属”移除明确范围。",
  PRODUCT_PERIOD_NOT_FUTURE: "这段已生效，不能取消未来换品；请使用修正历史归属。",
  PRODUCT_PERIOD_NOT_FOUND: "这段配置已不存在，请重新读取后核对。",
  PRODUCT_PERIOD_DATE_INVALID: "请填写有效的开始和结束日期。",
  PRODUCT_PERIOD_RANGE_INVALID: "结束日期不能早于开始日期。",
  PRODUCT_NAME_CONFLICT: "经营品名称已存在，请使用已有经营品或换一个名称。",
  PRODUCT_NAME_INVALID: "经营品名称需为 1–30 个字符。",
  PRODUCT_NOT_FOUND: "经营品已不可用，请刷新经营品列表后重新选择。",
  PRODUCT_OPERATION_CONFLICT: "该操作标识与已有请求不一致，请核对当前配置，不要重复提交。",
  ACCOUNT_NOT_ACTIVE: "账号已合并或不可配置，请关闭后刷新账号名单。",
  ACCOUNT_NOT_FOUND: "账号不存在，请关闭后刷新账号名单。",
};
export function productError(error) {
  return messages[error?.code] || "请求未完成，请检查连接后重试；当前输入已保留。";
}
