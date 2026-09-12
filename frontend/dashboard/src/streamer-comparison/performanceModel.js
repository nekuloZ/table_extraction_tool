import {METRIC_META,formatMetric,metricFieldsForSource,metricGroupsForSource} from "../comparison/comparisonMetricSchema.js";

const sourceKeys = {
  live:{hourly:"hourlyNetRevenue",net:"netRevenue",conversion:"viewConversionRate",refund:"returnRate"},
  qianchuan:{hourly:"qianchuanHourlyNetRevenue",net:"qianchuanNetRevenue",conversion:"qianchuanViewConversionRate",refund:"qianchuanLiveRefundRate"},
};
const completeValue = metric => metric?.completeness === "complete" && Number.isFinite(metric.value) ? metric.value : null;
const stateLabel = reason => ({
  zero_denominator:"分母为零",missing_duration:"时长待核对",missing_dependency:"数据不全",
  no_confirmed_sources:"无已确认来源",non_finite_result:"不可计算",
})[reason] || "待补录";

export function performanceMetricView(period, key, missingPeriod = "本期无数据") {
  if (!period) return {text:"—",status:missingPeriod,sortValue:null,detail:""};
  if (key === "effectiveDays") {
    const value = period.effectiveDays;
    return {text:Number.isSafeInteger(value) && value >= 0 ? value + " 天" : "—",
      status:"",sortValue:Number.isSafeInteger(value) && value >= 0 ? value : null,detail:"按已确认来源的业务日期去重。"};
  }
  const metric = key === "durationMinutes" ? period.durationQuality : period.metrics?.[key];
  const value = completeValue(metric);
  const format = value => key === "durationMinutes"
    ? new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2}).format(value/60) + " 小时"
    : formatMetric({value,kind:METRIC_META[key]?.[1] || metric?.kind},key);
  if (value !== null) return {text:format(value),status:"",sortValue:value,detail:""};
  const valid = metric?.coverage?.validSources, expected = metric?.coverage?.expectedSources;
  const coverageKnown = Number.isSafeInteger(valid) && Number.isSafeInteger(expected) && valid >= 0 && expected > 0;
  const coverage = coverageKnown ? valid + "/" + expected : "";
  const partial = ["sum","paired_sum"].includes(metric?.aggregation) && metric?.completeness === "partial" &&
    Number.isFinite(metric?.partialValue);
  return {text:partial ? format(metric.partialValue) : "—",
    status:partial ? "已录入部分 " + coverage : metric?.aggregation === "derived" && metric?.completeness !== "complete"
      ? stateLabel(metric?.calculationState?.reasonCode || "missing_dependency")
      : stateLabel(metric?.calculationState?.reasonCode),
    sortValue:null,
    detail:coverageKnown ? "此指标已确认来源覆盖 " + coverage + "；部分值不参与排序或增长。"
      : "当前没有可用的完整值；请查看来源核对。"};
}

export function performanceColumns(source) {
  const keys = sourceKeys[source];
  if (!keys) throw new Error("未知数据来源");
  const defaults = ["streamer",keys.hourly,keys.net,"effectiveDays","durationMinutes",keys.conversion,keys.refund];
  const required = new Set(["streamer",keys.net,"effectiveDays","durationMinutes"]);
  const all = [...new Set([...defaults,...metricFieldsForSource(source),...(source==="qianchuan"?["qianchuanRefundOrders1h"]:[])])];
  return all.map(key => ({
    key,label:key === "streamer" ? "主播" : key === "effectiveDays" ? "有效天数"
      : key === "durationMinutes" ? "已确认时长" : key === keys.hourly ? "净成交/小时"
        : key === keys.net ? "净成交" : METRIC_META[key]?.[0] || key,
    defaultHidden:!defaults.includes(key),hideable:!required.has(key),
    fixed:key === "streamer",fixedLocked:key === "streamer",
    width:key === "streamer" ? 192 : 152,align:key === "streamer" ? "left" : "right",
    title:key === keys.conversion ? (source === "live" ? "成交人数 / 累计观看人数" : "整体成交订单数 / 观看人数")
      : key === "durationMinutes" ? "只使用已确认来源的有效时长，不用排班或零替代未知时长。" : "",
    sortValue:row=>key === "streamer" ? row.name : performanceMetricView(row.current,key).sortValue,
  }));
}

