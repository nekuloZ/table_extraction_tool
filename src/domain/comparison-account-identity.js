function read(row, snake, camel) {
  return row?.[snake] ?? row?.[camel];
}

function accountId(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// 正式数据单身份 -> 显式旧账号映射 -> 未确认；绝不把旧 ID 本身当正式 ID。
function resolveComparisonAccountIdentity(row) {
  const rawFormalId = read(row, "account_id", "accountId");
  const formalId = accountId(rawFormalId);
  const comparisonAccountId = accountId(read(row, "comparison_account_id", "comparisonAccountId"));
  const mappedLiveAccountId = accountId(read(row, "mapped_live_account_id", "mappedLiveAccountId"));
  const invalidFormalId = rawFormalId !== null && rawFormalId !== undefined && rawFormalId !== "" && formalId === null;
  const resolvedId = formalId ?? (invalidFormalId ? null : mappedLiveAccountId);
  const conflict = formalId !== null && mappedLiveAccountId !== null && formalId !== mappedLiveAccountId;
  return {
    accountId: resolvedId,
    comparisonAccountId,
    mappedLiveAccountId,
    accountIdentityStatus: conflict ? "mapping_conflict" : formalId !== null ? "formal" : resolvedId !== null ? "mapped" : "unresolved",
  };
}

module.exports = { resolveComparisonAccountIdentity };
