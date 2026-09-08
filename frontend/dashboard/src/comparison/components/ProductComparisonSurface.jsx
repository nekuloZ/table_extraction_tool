import { useEffect, useMemo, useRef, useState } from "react";
import { fetchComparisonChains } from "../chainsApi";
import { normalizeComparisonChains, productComparisonRows, rangePresentationData, filterChainAccounts } from "../chainsModel";
import { createComparisonViewState, restoreComparisonViewState, rememberComparisonViewState } from "../comparisonViewState";
import ComparisonAnalysisSurface from "./ComparisonAnalysisSurface";
import AccountComparisonTable from "./AccountComparisonTable";
import { LiveComparisonWorkspace } from "./LiveComparisonWorkspace";

function ProductChainWorkspace({data, row, baselineRange, initialAccountId}) {
  const [loaded, setLoaded] = useState({data:null,loading:false,error:""});
  const [retry, setRetry] = useState(0);
  const [accountIds, setAccountIds] = useState(() => initialAccountId ? [String(initialAccountId)] : null);
  const [view, setView] = useState(createComparisonViewState);
  const [notice, setNotice] = useState("");
  const isProductScope = String(data.productId) === String(row.productId);
  // All-products chain totals cannot be sliced into product metrics in the browser.
  // Ask the existing API for this product, across accounts and rooms.
  useEffect(() => {
    if (isProductScope) return undefined;
    let active = true;
    setLoaded(previous => ({...previous,loading:true,error:""}));
    fetchComparisonChains({source:data.source,startDate:data.startDate,endDate:data.endDate,productId:row.productId,
      ...(baselineRange ? {baselineStartDate:baselineRange.startDate,baselineEndDate:baselineRange.endDate}:{}),
    }).then(response => {
      if (active) setLoaded({data:normalizeComparisonChains(response.data || response),loading:false,error:""});
    }).catch(error => {if(active)setLoaded(previous => ({...previous,loading:false,error:error.message || "直播链读取失败"}));});
    return () => {active=false;};
  },[data,isProductScope,row.productId,baselineRange,retry]);
  const scope = isProductScope ? data : loaded.data;
  const picker = useMemo(() => filterChainAccounts(scope,accountIds),[scope,accountIds]);
  const accounts = useMemo(() => [...new Map((scope?.accounts || []).map(account => [String(account.accountId),account])).values()],[scope]);
  useEffect(() => {
    if (!picker) return;
    const next = restoreComparisonViewState(view,picker);
    if (next.selectedChainIds.join("\u0000") !== view.selectedChainIds.join("\u0000") || next.focusChainId !== view.focusChainId || next.accountId !== view.accountId) {
      if (next.selectedChainIds.length < view.selectedChainIds.length) setNotice("部分场次已不在当前品或账号范围，已移除失效选择。");
      setView(next);
    }
  },[picker,view]);
  function chooseAccounts(next) {
    setAccountIds(next);
    setNotice("账号选场范围已更新；不在范围内的已选场次会移除，顶部经营品汇总不变。");
  }
  return <section className="product-chain-workspace" aria-label={`${row.productName}跨账号直播链`} data-product-id={row.productId}>
    <header className="product-chain-heading"><h2>{row.productName} · 账号直播链</h2><p>可跨账号选场对比，最多 4 条；选场不改变顶部经营品汇总。</p></header>
    {loaded.loading && !isProductScope ? <p role="status">正在读取同品直播链…</p> : null}
    {loaded.error && !isProductScope ? <p role="alert">{loaded.error}{scope ? "；保留上次结果，直播链可能已过期。" : ""} <button type="button" onClick={()=>setRetry(n=>n+1)}>重试直播链</button></p> : null}
    {scope ? <>
      <fieldset className="product-chain-accounts"><legend>账号（选场范围）</legend>
        <button type="button" className="comparison-button" aria-pressed={accountIds===null} onClick={()=>chooseAccounts(null)}>全部账号</button>
        {accounts.map(account => <label key={String(account.accountId)}>
          <input type="checkbox" checked={accountIds===null || accountIds.includes(String(account.accountId))}
            onChange={event => {
              const current = accountIds ?? accounts.map(item=>String(item.accountId));
              chooseAccounts(event.target.checked ? [...current,String(account.accountId)] : current.filter(id=>id!==String(account.accountId)));
            }}/><span>{account.accountName || "身份待确认"}{account.accountId!=null ? ` · ID ${account.accountId}` : "（仅证据）"}</span>
        </label>)}
      </fieldset>
      {notice ? <p role="status" className="product-chain-notice">{notice}</p> : null}
      <LiveComparisonWorkspace data={picker} viewState={view} onViewStateChange={next=>setView(createComparisonViewState(next))}/>
    </> : null}
  </section>;
}


