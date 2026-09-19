import {useMemo,useState} from "react";
import DataTable from "../comparison/components/DataTable";
import {METRICS,metricView,differenceView,coverageText} from "./accountBenchmarkModel";

export function BenchmarkMetric({metric,metricKey,difference,isOwn}) {
  const view=metricView(metric,metricKey);
  return <span className="benchmark-metric"><span>{view.text}</span>
    {view.note && <small>{view.note}</small>}
    {!isOwn && <small title="差值方向：同行减自家；仅完整且精度足够的指标计算">{differenceView(difference,metricKey)}</small>}
  </span>;
}
const rowKey=row=>row.key;
const pinned=row=>row.isOwn;
export default function AccountBenchmarkTable({rows,onOpen}) {
  const [sort,setSort]=useState({key:"",direction:"desc"});
  const columns=useMemo(()=>[
    {key:"name",label:"账号",width:220,fixed:true,fixedLocked:true,fixedOrder:0,hideable:false,visibilityLocked:true,truncate:false,
      format:(value,row)=><div className="benchmark-identity"><span className="benchmark-avatar" aria-hidden="true">
        {row.avatarUrl?<img key={row.avatarUrl} src={row.avatarUrl} alt="" onError={e=>{e.currentTarget.style.display="none";}}/>:null}
        <span>{(value||"?").slice(0,1)}</span></span><span>
        <button type="button" className="benchmark-account-link" onClick={()=>onOpen(row.key)}>{value}</button>
        <small>{row.isOwn?(row.isBaseline?"自家基准":"自家"):"同行"}{row.isSummary?" · 账号时长累计":" · ID "+(row.accountId||row.targetId)}</small></span></div>},
    {key:"coverage",label:"数据覆盖",width:175,truncate:false,pinDisabled:true,
      sortValue:row=>row.period.coverage.includedSources,
      format:(_,row)=><span>{coverageText(row)}{row.status==="partial"&&<small className="benchmark-warning">部分数据待核对</small>}</span>},
    ...METRICS.map(m=>({key:m.key,label:m.label,width:160,align:"right",pinDisabled:true,truncate:false,
      title:m.key==="viewers"||m.key==="buyers"?"各来源人数累计，非周期去重人数":m.label,
      sortValue:row=>row.period.metrics[m.key]?.value,
      format:(_,row)=><BenchmarkMetric metric={row.period.metrics[m.key]} metricKey={m.key}
        difference={row.differences?.[m.key]} isOwn={row.isOwn}/>})),
  ],[onOpen]);
  return <section className="benchmark-section" aria-labelledby="benchmark-table-heading">
    <header><h2 id="benchmark-table-heading">周期对标</h2><span>同行差值较自家基准</span></header>
    <DataTable tableId="account-benchmark-period-v1" columns={columns} rows={rows}
      getRowKey={rowKey} isRowPinned={pinned} getRowClassName={row=>row.isOwn?"benchmark-baseline":""}
      sortKey={sort.key} sortDirection={sort.direction}
      onSort={key=>setSort(old=>({key,direction:old.key===key&&old.direction==="desc"?"asc":"desc"}))}
      accessibleColumnControls presentation="operating-ledger"/>
  </section>;
}
