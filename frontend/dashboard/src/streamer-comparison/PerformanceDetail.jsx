import React,{useRef} from "react";
import DataTable from "../comparison/components/DataTable";
import {evidenceSheetDestination} from "../comparison/objectComparisonModel";
import {performanceDetailMetrics,performanceFunnelPaths,performanceMetricView,performanceComparisonView,performanceMissingEvidence} from "./performanceModel";

export function PerformanceValue({view,data,period,metricKey}) {
  const dialog=useRef(null),trigger=useRef(null);
  const missing=performanceMissingEvidence(data,period,metricKey);
  return <span className="performance-value">
    <span>{view.text}</span>
    {view.status && !view.detail && <small>{view.status}</small>}
    {view.status && view.detail && <button ref={trigger} type="button" className="performance-status"
      onClick={()=>dialog.current?.showModal()}>{view.status}</button>}
    {view.status && <dialog ref={dialog} className="performance-dialog"
      onClose={()=>trigger.current?.focus()} onClick={event=>{if(event.target===dialog.current)dialog.current.close();}}>
      <h3>指标数据说明</h3><p>{view.status}</p><p>{view.detail || "该期没有可用数据，不以零替代，不计算增长。"}</p>
      {missing.length>0 && <ul className="performance-missing">{missing.map(item=><li key={item.sourceSheetId}>
        <span>{item.businessDate} · {item.accountName} · {item.hostName}</span>
        <p>缺少：{item.missingLabels.join("、")}</p>
        <a href={evidenceSheetDestination(item.source,item)} target="_blank" rel="noopener noreferrer">完整数据单 #{item.sourceSheetId} ↗（新标签页）</a>
      </li>)}</ul>}
      {view.status==="分母为零" && <p>依赖字段已齐全，但汇总分母为 0；不是缺少录入，不计算增长。</p>}
      <button type="button" autoFocus onClick={()=>dialog.current.close()}>关闭</button>
    </dialog>}
  </span>;
}

const minuteLabel=value=>Number.isFinite(value)
  ? String(Math.floor(value/60)%24).padStart(2,"0")+":"+String(value%60).padStart(2,"0")+(value>=1440?" 次日":"") : "待核对";

export function PerformanceSources({ids=[],data,title="来源明细"}) {
  const rows=[...new Set(ids)].map(id=>data.evidenceById[id]).filter(Boolean);
  const columns=[
    {key:"businessDate",label:"日期",width:120},
    {key:"accountName",label:"账号 / 主播",width:180,format:(_,row)=><span>{row.accountName || "账号待核对"}<small>{row.hostName || "主播待核对"}</small></span>},
    {key:"startMinute",label:"实际时段",width:200,format:(_,row)=>minuteLabel(row.startMinute)+" — "+minuteLabel(row.endMinute)},
    {key:"coverageStatus",label:"来源状态",width:140,format:(_,row)=>({included:"已纳入统计",pending:"待补录",needs_review:"待核对",missing_source:"缺少来源",identity_unresolved:"身份待核对"})[row.coverageStatus] || "待核对"},
    {key:"sourceSheetId",label:"完整数据",width:210,format:(_,row)=>{
      const destination=evidenceSheetDestination(row.source,row);
      return destination ? <a href={destination} target="_blank" rel="noopener noreferrer">完整数据单 #{row.sourceSheetId} ↗<small>新标签页打开</small></a> : "来源标识待核对";
    }},
  ];
  return <details className="performance-sources"><summary>{title} · {rows.length} 段</summary>
    <p>完整主播段与原始数据单；来源缺失不代表数值为零。</p>
    <DataTable columns={columns} rows={rows} getRowKey={row=>row.source+":"+row.sourceSheetId} emptyText="没有可打开的来源数据单。" />
  </details>;
}

