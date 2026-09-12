import { addDays, shanghaiDate } from "./utils.js";

export const GLOBAL_DATE_PRESETS = [
  ["realtime", "实时"], ["yesterday", "昨日"], ["last7", "近7天"], ["last30", "近30天"], ["custom", "自定义"],
];
function ids(value, name) {
  if (value == null) return null;
  const values = Array.isArray(value) ? value : String(value).split(",");
  if (!values.length || values.length > 200 || values.some(id => !/^[1-9]\d*$/.test(String(id)) || !Number.isSafeInteger(Number(id)))) {
    throw new Error(`${name}筛选无效，请重新选择。`);
  }
  return [...new Set(values.map(Number))].sort((a,b)=>a-b);
}
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export function normalizeGlobalFilters(input = {}, today = shanghaiDate()) {
  const type = input.dateRangeType === "last1Day" ? "yesterday" : input.dateRangeType || "realtime";
  if (!GLOBAL_DATE_PRESETS.some(([id])=>id===type)) throw new Error("请选择实时、昨日、近7天、近30天或自定义日期。");
  let startDate = input.startDate, endDate = input.endDate;
  if (type !== "custom") {
    endDate = type === "yesterday" ? addDays(today,-1) : today;
    startDate = addDays(endDate,type === "last7" ? -6 : type === "last30" ? -29 : 0);
  }
  if (!validDate(String(startDate || "")) || !validDate(String(endDate || "")) || startDate > endDate) throw new Error("请选择有效的起止日期。");
  if ((Date.parse(endDate)-Date.parse(startDate))/86400000 >= 31) throw new Error("日期范围最多 31 天。");
  let timeStartMinute = null, timeEndMinute = null;
  if (input.timeStartMinute != null || input.timeEndMinute != null) {
    const values=[input.timeStartMinute,input.timeEndMinute].map(v=>String(v).includes(":")?parseTime(v):v);
    if (!values.every(v=>v!=null && /^\d+$/.test(String(v)))) throw new Error("请填写完整的每日时段。");
    [timeStartMinute,timeEndMinute]=values.map(Number);
    if (timeStartMinute<0 || timeStartMinute>=timeEndMinute || timeEndMinute>1440) throw new Error("结束时间需晚于开始时间，最晚为 24:00。");
  }
  const accountIds=ids(input.accountIds ?? input.accountId,"账号"), streamerIds=ids(input.streamerIds,"主播");
  if (input.accountId != null && input.accountIds != null && (accountIds.length!==1 || accountIds[0]!==Number(input.accountId))) throw new Error("新旧账号筛选冲突，请重新选择。");
  if (input.source && !["live","qianchuan"].includes(input.source)) throw new Error("数据来源无效。");
  return { source:input.source || "live", productId:input.productId === "unclassified" ? "all" : String(input.productId || "all"),
    dateRangeType:type, startDate,endDate,accountIds,streamerIds,timeStartMinute,timeEndMinute };
}
export function readGlobalFilters(search, today) {
  return normalizeGlobalFilters(Object.fromEntries(search),today);
}
export function globalFiltersSearch(filters) {
  const query=new URLSearchParams();
  for(const [key,value] of Object.entries(filters)) if(value!=null) query.set(key,Array.isArray(value)?value.join(","):String(value));
  return query.toString();
}
export function globalFiltersKey(filters, baseline) {
  return `${globalFiltersSearch(filters)}|${baseline?.startDate || ""}|${baseline?.endDate || ""}`;
}
export function minuteLabel(value) {
  return `${String(Math.floor(value/60)).padStart(2,"0")}:${String(value%60).padStart(2,"0")}`;
}
export function parseTime(value) {
  if(!/^\d{2}:\d{2}$/.test(value)) return "";
  const [h,m]=value.split(":").map(Number);
  return h<=24 && m<60 && (h<24 || m===0) ? h*60+m : "";
}
// Account management owns displayName; IDs remain the only selection identity.
export function namedScopeOptions(options = [], catalog = []) {
  const names = new Map(catalog.map(item => [Number(item.id), item]));
  return options.map(item => ({ ...item, ...(names.get(Number(item.id)) || {}), id: Number(item.id) }));
}
export function identityOptions(items, selected = []) {
  const known = new Map(items.map(item => [Number(item.id), item.displayName || item.name || item.accountName || item.hostName || `ID ${item.id}`]));
  for (const id of selected || []) if (!known.has(id)) known.set(id, `ID ${id}（不在当前品或时间范围，可取消）`);
  return [...known];
}

// One pending edit batch: quick choices apply now; multi-select/text edits settle
// before requesting. Invalid drafts never replace the last applied scope.
export function createFilterAutoApply({getApplied,onApply,onError,delay=450,
  schedule=setTimeout,cancel=clearTimeout,today=shanghaiDate}) {
  let timer=null;
  const clear=()=>{if(timer!==null)cancel(timer);timer=null;};
  return {
    cancel:clear,
    update(draft,immediate=false) {
      clear();
      const apply=()=>{
        timer=null;
        let next;
        try {next=normalizeGlobalFilters(draft,today());}
        catch(error) {onError(error.message);return;}
        onError("");
        if(globalFiltersSearch(next)!==globalFiltersSearch(getApplied())) onApply(next);
      };
      if(immediate) apply();
      else timer=schedule(apply,delay);
    },
  };
}
