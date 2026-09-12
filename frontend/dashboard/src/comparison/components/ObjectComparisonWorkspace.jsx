import {useEffect,useMemo,useState} from "react";
import {LineChart,Line,XAxis,YAxis,CartesianGrid,Tooltip,ResponsiveContainer} from "recharts";
import {METRIC_META,formatMetric} from "../comparisonMetricSchema.js";
import {comparisonObjects,updateObjectSelection,validObjectSelection,objectMetricGroups,buildObjectTrend,objectEvidence} from "../objectComparisonModel.js";
import SourceEvidenceTable from "./SourceEvidenceTable";
import ChainEvidencePanel from "./ChainEvidencePanel";
import "../objectComparison.css";

const COLORS=["#327b68","#bc8346","#577ab1","#9c688b"];
function duration(minutes) {return minutes==null?"时长待核验":`${(minutes/60).toLocaleString("zh-CN",{maximumFractionDigits:2})} 小时`;}
export default function ObjectComparisonWorkspace({data,product,requestedAccount}) {
  const [mode,setMode]=useState("account");
  const [selections,setSelections]=useState({account:[],streamer:[]});
  const [group,setGroup]=useState("core");
  const [metric,setMetric]=useState(data.source==="qianchuan"?"qianchuanNetRevenue":"netRevenue");
  const [audit,setAudit]=useState(null),[notice,setNotice]=useState("");
  const [search,setSearch]=useState("");
  const objects=useMemo(()=>comparisonObjects(data,product.productId,mode),[data,product.productId,mode]);
  const selectedKeys=validObjectSelection(selections[mode],objects);
  const selected=selectedKeys.map(key=>objects.find(row=>row.groupKey===key));
  const groups=objectMetricGroups(data.source),activeGroup=groups.find(g=>g.id===group)||groups[0];
  const multiDay=data.startDate!==data.endDate;
  const trend=useMemo(()=>buildObjectTrend(data,product.productId,mode,selectedKeys,metric),[data,product.productId,mode,selectedKeys.join("|"),metric]);
  const evidence=useMemo(()=>objectEvidence(data,selected),[data,selectedKeys.join("|"),mode]);
  useEffect(()=>{
    const next={account:validObjectSelection(selections.account,comparisonObjects(data,product.productId,"account")),streamer:validObjectSelection(selections.streamer,comparisonObjects(data,product.productId,"streamer"))};
    if(next.account.length!==selections.account.length || next.streamer.length!==selections.streamer.length) {
      setSelections(next);setNotice("部分对象已不在当前范围，已移除失效选择；整体汇总不变。");
    } else setNotice("");
    setAudit(null);
  },[data,product.productId]);
  useEffect(()=>{setMetric(data.source==="qianchuan"?"qianchuanNetRevenue":"netRevenue");},[data.source]);
  useEffect(()=>{
    if(!requestedAccount || !comparisonObjects(data,product.productId,"account").some(row=>row.groupKey===requestedAccount.groupKey))return;
    setMode("account");
    if(selections.account.includes(requestedAccount.groupKey))return;
    const next=updateObjectSelection(selections.account,requestedAccount.groupKey);
    setNotice(next.notice);setSelections(current=>({...current,account:next.selected}));
  },[requestedAccount]);
  function choose(key) {
    const next=updateObjectSelection(selectedKeys,key);setNotice(next.notice);
    setSelections(current=>({...current,[mode]:next.selected}));setAudit(null);
  }
  const comparisons=mode==="streamer"?data.comparison?.streamerTotals:data.comparison?.accountTotals;
  return <section className="object-comparison comparison-panel" aria-label={`${product.productName}指标对比`}>
    <header className="comparison-panel-head"><div><h2>{product.productName} · 指标对比</h2><p>同品下选择 1–4 个账号或主播；默认按净成交排序。仅改变对比对象，不改变整体汇总。</p></div><span className="comparison-counter">已选 {selected.length} / 4</span></header>
    <div className="object-toolbar"><div className="comparison-filter-segments" role="group" aria-label="对比维度">
      {[["account","按账号"],["streamer","按主播"]].map(([id,label])=><button key={id} type="button" aria-pressed={mode===id} className={mode===id?"is-active":""} onClick={()=>{setMode(id);setSearch("");setAudit(null);}}>{label}</button>)}
    </div><input aria-label="搜索对比对象" placeholder="搜索名称或 ID" value={search} onChange={e=>setSearch(e.target.value)}/><button type="button" onClick={()=>{setSelections(current=>({...current,[mode]:[]}));setAudit(null);setNotice("");}}>清空选择</button></div>
    <div className="object-options" aria-label="可选对比对象">
      {objects.filter(row=>`${row.objectName} ${row.objectId}`.includes(search.trim())).map(row=><button key={row.groupKey} type="button" aria-pressed={selectedKeys.includes(row.groupKey)} onClick={()=>choose(row.groupKey)}>
        <span className="object-check" aria-hidden="true">{selectedKeys.includes(row.groupKey)?"✓":"+"}</span><span><strong>{row.objectName}</strong><small>ID {row.objectId} · {duration(row.durationMinutes)}</small></span>
      </button>)}
      {!objects.length?<p>当前范围没有可比较的{mode==="account"?"账号":"主播"}数据，筛选条件已保留。</p>:null}
    </div>
    {notice?<p role="status" className="object-notice">{notice}</p>:null}
    {!selected.length?<p className="object-empty">选择上方对象查看指标；选择多个即可并排比较。</p>:<>
      <nav className="comparison-field-tabs" aria-label="指标分组">{groups.map(item=><button key={item.id} type="button" className={item.id===activeGroup.id?"is-active":""} aria-pressed={item.id===activeGroup.id} onClick={()=>setGroup(item.id)}>{item.label}<span>{item.fields.length}</span></button>)}</nav>
      <p className="object-scroll-hint">左右滑动查看所有对象；指标名称固定在左侧。</p>
      <div className="object-matrix-scroll" role="region" aria-label="指标对比表横向滚动区域" tabIndex={0}><table className="object-matrix" style={{minWidth:Math.max(520,190+selected.length*170)}}><thead><tr><th scope="col">指标{multiDay?<small>点击指标查看逐日趋势</small>:null}</th>{selected.map((row,index)=><th key={row.groupKey} scope="col"><strong><i style={{background:COLORS[index]}}/>{row.objectName}</strong><small>ID {row.objectId} · 总直播 {duration(row.durationMinutes)}</small></th>)}</tr></thead>
        <tbody>{activeGroup.fields.map(key=><tr key={key} className={key===metric?"is-focused":""}><th scope="row">{multiDay?<button type="button" aria-pressed={metric===key} onClick={()=>setMetric(key)}>{METRIC_META[key]?.[0]||key}</button>:METRIC_META[key]?.[0]||key}</th>
          {selected.map(row=>{const value=row.metrics[key],change=comparisons?.find(item=>item.groupKey===row.groupKey)?.metrics?.[key];return <td key={row.groupKey} className={Number.isFinite(value?.value)?"":"is-missing"}><strong>{formatMetric(value,key)}</strong><small>{Number.isFinite(change?.delta)?`较上期 ${change.delta>0?"+":""}${formatMetric({...value,value:change.delta},key)}`:"基准不可用"}</small></td>;})}
        </tr>)}</tbody></table></div>
      {multiDay?<section className="object-trend" aria-label="逐日趋势"><header><div><h3>逐日趋势 · {METRIC_META[metric]?.[0]}</h3><p>与当前筛选一致；无数据日期留空，不按零处理。</p></div><div className="object-trend-controls"><label className="object-trend-metric">图表指标<select aria-label="图表指标" value={metric} onChange={event=>setMetric(event.target.value)}>{groups.filter(item=>item.id!=="core").map(item=><optgroup key={item.id} label={item.label}>{item.fields.map(key=><option key={key} value={key}>{METRIC_META[key]?.[0]||key}</option>)}</optgroup>)}</select></label><div className="object-legend">{selected.map((row,index)=><span key={row.groupKey}><i style={{background:COLORS[index]}}/>{index+1}. {row.objectName}</span>)}</div></div></header>
        <div className="object-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend} margin={{left:5,right:15,top:12,bottom:6}}><CartesianGrid strokeDasharray="3 3" opacity={.18}/><XAxis dataKey="date" tickFormatter={value=>value.slice(5)} minTickGap={25}/><YAxis width={75} tickFormatter={value=>Number(value).toLocaleString("zh-CN",{notation:"compact"})}/><Tooltip labelFormatter={value=>value} formatter={(value,name)=>[formatMetric({value,kind:METRIC_META[metric]?.[1]},metric),name]}/>{selected.map((row,index)=><Line key={row.groupKey} name={row.objectName} dataKey={`v${index}`} type="linear" stroke={COLORS[index]} strokeDasharray={index%2?"5 3":undefined} strokeWidth={2} dot={{r:3}} connectNulls={false} isAnimationActive={false}/>)}</LineChart></ResponsiveContainer></div>
      </section>:null}
      <details className="object-evidence" aria-label="来源明细" open><summary><strong>来源明细 · {evidence.length} 段</strong><span>完整指标表 · 可直接打开数据单</span></summary><SourceEvidenceTable source={data.source} evidence={evidence} onAudit={row=>setAudit(row)}/></details>
      {audit?<ChainEvidencePanel key={`${data.source}:${audit.sheet.sourceSheetId}`} chain={audit.chain} source={data.source} initialSourceSheetId={audit.sheet.sourceSheetId}/>:null}
    </>}
  </section>;
}
