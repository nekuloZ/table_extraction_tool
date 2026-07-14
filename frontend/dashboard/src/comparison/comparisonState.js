export const COMPARISON_SOURCES = Object.freeze(["live", "qianchuan"]);
const DATE_QUERY_KEYS = ["dateRangeType", "date", "startDate", "endDate"];
const TABLE_SORT_SEPARATOR = "::";

function hasEntryValue(entry) {
  return entry?.value !== undefined && entry?.value !== null;
}

export function readComparisonSource(search, fallback = "live") {
  const value = new URLSearchParams(search || "").get("source");
  return COMPARISON_SOURCES.includes(value) ? value : fallback;
}

export function writeComparisonSearch(search, { source, params = {} } = {}) {
  const query = new URLSearchParams(search || "");
  if (COMPARISON_SOURCES.includes(source)) query.set("source", source);
  for (const key of DATE_QUERY_KEYS) {
    const value = params[key];
    if (value === undefined || value === null || value === "") query.delete(key);
    else query.set(key, String(value));
  }
  const serialized = query.toString();
  return serialized ? `?${serialized}` : "";
}

export function createComparisonCacheKey(source, params = {}) {
  return `comparison:${source}:${JSON.stringify({
    dateRangeType: params.dateRangeType || "",
    date: params.date || "",
    startDate: params.startDate || "",
    endDate: params.endDate || "",
  })}`;
}

export function getComparisonCacheEntry(cache, key) {
  return cache?.get?.(key) || null;
}

export function updateComparisonEntryMap(cache, key, patch) {
  const previous = cache?.get?.(key) || {};
  const next = { ...previous, ...(typeof patch === "function" ? patch(previous) : patch) };
  return new Map(cache || []).set(key, next);
}

export function startComparisonEntry(entry) {
  return {
    ...(entry || {}),
    status: hasEntryValue(entry) ? "refreshing" : "initialLoading",
    error: "",
  };
}

export function succeedComparisonEntry(entry, value, updatedAt) {
  return {
    ...(entry || {}),
    value,
    updatedAt,
    status: "ready",
    error: "",
  };
}

export function failComparisonEntry(entry, error) {
  return {
    ...(entry || {}),
    status: "error",
    error: error?.message || String(error || "未知错误"),
  };
}

export function isComparisonInitialLoading(entry) {
  if (!entry) return true;
  return entry.status === "initialLoading" && !hasEntryValue(entry);
}

export function nextComparisonRequestToken(tokens, key) {
  const token = (tokens?.get?.(key) || 0) + 1;
  tokens.set(key, token);
  return token;
}

export function isCurrentComparisonRequest(tokens, key, token) {
  return tokens?.get?.(key) === token;
}

export function resolveComparisonRoom(activeRoom, rooms = []) {
  if (
    typeof activeRoom === "string" &&
    activeRoom &&
    rooms.includes(activeRoom)
  ) {
    return activeRoom;
  }
  return rooms.find((room) => typeof room === "string" && room) || "";
}

export function shouldForceComparisonRefresh(force) {
  return force === true;
}

export function encodeComparisonTableSort(tableId, sort = {}) {
  const key = typeof sort.key === "string" ? sort.key : "";
  return {
    key: tableId ? `${tableId}${TABLE_SORT_SEPARATOR}${key}` : key,
    direction: sort.direction === "asc" ? "asc" : "desc",
  };
}

export function restoreComparisonTableSort(navigationState, tableId, fallbackKey) {
  const key = navigationState?.sort?.key || "";
  const prefix = `${tableId}${TABLE_SORT_SEPARATOR}`;
  if (key.startsWith(prefix)) {
    return {
      key: key.slice(prefix.length) || fallbackKey,
      direction: navigationState.sort.direction === "asc" ? "asc" : "desc",
    };
  }
  return { key: fallbackKey, direction: "desc" };
}

export function buildComparisonNavigationContext({
  source,
  room = "",
  sort,
  expandedKeys = [],
  scrollTop = 0,
  tableId,
}) {
  return {
    source: COMPARISON_SOURCES.includes(source) ? source : "live",
    room: typeof room === "string" ? room : "",
    sort: encodeComparisonTableSort(tableId, sort),
    expandedKeys: [...new Set([...expandedKeys].map(String))].sort(),
    scrollTop: Number.isFinite(Number(scrollTop)) && Number(scrollTop) >= 0 ? Number(scrollTop) : 0,
  };
}

export function hasComparisonSessions(value) {
  return Array.isArray(value?.groups) && value.groups.some((group) => {
    if (Array.isArray(group?.sheets)) return group.sheets.length > 0;
    return Number(group?.sheetCount) > 0;
  });
}
function navigationTableId(navigation) {
  const key = navigation?.sort?.key;
  const separatorIndex = typeof key === "string" ? key.indexOf(TABLE_SORT_SEPARATOR) : -1;
  return separatorIndex > 0 ? key.slice(0, separatorIndex) : "";
}

function toNavigationBucket(source, previous) {
  if (previous?.tables) return { source, room: previous.room || "", tables: { ...previous.tables } };
  const tableId = navigationTableId(previous);
  return { source, room: previous?.room || "", tables: tableId ? { [tableId]: previous } : {} };
}

export function updateComparisonNavigationMap(map, source, navigation) {
  const previous = toNavigationBucket(source, map?.get?.(source));
  const tableId = navigationTableId(navigation);
  const tables = { ...previous.tables };
  if (tableId) tables[tableId] = navigation;
  return new Map(map || []).set(source, {
    source,
    room: typeof navigation?.room === "string" ? navigation.room : previous.room,
    tables,
  });
}

export function getComparisonNavigationState(map, source) {
  return map?.get?.(source) || null;
}

export function getComparisonTableNavigationState(bucket, tableId) {
  const navigation = bucket?.tables?.[tableId];
  return navigation ? { ...navigation, room: bucket.room || "" } : null;
}

export function mergeComparisonNavigationMap(map, source, navigation) {
  return updateComparisonNavigationMap(map, source, navigation);
}

export function shouldRestoreComparisonScroll(locationKey, lastLocationKey) {
  return Boolean(locationKey) && locationKey !== lastLocationKey;
}export function getOrStartComparisonRequest(inFlight, key, force, createRequest) { if (!force && inFlight.has(key)) return { promise: inFlight.get(key), reused: true }; const promise = createRequest(); inFlight.set(key, promise); return { promise, reused: false }; }
export function cleanupComparisonRequest(inFlight, key, promise) { if (inFlight.get(key) === promise) inFlight.delete(key); }
export function readComparisonScrollTop(container) { const value = Number(container?.scrollTop); return Number.isFinite(value) && value >= 0 ? value : 0; }
export function restoreComparisonScrollTop(container, scrollTop) { if (!container) return false; container.scrollTop = readComparisonScrollTop({ scrollTop }); return true; }
