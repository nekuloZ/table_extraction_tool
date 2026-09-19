import {useCallback,useMemo,useState} from "react";
import {Navigate,useLocation,useSearchParams} from "react-router-dom";
import {RefreshCw} from "lucide-react";
import AnalysisFilterBar from "../components/analysis/AnalysisFilterBar";
import DateRangeFilter from "../comparison/components/DateRangeFilter";
import useAccountBenchmarkData from "../account-benchmark/useAccountBenchmarkData";
import AccountBenchmarkTable from "../account-benchmark/AccountBenchmarkTable";
import AccountBenchmarkTrend from "../account-benchmark/AccountBenchmarkTrend";
import AccountBenchmarkDrawer from "../account-benchmark/AccountBenchmarkDrawer";
import {benchmarkFilters,benchmarkRows,RANGE_TYPES,BUSINESS,metricView,rangeError,timestampText} from "../account-benchmark/accountBenchmarkModel";
import "../account-benchmark/accountBenchmark.css";

function AccountPicker({items,selected,onChange,loading,own=false}) {
  const [query,setQuery]=useState("");
  const known=[...items];
  selected.forEach(id=>{if(!known.some(row=>String(row.targetId)===id)) known.push({targetId:id,name:(own?"自家账号 #":"同行 #")+id});});
  const label=own?"自家账号":"同行",limit=own?50:5;
  return <fieldset className={"benchmark-peer-filter "+(own?"benchmark-own-picker":"")} disabled={loading}><legend>{own?label:"同行 · 最多 5 个"}</legend><details>
    <summary>{selected.length?"已选 "+selected.length+" 个"+label:"选择"+label}</summary>
    <div className="benchmark-peer-menu"><input aria-label={"搜索"+label} placeholder="搜索名称或 ID" value={query} onChange={e=>setQuery(e.target.value)}/>
      {own&&<button type="button" disabled={!items.length||items.length>limit} onClick={()=>onChange(items.map(row=>String(row.targetId)))}>全选当前经营品</button>}
      <button type="button" onClick={()=>onChange([])} disabled={!selected.length}>清空选择</button>
      {loading&&<p role="status">正在更新选项…</p>}
      {known.filter(row=>(row.name+" "+row.targetId).toLowerCase().includes(query.trim().toLowerCase())).map(row=>{
        const id=String(row.targetId),checked=selected.includes(id);
        return <label key={id}><input type="checkbox" aria-label={label+"："+row.name} checked={checked} disabled={!checked&&selected.length>=limit}
          onChange={()=>onChange(checked?selected.filter(value=>value!==id):[...selected,id])}/>
          <span>{row.name}<small>ID {id}{own?"":" · "+(row.analysisSegment||"品类未设置")}
            {row.profileStatus==="unavailable"?" · 资料未确认":row.hasSamples===false?" · 本期无样本":""}</small></span></label>;
      })}
      {!known.length&&!loading&&<p>暂无可选{label}</p>}
    </div>
  </details></fieldset>;
}
// Keep shared/bookmarked legacy links without a second module shell or sidebar entry.
export function AccountBenchmarkView() {
  const location=useLocation();
  const search=new URLSearchParams(location.search);
  search.set("tab","benchmark");
  return <Navigate replace to={{pathname:"/competitors",search:"?"+search.toString(),hash:location.hash}}/>;
}
export function AccountBenchmarkWorkspace() {
  const [search,setSearch]=useSearchParams();
  const filters=benchmarkFilters(search);
  const {options,overview,reload}=useAccountBenchmarkData(filters);
  const [focus,setFocus]=useState(null);
  const data=overview.data;
  const rows=useMemo(()=>benchmarkRows(data),[data]);
  const focused=focus?.scopeKey===filters.overviewKey ? rows.find(row=>row.key===focus.key) : null;
  const onOpen=useCallback(key=>setFocus({key,scopeKey:filters.overviewKey}),[filters.overviewKey]);
  const onClose=useCallback(()=>setFocus(null),[]);
  function update(values) {
    setSearch(old=>{
      const next=new URLSearchParams(old);
      Object.entries(values).forEach(([key,value])=>value==null||value===""?next.delete(key):next.set(key,String(value)));
      return next;
    });
    setFocus(null);
  }
  const products=options.data?.products||[], accounts=options.data?.ownAccounts||[];
  const missingOwn=options.data&&filters.ownAccountIds.some(id=>!accounts.some(row=>String(row.id)===id));
  const ownRows=rows.filter(row=>row.isOwn);
  function selectOwn(ids) {
    update({ownAccountId:null,ownAccountIds:ids.join(","),
      baselineAccountId:ids.includes(filters.baselineAccountId)?filters.baselineAccountId:null});
  }
  const error=filters.error||overview.error||options.error;
  return <div className="account-benchmark">
    <header className="benchmark-page-header"><div><h1>账号对标</h1><p>自家直播单 / 同行采集</p></div>
      <button type="button" className="benchmark-button" onClick={reload} disabled={options.loading||overview.loading} aria-busy={overview.loading}>
        <RefreshCw size={15} aria-hidden="true"/>{overview.loading||options.loading?"刷新中…":"刷新"}</button></header>
    <AnalysisFilterBar aria-label="账号对标筛选" hideSource productValue={filters.productId}
      onProductChange={productId=>update({productId,ownAccountId:null,ownAccountIds:null,baselineAccountId:null})}
      productOptions={<><option value="">选择经营品</option>{products.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        {filters.productId&&!products.some(row=>String(row.id)===filters.productId)&&<option value={filters.productId}>经营品 #{filters.productId}</option>}</>}
      dateFilter={<DateRangeFilter params={filters.params} resolvedRange={filters.range}
        allowedTypeIds={RANGE_TYPES} visibleTypeIds={RANGE_TYPES} rangeTypeLabels={{last1Day:"昨日"}} autoApplyCustom
        validateCustomRange={rangeError} onChange={update}/>}
      footer={<div className="benchmark-range"><span>{filters.range.startDate} — {filters.range.endDate}</span>
        <span>{data?"生成于 "+timestampText(data.generatedAt):"选择账号后自动对比"}</span></div>}
      beforeDate={<>
      <AccountPicker own items={accounts.map(row=>({...row,targetId:row.id}))} selected={filters.ownAccountIds}
        loading={!filters.productId||options.loading} onChange={selectOwn}/>
      <AccountPicker items={options.data?.competitors||[]} selected={filters.competitorTargetIds} loading={options.loading}
        onChange={ids=>update({competitorTargetIds:ids.join(",")})}/>
      </>}/>
    <div className="benchmark-view-controls">
      <div role="group" aria-label="自家展示方式">{[["separate","分开看"],["combined","合并看"]].map(([mode,label])=>
        <button type="button" key={mode} aria-pressed={filters.viewMode===mode} onClick={()=>update({viewMode:mode})}>{label}</button>)}</div>
      {filters.viewMode==="separate"&&filters.ownAccountIds.length>1&&<label>差值基准<select aria-label="差值基准"
        value={filters.baselineAccountId} onChange={e=>update({baselineAccountId:e.target.value})}>
        {filters.ownAccountIds.map(id=><option key={id} value={id}>{accounts.find(row=>String(row.id)===id)?.name||"账号 #"+id}</option>)}</select></label>}
      {filters.viewMode==="combined"&&<small>时长按账号累计，人数非跨账号去重；缺来源不按零计算。</small>}
    </div>
    {missingOwn&&<p role="status" className="benchmark-warning">自家账号不属于当前经营品或日期，请重新选择。</p>}
    {error&&<div role="alert" className="benchmark-error">{data?"刷新失败，保留上次成功结果（已过期）。":"读取失败。"} {error}
      <button type="button" className="benchmark-button" onClick={reload}>重试</button></div>}
    {!filters.overviewKey&&!filters.error&&<div className="benchmark-empty">请选择经营品、自家账号和 1～5 个同行。</div>}
    {overview.loading&&!data&&<div role="status" className="benchmark-skeleton">正在读取周期数据…<div/><div/><div/></div>}
    {data&&<div aria-busy={overview.loading} data-testid="benchmark-result" data-scope={filters.overviewKey}>
      <AccountBenchmarkTable rows={rows} onOpen={onOpen}/>
      {rows.every(row=>row.period.coverage.includedSources===0)&&<p className="benchmark-empty">当前范围暂无已纳入来源，可调整日期或账号。</p>}
      <AccountBenchmarkTrend rows={rows} dates={data.scope.dates}/>
      <section className="benchmark-section benchmark-business" aria-labelledby="benchmark-business-heading">
        <header><h2 id="benchmark-business-heading">自家经营补充</h2><span>直播单口径</span></header>
        {ownRows.map(row=><div key={row.key} className="benchmark-business-account"><h3>{row.name}</h3>
          <dl>{BUSINESS.map(m=>{const view=metricView(row.period.business?.[m.key],m.key);
          return <div key={m.key}><dt>{m.label}</dt><dd>{view.text}</dd>{view.note&&<small>{view.note}</small>}</div>;})}</dl></div>)}
      </section>
    </div>}
    <AccountBenchmarkDrawer row={focused} scope={data?.scope} stale={Boolean(overview.error)} onClose={onClose}/>
  </div>;
}