export function performanceComparisonView(row, key) {
  const current=performanceMetricView(row.current,key),baseline=performanceMetricView(row.baseline,key,"缺上期数据");
  const comparison=row.comparisonMetrics?.[key];
  const canCompare=current.sortValue !== null && baseline.sortValue !== null;
  const signed = (value,kind) => (value > 0 ? "+" : value < 0 ? "-" : "") +
    formatMetric({value:Math.abs(value),kind},key);
  const kind=METRIC_META[key]?.[1];
  return {current,baseline,
    delta:canCompare && Number.isFinite(comparison?.delta) ? (kind === "percent"
      ? signed(comparison.delta,"percent").replace("%"," 个百分点") : signed(comparison.delta,kind)) : "—",
    relative:canCompare && Number.isFinite(comparison?.changeRate) ? signed(comparison.changeRate,"percent") : "—",
    relativeStatus:!row.current ? "缺本期数据" : !row.baseline ? "缺上期数据"
      : !canCompare ? "数据不可比" : baseline.sortValue === 0 ? "基期为零"
        : !Number.isFinite(comparison?.changeRate) ? "不可计算" : "",
  };
}

export function performanceMissingEvidence(data, period, key) {
  const dependencies = data?.metricDependencies?.[key];
  if (!Array.isArray(dependencies) || !period) return [];
  return [...new Set(period.statisticEvidenceIds || [])].flatMap(id => {
    const evidence = data.evidenceById?.[id];
    if (!evidence) return [];
    const missing = dependencies.filter(dependency => dependency === "durationMinutes"
      ? evidence.durationMissing : evidence.missingFields?.includes(dependency));
    return missing.length ? [{...evidence,missingLabels:missing.map(field =>
      field === "durationMinutes" ? "实际时长" : METRIC_META[field]?.[0] || field)}] : [];
  });
}

export function performanceDetailMetrics(source) {
  const columns=new Map(performanceColumns(source).map(column=>[column.key,column]));
  const groups=metricGroupsForSource(source);
  const order=[{label:"样本与时长",fields:["effectiveDays","durationMinutes"]},
    ...["traffic","business","efficiency","hourly"].map(id=>groups.find(group=>group.id===id))];
  const seen=new Set();
  return order.flatMap(group=>{
    const trafficFirst=source==="live"?["exposureCount","cumulativeViewers"]:["qianchuanExposureCount","qianchuanViewers"];
    const fields=[...(group.id==="traffic"?trafficFirst:[]),...group.fields,
      ...(source==="qianchuan" && group.id==="business"?["qianchuanRefundOrders1h"]:[])];
    const uniqueFields=[...new Set(fields)];
    return uniqueFields.filter(key=>columns.has(key)&&!seen.has(key)).map((key,index)=>{
      seen.add(key);return {...columns.get(key),groupLabel:group.label,startsGroup:index===0};
    });
  });
}

// Display stages, not a fabricated user cohort. Rates come from server quality metrics.
export function performanceFunnelPaths(source) {
  if(source==="live")return [{
    label:"直播流量",stages:[
      {key:"exposureCount",label:"曝光次数"},
      {key:"cumulativeViewers",label:"累计观看人数",rate:"exposureEntryRate",rateLabel:"曝光进入率"},
      {key:"dealPeople",label:"成交人数",rate:"viewConversionRate",rateLabel:"观看成交率"},
    ],
  }];
  if(source==="qianchuan")return [
    {label:"千川流量",stages:[
      {key:"qianchuanExposureCount",label:"曝光次数"},
      {key:"qianchuanViewers",label:"观看人数",rate:"qianchuanExposureViewRate",rateLabel:"曝光观看率"},
      {key:"qianchuanTotalDealOrders",label:"成交订单数",rate:"qianchuanViewConversionRate",rateLabel:"观看成交转化率"},
    ]},
    {label:"商品点击（独立支路）",stages:[
      {key:"qianchuanProductExposure",label:"商品曝光次数"},
      {key:"qianchuanProductClicks",label:"商品点击次数",rate:"qianchuanProductClickRate",rateLabel:"商品点击率"},
    ]},
  ];
  throw new Error("未知数据来源");
}
