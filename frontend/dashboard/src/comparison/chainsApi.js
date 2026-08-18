import { api } from "@/api";

function required(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`缺少 ${name}`);
  }
  return String(value);
}

function chainsQuery({ source, startDate, endDate, roomId }) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    roomId: required(roomId, "roomId"),
  });
  return query.toString();
}

export function fetchComparisonChains(params) {
  return api.get(`/api/live-comparison/chains?${chainsQuery(params)}`);
}

export function fetchStreamerComparisonSessions(streamerId, params) {
  const stableStreamerId = required(streamerId, "streamerId");
  return api.get(
    `/api/live-comparison/streamers/${encodeURIComponent(stableStreamerId)}/sessions?${chainsQuery(params)}`
  );
}