export default function ProductComparisonSurface({data,range,baselineRange,initialAccountId}) {
  const [selected,setSelected] = useState(null);
  const [detail,setDetail] = useState({data:null,loading:false,error:""});
  const [view,setView] = useState(createComparisonViewState);
  const [retry,setRetry] = useState(0);
  const states = useRef(new Map());
  const detailRef = useRef(null);
  const rows = useMemo(() => productComparisonRows(data),[data]);
  const overview = useMemo(() => rangePresentationData(data),[data]);
  const selectedRow = data.summary.accountTotals.find(a => a.groupKey === selected) || null;

  useEffect(() => {
    let active = true;
    if (!selectedRow) { setDetail({data:null,loading:false,error:""}); return () => {active=false;}; }
    setDetail(current => ({data:current.key === selected ? current.data : null,key:selected,loading:true,error:""}));
    fetchComparisonChains({source:data.source,startDate:data.startDate,endDate:data.endDate,
      productId:selectedRow.productId,accountId:selectedRow.accountId,groupKey:selected,
      ...(baselineRange ? {baselineStartDate:baselineRange.startDate,baselineEndDate:baselineRange.endDate}:{}),
    }).then(response => {
      if (!active) return;
      const result = normalizeComparisonChains(response.data || response);
      const group = result.summary.accountTotals.find(a => a.groupKey === selected);
      if (!group) throw new Error("该账号归属已变化，请刷新范围后重新选择。");
      result.summary.accountTotals = [group];
      const previous = states.current.get(selected);
      const restored = restoreComparisonViewState(previous,result);
      const notice = (previous?.selectedChainIds?.length || 0) !== restored.selectedChainIds.length
        ? "部分场次已不在当前范围，已移除失效选择。" : "";
      setDetail({data:result,key:selected,loading:false,error:"",notice});
      setView({...restored,accountId:group.accountId});
    }).catch(error => {if(active)setDetail(current => ({...current,loading:false,error:error.message || "账号明细读取失败"}));});
    return () => {active=false;};
  },[data,selected,selectedRow,baselineRange,retry]);

  function choose(row) {
    setSelected(row.groupKey);
    requestAnimationFrame(() => {detailRef.current?.scrollIntoView({block:"start"});detailRef.current?.focus({preventScroll:true});});
  }
  function changeView(next) {
    const normalized = createComparisonViewState(next);
    rememberComparisonViewState(states.current,selected,normalized);setView(normalized);
  }
  function accountSection(row) {
    return <section key={String(row.productId)} className="product-account-section" id={`product-accounts-${row.productId}`} aria-label={`${row.productName}对应账号`}>
      <h2>{row.productName} · 对应账号</h2>
      {row.productId === "unclassified" ? <p>未配置或身份待核对的数据保留在这里，不根据账号名称猜测经营品。</p> : null}
      <AccountComparisonTable source={data.source} summary={{accountTotals:row.accounts}} comparison={data.comparison}
        tableId={`product-accounts-${data.source}-${row.productId}`} selectedGroupKey={selected}
        selectedAccountId={selectedRow?.productId===row.productId ? selectedRow.accountId:null}
        onSelectAccount={(_id,account)=>choose(account)}/>
      {(data.baseline?.summary?.accountTotals || []).filter(a=>a.productId===row.productId && !row.accounts.some(c=>c.groupKey===a.groupKey)).map(a=>
        <p key={a.groupKey}>上期账号：{a.accountName} · 本期无同品数据，不计算增长</p>)}
    </section>;
  }
  return <div className="product-comparison">
    <ComparisonAnalysisSurface data={overview} range={range} baselineRange={baselineRange} mode="overview"/>
    <section className="comparison-panel" aria-label="各账号汇总">
      {rows.map(accountSection)}
    </section>
    {rows.map(row => <ProductChainWorkspace key={String(row.productId)} data={data} row={row} baselineRange={baselineRange} initialAccountId={initialAccountId}/>)}
    <section ref={detailRef} tabIndex={-1} aria-label="所选品账号详情" className="product-account-detail">
      {selected && !selectedRow ? <p role="status">原选择已不在当前范围，请重新选择账号。</p> : null}
      {selectedRow ? <h2>{rows.find(r=>r.productId===selectedRow.productId)?.productName} · {selectedRow.accountName}</h2> : null}
      {detail.loading ? <p role="status">正在读取账号周期与场次证据…</p>:null}
      {detail.notice ? <p role="status">{detail.notice}</p>:null}
      {detail.error ? <p role="alert">{detail.error}{detail.data ? "；详情可能已过期，保留上次结果。" : ""} <button type="button" onClick={()=>setRetry(n=>n+1)}>重试</button></p>:null}
      {detail.data ? <>
        <ComparisonAnalysisSurface key={selected} data={detail.data} range={range} baselineRange={baselineRange}
          viewState={{...view,groupKey:selected}} onViewStateChange={changeView} mode="detail" showWorkspace={false}/>
      </>:null}
    </section>
  </div>;
}
