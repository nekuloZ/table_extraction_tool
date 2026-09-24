import {CalendarDays,Clock,FileText,AlertTriangle} from 'lucide-react';
import DateRangeFilter from '@/comparison/components/DateRangeFilter';
import DataTable from '@/comparison/components/DataTable';
import {SummaryTile} from './StreamerControls';
import {useStreamerWorkload} from '../hooks/useStreamerWorkload';
import {streamerSheetHref} from '../lib/detail-link';
import {shanghaiDate} from '@/comparison/utils';
import '../hr-workspace.css';

export function durationText(value) {
  return value===null||value===undefined?'待核对':Math.floor(value/60)+' 小时 '+(value%60)+' 分钟';
}
const issueText={START_TIME_UNKNOWN:'缺实际开播时间',INVALID_TIME_RANGE:'结束时间缺失或顺序错误',OVERLAPPING_SHEETS:'同主播时段重叠，未计入小计'};
const timeText=value=>value?value.slice(0,16).replace('T',' '):'待核对';
export function SourceLink({row,children}) {
  if(!row.businessDate) return <span title="来源日期待核对，不能跳到今天的数据单">{children||('数据单 #'+row.liveSheetId)}（日期待核对）</span>;
  return <a className="text-ed-primary underline underline-offset-2" href={streamerSheetHref(row)} target="_blank" rel="noreferrer">{children||('数据单 #'+row.liveSheetId)}</a>;
}
const columns=[
  {key:'liveSheetId',label:'实际数据单',width:140,fixed:true,fixedLocked:true,hideable:false,format:(_,row)=><SourceLink row={row}/>},
  {key:'actualAccountName',label:'实际账号 / 直播间',width:190,mono:false,truncate:false,format:(_,row)=><span>{row.actualAccountName||'账号待核对'}<br/><span className="text-ed-muted">{row.actualRoomName||'直播间待核对'}</span></span>},
  {key:'startAt',label:'实际开播（上海）',width:165,format:timeText},
  {key:'endAt',label:'实际结束（上海）',width:165,format:timeText},
  {key:'durationMinutes',label:'单据时长',width:150,format:durationText},
  {key:'reviewStatus',label:'单据状态',width:110,mono:false,format:value=>({completed:'已完成',pending:'待确认',draft:'草稿'})[value]||value||'未知'},
  {key:'issues',label:'核对提示',width:235,mono:false,truncate:false,format:(_,row)=>row.issues.length
    ? <span className="text-ed-warning">
        {row.issues.map(code=>issueText[code]||code).join('；')}
        {row.conflictSheetIds.length>0&&<span className="block">
          相交来源：{row.conflictSheetIds.map((id,index)=><span key={id}>{index?'、':''}<SourceLink row={row.conflictSources?.find(source=>source.liveSheetId===id)||{liveSheetId:id}}/></span>)}
        </span>}
      </span>
    : <span className="text-ed-success">已计入时长小计</span>},
];
export function StreamerWorkloadPanel({api,streamerId,params,range,onRangeChange,pendingOnly,onPendingChange}) {
  const state=useStreamerWorkload(api,streamerId,range,pendingOnly),data=state.data;
  return <section aria-labelledby="streamer-workload-title" className="streamer-workload min-w-0 space-y-4" aria-busy={state.loading}>
    <div className="streamer-workload-heading">
      <h2 id="streamer-workload-title" className="font-semibold text-ed-ink">直播工作量</h2>
      <div className="streamer-workload-months" aria-label="月份快捷选择">
        <button type="button" className="streamer-hr-button" onClick={()=>onRangeChange({date:shanghaiDate(),dateRangeType:'naturalMonth'})}>本月</button>
        <button type="button" className="streamer-hr-button" onClick={()=>onRangeChange({date:shanghaiDate(),dateRangeType:'lastMonth'})}>上月</button>
      </div>
      <button type="button" onClick={state.refresh} disabled={state.loading} className="min-h-11 rounded-md border border-ed-border px-3 text-sm disabled:opacity-50">{state.loading?'正在读取…':'刷新工作量'}</button>
    </div>
    <DateRangeFilter params={params} resolvedRange={range} onChange={onRangeChange}
      allowedTypeIds={['last7','last30','last90','custom']} visibleTypeIds={['last7','last30','custom']}/>
    {state.error&&<div role="alert" className="rounded-md border border-ed-warning/40 bg-ed-warning-soft p-3 text-sm text-ed-warning">
      {state.error.code==='STREAMER_WORKLOAD_CHANGED'?'来源已变化，请刷新工作量。汇总与明细会一起回到首页。':state.error.message}
      {state.stale&&<p>下方保留上次结果，不代表最新数据；暂停翻页。</p>}
    </div>}
    {!data&&state.loading&&<p role="status" className="rounded-lg border border-ed-border p-6 text-ed-muted">正在读取实际数据单，尚未生成统计。</p>}
    {data&&<>
      <div data-workload-summary className="streamer-workload-summary">
        <SummaryTile icon={CalendarDays} label="直播天数" value={data.summary.broadcastDays+' 天'} detail="按上海实际开播日期去重"/>
        <SummaryTile icon={Clock} label="可核对时长小计" value={durationText(data.summary.verifiedDurationMinutes)} detail={data.summary.partial?'部分汇总：异常时长不计入':'所选范围内有效实际时长'}/>
        <SummaryTile icon={FileText} label="实际数据单" value={data.summary.actualSheetCount+' 张'} detail="不要求指标已审核完成"/>
        <SummaryTile icon={AlertTriangle} label="范围内待核对" value={data.summary.pendingSheetCount+' 张'} detail="缺时间或重叠，不伪造为零"/>
      </div>
      {data.undatedSources.length>0&&<details className="rounded-md border border-ed-warning/40 p-3 text-sm text-ed-warning">
        <summary className="cursor-pointer">另有 {data.undatedSources.length} 张来源无法确定开播日，未归入当前日期范围</summary>
        <ul className="mt-2 space-y-2">{data.undatedSources.map(row=><li key={row.liveSheetId}><SourceLink row={row}/> · {row.actualRoomName||'直播间待核对'} · 缺实际开播时间</li>)}</ul>
      </details>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={pendingOnly} onChange={event=>onPendingChange(event.target.checked)}/>只看待核对明细（汇总不变）</label>
        <span className="text-xs text-ed-muted">读取于 {new Date(data.calculatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}{state.stale?' · 待刷新':''}</span>
      </div>
      <div className="min-w-0" data-workload-table><DataTable columns={columns} rows={data.items} getRowKey={row=>row.liveSheetId}
        tableId="streamer-workload" emptyText={pendingOnly?'当前范围没有待核对明细':'当前范围没有实际直播数据单'}/></div>
      <nav aria-label="工作量分页" className="flex flex-wrap items-center justify-end gap-3 text-sm">
        <span>第 {data.page} 页 / {Math.max(1,Math.ceil(data.filteredTotal/data.pageSize))} 页 · 共 {data.filteredTotal} 张</span>
        <button className="min-h-11 rounded-md border border-ed-border px-3 disabled:opacity-50" disabled={state.loading||state.stale||data.page<=1} onClick={()=>state.goToPage(data.page-1)}>上一页</button>
        <button className="min-h-11 rounded-md border border-ed-border px-3 disabled:opacity-50" disabled={state.loading||state.stale||data.page*data.pageSize>=data.filteredTotal} onClick={()=>state.goToPage(data.page+1)}>下一页</button>
      </nav>
    </>}
    <details className="streamer-workload-definition text-sm leading-6 text-ed-muted"><summary className="min-h-11 cursor-pointer">统计口径</summary><p>按实际开播日计天，同日多场算 1 天；跨夜整段计入开播日。时长取直播数据单当前起止时间，不取排班，不计算工资。</p></details>
  </section>;
}
