import { api } from "@/api";

function required(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`缺少 ${name}`);
  }
  return String(value);
}

function chainsQuery({ source, startDate, endDate, roomId, accountName }) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    roomId: required(roomId, "roomId"),
  });
  if (accountName) query.set("accountName", String(accountName));
  return query.toString();
}

export function fetchComparisonChains(params) {
  return api.get(`/api/live-comparison/chains?${chainsQuery(params)}`);
}
