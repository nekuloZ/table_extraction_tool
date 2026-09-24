import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/api';
import { shanghaiDate } from '@/comparison/utils';
import { resolveDateRange } from '@/comparison/dateRange';
import { StatusBadge } from './StreamerStatusBadges';
import { StreamerWorkloadPanel } from './StreamerWorkloadPanel';
import { StreamerLifecyclePanel } from './StreamerLifecyclePanel';
import { readLifecycleDetail } from '../lib/lifecycle-client';
import '../hr-workspace.css';

// Shared by the HR roster workspace and stable-ID standalone detail.
export function StreamerHrDetail({ id, returnTo, embedded = false, section = 'work', onSectionChange,
  onEdit, navigation, revision = 0 }) {
  const [search, setSearch] = useSearchParams();
  const [detail, setDetail] = useState(null), [error, setError] = useState(null), [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0), sequence = useRef(0);
  const today = shanghaiDate();
  const params = { date: today, dateRangeType: search.has('startDate') || search.has('endDate') ? 'custom' : 'naturalMonth',
    startDate: search.get('startDate') || today, endDate: search.get('endDate') || today };
  const range = resolveDateRange(params), pendingOnly = search.get('pendingOnly') === 'true';
  const manageParams = new URLSearchParams(returnTo.split('?')[1] || '');
  manageParams.set('startDate', range.startDate); manageParams.set('endDate', range.endDate);
  if (pendingOnly) manageParams.set('pendingOnly', 'true'); else manageParams.delete('pendingOnly');
  const backHref = '/streamers?' + manageParams;
  manageParams.set('selected', String(id)); manageParams.set('edit', '1');
  manageParams.set('startDate', range.startDate); manageParams.set('endDate', range.endDate);
  const manageHref = '/streamers?' + manageParams;
  const analysisParams = new URLSearchParams({ focusStreamerId: String(id), returnTo: '/streamers/' + id + '?' + search.toString() });
  useEffect(() => {
    const request = ++sequence.current, abort = new AbortController();
    setLoading(true); setError(null);
    readLifecycleDetail({ get: path => api.get(path, { signal: abort.signal }) }, id)
      .then(value => { if (request === sequence.current && !abort.signal.aborted) setDetail(value); })
      .catch(err => { if (request === sequence.current && !abort.signal.aborted) setError(err); })
      .finally(() => { if (request === sequence.current && !abort.signal.aborted) setLoading(false); });
    return () => { sequence.current++; abort.abort(); };
  }, [id, reload, revision]);
  const changeRange = next => {
    const resolved = resolveDateRange(next), updated = new URLSearchParams(search);
    updated.set('startDate', resolved.startDate); updated.set('endDate', resolved.endDate);
    setSearch(updated, { replace: true });
  };
  const editAction = onEdit
    ? <button type="button" className="streamer-hr-button" onClick={onEdit}>编辑档案</button>
    : <Link className="streamer-hr-button" to={manageHref}>编辑档案</Link>;
  return <div className={embedded ? 'streamer-hr-detail' : 'mx-auto min-w-0 max-w-7xl space-y-6 p-4 md:p-6'}>
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border pb-4">
      <div className="min-w-0">
        {!embedded && <Link className="inline-flex min-h-11 items-center text-sm text-ed-primary underline" to={backHref}>返回主播管理</Link>}
        <h1 className="break-words text-xl font-semibold text-ed-ink">{detail?.streamer.name || '主播详情'} <span className="text-sm font-normal text-ed-muted">#{id}</span></h1>
        {detail && <div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge streamer={detail.streamer}/>
          <span className="text-sm text-ed-muted">{detail.streamer.products?.map(product => product.name).join('、') || '尚未分品，需核对'}</span>
        </div>}
      </div>
      <div className="flex flex-wrap gap-2">{navigation}
        {!embedded && <><button type="button" className="streamer-hr-button" disabled={loading} onClick={() => setReload(value => value + 1)}>{loading ? '读取档案…' : '刷新档案'}</button>{editAction}
          <Link className="streamer-hr-button" to={'/streamer-comparison?' + analysisParams}>查看经营分析</Link></>}
      </div>
    </header>
    {embedded && <nav aria-label="主播详情分区" className="streamer-hr-tabs">
      {[['work', '工作量'], ['history', '合作历程'], ['profile', '档案资料']].map(([value, label]) =>
        <button key={value} type="button" className="streamer-hr-button" aria-pressed={section === value} onClick={() => onSectionChange(value)}>{label}</button>)}
    </nav>}
    {error && <div role="alert" className="rounded-md border border-ed-danger/40 bg-ed-danger-soft p-3 text-sm text-ed-danger">{error.message}{detail ? '；下方档案为上次读取结果，请重试。' : ''}
      <button type="button" className="streamer-hr-button" disabled={loading} onClick={() => setReload(value => value + 1)}>重试档案</button></div>}
    {!detail && loading && <p role="status">正在读取主播档案…</p>}
    {detail && (!embedded || section === 'profile') && <section aria-label="档案总览" className="space-y-3 text-sm">
      <p>归属品：{detail.streamer.products?.map(product => product.name).join('、') || '尚未分品，需核对'}</p>
      <p className="whitespace-pre-wrap break-words text-ed-muted">备注：{detail.streamer.notes || '暂无备注'}</p>{embedded && editAction}
    </section>}
    {(!embedded || section === 'work') && <StreamerWorkloadPanel key={id} api={api} streamerId={id} params={params} range={range} onRangeChange={changeRange}
      pendingOnly={pendingOnly} onPendingChange={value => { const next = new URLSearchParams(search); if (value) next.set('pendingOnly', 'true'); else next.delete('pendingOnly'); setSearch(next, { replace: true }); }}/>}
    {detail && (!embedded || section === 'history') && <div className="border-t border-ed-border pt-6">
      <StreamerLifecyclePanel detail={detail} manageHref={manageHref} onManage={onEdit}
        onPeriodRange={stage => { changeRange({ date: today, dateRangeType: 'custom', startDate: stage.startDate, endDate: stage.endDate || today }); onSectionChange?.('work'); }}/>
    </div>}
  </div>;
}