function PerformanceFunnel({row,data}) {
  const paths=performanceFunnelPaths(data.scope.source);
  return <section className="performance-funnel" aria-label="流量漏斗">
    <h4>流量漏斗 · 本期与上期</h4>
    <p>各阶段为当前范围汇总，并非同一批用户逐层去重；阶段框大小不表示数量。转化率沿用服务端口径，缺项不补零。</p>
    <div className="performance-funnel-periods">{[["current","本期"],["baseline","上期"]].map(([periodKey,label])=>
      <section className="performance-funnel-period" key={periodKey} aria-label={label+"流量漏斗"}>
        <header><strong>{label}</strong><span>{data.scope[periodKey==="current"?"currentRange":"baselineRange"].startDate} — {data.scope[periodKey==="current"?"currentRange":"baselineRange"].endDate}</span></header>
        {paths.map(path=><div className="performance-funnel-path" key={path.label}>
          {paths.length>1 && <h5>{path.label}</h5>}
          <ol>{path.stages.map(stage=><li key={stage.key} data-funnel-stage={stage.key}>
            {stage.rate && <div className="performance-funnel-rate"><span aria-hidden="true">↓</span> {stage.rateLabel}
              <PerformanceValue view={performanceMetricView(row[periodKey],stage.rate,"缺"+label+"数据")} data={data} period={row[periodKey]} metricKey={stage.rate}/>
            </div>}
            <div className="performance-funnel-stage"><span>{stage.label}</span>
              <PerformanceValue view={performanceMetricView(row[periodKey],stage.key,"缺"+label+"数据")} data={data} period={row[periodKey]} metricKey={stage.key}/>
            </div>
          </li>)}</ol>
        </div>)}
      </section>
    )}</div>
    {data.scope.source==="qianchuan" && <p>观看为人数，成交为订单数；商品点击是独立支路，不能据此推断点击后的成交率。</p>}
  </section>;
}

export default function PerformanceDetail({row,data,onCollapse}) {
  const metrics=performanceDetailMetrics(data.scope.source);
  const comparisons=metrics.map(col=>({...col,...performanceComparisonView(row,col.key)}));
  const columns=[
    {key:"label",label:"指标",width:180,truncate:false,mono:false,format:(_,item)=><span>{item.startsGroup && <small className="performance-metric-group">{item.groupLabel}</small>}{item.label}</span>},
    {key:"current",label:"本期",width:170,align:"right",truncate:false,format:(view,item)=><PerformanceValue view={view} data={data} period={row.current} metricKey={item.key}/>},
    {key:"baseline",label:"上期",width:170,align:"right",truncate:false,format:(view,item)=><PerformanceValue view={view} data={data} period={row.baseline} metricKey={item.key}/>},
    {key:"delta",label:"变化值",width:180,align:"right",truncate:false},
    {key:"relative",label:"变化幅度",width:160,align:"right",truncate:false,format:(_,item)=><span>{item.relative}{!["durationMinutes","effectiveDays"].includes(item.key) && <small>{item.relativeStatus}</small>}</span>},
  ];
  return <section className="performance-detail" aria-label={row.name+"的经营变化"}>
    <header><h3>{row.name} · 经营结果变化</h3><button type="button" onClick={onCollapse}>收起 {row.name}</button></header>
    <p>本期 {data.scope.currentRange.startDate} — {data.scope.currentRange.endDate}　/　上期 {data.scope.baselineRange.startDate} — {data.scope.baselineRange.endDate}</p>
    <p>{row.compositionChanged ? "两期账号构成有变化；综合结果保留筛选范围内各期数据。" : "综合结果为该主播在当前筛选范围内的已确认来源。"} 经营结果变化不等于能力提升；时段、流量与投放也会影响结果。</p>
    {(row.current?.missingSourceTopologyIds?.length || row.baseline?.missingSourceTopologyIds?.length)>0 &&
      <p role="status">有场次缺少当前来源数据单：本期 {row.current?.missingSourceTopologyIds?.length || 0} 段，上期 {row.baseline?.missingSourceTopologyIds?.length || 0} 段；不以零补齐。</p>}
    <PerformanceFunnel row={row} data={data}/>
    <h4>完整指标对比 · {comparisons.length} 项</h4>
    <p>样本、流量、成交、退款、消耗及每小时效率均保留；在表内向下滚动查看全部指标。</p>
    <div className="performance-period-table"><DataTable columns={columns} rows={comparisons} maxHeight="480px"
      getRowClassName={item=>item.startsGroup?"performance-group-start":""} getRowKey={item=>item.key}/></div>
    <PerformanceSources key={row.streamerId} data={data} ids={[...(row.current?.evidenceIds || []),...(row.baseline?.evidenceIds || [])]}/>
  </section>;
}
