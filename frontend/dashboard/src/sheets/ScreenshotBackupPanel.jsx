import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ImagePlus, Image, RefreshCw } from 'lucide-react';
import { api } from '@/api';
import { ImageDialog } from '@/live-data/components/ImageDialog';
import { backupScopeKey } from './screenshotBackupModel';
import { ScreenshotBackupStatus } from './ScreenshotBackupStatus';

const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50';
const labels = { queued: '等待上传', uploading: '正在保存…', saved: '已备份', failed: '保存失败', unknown: '保存结果未知' };

function BackupHistory({ scope, savedRevision, ocr, disabled, onDeleted }) {
  const [state, setState] = useState({ rows: [], loaded: false, loading: true, error: null, cursor: null });
  const [imageId, setImageId] = useState(null);
  const sequence = useRef(0);
  const controller = useRef(null);
  const [deletion, setDeletion] = useState({ id: null, error: null, message: null });
  const deleting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const remove = async row => {
    if (deleting.current || (disabled && !row.deletionPending)) return;
    if (!window.confirm(`永久删除“${row.originalFilename || '截图'}” (#${row.id})？原图无法恢复。已被 OCR 或数据版本引用的截图不能删除。`)) return;
    deleting.current = true;
    setDeletion({ id: row.id, error: null, message: null });
    try {
      const result = await api.delete(`${scope}/screenshot-backups/${row.id}`);
      if (result.data?.deleted !== true || Number(result.data?.snapshotId) !== Number(row.id)) throw new Error('删除回执未确认，请刷新历史核对');
      if (mounted.current) {
        setImageId(value => value === row.id ? null : value);
        setState(value => ({ ...value, rows: value.rows.filter(item => item.id !== row.id) }));
        setDeletion({ id: null, error: null, message: '截图已永久删除，无法恢复。' });
      }
      try { await onDeleted(row); }
      catch { if (mounted.current) setDeletion({ id: null, error: '截图已删除，备份数量刷新失败，请刷新备份数量。', message: null }); }
      if (mounted.current) void read();
    } catch (error) {
      if (mounted.current) {
        setDeletion({ id: null, error: error.message || '删除结果未知，请刷新历史核对', message: null });
        void read();
      }
      if (!error.status || error.status >= 500 || error.status === 404) {
        try { await onDeleted(row, false); } catch { /* queue keeps count stale and offers refresh */ }
      }
    } finally { deleting.current = false; }
  };
  const read = async (cursor = null) => {
    const token = ++sequence.current;
    controller.current?.abort(); controller.current = new AbortController();
    setState(value => ({ ...value, loading: true, error: null }));
    try {
      const result = await api.get(`${scope}/screenshot-backups?limit=20${cursor ? `&beforeId=${cursor}` : ''}`, { signal: controller.current.signal });
      if (token !== sequence.current) return;
      if (!Array.isArray(result.data?.snapshots)) throw new Error('历史截图响应不完整');
      setState(value => ({ rows: cursor ? [...value.rows, ...result.data.snapshots] : result.data.snapshots,
        cursor: result.data.nextBeforeId, loaded: true, loading: false, error: null }));
    } catch (error) {
      if (token === sequence.current) setState(value => ({ ...value, loading: false, error: error.message || '历史读取失败' }));
    }
  };
  useEffect(() => { void read(); return () => { sequence.current++; controller.current?.abort(); }; }, [scope, savedRevision]);
  return <div className="mt-3 border-t border-ed-border pt-3" data-backup-history>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-ed-ink">历史截图</h4>
      <button type="button" className={buttonClass} disabled={state.loading} onClick={() => void read()}><RefreshCw size={14} />刷新历史</button>
    </div>
    {state.error ? <p role="alert" className="my-2 text-sm text-ed-danger">历史截图读取失败，已显示的记录保留。{state.error}</p> : null}
    {deletion.error ? <p role="alert" className="my-2 text-sm text-ed-danger">{deletion.error}</p> : null}
    {deletion.message ? <p role="status" className="my-2 text-sm text-ed-success">{deletion.message}</p> : null}
    {state.loading ? <p role="status" className="my-2 text-sm text-ed-muted">正在读取历史截图…</p> : null}
    {!state.loading && !state.error && state.loaded && !state.rows.length ? <p className="py-3 text-sm text-ed-muted">本单尚无历史截图</p> : null}
    <ul className="divide-y divide-ed-border">
      {state.rows.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div className="min-w-0 flex-1 text-sm text-ed-ink"><span className="break-all">{row.originalFilename || `截图 #${row.id}`}</span>
          <p className="text-xs text-ed-muted">{row.uploadedAt ? new Date(row.uploadedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '保存时间未知'} · {row.status === 'stored' ? '未识别' : row.status === 'failed' ? '原图已保存 · OCR 曾失败' : '历史原图'}</p></div>
        {row.deletionPending ? <p className="text-xs text-ed-warning">删除未完成，请重试；原图可能已删除</p> : null}
        <button type="button" className={buttonClass} disabled={row.deletionPending || deletion.id === row.id} onClick={() => setImageId(row.id)}>查看原图</button>
        {ocr ? <button type="button" className={buttonClass} disabled={ocr.disabled || row.deletionPending || deletion.id === row.id} onClick={() => ocr.onSelect?.(row)}>OCR 补数据</button> : null}
        <button type="button" data-delete-backup={row.id} className={`${buttonClass} text-ed-danger`} disabled={deletion.id !== null || (disabled && !row.deletionPending)} onClick={() => void remove(row)}>{deletion.id === row.id ? '正在删除…' : row.deletionPending ? '重试删除' : '删除'}</button>
      </li>)}
    </ul>
    {state.cursor ? <button type="button" className={`${buttonClass} mt-2`} disabled={state.loading} onClick={() => void read(state.cursor)}>加载更早截图</button> : null}
    <ImageDialog isOpen={imageId !== null} onClose={() => setImageId(null)} snapshotId={imageId} />
  </div>;
}

