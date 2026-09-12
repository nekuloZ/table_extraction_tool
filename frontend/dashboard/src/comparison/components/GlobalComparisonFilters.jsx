import {useEffect,useRef,useState} from "react";
import {GLOBAL_DATE_PRESETS,globalFiltersSearch,createFilterAutoApply,minuteLabel,parseTime,identityOptions} from "../globalFilters.js";

function IdentityPicker({label,items,selected,onChange,ready,loading}) {
  const [search,setSearch]=useState("");
  const known=identityOptions(items,selected);
  return <details className="global-identity-picker">
    <summary>{selected?.length ? `已选 ${selected.length} 个${label}` : `全部${label}`}</summary>
    <div className="global-identity-menu">
      <input aria-label={`搜索${label}`} placeholder={`搜索${label}名称或 ID`} value={search} onChange={e=>setSearch(e.target.value)}/>
      <button type="button" onClick={()=>onChange(null)}>清除限制</button>
      {ready ? [...known].filter(([id,name])=>`${name} ${id}`.includes(search.trim())).map(([id,name])=><label key={id}>
        <input type="checkbox" checked={selected?.includes(id) || false} onChange={e=>{
          const next=e.target.checked ? [...(selected || []),id] : selected.filter(value=>value!==id);
          onChange(next.length ? next.sort((a,b)=>a-b) : null);
        }}/><span>{name}<small> · ID {id}</small></span>
      </label>) : <p role="status">{loading ? "正在更新当前品和时间范围的选项…" : "选项未能加载，请刷新重试。已选条件保留。"}</p>}
      {ready && !items.length ? <p>当前品和时间范围内暂无{label}；已选条件可手动取消。</p> : null}
    </div>
  </details>;
}
export default function GlobalComparisonFilters({applied,products,accounts,streamers,optionsReady,onApply,loading,externalError}) {
  const [draft,setDraft]=useState(applied);
  const [error,setError]=useState("");
  const appliedKey=globalFiltersSearch(applied);
  const latest=useRef({applied,onApply});
  latest.current={applied,onApply};
  const draftRef=useRef(applied);
  const [autoApply]=useState(()=>createFilterAutoApply({
    getApplied:()=>latest.current.applied,onApply:next=>latest.current.onApply(next),onError:setError,
  }));
  useEffect(()=>{autoApply.cancel();draftRef.current=applied;setDraft(applied);setError("");},[appliedKey,autoApply]);
  useEffect(()=>()=>autoApply.cancel(),[autoApply]);
  const patch=(value,immediate=false)=>{
    const next={...draftRef.current,...value};
    draftRef.current=next;setDraft(next);setError("");autoApply.update(next,immediate);
  };
  const dirty=globalFiltersSearch(draft)!==appliedKey;
  const scopeDirty=["source","productId","dateRangeType","startDate","endDate","timeStartMinute","timeEndMinute"].some(key=>draft[key]!==applied[key]);
  function submit(event) {
    event.preventDefault();
    autoApply.update(draftRef.current,true);
  }
  return <form className="comparison-global-filters" aria-label="全局对比筛选" onSubmit={submit}>
    <div className="global-filter-row">
      <fieldset><legend>数据来源</legend><div className="comparison-filter-segments">
        {[["live","直播数据"],["qianchuan","千川数据"]].map(([id,label])=><button key={id} type="button" className={draft.source===id?"is-active":""} aria-pressed={draft.source===id} onClick={()=>patch({source:id},true)}>{label}</button>)}
      </div></fieldset>
      <label className="global-product">经营品<select value={draft.productId} onChange={e=>patch({productId:e.target.value},true)}>
        <option value="all">全部</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        {draft.productId!=="all"&&!products.some(p=>String(p.id)===draft.productId)?<option value={draft.productId}>经营品 #{draft.productId}</option>:null}
      </select></label>
      <fieldset className="global-date-presets"><legend>日期范围</legend><div>
        {GLOBAL_DATE_PRESETS.map(([id,label])=><button key={id} type="button" aria-pressed={draft.dateRangeType===id} onClick={()=>patch({dateRangeType:id},id!=="custom")}>{label}</button>)}
      </div></fieldset>
      <label>每日时段<select value={draft.timeStartMinute==null?"all":"custom"} onChange={e=>patch(e.target.value==="all"?{timeStartMinute:null,timeEndMinute:null}:{timeStartMinute:360,timeEndMinute:1440})}>
        <option value="all">全天</option><option value="custom">指定时段</option>
      </select></label>
      <fieldset><legend>账号</legend><IdentityPicker label="账号" items={accounts} selected={draft.accountIds} ready={optionsReady && !scopeDirty} loading={loading || scopeDirty} onChange={accountIds=>patch({accountIds})}/></fieldset>
      <fieldset><legend>主播</legend><IdentityPicker label="主播" items={streamers} selected={draft.streamerIds} ready={optionsReady && !scopeDirty} loading={loading || scopeDirty} onChange={streamerIds=>patch({streamerIds})}/></fieldset>
    </div>
    {draft.dateRangeType==="custom" || draft.timeStartMinute!=null ? <div className="global-filter-details">
      {draft.dateRangeType==="custom" ? <><label>开始日期<input type="date" value={draft.startDate} onChange={e=>patch({startDate:e.target.value})}/></label><span>至</span><label>结束日期<input type="date" value={draft.endDate} onChange={e=>patch({endDate:e.target.value})}/></label></>:null}
      {draft.timeStartMinute!=null ? <><label>每日开始<input aria-label="每日开始" placeholder="06:00" value={typeof draft.timeStartMinute==="number"?minuteLabel(draft.timeStartMinute):draft.timeStartMinute} onChange={e=>patch({timeStartMinute:e.target.value})} onBlur={()=>{const v=parseTime(String(draft.timeStartMinute));if(v!=="")patch({timeStartMinute:v});}}/></label><span>至</span><label>每日结束<input aria-label="每日结束" placeholder="24:00" value={typeof draft.timeEndMinute==="number"?minuteLabel(draft.timeEndMinute):draft.timeEndMinute} onChange={e=>patch({timeEndMinute:e.target.value})} onBlur={()=>{const v=parseTime(String(draft.timeEndMinute));if(v!=="")patch({timeEndMinute:v});}}/></label></>:null}
    </div>:null}
    <div className="global-filter-foot"><span role="status" aria-live="polite">{dirty?(error?"条件未生效，请补全或修正输入。":"正在应用筛选…"):loading?"正在更新汇总与趋势…":"筛选自动应用到整体汇总、账号汇总及指标对比。"}</span><span>统计日期：{applied.startDate} — {applied.endDate}{applied.dateRangeType==="realtime"?" · 今日数据尚未完整":""}</span></div>
    {draft.timeStartMinute!=null ? <p className="global-filter-note">筛选时段内在播场次，指标按完整主播段统计；不截取或估算区间金额。</p>:null}
    {error || externalError ? <p role="alert" className="text-ed-danger">{error || externalError}</p>:null}
  </form>;
}
