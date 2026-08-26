import { api } from "@/api";

function required(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`缺少 ${name}`);
  }
  return String(value);
}

export function fetchStreamerComparisonOverview({
  source,
  mode = "inter",
  startDate,
  endDate,
  roomId,
  accountName,
  focusStreamerId,
  streamerIds = [],
  signal,
}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    mode: required(mode, "mode"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    roomId: required(roomId, "roomId"),
  });
  if (accountName) query.set("accountName", accountName);
  if (focusStreamerId) query.set("focusStreamerId", String(focusStreamerId));
  if (streamerIds.length) query.set("streamerIds", streamerIds.join(","));
  return api.get(`/api/streamer-comparison/overview?${query}`, { signal });
}

export function fetchStreamerAvailability({
  source,
  mode = "inter",
  startDate,
  endDate,
  roomId,
  signal,
}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    mode: required(mode, "mode"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    roomId: required(roomId, "roomId"),
  });
  return api.get(`/api/streamer-comparison/availability?${query}`, { signal });
}
