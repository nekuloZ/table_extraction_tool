const {createHash} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');

function inputError(message) {
  return Object.assign(new Error(message), {status:400, expose:true, code:'STREAMER_INPUT_INVALID'});
}
function positive(value) {
  return (typeof value === 'number' || typeof value === 'string') && /^\d+$/.test(String(value)) &&
    Number.isSafeInteger(Number(value)) && Number(value)>0 ? Number(value) : null;
}
function dateMillis(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000')) return null;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:null;
}
function normalizeWorkloadQuery(id, input={}) {
  const streamerId=positive(id), page=positive(input.page??1), pageSize=positive(input.pageSize??50);
  if(!streamerId||!page||!pageSize||pageSize>100||!Number.isSafeInteger((page-1)*pageSize)) throw inputError('主播或分页参数无效');
  if(dateMillis(input.startDate)===null||dateMillis(input.endDate)===null||input.startDate>input.endDate) throw inputError('请选择有效的开始、结束日期');
  if(![undefined,false,true,'false','true'].includes(input.pendingOnly)) throw inputError('待核对筛选无效');
  const resultToken=input.resultToken;
  if(resultToken!==undefined&&(typeof resultToken!=='string'||!/^v1-[a-f0-9]{64}$/.test(resultToken))) throw inputError('工作量结果标识无效，请刷新首页');
  if(page>1&&!resultToken) throw inputError('翻页前请先读取工作量首页');
  return {streamerId,startDate:input.startDate,endDate:input.endDate,page,pageSize,
    pendingOnly:input.pendingOnly===true||input.pendingOnly==='true',resultToken};
}
function wallTime(date, minute) {
  const base=dateMillis(date);
  if(base===null||minute===null||minute===undefined||minute===''||!Number.isSafeInteger(Number(minute))||Number(minute)<0) return null;
  const time=base+Number(minute)*60000;
  if(!Number.isFinite(time)||time<Date.parse('0001-01-01T00:00:00Z')||time>=Date.parse('10000-01-01T00:00:00Z')) return null;
  return time;
}
function isoWall(time) { return time===null?null:new Date(time).toISOString().slice(0,19)+'+08:00'; }
function source(row) {
  const start=wallTime(row.businessDate,row.startMinute), end=wallTime(row.businessDate,row.endMinute);
  const valid=end!==null&&start!==null&&end>start;
  return {liveSheetId:positive(row.liveSheetId), businessDate:dateMillis(row.businessDate)===null?null:row.businessDate,
    startAt:isoWall(start),endAt:isoWall(end),start,end,durationMinutes:valid?(end-start)/60000:null,
    actualAccountId:positive(row.actualAccountId),actualAccountName:row.actualAccountName??null,
    actualRoomId:positive(row.actualRoomId),actualRoomName:row.actualRoomName??null,
    reviewStatus:row.reviewStatus??null,
    issues:start===null?['START_TIME_UNKNOWN']:!valid?['INVALID_TIME_RANGE']:[],conflictSheetIds:[]};
}
function publicSource({start,end,...row}) { return row; }

// Pure calculation over the repository snapshot. No schedules, metrics or name matching.
function buildStreamerWorkload(query, rows, calculatedAt=new Date().toISOString()) {
  const unique=new Map();
  for(const row of rows) {
    if(Number(row.actualStreamerId)!==query.streamerId ||
      !(row.occurrenceState==='recorded'||(row.occurrenceState==='waiting'&&row.hasActualInput===true))) continue;
    const value=source(row);
    if(!value.liveSheetId) throw new Error('Invalid workload source identity');
    const previous=unique.get(value.liveSheetId);
    if(previous&&!isDeepStrictEqual(previous,value)) throw new Error('Conflicting workload source identity');
    unique.set(value.liveSheetId,value);
  }
  const ordered=[...unique.values()].sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)||a.liveSheetId-b.liveSheetId);
  const inRange=row=>row.startAt!==null&&row.startAt.slice(0,10)>=query.startDate&&row.startAt.slice(0,10)<=query.endDate;
  const target=ordered.filter(inRange), targets=new Set(target.map(row=>row.liveSheetId)), evidence=new Set();
  // Sweep valid intervals. Adjacent intervals are not overlaps; retain actual conflict IDs.
  let active=[];
  for(const row of ordered) {
    if(row.durationMinutes===null) continue;
    active=active.filter(other=>other.end>row.start);
    for(const other of active) {
      if(!targets.has(row.liveSheetId)&&!targets.has(other.liveSheetId)) continue;
      row.conflictSheetIds.push(other.liveSheetId);other.conflictSheetIds.push(row.liveSheetId);
      evidence.add(row.liveSheetId);evidence.add(other.liveSheetId);
    }
    active.push(row);
  }
  for(const row of ordered) if(row.conflictSheetIds.length) {
    row.conflictSheetIds.sort((a,b)=>a-b);row.issues.push('OVERLAPPING_SHEETS');
  }
  for(const row of ordered) row.conflictSources=row.conflictSheetIds.map(id=>{
    const other=unique.get(id);
    return {liveSheetId:id,businessDate:other.businessDate,actualRoomName:other.actualRoomName};
  });
  const undated=ordered.filter(row=>row.start===null).map(publicSource);
  const relevant=ordered.filter(row=>targets.has(row.liveSheetId)||evidence.has(row.liveSheetId)||row.start===null).map(publicSource);
  const resultToken='v1-'+createHash('sha256').update(JSON.stringify({
    rules:1,streamerId:query.streamerId,startDate:query.startDate,endDate:query.endDate,
    pendingOnly:query.pendingOnly,pageSize:query.pageSize,sort:'startAt,id',sources:relevant,
  })).digest('hex');
  if(query.resultToken&&query.resultToken!==resultToken) {
    throw Object.assign(new Error('直播数据单已变化，请刷新工作量后重新翻页'),{status:409,expose:true,code:'STREAMER_WORKLOAD_CHANGED'});
  }
  const pending=target.filter(row=>row.issues.length), filtered=query.pendingOnly?pending:target;
  return {streamerId:query.streamerId,range:{startDate:query.startDate,endDate:query.endDate,timeZone:'Asia/Shanghai'},
    summary:{broadcastDays:new Set(target.map(row=>row.startAt.slice(0,10))).size,
      verifiedDurationMinutes:target.filter(row=>!row.issues.length).reduce((sum,row)=>sum+row.durationMinutes,0),
      actualSheetCount:target.length,pendingSheetCount:pending.length,partial:pending.length>0||undated.length>0},
    page:query.page,pageSize:query.pageSize,filteredTotal:filtered.length,resultToken,calculatedAt,
    items:filtered.slice((query.page-1)*query.pageSize,query.page*query.pageSize).map(publicSource),
    undatedSources:undated};
}
module.exports={normalizeWorkloadQuery,buildStreamerWorkload};
