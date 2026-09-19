import {useMemo,useState} from "react";
import {LineChart,Line,XAxis,YAxis,CartesianGrid,Tooltip,ResponsiveContainer} from "recharts";
import {METRICS,accountColor,chartValue,metricView} from "./accountBenchmarkModel";

function TrendTooltip({active,payload,label,rows,metricKey}) {
  if(!active||!payload?.length) return null;
  return <div className="benchmark-tooltip"><strong>{label}</strong>{payload.map(item=>{
    const row=rows.find(row=>row.key===item.dataKey);
    const day=row?.daily.find(day=>day.date===label);
    return <p key={item.dataKey}>{row?.name}：{metricView(day?.metrics[metricKey],metricKey).text}
      <small>{day?.coverage.includedSources??0} {row?.isOwn?"张数据单":"场采集"}</small></p>;
  })}</div>;
}
export default function AccountBenchmarkTrend({rows,dates}) {
  const [metricKey,setMetricKey]=useState("viewers"),[hidden,setHidden]=useState([]);
  const data=useMemo(()=>dates.map(date=>({date,...Object.fromEntries(rows.map(row=>
    [row.key,chartValue(row.daily.find(day=>day.date===date)?.metrics[metricKey],metricKey)]))})),[rows,dates,metricKey]);
  return <section className="benchmark-section benchmark-trend" aria-labelledby="benchmark-trend-heading">
    <header><h2 id="benchmark-trend-heading">逐日趋势</h2><label>指标<select aria-label="趋势指标" value={metricKey} onChange={e=>setMetricKey(e.target.value)}>
      {METRICS.map(m=><option key={m.key} value={m.key}>{m.label}（{m.unit}）</option>)}</select></label></header>
    <div className="benchmark-legend">{rows.map(row=><button key={row.key} type="button" aria-pressed={!hidden.includes(row.key)}
      onClick={()=>setHidden(old=>old.includes(row.key)?old.filter(key=>key!==row.key):[...old,row.key])}>
      <i style={{background:accountColor(row.key)}}/>{row.name}{row.isOwn?" · 自家":""}</button>)}</div>
    <div className="benchmark-chart" role="img" aria-label={"逐日"+METRICS.find(m=>m.key===metricKey).label+"；缺样本日留空，可在下方查看数值"}>
      <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{top:12,right:22,bottom:8,left:0}}>
        <CartesianGrid stroke="rgb(var(--ed-border))" strokeDasharray="3 3" vertical={false}/>
        <XAxis dataKey="date" tickFormatter={date=>date.slice(5)} stroke="rgb(var(--ed-muted))" tick={{fontSize:11}} minTickGap={20}/>
        <YAxis stroke="rgb(var(--ed-muted))" tick={{fontSize:11}} width={65}/>
        <Tooltip content={<TrendTooltip rows={rows} metricKey={metricKey}/>}/>
        {rows.map(row=><Line key={row.key} dataKey={row.key} hide={hidden.includes(row.key)} name={row.name}
          type="linear" stroke={accountColor(row.key)} strokeWidth={row.isOwn?3:2}
          strokeDasharray={row.isOwn?undefined:"5 3"} connectNulls={false} isAnimationActive={false} dot={{r:3}}/>)}
      </LineChart></ResponsiveContainer>
    </div>
    <details className="benchmark-daily"><summary>逐日数值 · {METRICS.find(m=>m.key===metricKey).unit}</summary>
      <div tabIndex={0} role="region" aria-label="逐日数值横向滚动表"><table><thead><tr><th>日期</th>{rows.map(row=><th key={row.key}>{row.name}</th>)}</tr></thead>
        <tbody>{dates.map(date=><tr key={date}><th>{date}</th>{rows.map(row=>{
          const view=metricView(row.daily.find(day=>day.date===date)?.metrics[metricKey],metricKey);
          return <td key={row.key}>{view.text}{view.note&&<small>{view.note}</small>}</td>;
        })}</tr>)}</tbody></table></div>
    </details>
  </section>;
}
