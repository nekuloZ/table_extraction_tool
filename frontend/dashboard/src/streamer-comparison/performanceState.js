// Page-local request identity and UI transitions; never aggregate business values here.
const stableId = value => (typeof value === "string" || typeof value === "number") &&
  /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;

function dateStamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const stamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10) === value ? stamp : null;
}

export function performanceScope(input = {}) {
  const {source, productId, startDate, endDate, accountId} = input || {};
  if (!["live","qianchuan"].includes(source)) return {scope:null,error:"请选择数据来源。"};
  const product = stableId(productId);
  if (!product) return {scope:null,error:"请选择一个经营品。"};
  const account = accountId == null ? null : stableId(accountId);
  if (accountId != null && !account) return {scope:null,error:"请选择有效账号。"};
  const start = dateStamp(startDate), end = dateStamp(endDate);
  if (start === null || end === null || end < start) return {scope:null,error:"请设置有效的起止日期。"};
  if ((end-start)/86400000 + 1 > 31) return {scope:null,error:"当前范围最多 31 个自然日。"};
  return {scope:{source,productId:product,startDate,endDate,...(account ? {accountId:account} : {})},error:""};
}

export function performanceScopeKey(scope) {
  return scope ? JSON.stringify([scope.source,scope.productId,scope.startDate,scope.endDate,scope.accountId ?? null]) : "";
}

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
function responseMatches(data, scope) {
  if (data?.version !== 1 || !record(data.scope) || !Array.isArray(data.streamers) ||
      !Array.isArray(data.accountOptions) || !record(data.accountBreakdowns) || !record(data.evidenceById) ||
      !record(data.periodCoverage?.current) || !record(data.periodCoverage?.baseline) ||
      !record(data.identityUnresolved?.current) || !record(data.identityUnresolved?.baseline) ||
      !record(data.scope.baselineRange)) return false;
  const responseScope = performanceScope({...data.scope,...data.scope.currentRange}).scope;
  return responseScope && performanceScopeKey(responseScope) === performanceScopeKey(scope);
}

export function initialPerformanceState() {
  return {requestId:0,status:"idle",requestedScope:null,snapshot:null,error:""};
}

// Retain the last successful snapshot and its own scope, even if a new scope fails.
export function reducePerformanceRequest(state, action) {
  if (action.type === "start") {
    if (!Number.isSafeInteger(action.id) || action.id <= state.requestId) return state;
    const checked = performanceScope(action.scope);
    return {...state,requestId:action.id,status:checked.scope ? "loading" : "error",
      requestedScope:checked.scope,error:checked.error};
  }
  if (action.id !== state.requestId || state.status !== "loading") return state;
  if (action.type === "cancel") return {...state,status:"idle",error:""};
  if (action.type === "error") return {...state,status:"error",error:action.error || "读取主播表现失败，请重试。"};
  if (action.type === "success") {
    if (!responseMatches(action.data,state.requestedScope)) return {...state,status:"error",error:"分析响应范围或结构不匹配，请重试。"};
    return {...state,status:"success",error:"",snapshot:{data:action.data,scope:state.requestedScope,
      receivedAt:action.receivedAt}};
  }
  return state;
}

export function performanceRequestView(state) {
  const stale = Boolean(state.snapshot && performanceScopeKey(state.snapshot.scope) !== performanceScopeKey(state.requestedScope));
  return {stale,refreshing:state.status === "loading" && Boolean(state.snapshot) && !stale,
    firstLoading:state.status === "loading" && !state.snapshot,
    resultScope:state.snapshot?.scope || null,data:state.snapshot?.data || null};
}

export function togglePerformanceRow(currentId, targetId, rows) {
  const id = stableId(targetId);
  if (!id || !rows.some(row=>row.streamerId === id)) return currentId;
  return currentId === id ? null : id;
}

// Caller consumes only after the selected scope succeeds. Refresh/sort must not force reopening.
export function locatePerformanceTarget(state, {targetId,entryKey}, rows) {
  const token = JSON.stringify([entryKey,String(targetId)]);
  if (!entryKey || state.consumedFocusToken === token) return state;
  const id = stableId(targetId);
  const found = id && rows.some(row=>row.streamerId === id);
  return {...state,consumedFocusToken:token,expandedStreamerId:found ? id : null,
    notice:found ? "" : id ? "当前范围没有这位主播的数据，请调整经营品或日期。" : "主播标识无效。"};
}
