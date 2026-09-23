// Explicit visual fixtures only. Production statistics are calculated by the backend domain.
export function streamerDetailDemo(streamer,today) {
  const startDate=today.slice(0,8)+'01',id=Number(streamer.id);
  return {streamer:{...streamer,revision:1,productIds:[1],products:[{id:1,name:'演示经营品'}]},
    currentCooperationId:id*10,
    cooperationPeriods:[{id:id*10,streamerId:id,startDate,endDate:null,state:'open',legacyUnverified:false}],
    stagePeriods:[{id:id*10+1,cooperationId:id*10,streamerId:id,startDate,endDate:null,state:'open',legacyUnverified:false,stage:'full_time'}],
    historyIssues:[],lifecycleOperations:[]};
}
export function streamerWorkloadDemo(id,searchParams) {
  const startDate=searchParams.get('startDate'),endDate=searchParams.get('endDate');
  const page=Number(searchParams.get('page')||1),pageSize=Number(searchParams.get('pageSize')||50);
  const rows=[
    {liveSheetId:1,businessDate:startDate,startAt:startDate+'T09:00:00+08:00',endAt:startDate+'T12:00:00+08:00',durationMinutes:180},
    {liveSheetId:2,businessDate:startDate,startAt:startDate+'T14:00:00+08:00',endAt:startDate+'T16:00:00+08:00',durationMinutes:120},
  ].map(row=>({...row,actualRoomId:1,actualRoomName:'护肤直播间',actualAccountId:1,actualAccountName:'大号',reviewStatus:'pending',issues:[],conflictSheetIds:[]}));
  const filtered=searchParams.get('pendingOnly')==='true'?[]:rows;
  return {streamerId:Number(id),range:{startDate,endDate,timeZone:'Asia/Shanghai'},
    summary:{broadcastDays:1,verifiedDurationMinutes:300,actualSheetCount:2,pendingSheetCount:0,partial:false},
    items:filtered.slice((page-1)*pageSize,page*pageSize),undatedSources:[],page,pageSize,
    filteredTotal:filtered.length,resultToken:'v1-'+'d'.repeat(64),calculatedAt:new Date().toISOString()};
}
