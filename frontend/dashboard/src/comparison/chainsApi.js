import { api } from "@/api";

function required(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`缺少 ${name}`);
  }
  return String(value);
}

function chainsQuery({
  source,
  startDate,
  endDate,
  baselineStartDate,
  baselineEndDate,
  roomId,
  accountName,
}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    roomId: required(roomId, "roomId"),
  });
  if (baselineStartDate || baselineEndDate) {
    query.set("baselineStartDate", required(baselineStartDate, "baselineStartDate"));
    query.set("baselineEndDate", required(baselineEndDate, "baselineEndDate"));
  }
  if (accountName) query.set("accountName", String(accountName));
  return query.toString();
}

export function fetchComparisonChains(params) {
  return api.get(`/api/live-comparison/chains?${chainsQuery(params)}`);
}
