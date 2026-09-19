import { resolveDateRange } from "../comparison/dateRange";
import { shanghaiDate } from "../comparison/utils";

export const RANGE_TYPES = ["realtime", "last1Day", "last7", "last30", "custom"];
export const METRICS = [
  {key:"durationSeconds", label:"直播时长", unit:"小时"},
  {key:"viewers", label:"观看人数", unit:"人"},
  {key:"buyers", label:"成交人数", unit:"人"},
  {key:"buyersPerHour", label:"成交 / 小时", unit:"人/小时"},
  {key:"viewConversionRate", label:"观看成交率", unit:"%"},
];
export const BUSINESS = [
  {key:"liveRevenue",label:"成交额"}, {key:"netRevenue",label:"净成交"},
  {key:"returnRate",label:"退款率"}, {key:"paymentRoi",label:"支付 ROI"},
  {key:"netRevenueRoi",label:"净成交 ROI"},
];
export function rangeError({startDate,endDate}) {
  const valid = value => typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000-")
    && Number.isFinite(Date.parse(value+"T00:00:00Z"))
    && new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
  if (!valid(startDate)||!valid(endDate)) return "请选择有效日期";
  const days=(Date.parse(endDate)-Date.parse(startDate))/86400000+1;
  return days<1||days>31 ? "日期范围须为 1～31 天" : "";
}
export function benchmarkFilters(search, today=shanghaiDate()) {
  const params={date:search.get("date")||today,dateRangeType:search.get("dateRangeType")||"last7",
    startDate:search.get("startDate")||today,endDate:search.get("endDate")||today};
  let range;
  try { range=resolveDateRange(params); } catch { range={startDate:"",endDate:""}; }
  const productId=search.get("productId")||"", legacyOwn=search.get("ownAccountId")||"";
  const ownAccountIds=[...new Set((search.get("ownAccountIds")??legacyOwn).split(",").filter(Boolean))].sort((a,b)=>Number(a)-Number(b));
  const ownAccountId=ownAccountIds.length===1?ownAccountIds[0]:"";
  const viewMode=search.get("viewMode")||"separate";
  const baselineAccountId=search.get("baselineAccountId")||ownAccountIds[0]||"";
  const competitorTargetIds=[...new Set((search.get("competitorTargetIds")||"").split(",").filter(Boolean))];
  const validId=value=>/^[1-9]\d*$/.test(value)&&Number.isSafeInteger(Number(value));
  const error=rangeError(range)||(!RANGE_TYPES.includes(params.dateRangeType)?"日期类型无效":"")
    ||([productId,...ownAccountIds,baselineAccountId,...competitorTargetIds].filter(Boolean).some(id=>!validId(id))?"账号或经营品 ID 无效":"")
    ||(legacyOwn&&search.has("ownAccountIds")&&(ownAccountIds.length!==1||ownAccountId!==legacyOwn)?"新旧自家账号参数不一致":"")
    ||(ownAccountIds.length>50?"最多选择 50 个自家账号":"")
    ||(!["separate","combined"].includes(viewMode)?"视图模式无效":"")
    ||(baselineAccountId&&!ownAccountIds.includes(baselineAccountId)?"基准必须是已选自家账号":"")
    ||(competitorTargetIds.length>5?"最多选择 5 个同行":"");
  const options=new URLSearchParams({...range,...(productId?{productId}:{})}).toString();
  const overview=productId&&ownAccountIds.length&&competitorTargetIds.length
    ? new URLSearchParams({...range,productId,ownAccountIds:ownAccountIds.join(","),viewMode,baselineAccountId,competitorTargetIds:competitorTargetIds.join(",")}).toString() : null;
  return {params,range,productId,ownAccountId,ownAccountIds,viewMode,baselineAccountId,competitorTargetIds,error,optionsKey:error?null:options,overviewKey:error?null:overview};
}
export function benchmarkRows(data) {
  if(!data) return [];
  const own=data.scope.viewMode==="combined"?[data.ownSummary]:data.ownAccounts||[data.own];
  return [...own.map(row=>({...row,key:row.isSummary?"own:summary":"own:"+row.accountId,isOwn:true,
    isBaseline:row.isSummary||row.accountId===(data.scope.baselineAccountId??data.own.accountId)})),
    ...data.competitors.map(row=>({...row,key:"peer:"+row.targetId,isOwn:false}))];
}
export const finite = value => typeof value==="number" && Number.isFinite(value);
const numberText = (value,digits=2) => value.toLocaleString("zh-CN",{maximumFractionDigits:digits});
export function numberForMetric(value,key) {
  if (!finite(value)) return "—";
  if (key==="durationSeconds") return numberText(value/3600)+" 小时";
  if (["viewConversionRate","returnRate"].includes(key)) return numberText(value)+"%";
  if (["liveRevenue","netRevenue"].includes(key)) return "¥"+numberText(value);
  return numberText(value);
}
export function reasonText(reason) {
  return ({source_precision:"精度不足",incomplete_scope:"来源待核对",incomplete_metric:"覆盖不足",
    unavailable_metric:"不可比",excluded_sources:"来源待核对",overlapping_intervals:"时段重叠",
    zero_baseline:"基准为零",zero_denominator:"分母为零",missing_dependencies:"缺字段",
    outside_scope:"范围外",unconfirmed_source:"未确认",account_conflict:"归属冲突",
    period_missing:"缺经营期"})[reason] || "不可比";
}
export function metricView(metric,key) {
  const partial=!finite(metric?.value)&&finite(metric?.partialValue);
  const value=partial?metric.partialValue:metric?.value;
  const approximate=["rounded","unknown"].includes(metric?.precision);
  return {text:(finite(value)&&approximate?"约 ":"")+numberForMetric(value,key),
    note:partial?"局部样本":metric?.calculationState?.reasonCode ? reasonText(metric.calculationState.reasonCode) : "",
    value:finite(metric?.value)?metric.value:null};
}
export function differenceView(difference,key) {
  if (!finite(difference?.value)) return reasonText(difference?.reason);
  const value=difference.value;
  return "较自家 "+(value>0?"+":"")+ (key==="viewConversionRate"
    ? numberText(value)+" 个百分点" : numberForMetric(value,key));
}
export function coverageText(row) {
  if(row.status==="unavailable") return "资料未确认";
  const c=row.period.coverage;
  return c.includedSources+" "+(row.isOwn?"张数据单":"场采集")+" · "+c.observedDays+" 天";
}
export function chartValue(metric,key) {
  return finite(metric?.value)?(key==="durationSeconds"?metric.value/3600:metric.value):null;
}
export function accountColor(key) {
  if(key==="own:summary") return "rgb(var(--ed-ink))";
  if(key.startsWith("own:")) return ["#806b43","#345a69","#775b78","#526345"][Number(key.split(":")[1])%4];
  const palette=["#378c7a","#bc8050","#638bc4","#a276b5","#c67c8c"];
  return palette[Number(key.split(":")[1])%palette.length];
}
export function timestampText(value) {
  if(value==null) return "—";
  const date=new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",
    month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(date) : "—";
}
// A superseded request can neither publish success nor overwrite a newer failure.
export function createLatestRequest() {
  let version=0;
  return {next(){return ++version;},isCurrent(token){return version===token;},cancel(){version++;}};
}
