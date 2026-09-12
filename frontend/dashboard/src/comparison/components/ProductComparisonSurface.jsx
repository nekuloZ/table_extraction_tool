import {useMemo,useState} from "react";
import {productComparisonRows,rangePresentationData} from "../chainsModel";
import ComparisonAnalysisSurface from "./ComparisonAnalysisSurface";
import AccountComparisonTable from "./AccountComparisonTable";
import ObjectComparisonWorkspace from "./ObjectComparisonWorkspace";

// One applied scope response owns every total. Object selection only changes columns.
export default function ProductComparisonSurface({data,range,baselineRange}) {
  const [selected,setSelected]=useState(null);
  const [accountSort,setAccountSort]=useState({});
  const rows=useMemo(()=>productComparisonRows(data),[data]);
  const overview=useMemo(()=>rangePresentationData(data),[data]);
  function accountSection(row) {
    return <section key={String(row.productId)} className="product-account-section" id={`product-accounts-${row.productId}`} aria-label={`${row.productName}对应账号`}>
      <h2>{row.productName} · 对应账号</h2>
      {row.productId === "unclassified" ? <p>未配置或身份待核对的数据保留在这里，不根据账号名称猜测经营品。</p> : null}
      <AccountComparisonTable source={data.source} summary={{accountTotals:row.accounts}} comparison={data.comparison}
        sortKey={accountSort[`${data.source}:${row.productId}`]?.key}
        sortDirection={accountSort[`${data.source}:${row.productId}`]?.direction}
        onSort={key=>setAccountSort(current=>{
          const scope=`${data.source}:${row.productId}`, previous=current[scope];
          return {...current,[scope]:{key,direction:previous?.key===key && previous.direction==="desc"?"asc":"desc"}};
        })}
        tableId={`product-accounts-${data.source}-${row.productId}`} selectedGroupKey={selected?.groupKey}
        selectedAccountId={selected?.productId===row.productId ? selected.accountId:null}
        onSelectAccount={(_id,account)=>setSelected({...account})}/>
      {(data.baseline?.summary?.accountTotals || []).filter(a=>a.productId===row.productId && !row.accounts.some(c=>c.groupKey===a.groupKey)).map(a=>
        <p key={a.groupKey}>上期账号：{a.accountName} · 本期无同品数据，不计算增长</p>)}
    </section>;
  }
  return <div className="product-comparison">
    <ComparisonAnalysisSurface data={overview} range={range} baselineRange={baselineRange} mode="overview"/>
    <section className="comparison-panel" aria-label="各账号汇总">{rows.map(accountSection)}</section>
    {rows.map(row=><ObjectComparisonWorkspace key={String(row.productId)} data={data} product={row}
      requestedAccount={selected?.productId===row.productId?selected:null}/>)}
  </div>;
}
