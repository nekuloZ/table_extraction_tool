const FILTER_KEYS = ["accountIds", "streamerIds", "timeStartMinute", "timeEndMinute"];
function invalid(field) {
  throw Object.assign(new Error(`${field} 筛选参数无效`), { status: 400, expose: true });
}
function ids(value, field) {
  if (value === undefined) return null;
  const values = typeof value === "string" ? value.split(",") : value;
  if (!Array.isArray(values) || !values.length || values.length > 200) invalid(field);
  const result = values.map(value => {
    if (!["string", "number"].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) invalid(field);
    return Number(value);
  });
  return [...new Set(result)].sort((a, b) => a - b);
}
function minute(value, field) {
  if (!["string", "number"].includes(typeof value) || !/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) invalid(field);
  return Number(value);
}
function normalizeSegmentFilters(params = {}, scope = {}) {
  const accountIds = ids(params.accountIds, "accountIds"), streamerIds = ids(params.streamerIds, "streamerIds");
  const active = FILTER_KEYS.some(key => params[key] !== undefined);
  let timeStartMinute = null, timeEndMinute = null;
  if (params.timeStartMinute !== undefined || params.timeEndMinute !== undefined) {
    timeStartMinute = minute(params.timeStartMinute, "timeStartMinute");
    timeEndMinute = minute(params.timeEndMinute, "timeEndMinute");
    if (timeStartMinute >= timeEndMinute || timeEndMinute > 1440) invalid("timeRange");
  }
  if (accountIds && scope.accountId != null && (accountIds.length !== 1 || accountIds[0] !== scope.accountId)) invalid("accountId/accountIds");
  if (accountIds && scope.groupKey) {
    const match = /:account:([1-9]\d*)$/.exec(scope.groupKey);
    if (!match || accountIds.length !== 1 || accountIds[0] !== Number(match[1])) invalid("groupKey/accountIds");
  }
  if (active && params.accountName != null && params.accountName !== "") invalid("accountName/filters");
  return { active, accountIds, streamerIds, timeStartMinute, timeEndMinute };
}
function segmentFilterReason(segment, identity, filters) {
  if (filters.accountIds && !filters.accountIds.includes(identity.accountId)) return "account_filtered";
  if (filters.streamerIds && !filters.streamerIds.includes(segment.streamerId)) return "streamer_filtered";
  if (filters.timeStartMinute !== null) {
    const start = segment.startMinute, end = segment.endMinute;
    if (segment.timeEvidenceStatus !== "verified" || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return "time_unverified";
    if (!(start < filters.timeEndMinute && end > filters.timeStartMinute)) return "time_filtered";
  }
  return null;
}
module.exports = { FILTER_KEYS, normalizeSegmentFilters, segmentFilterReason };
