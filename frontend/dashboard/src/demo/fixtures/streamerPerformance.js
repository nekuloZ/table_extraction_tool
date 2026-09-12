// Explicit synthetic performance fixture. Never reused by production statistics.
const shift=(date,days)=>new Date(Date.parse(date+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
const metric=(value,kind="currency",aggregation="sum")=>({value,partialValue:value,kind,aggregation,
  completeness:"complete",coverage:{validSources:1,expectedSources:1},calculationState:{status:"computed"}});
const coverage={included:1,pending:0,needs_review:0,missing_source:0,identity_unresolved:0};
export function buildDemoStreamerPerformance({source,productId,startDate,endDate,accountId}) {
  const days=(Date.parse(endDate)-Date.parse(startDate))/86400000+1;
  const baselineRange={startDate:shift(startDate,-days),endDate:shift(startDate,-1),dayCount:days};
  const keys=source==="live"?{net:"netRevenue",hourly:"hourlyNetRevenue",rate:"viewConversionRate",refund:"returnRate"}
    :{net:"qianchuanNetRevenue",hourly:"qianchuanHourlyNetRevenue",rate:"qianchuanViewConversionRate",refund:"qianchuanLiveRefundRate"};
  const evidenceById={};
  const period=(id,date,net)=>{
    const evidenceId=source+":"+id;
    evidenceById[evidenceId]={source,sourceSheetId:id,topologyLiveSheetId:id,liveDataSheetId:id,businessDate:date,
      startMinute:600,endMinute:780,accountId:1,accountName:"演示账号",streamerId:1,hostName:"演示主播",status:"completed",coverageStatus:"included"};
    return {metrics:{[keys.net]:metric(net),[keys.hourly]:metric(net/3,"currency","derived"),
      [keys.rate]:metric(2.5,"percent","derived"),[keys.refund]:metric(5,"percent","derived")},
      durationMinutes:180,durationQuality:metric(180,"counter"),effectiveDays:1,coverage,
      evidenceIds:[evidenceId],statisticEvidenceIds:[evidenceId],missingSourceTopologyIds:[]};
  };
  const current=period(1,endDate,7200),baseline=period(2,baselineRange.endDate,6000);
  const comparisonMetrics={[keys.net]:{delta:1200,changeRate:20},[keys.hourly]:{delta:400,changeRate:20},
    [keys.rate]:{delta:0,changeRate:0},[keys.refund]:{delta:0,changeRate:0}};
  const hasData=Number(productId)===901 && (accountId == null || Number(accountId)===1);
  const row={streamerId:1,name:"演示主播",current,baseline,comparisonMetrics,availability:"available",compositionChanged:false};
  const unresolved={coverage:{...coverage,included:0},evidenceIds:[],missingSourceTopologyIds:[]};
  return {version:1,scope:{source,productId:Number(productId),accountId:accountId == null ? null : Number(accountId),
    accountName:Number(accountId)===1?"演示账号":"",productName:"演示经营品（虚构样本）",
    currentRange:{startDate,endDate,dayCount:days},baselineRange,summaryBasis:"confirmed_sources",comparisonBasis:"previous_equal_calendar_period"},
    accountOptions:Number(productId)===901?[{id:1,name:"演示账号",current:true,baseline:true}]:[],
    periodCoverage:{current:hasData?coverage:unresolved.coverage,baseline:hasData?coverage:unresolved.coverage},streamers:hasData?[row]:[],
    accountBreakdowns:hasData?{1:[{accountKey:"account:1",accountId:1,accountName:"演示账号",current,baseline,comparisonMetrics,availability:"available"}]}:{},
    evidenceById:hasData?evidenceById:{},identityUnresolved:{current:unresolved,baseline:unresolved}};
}
