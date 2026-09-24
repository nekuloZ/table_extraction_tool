import {Link} from 'react-router-dom';
import {SourceLink} from './StreamerWorkloadPanel';
const stageName={trialing:'试播',part_time:'兼职',full_time:'全职'};
export function StreamerLifecyclePanel({detail,manageHref,onPeriodRange,onManage}) {
  return <section className="min-w-0 space-y-3" aria-labelledby="streamer-history-title">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="streamer-history-title" className="font-semibold">合作历程</h2>
      {onManage ? <button type="button" className="inline-flex min-h-11 items-center text-sm text-ed-primary underline" onClick={onManage}>管理档案与生命周期</button> : <Link className="inline-flex min-h-11 items-center text-sm text-ed-primary underline" to={manageHref}>管理档案与生命周期</Link>}</div>
    <p className="text-xs text-ed-muted">当前合作阶段仅为档案标签，不用它推断历史。已核实阶段可选作工作量日期范围；未知日期需先核对。</p>
    {detail.historyIssues.length>0&&<div className="rounded-md border border-ed-warning/40 bg-ed-warning-soft p-3 text-sm text-ed-warning">
      <p className="font-medium">合作资料待核对（不阻止实际工作量统计）</p>
      <ul className="mt-2 space-y-2">{detail.historyIssues.map((issue,index)=><li key={index}>
        {issue.code==='STREAMER_END_DATE_CONFLICT'?'实际开播晚于最后合作日 '+issue.endDate:'历史日期或合作归属尚未核实'}
        {issue.liveSheetId&&<> · <SourceLink row={{liveSheetId:issue.liveSheetId,businessDate:issue.businessDate,actualRoomName:issue.roomName}}/></>}
      </li>)}</ul>
    </div>}
    {!detail.cooperationPeriods.length?<p className="text-sm text-ed-muted">暂无已记录的合作历程，不从排班或第一场直播推算。</p>:
      <div className="space-y-3">{detail.cooperationPeriods.map(period=><div key={period.id} className="rounded-lg border border-ed-border p-3">
        <p className="text-sm font-medium">合作 #{period.id} · {period.startDate||'开始日待补'} — {period.endDate||(period.state==='open'?'合作中':'结束日待补')}{period.legacyUnverified?' · 历史待核实':''}</p>
        <ul className="mt-2 space-y-2">{detail.stagePeriods.filter(stage=>stage.cooperationId===period.id).map(stage=><li key={stage.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{stageName[stage.stage]||'阶段待核对'} · {stage.startDate||'开始日待补'} — {stage.endDate||(stage.state==='open'?'至今':'结束日待补')}{stage.legacyUnverified?' · 待核实':''}</span>
          <button type="button" className="min-h-11 rounded-md border border-ed-border px-3 text-ed-primary disabled:opacity-50"
            disabled={stage.legacyUnverified||!stage.startDate||(!stage.endDate&&stage.state!=='open')}
            onClick={()=>onPeriodRange(stage)}>查看这段工作量</button>
        </li>)}</ul>
      </div>)}</div>}
    <details className="rounded-md border border-ed-border p-3 text-sm"><summary className="cursor-pointer">操作留痕 · {detail.lifecycleOperations.length} 条</summary>
      <ul className="mt-3 space-y-3">{detail.lifecycleOperations.map(operation=><li key={operation.operationId} className="break-words">
        {({create:'创建',change_stage:'阶段变更',end_cooperation:'结束合作',resume_cooperation:'再次合作',correct_history:'历史更正',undo_archive:'撤销归档',legacy_import:'旧资料留痕'})[operation.action]||operation.action} · {operation.actor?.name||'历史操作'} · {operation.createdAt?new Date(operation.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'时间未知'}
        <p className="text-ed-muted">{operation.reason||'无补充原因'} · 版本 {operation.afterRevision}</p>
      </li>)}</ul>
    </details>
  </section>;
}
