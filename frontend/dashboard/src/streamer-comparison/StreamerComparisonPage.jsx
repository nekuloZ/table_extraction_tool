import React,{useEffect,useMemo,useRef,useState} from "react";
import {useLocation,useNavigate,useSearchParams} from "react-router-dom";
import {api} from "@/api";
import DateRangeFilter,{buildDateRangeParams} from "../comparison/components/DateRangeFilter";
import {resolveDateRange} from "../comparison/dateRange";
import DataTable from "../comparison/components/DataTable";
import useStreamerPerformance from "./useStreamerPerformance";
import {performanceColumns} from "./performanceModel";
import {performanceScope,performanceRequestView,locatePerformanceTarget} from "./performanceState";
import PerformanceDetail,{PerformanceComparisonValue,PerformanceSources} from "./PerformanceDetail";
import {CompetitorTaskDrawer} from "../competitors/CompetitorTaskDrawer";
import "./performance.css";

const RANGE_TYPES=["realtime","last1Day","last7","last30","custom"];
const getRowKey=row=>String(row.streamerId);
const coverageText=value=>"已纳入 "+(value?.included || 0)+" 段 · 待补录 "+(value?.pending || 0)+" · 待核对 "+(value?.needs_review || 0)+" · 缺来源 "+(value?.missing_source || 0)+" · 身份待核对 "+(value?.identity_unresolved || 0);

