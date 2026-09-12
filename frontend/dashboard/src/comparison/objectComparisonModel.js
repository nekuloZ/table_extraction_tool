import {METRICS} from "./comparisonMetricSchema.js";
import {dateRange} from "./utils.js";
import {buildDataSheetDomainDestination} from "../sheets/sheetDomainContext.js";

export function evidenceSheetDestination(source,sheet) {
  if (!Number.isSafeInteger(sheet.sourceSheetId) || sheet.sourceSheetId <= 0) return null;
  const path=source==="qianchuan"?"/qianchuan-data":"/live-data";
  const destination=buildDataSheetDomainDestination(path,{date:sheet.businessDate,room:sheet.roomName,
    liveSheetId:source==="qianchuan"?sheet.topologyLiveSheetId:sheet.sourceSheetId});
  return `${destination}${destination.includes("?")?"&":"?"}sheetId=${sheet.sourceSheetId}`;
}

export function evidenceMetricFields(source) {
  return [...new Set(objectMetricGroups(source).filter(group=>group.id!=="core").flatMap(group=>group.fields))];
}

// Visible defaults only: keep the complete metric order and let DataTable persist
// the user's visibility/order choices independently for each source.
export function evidenceDefaultMetrics(source) {
  return source==="qianchuan"
    ? ["qianchuanExposureCount","qianchuanViewers","qianchuanGmv","qianchuanNetRevenue",
      "qianchuanTotalDealOrders","qianchuanNetDealOrders","qianchuanLiveRefundAmount","qianchuanSpend",
      "qianchuanNetRevenueRoi","qianchuanHourlyNetRevenue"]
    : ["exposureCount","cumulativeViewers","liveRevenue","netRevenue","dealPeople","dealItems",
      "refundAmount","qianchuanSpend","netRevenueRoi","hourlyNetRevenue"];
}

export function comparisonObjects(data,productId,mode) {
  const key=data.source==="qianchuan"?"qianchuanNetRevenue":"netRevenue";
  const rows=mode==="streamer"?data.analysis.streamerTotals:data.summary.accountTotals;
  return rows.filter(row=>String(row.productId)===String(productId) &&
    (mode==="streamer"?row.streamerId:row.accountId)!=null &&
    Object.values(row.metrics || {}).some(metric=>Number.isFinite(metric.value)))
    .map(row=>({...row,objectId:mode==="streamer"?row.streamerId:row.accountId,
      objectName:(mode==="streamer"?row.hostName:row.accountName)||"名称未填写"}))
    .sort((a,b)=>(b.metrics?.[key]?.value ?? -Infinity)-(a.metrics?.[key]?.value ?? -Infinity) || a.groupKey.localeCompare(b.groupKey));
}
export function updateObjectSelection(selected,key) {
  if(selected.includes(key)) return {selected:selected.filter(id=>id!==key),notice:""};
  if(selected.length>=4) return {selected,notice:"最多比较 4 个对象，请先移除一个。"};
  return {selected:[...selected,key],notice:""};
}
export function validObjectSelection(selected,objects) {
  const valid=new Set(objects.map(row=>row.groupKey));
  return selected.filter(key=>valid.has(key));
}
export function objectMetricGroups(source) {
  const groups=METRICS[source] || METRICS.live;
  const all=[...new Set(groups.flatMap(group=>group.fields))];
  const core=source==="qianchuan"?
    ["qianchuanNetRevenue","qianchuanHourlyNetRevenue","qianchuanExposureCount","qianchuanViewers","qianchuanNetDealOrders","qianchuanLiveRefundAmount","qianchuanSpend","qianchuanNetRevenueRoi"]:
    ["netRevenue","hourlyNetRevenue","exposureCount","cumulativeViewers","dealPeople","refundAmount","qianchuanSpend","netRevenueRoi"];
  const traffic=groups.find(g=>g.id==="traffic").fields;
  const costs=all.filter(key=>/refund|returnRate|spend|cost/i.test(key) && !/hourly/i.test(key));
  if(source==="qianchuan") costs.push("qianchuanRefundOrders1h");
  const trade=groups[0].fields.filter(key=>!costs.includes(key));
  const efficiency=all.filter(key=>!traffic.includes(key)&&!costs.includes(key)&&!trade.includes(key));
  return [{id:"core",label:"核心指标",fields:core},{id:"traffic",label:"流量",fields:traffic},
    {id:"trade",label:"成交",fields:trade},{id:"cost",label:"退货与消耗",fields:costs},{id:"efficiency",label:"效率",fields:efficiency}];
}
export function objectDailyRows(data,productId,mode) {
  return (mode==="streamer"?data.analysis.dailyStreamerTotals:data.analysis.dailyAccountTotals)
    .filter(row=>String(row.productId)===String(productId));
}
export function buildObjectTrend(data,productId,mode,selected,metric) {
  const rows=new Map(objectDailyRows(data,productId,mode).map(row=>[row.groupKey,row]));
  return dateRange(data.startDate,data.endDate).map(date=>({date,
    ...Object.fromEntries(selected.map((key,index)=>[`v${index}`,rows.get(`${key}:${date}`)?.metrics?.[metric]?.value ?? null]))}));
}
export function objectEvidence(data,selected,day=null) {
  const ids=new Set(selected.flatMap(row=>row.sourceSheetIds));
  const seen=new Set(),entries=[];
  for(const account of data.accounts) for(const date of account.dates) for(const chain of date.chains) for(const sheet of chain.segments) {
    if(!sheet.inScope || !ids.has(sheet.sourceSheetId) || (day && sheet.businessDate!==day) || seen.has(sheet.sourceSheetId))continue;
    seen.add(sheet.sourceSheetId);entries.push({sheet,chain});
  }
  return entries.sort((a,b)=>a.sheet.businessDate.localeCompare(b.sheet.businessDate)||(a.sheet.startMinute??Infinity)-(b.sheet.startMinute??Infinity)||a.sheet.sourceSheetId-b.sheet.sourceSheetId);
}
