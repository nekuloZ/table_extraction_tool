import React,{useEffect,useMemo,useRef,useState} from "react";
import {useLocation,useNavigate,useSearchParams} from "react-router-dom";
import {api} from "@/api";
import DateRangeFilter,{buildDateRangeParams} from "../comparison/components/DateRangeFilter";
import {resolveDateRange} from "../comparison/dateRange";
import DataTable from "../comparison/components/DataTable";
import useStreamerPerformance from "./useStreamerPerformance";
import {performanceColumns,performanceMetricView} from "./performanceModel";
import {performanceScope,performanceRequestView,locatePerformanceTarget} from "./performanceState";
import PerformanceDetail,{PerformanceValue,PerformanceSources} from "./PerformanceDetail";
import "./performance.css";

const RANGE_TYPES=["realtime","last1Day","last7","last30","custom"];
const getRowKey=row=>String(row.streamerId);
const getSubRows=row=>[row];
const expandLabel=(row,expanded)=>(expanded?"收起 ":"展开 ")+row.name+" 的经营变化";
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
    format:(_,row)=>col.key==="streamer" ? <span className="font-semibold">{row.name}<small>ID {row.streamerId}{!row.current?" · 本期无数据":""}</small></span>
      : <PerformanceValue view={performanceMetricView(row.current,col.key)} data={data} period={row.current} metricKey={col.key}/>,
  })),[displaySource,data]);
  const hourly=displaySource==="live"?"hourlyNetRevenue":"qianchuanHourlyNetRevenue";
  const sortKey=columns.some(col=>col.key===sort.key)?sort.key:hourly;
  function collapse(id) {
    setUi(previous=>({...previous,expandedStreamerId:null}));
    requestAnimationFrame(()=>document.getElementById("performance-team")?.querySelector('[aria-label="展开 '+CSS.escape(data.streamers.find(row=>row.streamerId===id)?.name || "")+' 的经营变化"]')?.focus());
  }
  return <main className="streamer-performance text-ed-ink bg-ed-background">
    <header><div><small>分析模块 · 主播经营表现</small><h1>主播表现分析</h1></div>
      <div className="flex gap-2"><button className="performance-action" type="button" onClick={()=>navigate(returnTo)}>主播管理</button>
      <button className="performance-action" type="button" onClick={reload} disabled={!checked.scope || state.status==="loading"}>刷新结果</button></div>
    </header>
    <p>先看团队本期表现，展开一位主播核对两期经营变化与账号来源。</p>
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
      <h2>团队经营表现 · {data.streamers.length} 位主播</h2>
      <p className={result.stale?"performance-notice":""}>当前展示：{data.scope.productName || "经营品 ID "+data.scope.productId} · {data.scope.accountId ? data.scope.accountName || "账号 #"+data.scope.accountId : "全部账号"} · {data.scope.source==="live"?"直播数据":"千川数据"} · {data.scope.currentRange.startDate} — {data.scope.currentRange.endDate}
        {result.stale?" · 与上方待查询范围不同":""} · 仅展示本期值</p>
      <p>本期来源：{coverageText(data.periodCoverage.current)}<br/>上期来源：{coverageText(data.periodCoverage.baseline)}。来源覆盖不等于每个指标均完整。</p>
      <DataTable tableId={"streamer-performance-team-"+displaySource} columnOrderVersion="performance-v1"
        columns={columns} rows={data.streamers} getRowKey={getRowKey} getSubRows={getSubRows}
        sortKey={sortKey} sortDirection={sort.direction} onSort={key=>setSort(previous=>({key,direction:key===sortKey && previous.direction==="desc"?"asc":"desc"}))}
        expandedRowKeys={ui.expandedStreamerId?[String(ui.expandedStreamerId)]:[]}
        onExpandedRowKeysChange={keys=>setUi(previous=>({...previous,expandedStreamerId:keys.size?Number([...keys].at(-1)):null}))}
        getExpandLabel={expandLabel} expandedViewportFit accessibleColumnControls enableColumnSettings
        renderExpandedContent={row=><PerformanceDetail row={row} data={data} onCollapse={()=>collapse(row.streamerId)}/>}
        emptyText="当前经营品、账号与日期范围没有主播来源。"/>
      {(data.identityUnresolved.current.evidenceIds?.length || data.identityUnresolved.baseline.evidenceIds?.length)>0 &&
        <PerformanceSources data={data} title="身份待核对，不计入具体主播" ids={[...(data.identityUnresolved.current.evidenceIds || []),...(data.identityUnresolved.baseline.evidenceIds || [])]}/>}
    </section>}
  </main>;
}
