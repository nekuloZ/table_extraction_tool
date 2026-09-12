import { api } from "@/api";

function required(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`缺少 ${name}`);
  }
  return String(value);
}

export function chainsQuery({
  source,
  startDate,
  endDate,
  baselineStartDate,
  baselineEndDate,
  roomId,
  accountName,
  productId = "all",
  accountId,
  groupKey,
  accountIds,
  streamerIds,
  timeStartMinute,
  timeEndMinute,
}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    productId: required(productId, "productId"),
  });
  if (baselineStartDate || baselineEndDate) {
    query.set("baselineStartDate", required(baselineStartDate, "baselineStartDate"));
    query.set("baselineEndDate", required(baselineEndDate, "baselineEndDate"));
  }
  if (accountName) query.set("accountName", String(accountName));
  if (roomId) query.set("roomId", String(roomId));
  if (accountId) query.set("accountId", String(accountId));
  if (groupKey !== undefined) query.set("groupKey", String(groupKey));
  for (const [key,value] of Object.entries({accountIds,streamerIds,timeStartMinute,timeEndMinute})) {
    if (value != null) query.set(key,Array.isArray(value) ? value.join(",") : String(value));
  }
  return query.toString();
}

export function fetchComparisonChains(params) {
  return api.get(`/api/live-comparison/chains?${chainsQuery(params)}`);
}
