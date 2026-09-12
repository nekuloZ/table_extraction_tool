import { api } from "@/api";

function required(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`缺少 ${name}`);
  }
  return String(value);
}

// Statistics fields only. Entry focus and expansion do not narrow the team.
export function fetchStreamerPerformance({source, productId, startDate, endDate, accountId, signal}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    productId: required(productId, "productId"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
  });
  if (accountId != null) query.set("accountId", String(accountId));
  return api.get("/api/streamer-comparison/performance?" + query, {signal});
}

export function fetchStreamerComparisonOverview({
  source,
  mode = "inter",
  startDate,
  endDate,
  productId,
  accountId,
  focusStreamerId,
  streamerIds = [],
  signal,
}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    mode: required(mode, "mode"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    productId: required(productId, "productId"),
  });
  if (accountId) query.set("accountId", String(accountId));
  if (focusStreamerId) query.set("focusStreamerId", String(focusStreamerId));
  if (streamerIds.length) query.set("streamerIds", streamerIds.join(","));
  return api.get(`/api/streamer-comparison/overview?${query}`, { signal });
}

export function fetchStreamerAvailability({
  source,
  mode = "inter",
  startDate,
  endDate,
  productId,
  accountId,
  signal,
}) {
  const query = new URLSearchParams({
    source: required(source, "source"),
    mode: required(mode, "mode"),
    startDate: required(startDate, "startDate"),
    endDate: required(endDate, "endDate"),
    productId: required(productId, "productId"),
  });
  if (accountId) query.set("accountId", String(accountId));
  return api.get(`/api/streamer-comparison/availability?${query}`, { signal });
}
