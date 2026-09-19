import {useMemo} from "react";
import {CompetitorTaskDrawer} from "../competitors/CompetitorTaskDrawer";
import DataTable from "../comparison/components/DataTable";
import {evidenceSheetDestination} from "../comparison/objectComparisonModel";
import {METRICS,metricView,numberForMetric,coverageText,timestampText,reasonText} from "./accountBenchmarkModel";

export default function AccountBenchmarkDrawer({row,scope,stale,onClose}) {
  const columns=useMemo(()=>[
    {key:"sourceId",label:"来源",width:160,fixed:true,fixedLocked:true,hideable:false,visibilityLocked:true,truncate:false,
      format:(id,source)=>source.source==="live"
        ? <a href={evidenceSheetDestination("live",{sourceSheetId:id,businessDate:source.date})}
            target="_blank" rel="noopener noreferrer" className="benchmark-source-link">数据单 #{id} ↗<small>新标签页打开完整单</small></a>
        : <span>采集场次 #{id}</span>},
    {key:"date",label:"业务日期",width:115,pinDisabled:true},
    ...(row?.isSummary?[{key:"accountName",label:"自家账号",width:170,pinDisabled:true,truncate:false,
      format:(name,source)=><span>{name}<small>ID {source.accountId}</small></span>}]:[]),
    {key:"time",label:"实际时段（上海）",width:215,truncate:false,pinDisabled:true,
      format:(_,source)=><span>{timestampText(source.startAt)}<small>至 {timestampText(source.endAt)}</small></span>},
    {key:"durationSeconds",label:"时长",width:130,pinDisabled:true,format:value=>numberForMetric(value,"durationSeconds")},
    ...["viewers","buyers"].map(key=>({key,label:key==="viewers"?"观看人数":"成交人数",width:175,pinDisabled:true,truncate:false,
      format:(_,source)=><span>{metricView(source.metrics[key],key).text}
        <small>原文：{source.metrics[key]?.raw||"未取得"}</small></span>})),
    {key:"included",label:"纳入状态",width:140,pinDisabled:true,
      format:(included,source)=>included?"已纳入":source.inScope===false?"范围外 · 仅证据":reasonText(source.exclusionReason)},
    {key:"scrapedAt",label:"采集时间",width:155,pinDisabled:true,format:timestampText,defaultHidden:row?.isOwn},
  ],[row?.isOwn,row?.isSummary]);
  return <CompetitorTaskDrawer open={Boolean(row)} onClose={onClose} wide panelId="account-benchmark-drawer"
    title={row?row.name+" · 来源证据":"来源证据"} description={scope?scope.startDate+" — "+scope.endDate+" · 自家业务日 / 同行上海开播日":""}>
    {row&&<div className="account-benchmark benchmark-drawer-content">
      {stale&&<p role="status" className="benchmark-warning">刷新失败，当前显示上次成功结果的证据。</p>}
      <section className="benchmark-source-summary"><span>{row.isOwn?"自家 · 直播数据单":"同行 · 已采集场次"}</span>
        <strong>{coverageText(row)}</strong><dl>{METRICS.map(m=>{
          const view=metricView(row.period.metrics[m.key],m.key);
          return <div key={m.key}><dt>{m.label}</dt><dd>{view.text}</dd>{view.note&&<small>{view.note}</small>}</div>;
        })}</dl>
      </section>
      <section aria-label="本次计算来源"><h3>本次计算来源</h3>
        <DataTable tableId={row.isOwn?"account-benchmark-own-sources":"account-benchmark-peer-sources"}
          columns={columns} rows={row.evidence} getRowKey={source=>source.source+":"+source.sourceId}
          emptyText={row.status==="unavailable"?"该目标尚未确认资料":"当前范围没有来源记录"} presentation="operating-ledger"/>
      </section>
      <p className="benchmark-note">人数为各来源累计，非周期去重。完整数据单可能在本次分析后更新。</p>
    </div>}
  </CompetitorTaskDrawer>;
}