export function ScreenshotBackupPanel({ apiBase, sheet, queue, disabled = false, active = true, ocr }) {
  const input = useRef(null);
  const panel = useRef(null);
  const [message, setMessage] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const bodyId = useId();
  const scope = backupScopeKey(apiBase, sheet.id);
  // Remote uploads/deletions change the server summary, not this tab's queue.
  const savedRevision = JSON.stringify([
    sheet.screenshotBackup,
    queue.items.filter(item => item.scope === scope && item.state === 'saved').map(item => item.requestId),
  ]);
  const queueFeedback = ['uploading', 'queued', 'failed', 'unknown'].map(state => {
    const count = queue.items.filter(item => item.state === state).length;
    return count ? `${labels[state]} ${count} 张` : null;
  }).filter(Boolean);
  if (queue.items.some(item => item.refreshError)) queueFeedback.push('备份数量刷新失败');
  useEffect(() => { setMessage(null); setHistoryOpen(false); setExpanded(true); }, [scope]);
  const receive = files => { setExpanded(true); const errors = queue.enqueue(files, sheet); setMessage(errors.join('；') || null); };
  useEffect(() => {
    if (disabled || !active) return;
    const paste = event => {
      const target = event.target;
      if (!panel.current?.getClientRects().length || document.querySelector('[role="dialog"]')) return;
      if (event.defaultPrevented || target?.closest?.('input,textarea,[contenteditable]:not([contenteditable="false"]),[role="dialog"]')) return;
      if (target?.closest?.('[data-ocr-supplement]')) return;
      // Only a visible OCR surface owns body paste; collapsed history keeps its draft mounted.
      if ([...document.querySelectorAll('[data-ocr-supplement]')].some(node => node.getClientRects().length) && !panel.current?.contains(target)) return;
      const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
      if (!files.length) return;
      event.preventDefault(); receive(files);
    };
    document.addEventListener('paste', paste, true);
    return () => document.removeEventListener('paste', paste, true);
  }, [disabled, active, scope, queue]);
  return <section ref={panel} tabIndex={0} data-backup-scope={scope} aria-label="截图备份" className="screenshot-backup-panel min-w-0 rounded-lg border border-ed-border bg-ed-surface-soft p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ed-focus">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-sm font-bold text-ed-ink">截图备份</h3><ScreenshotBackupStatus summary={queue.summaryFor(sheet)} /></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={disabled} onClick={() => input.current?.click()}><ImagePlus size={16} />选择截图</button>
        <button type="button" className={buttonClass} data-backup-toggle aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded(value => !value)}>
          {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}{expanded ? '收起备份' : '展开备份'}
        </button>
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg" multiple className="sr-only" tabIndex={-1} aria-label="选择备份截图文件" disabled={disabled}
        onChange={event => { receive([...event.target.files]); event.target.value = ''; }} />
    </div>
    {message ? <p role="alert" className="mt-2 text-sm text-ed-danger">{message}</p> : null}
    {!expanded && queueFeedback.length ? <p role="status" data-backup-queue-summary className="mt-2 break-words text-sm text-ed-warning">本页队列：{queueFeedback.join('；')}。展开备份查看详情。</p> : null}
    {/* Keep history/OCR mounted so collapsing cannot discard an unfinished review. */}
    <div id={bodyId} hidden={!expanded} data-backup-body>
    <p className="mt-2 text-xs text-ed-muted">{disabled ? '本单只读，可查看已备份原图。' : '粘贴截图即可备份，也可连续选择多张。只保存原图，不识别、不改变数据。'}</p>
    <p className="mt-1 break-words text-xs text-ed-muted">当前归属：{apiBase.includes('qianchuan') ? '千川' : '直播'} · {sheet.businessDate} · {sheet.accountName} · {sheet.hostName} · #{sheet.id}</p>
    <ul aria-live="polite" aria-relevant="additions text" className="mt-2 divide-y divide-ed-border">
      {queue.items.map(item => <li key={item.requestId} data-backup-job={item.requestId} data-state={item.state} className="flex flex-wrap items-center gap-2 py-2">
        {item.previewUrl ? <img src={item.previewUrl} alt="待备份截图缩略图" className="h-12 w-16 shrink-0 object-contain" /> : <Image size={18} className="shrink-0 text-ed-success" aria-hidden="true" />}
        <div className="min-w-0 flex-1 basis-40">
          <p className="break-all text-sm font-medium text-ed-ink">{item.filename} · {labels[item.state]}</p>
          <p className="break-words text-xs text-ed-muted">{item.label}</p>
          {item.error ? <p className="text-xs text-ed-danger">{item.error}</p> : null}
          {item.refreshError ? <p className="text-xs text-ed-warning">{item.refreshError}</p> : null}
        </div>
        {['failed', 'unknown'].includes(item.state) ? <button type="button" className={buttonClass} onClick={() => queue.retry(item.requestId)}>重试</button> : null}
        {item.state !== 'uploading' ? <button type="button" className={buttonClass} onClick={() => queue.remove(item.requestId)}>{item.state === 'saved' ? '收起记录' : '移除'}</button> : null}
      </li>)}
    </ul>
    {queue.summaryFor(sheet).stale ? <button type="button" className={`${buttonClass} mt-2`} onClick={() => void queue.refresh().catch(error => setMessage(error.message))}>刷新备份数量</button> : null}
    <button type="button" className={`${buttonClass} mt-2`} aria-expanded={historyOpen} onClick={() => setHistoryOpen(value => !value)}>{historyOpen ? '收起历史截图' : '查看历史截图'}</button>
    {historyOpen ? <BackupHistory key={scope} scope={scope} savedRevision={savedRevision} ocr={ocr} disabled={disabled} onDeleted={(row, confirmed) => queue.afterDeletion(scope, row, confirmed)} /> : null}
    </div>
  </section>;
}
