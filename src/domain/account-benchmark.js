const { toShanghaiDate } = require("../db/time");
const { isDeepStrictEqual } = require("node:util");
const { createProductResolver, businessDate, normalizeProductScope } = require("./account-product-scope");
const { aggregateSourceMetricsWithQuality } = require("./comparison/source-metric-contracts");

const DAY = 86400000;
const COMMON = Object.freeze({
  durationSeconds: { unit: "seconds", dependencies: [] },
  viewers: { native: "cumulativeViewers", unit: "people", dependencies: ["viewers"] },
  buyers: { native: "dealPeople", unit: "people", dependencies: ["buyers"] },
  buyersPerHour: { native: "hourlyOrderPeople", unit: "people/hour", dependencies: ["buyers"] },
  viewConversionRate: { native: "viewConversionRate", unit: "percent", dependencies: ["buyers", "viewers"] },
});
const BUSINESS = ["liveRevenue", "netRevenue", "returnRate", "paymentRoi", "netRevenueRoi"];
const read = (row, snake, camel) => row[snake] ?? row[camel];
const round = value => Math.round((value + Number.EPSILON) * 10000) / 10000;
function fail(message, code, status = 400) {
  throw Object.assign(new Error(message), { code, status, expose: status < 500 });
}
function id(value, field) {
  if (!["number", "string"].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value))) fail(field + " 必须为有效 ID", "INVALID_SCOPE");
  return Number(value);
}
function dateText(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail("日期格式无效", "INVALID_SCOPE");
  const time = Date.parse(value + "T00:00:00Z");
  if (value.startsWith("0000-") || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) fail("日期无效", "INVALID_SCOPE");
  return value;
}
function normalizeBenchmarkOptionsScope(input = {}) {
  const startDate = dateText(input.startDate), endDate = dateText(input.endDate);
  const start = Date.parse(startDate + "T00:00:00Z"), end = Date.parse(endDate + "T00:00:00Z");
  const days = (end - start) / DAY + 1;
  if (days < 1 || days > 31) fail("日期范围须为 1～31 天", "INVALID_SCOPE");
  return { productId: input.productId == null ? null : id(input.productId, "productId"),
    startDate, endDate, timeZone: "Asia/Shanghai",
    dates: Array.from({ length: days }, (_, i) => new Date(start + i * DAY).toISOString().slice(0, 10)) };
}
function normalizeBenchmarkScope(input = {}) {
  const range = normalizeBenchmarkOptionsScope(input);
  const peers = Array.isArray(input.competitorTargetIds) ? input.competitorTargetIds
    : typeof input.competitorTargetIds === "string" ? input.competitorTargetIds.split(",") : [];
  const competitorTargetIds = [...new Set(peers.map(value => id(value, "competitorTargetIds")))];
  if (!competitorTargetIds.length || competitorTargetIds.length > 5) fail("请选择 1～5 个同行", "INVALID_SCOPE");
  const rawOwn = input.ownAccountIds == null ? [input.ownAccountId] : Array.isArray(input.ownAccountIds)
    ? input.ownAccountIds : typeof input.ownAccountIds === "string" ? input.ownAccountIds.split(",") : [];
  const ownAccountIds = [...new Set(rawOwn.map(value=>id(value,"ownAccountIds")))].sort((a,b)=>a-b);
  if(!ownAccountIds.length || ownAccountIds.length>50) fail("请选择 1～50 个自家账号","INVALID_SCOPE");
  if(input.ownAccountId!=null && (ownAccountIds.length!==1 || id(input.ownAccountId,"ownAccountId")!==ownAccountIds[0]))
    fail("新旧自家账号参数不一致","INVALID_SCOPE");
  const viewMode = input.viewMode ?? "separate";
  if(!["separate","combined"].includes(viewMode)) fail("视图模式无效","INVALID_SCOPE");
  const baselineAccountId = input.baselineAccountId==null ? ownAccountIds[0] : id(input.baselineAccountId,"baselineAccountId");
  if(!ownAccountIds.includes(baselineAccountId)) fail("基准必须是已选自家账号","INVALID_SCOPE");
  return {productId:id(input.productId,"productId"), ...range, competitorTargetIds, ownAccountIds,
    ...(ownAccountIds.length===1?{ownAccountId:ownAccountIds[0]}:{}), baselineAccountId, viewMode};
}
function numeric(value, nonnegative = true) {
  if (!["number", "string"].includes(typeof value) ||
      (typeof value === "string" && !/^-?\d+(?:\.\d+)?$/.test(value.trim()))) return null;
  const result = Number(value);
  return Number.isFinite(result) && Math.abs(result) <= Number.MAX_SAFE_INTEGER &&
    (!nonnegative || result >= 0) ? result : null;
}
function precision(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return "unknown";
  const text = String(raw).replace(/,/g, "").trim();
  if (/\d\s*(?:万|亿)?\s*[-~～—至]\s*\d|[<>≤≥]|以上|以下/.test(text)) return "interval";
  if (/^\d+(?:\.\d+)?[万亿]/.test(text)) return "rounded";
  return /^\d+(?:\.\d+)?$/.test(text) ? "exact" : "unknown";
}
function count(value, raw) {
  const p = precision(raw);
  return {value:p === "interval" ? null : numeric(value), precision:p,
    raw:typeof raw === "string" || typeof raw === "number" ? String(raw).slice(0, 120) : null};
}
function metricValue(metric) {
  return metric && typeof metric === "object" ? metric.value : metric;
}
function unique(rows) {
  const seen = new Map();
  for (const row of rows) {
    const key = id(row.id, "sourceId"), prior = seen.get(key);
    if (prior && !isDeepStrictEqual(prior, row)) fail("同一来源 ID 的内容冲突", "SOURCE_ID_CONFLICT", 500);
    if (!prior) seen.set(key, row);
  }
  return [...seen.values()];
}
function inRange(date, scope) { return date >= scope.startDate && date <= scope.endDate; }
function instant(value) {
  if (!(value instanceof Date) && (typeof value !== "string" ||
      !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value))) return null;
  const result = new Date(value).getTime();
  return Number.isFinite(result) ? result : null;
}

