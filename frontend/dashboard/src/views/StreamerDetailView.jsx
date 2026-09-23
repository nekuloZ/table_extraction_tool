import {useEffect,useRef,useState} from 'react';
import {Link,useLocation,useParams,useSearchParams} from 'react-router-dom';
import {Layout} from '@/components/Layout';
import {api} from '@/api';
import {shanghaiDate} from '@/comparison/utils';
import {resolveDateRange} from '@/comparison/dateRange';
import {StatusBadge} from '@/streamers/components/StreamerStatusBadges';
import {StreamerWorkloadPanel} from '@/streamers/components/StreamerWorkloadPanel';
import {StreamerLifecyclePanel} from '@/streamers/components/StreamerLifecyclePanel';
import {readLifecycleDetail} from '@/streamers/lib/lifecycle-client';
import {stableStreamerId,streamerReturnTarget} from '@/streamers/lib/detail-link';

function DetailContent({id,returnTo}) {
  const [search,setSearch]=useSearchParams();
  const [detail,setDetail]=useState(null),[error,setError]=useState(null),[loading,setLoading]=useState(true);
  const [reload,setReload]=useState(0),sequence=useRef(0);
  const today=shanghaiDate();
  const params={date:today,dateRangeType:search.has('startDate')||search.has('endDate')?'custom':'naturalMonth',
    startDate:search.get('startDate')||today,endDate:search.get('endDate')||today};
  const range=resolveDateRange(params),pendingOnly=search.get('pendingOnly')==='true';
  const manageParams=new URLSearchParams(returnTo.split('?')[1]||'');
  manageParams.set('scope','all');manageParams.set('selected',String(id));
  const manageHref='/streamers?'+manageParams;
  const analysisParams=new URLSearchParams({focusStreamerId:String(id),returnTo:'/streamers/'+id+'?'+search.toString()});
  useEffect(()=>{
    const request=++sequence.current,abort=new AbortController();
    setLoading(true);setError(null);
    readLifecycleDetail({get:path=>api.get(path,{signal:abort.signal})},id)
      .then(value=>{if(request===sequence.current&&!abort.signal.aborted)setDetail(value);})
      .catch(err=>{if(request===sequence.current&&!abort.signal.aborted)setError(err);})
      .finally(()=>{if(request===sequence.current&&!abort.signal.aborted)setLoading(false);});
    return ()=>{sequence.current++;abort.abort();};
  },[id,reload]);
  const changeRange=next=>{
    const resolved=resolveDateRange(next),updated=new URLSearchParams(search);
    updated.set('startDate',resolved.startDate);updated.set('endDate',resolved.endDate);
    setSearch(updated,{replace:true});
  };
  return <div className="mx-auto min-w-0 max-w-7xl space-y-6 p-4 md:p-6">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border pb-4">
      <div className="min-w-0">
        <Link className="inline-flex min-h-11 items-center text-sm text-ed-primary underline" to={returnTo}>返回主播管理</Link>
        <h1 className="break-words text-xl font-semibold text-ed-ink">{detail?.streamer.name||'主播详情'} <span className="text-sm font-normal text-ed-muted">#{id}</span></h1>
        {detail&&<div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge streamer={detail.streamer}/></div>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md border border-ed-border px-3 text-sm disabled:opacity-50" disabled={loading} onClick={()=>setReload(value=>value+1)}>{loading?'读取档案…':'刷新档案'}</button>
        <Link className="inline-flex min-h-11 items-center rounded-md border border-ed-border px-3 text-sm" to={manageHref}>编辑档案</Link>
        <Link className="inline-flex min-h-11 items-center rounded-md border border-ed-border px-3 text-sm" to={'/streamer-comparison?'+analysisParams}>查看经营分析</Link>
      </div>
    </header>
    {error&&<p role="alert" className="rounded-md border border-ed-danger/40 bg-ed-danger-soft p-3 text-sm text-ed-danger">{error.message}{detail?'；下方档案为上次读取结果，请重试。':''}</p>}
    {!detail&&loading&&<p role="status">正在读取主播档案…</p>}
    {detail&&<>
      <section aria-label="档案总览" className="rounded-lg border border-ed-border bg-ed-surface p-4 text-sm">
        <p>归属品：{detail.streamer.products?.map(product=>product.name).join('、')||'尚未分品，需核对'}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-ed-muted">备注：{detail.streamer.notes||'暂无备注'}</p>
      </section>
      <StreamerWorkloadPanel api={api} streamerId={id} params={params} range={range} onRangeChange={changeRange}
        pendingOnly={pendingOnly} onPendingChange={value=>{const next=new URLSearchParams(search);if(value)next.set('pendingOnly','true');else next.delete('pendingOnly');setSearch(next,{replace:true});}}/>
      <div className="border-t border-ed-border pt-6"><StreamerLifecyclePanel detail={detail} manageHref={manageHref}
        onPeriodRange={stage=>changeRange({date:today,dateRangeType:'custom',startDate:stage.startDate,endDate:stage.endDate||today})}/></div>
    </>}
  </div>;
}

export function StreamerDetailView() {
  const {streamerId}=useParams(),location=useLocation(),id=stableStreamerId(streamerId);
  const returnTo=streamerReturnTarget(new URLSearchParams(location.search).get('returnTo'));
  return <Layout>{id?<DetailContent key={id} id={id} returnTo={returnTo}/>:<section className="mx-auto max-w-xl space-y-3 p-5">
    <h1 className="font-semibold">请重新选择主播</h1>
    <p role="alert" className="text-sm text-ed-muted">旧姓名链接不能可靠识别档案，请返回主播管理选择。不会按同名自动跳转。</p>
    <Link className="inline-flex min-h-11 items-center text-ed-primary underline" to={returnTo}>返回主播管理</Link>
  </section>}</Layout>;
}