export default function StreamerComparisonPage() {
  const [search,setSearch]=useSearchParams(),location=useLocation(),navigate=useNavigate();
  const [products,setProducts]=useState([]),[productError,setProductError]=useState(""),[dictionaryVersion,setDictionaryVersion]=useState(0);
  const [ui,setUi]=useState({expandedStreamerId:null,notice:"",consumedFocusToken:null});
  const [sort,setSort]=useState({key:"",direction:"desc"});
  const scopeToken=useRef("");
  const focusEntry=useRef(location.key);
  const source=search.get("source")==="qianchuan"?"qianchuan":"live";
  const params=buildDateRangeParams(search);
  if(!search.has("dateRangeType")) params.dateRangeType="last7";
  const range=resolveDateRange(params);
  const checked=performanceScope({source,productId:search.get("productId"),accountId:search.get("accountId"),...range});
  const {state,reload}=useStreamerPerformance(checked.scope);
  const result=performanceRequestView(state),data=result.data;
  const accountScopeReady=Boolean(data && data.scope.source===source &&
    data.scope.productId===Number(search.get("productId")) &&
    data.scope.currentRange.startDate===range.startDate && data.scope.currentRange.endDate===range.endDate);
  const accountOptions=accountScopeReady ? data.accountOptions || [] : [];
  const selectedAccount=search.get("accountId") || "";
  const returnTo=search.get("returnTo")?.startsWith("/streamers")?search.get("returnTo"):"/streamers";
  useEffect(()=>{
    const controller=new AbortController();
    setProductError("");
    api.get("/api/schedules/operating-products",{signal:controller.signal}).then(response=>{
      if(!controller.signal.aborted) setProducts(Array.isArray(response.data)?response.data:[]);
    }).catch(error=>{if(!controller.signal.aborted)setProductError(error.message || "经营品读取失败");});
    return ()=>controller.abort();
  },[dictionaryVersion]);
  function update(fields) {
    setUi(previous=>({...previous,expandedStreamerId:null}));
    const next=new URLSearchParams(search);
    for(const [key,value] of Object.entries(fields)) {
      if(value==null || value==="") next.delete(key);
      else next.set(key,String(value));
    }
    // A new product/date/source starts at all accounts; never silently carry an old account.
    if(!Object.hasOwn(fields,"accountId")) next.delete("accountId");
    for(const key of ["streamerIds","mode"]) next.delete(key);
    setSearch(next,{replace:true});
  }
  useEffect(()=>{
    if(state.status!=="success" || !data || result.stale) return;
    const token=JSON.stringify(result.resultScope);
    const scopeChanged=scopeToken.current!==token;
    setUi(previous=>{
      let next=previous;
      if(scopeChanged || !data.streamers.some(row=>row.streamerId===previous.expandedStreamerId))
        next={...previous,expandedStreamerId:null};
      const targetId=search.get("focusStreamerId");
      if(targetId) next=locatePerformanceTarget(next,{targetId,entryKey:focusEntry.current},data.streamers);
      return next;
    });
    scopeToken.current=token;
  },[state.snapshot,location.key]);
  const displaySource=data?.scope.source || source;
  const columns=useMemo(()=>performanceColumns(displaySource).map(col=>({
    ...col,visibilityLocked:!col.hideable,pinDisabled:col.key!=="streamer",
    truncate:false,
    format:(_,row)=>col.key==="streamer" ? <button type="button" className="performance-host"
      aria-haspopup="dialog" aria-controls="streamer-performance-drawer" aria-label={"查看 "+row.name+" 的主播表现"}
      onClick={()=>setUi(previous=>({...previous,expandedStreamerId:row.streamerId}))}>
      <strong>{row.name}<span aria-hidden="true"> ↗</span></strong><small>ID {row.streamerId}{!row.current?" · 本期无数据":""}</small></button>
      : <PerformanceComparisonValue row={row} data={data} metricKey={col.key}/>,
  })),[displaySource,data]);
  const hourly=displaySource==="live"?"hourlyNetRevenue":"qianchuanHourlyNetRevenue";
  const sortKey=columns.some(col=>col.key===sort.key)?sort.key:hourly;
  const selectedRow=data?.streamers.find(row=>row.streamerId===ui.expandedStreamerId);
  function collapse() {
    setUi(previous=>({...previous,expandedStreamerId:null}));
  }
  return <main className="streamer-performance text-ed-ink bg-ed-background">
    <header><div><h1>主播表现</h1></div>
      <div className="flex gap-2"><button className="performance-action" type="button" onClick={()=>navigate(returnTo)}>主播管理</button>
      <button className="performance-action" type="button" onClick={reload} disabled={!checked.scope || state.status==="loading"}>刷新结果</button></div>
    </header>
    <section className="performance-filters" aria-label="分析范围">
      <label>数据来源<select value={source} onChange={event=>update({source:event.target.value})}><option value="live">直播数据</option><option value="qianchuan">千川数据</option></select></label>
      <label>经营品<select value={search.get("productId") || ""} onChange={event=>update({productId:event.target.value})}>
        <option value="">请选择经营品</option>{products.map(product=><option key={product.id} value={product.id}>{product.name}</option>)}
      </select></label>
      <label>账号<select aria-label="账号" value={selectedAccount} disabled={!accountScopeReady}
        onChange={event=>update({accountId:event.target.value})}>
        <option value="">{accountScopeReady?"全部账号":"请先选择经营品并等待加载"}</option>
        {selectedAccount && !accountOptions.some(account=>String(account.id)===selectedAccount) &&
          <option value={selectedAccount}>账号 #{selectedAccount} · 当前范围无来源</option>}
        {accountOptions.map(account=><option key={account.id} value={account.id}>
          {account.name}{!account.current?" · 仅上期":!account.baseline?" · 仅本期":""}
        </option>)}
      </select></label>
      <DateRangeFilter params={params} onChange={value=>update(value)} allowedTypeIds={RANGE_TYPES} visibleTypeIds={RANGE_TYPES} rangeTypeLabels={{realtime:"今日",last1Day:"昨日"}}/>
    </section>
    {productError && <div role="alert" className="performance-notice">{productError} <button onClick={()=>setDictionaryVersion(value=>value+1)}>重试经营品</button></div>}
    {checked.error && <p role="status">{checked.error}</p>}
    {state.error && checked.scope && <div role="alert" className="performance-notice">{state.error}。{data?"保留上次成功结果；下方仍为原范围。":"暂无成功结果。"}<button onClick={reload}>重试</button></div>}
    {state.status==="loading" && <p role="status">{data?"正在更新，暂时保留上次成功结果。":"正在读取主播表现…"}</p>}
    {ui.notice && <p role="status">{ui.notice}</p>}
    {data && <section id="performance-team" aria-label="团队经营表现" aria-busy={state.status==="loading"}>
      <div className="performance-team-heading"><div><h2>主播核心表现</h2></div><span>{data.streamers.length} 位主播</span></div>
      <p className={result.stale?"performance-notice":""}>当前展示：{data.scope.productName || "经营品 ID "+data.scope.productId} · {data.scope.accountId ? data.scope.accountName || "账号 #"+data.scope.accountId : "全部账号"} · {data.scope.source==="live"?"直播数据":"千川数据"}
        {result.stale?" · 与上方待查询范围不同":""}</p>
      <div className="performance-period-legend"><span><b>本期</b> {data.scope.currentRange.startDate} — {data.scope.currentRange.endDate}</span>
        <span><b>对比上期</b> {data.scope.baselineRange.startDate} — {data.scope.baselineRange.endDate}</span>
        </div>
      <details className="performance-coverage"><summary>统计说明</summary>
        <p>上期为紧邻等长周期，按本期完整值排序。环比不代表能力变化。</p>
        <p>本期：{coverageText(data.periodCoverage.current)}<br/>上期：{coverageText(data.periodCoverage.baseline)}。指标完整度以单元格提示为准。</p></details>
      <DataTable tableId={"streamer-performance-team-"+displaySource} columnOrderVersion="performance-v1"
        columns={columns} rows={data.streamers} getRowKey={getRowKey}
        sortKey={sortKey} sortDirection={sort.direction} onSort={key=>setSort(previous=>({key,direction:key===sortKey && previous.direction==="desc"?"asc":"desc"}))}
        accessibleColumnControls enableColumnSettings
        emptyText="当前经营品、账号与日期范围没有主播来源。"/>
      {(data.identityUnresolved.current.evidenceIds?.length || data.identityUnresolved.baseline.evidenceIds?.length)>0 &&
        <PerformanceSources data={data} title="身份待核对，不计入具体主播" ids={[...(data.identityUnresolved.current.evidenceIds || []),...(data.identityUnresolved.baseline.evidenceIds || [])]}/>}
    </section>}
    <CompetitorTaskDrawer open={Boolean(selectedRow)} onClose={collapse} wide panelId="streamer-performance-drawer"
      title={(selectedRow?.name || "主播")+" · 主播表现"}
      description="本期 / 上期">
      {selectedRow && <div className="streamer-performance performance-drawer-content">
        {result.stale && <p className="performance-notice" role="status">正在展示上次成功范围的结果，与页面筛选不同。</p>}
        <PerformanceDetail key={selectedRow.streamerId} row={selectedRow} data={data}/>
      </div>}
    </CompetitorTaskDrawer>
  </main>;
}