function ownRecords(rows, periods, scope) {
  const resolve = createProductResolver(periods);
  const records = [];
  for (const row of unique(rows)) {
    const identity = resolve(row);
    if (identity.accountId !== scope.ownAccountId) continue;
    const date = businessDate(row);
    const inScope = inRange(date, scope) && identity.productId === scope.productId &&
      identity.accountIdentityStatus !== "mapping_conflict";
    const included = inScope && row.status === "completed" &&
      read(row, "occurrence_state", "occurrenceState") === "recorded" &&
      read(row, "has_actual_input", "hasActualInput") === true;
    const final = read(row, "final_metrics", "finalMetrics") || {};
    const metrics = {
      viewers:count(metricValue(final.cumulativeViewers), final.cumulativeViewers?.raw),
      buyers:count(metricValue(final.dealPeople), final.dealPeople?.raw),
    };
    const start = numeric(read(row, "start_minute", "startMinute"));
    const end = numeric(read(row, "end_minute", "endMinute"));
    const validTime = start !== null && end !== null && end > start;
    const startAt = validTime ? Date.parse(date + "T00:00:00+08:00") + start * 60000 : null;
    const durationSeconds = validTime ? (end - start) * 60 : null;
    // Only final values: neither normalized cumulative readings nor another data source may fill gaps.
    const native = {cumulativeViewers:{value:metrics.viewers.value}, dealPeople:{value:metrics.buyers.value}};
    for (const key of ["liveRevenue", "refundAmount", "qianchuanSpend"]) {
      native[key] = {value:numeric(metricValue(final[key]), false)};
    }
    const scopeIssue = inRange(date, scope) && ["account_conflict", "period_missing"].includes(identity.productStatus);
    records.push({sourceId:id(row.id, "sourceId"), accountId:identity.accountId, source:"live", date, inScope, included, scopeIssue,
      exclusionReason:!inScope ? identity.productStatus || "outside_scope" : !included ? "unconfirmed_source" : null,
      startAt, endAt:startAt === null ? null : startAt + durationSeconds * 1000,
      durationSeconds, metrics, native,
      businessEvidence:Object.fromEntries(["liveRevenue", "refundAmount", "qianchuanSpend"].map(key=>[key,native[key].value]))});
  }
  return records;
}
function peerRecords(peer, scope) {
  if (!peer.profileUid) {
    if (peer.sessions?.length) fail("未确认资料不能携带场次", "PROFILE_SOURCE_MISMATCH", 500);
    return [];
  }
  return unique(peer.sessions || []).map(row => {
    if (read(row, "profile_uid", "profileUid") !== peer.profileUid) fail("目标与来源资料不一致", "PROFILE_SOURCE_MISMATCH", 500);
    const startAt = instant(read(row, "live_started_at", "liveStartedAt"));
    if (startAt === null) fail("来源开播时间缺失或没有明确时区", "INVALID_SOURCE_TIME", 500);
    const date = toShanghaiDate(new Date(startAt));
    const seconds = numeric(read(row, "duration_seconds", "durationSeconds"));
    const durationSeconds = seconds !== null && seconds > 0 ? seconds : null;
    const raw = read(row, "raw_row", "rawRow")?.rowByHeader || {};
    const metrics = {viewers:count(row.viewers, raw["观看人数"]),
      buyers:count(read(row, "transaction_users", "transactionUsers"), raw["成交人数"])};
    return {sourceId:id(row.id, "sourceId"), source:"competitor", date,
      inScope:inRange(date, scope), included:inRange(date, scope),
      exclusionReason:inRange(date, scope) ? null : "outside_scope", startAt,
      endAt:durationSeconds === null ? null : startAt + durationSeconds * 1000, durationSeconds, metrics,
      native:{cumulativeViewers:{value:metrics.viewers.value}, dealPeople:{value:metrics.buyers.value}}};
  });
}
function hasOverlap(records) {
  const accounts = new Map();
  for(const row of records) {
    const key=row.accountId ?? "peer";
    if(!accounts.has(key)) accounts.set(key,[]);
    accounts.get(key).push(row);
  }
  return [...accounts.values()].some(hasAccountOverlap);
}
function hasAccountOverlap(records) {
  const intervals = records.filter(r => r.startAt !== null && r.endAt !== null).sort((a,b)=>a.startAt-b.startAt);
  let end = -Infinity;
  for (const row of intervals) {
    if (row.startAt < end) return true;
    end = Math.max(end, row.endAt);
  }
  return false;
}
function combinedPrecision(records, keys) {
  const kinds = records.flatMap(row => keys.map(key => row.metrics[key].precision));
  if (!records.length || kinds.includes("unknown")) return "unknown";
  if (kinds.includes("interval")) return "interval";
  return kinds.includes("rounded") ? "rounded" : "exact";
}
function suppress(metric, reasonCode) {
  return {...metric, value:null, partialValue:null,
    calculationState:{status:"not_computable",reasonCode}};
}
function summarize(records, own, expectedAccountIds = []) {
  const scoped = records.filter(row => row.inScope || row.scopeIssue);
  const included = scoped.filter(row => row.included);
  // This is a numeric adapter to the established shared formula contract, not a fake persisted Live sheet.
  const aggregate = aggregateSourceMetricsWithQuality("live", included.map(row => ({
    id:row.sourceId,status:"completed", business_date:row.date,
    start_minute:row.durationSeconds === null ? null : 0,
    end_minute:row.durationSeconds === null ? null : row.durationSeconds / 60,
    final_metrics:row.native,
  })));
  const overlap = hasOverlap(included);
  const metrics = {};
  for (const [key, spec] of Object.entries(COMMON)) {
    let value = key === "durationSeconds"
      ? {...aggregate.durationQuality, value:aggregate.durationMinutes === null ? null : round(aggregate.durationMinutes * 60),
        partialValue:null}
      : aggregate.metrics[spec.native];
    value = {...value, unit:spec.unit, precision:combinedPrecision(included, spec.dependencies)};
    metrics[key] = overlap ? suppress(value, "overlapping_intervals") : value;
  }
  const business = own ? Object.fromEntries(BUSINESS.map(key =>
    [key,overlap ? suppress(aggregate.metrics[key],"overlapping_intervals") : aggregate.metrics[key]])) : null;
  const missingAccountIds=expectedAccountIds.filter(accountId=>!included.some(row=>row.accountId===accountId));
  if(missingAccountIds.length) {
    for(const group of [metrics,business||{}]) for(const [key,metric] of Object.entries(group)) {
      const additive=["durationSeconds","viewers","buyers","liveRevenue","netRevenue"].includes(key);
      group[key]={...suppress(metric,"incomplete_scope"),completeness:included.length?"partial":"empty",
        partialValue:additive&&!overlap?(metric.value??metric.partialValue):null};
    }
  }
  return {coverage:{includedSources:included.length, excludedSources:scoped.length-included.length,
    observedDays:new Set(included.map(row=>row.date)).size, basis:"observed_sources", overlapping:overlap,
    ...(expectedAccountIds.length?{missingAccountIds,selectedAccounts:expectedAccountIds.length}: {})},
    metrics, ...(own ? {business} : {})};
}
function difference(own, peer, key, incomplete) {
  const base = {value:null,relativePercent:null,unit:key === "viewConversionRate" ? "percentage_points" : peer.unit};
  if (incomplete) return {...base,reason:"incomplete_scope"};
  if (!Number.isFinite(own.value) || !Number.isFinite(peer.value)) return {...base,reason:"unavailable_metric"};
  if (own.precision !== "exact" || peer.precision !== "exact") return {...base,reason:"source_precision"};
  const delta = round(peer.value-own.value), relative = own.value === 0 ? null : round(delta/own.value*100);
  if (!Number.isFinite(delta) || (relative !== null && !Number.isFinite(relative))) return {...base,reason:"non_finite_result"};
  return {...base,value:delta,relativePercent:relative,reason:null,
    ...(own.value === 0 ? {relativeReason:"zero_baseline"} : {})};
}
function accountResult(records, scope, own, expectedAccountIds = []) {
  const period = summarize(records, own, expectedAccountIds);
  const hasRows = period.coverage.includedSources + period.coverage.excludedSources > 0;
  const incomplete = period.coverage.excludedSources > 0 || period.coverage.overlapping ||
    [...Object.values(period.metrics), ...Object.values(period.business || {})]
      .some(metric => metric.completeness !== "complete");
  return {status:!hasRows ? "empty" : incomplete ? "partial" : "success",
    period, daily:scope.dates.map(date=>({date,...summarize(records.filter(row=>row.date===date),own,expectedAccountIds)})),
    evidence:records.map(({native,...row})=>row)};
}
function buildAccountBenchmark({scope:input, ownSheets = [], periods = [], competitors = []}) {
  const scope = normalizeBenchmarkScope(input);
  // Validate the same product/account identity contract as existing comparison consumers.
  const allRecords=[];
  const ownAccounts=scope.ownAccountIds.map(accountId=>{
    normalizeProductScope({productId:scope.productId,accountId});
    const records=ownRecords(ownSheets,periods,{...scope,ownAccountId:accountId});
    allRecords.push(...records);
    return {accountId,...accountResult(records,scope,true)};
  });
  const ownSummary={isSummary:true,accountIds:scope.ownAccountIds,
    ...accountResult(allRecords,scope,true,scope.ownAccountIds.length>1?scope.ownAccountIds:[])};
  const own=scope.viewMode==="combined"?ownSummary:ownAccounts.find(row=>row.accountId===scope.baselineAccountId);
  const peers = scope.competitorTargetIds.map(targetId => {
    const matches = competitors.filter(peer=>Number(peer.targetId)===targetId);
    if (matches.length !== 1) fail("同行范围缺失或重复", "TARGET_SCOPE_MISMATCH", 500);
    const peer = matches[0];
    const result = {targetId,...accountResult(peerRecords(peer,scope),scope,false)};
    if (!peer.profileUid) result.status = "unavailable";
    result.differences = Object.fromEntries(Object.keys(COMMON).map(key=>[
      key,difference(own.period.metrics[key], result.period.metrics[key], key,
        own.period.coverage.excludedSources > 0 || (own.period.coverage.missingAccountIds?.length||0)>0 || result.period.coverage.excludedSources > 0),
    ]));
    return result;
  });
  return {scope,own,ownAccounts,ownSummary,competitors:peers};
}
module.exports = { normalizeBenchmarkScope, normalizeBenchmarkOptionsScope, buildAccountBenchmark };
