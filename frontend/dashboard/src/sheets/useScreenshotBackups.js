import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { api } from '@/api';
import { BACKUP_QUEUE_LIMIT, backupFileError, backupRequestId, backupScopeKey } from './screenshotBackupModel';

export function useScreenshotBackups({ apiBase, businessDate, refreshDay }) {
  const jobs = useRef([]);
  const generation = useRef(null);
  const running = useRef(false);
  const refreshSequence = useRef(0);
  const refreshRef = useRef(refreshDay);
  refreshRef.current = refreshDay;
  const dateRef = useRef(businessDate);
  dateRef.current = businessDate;
  const [revision, rerender] = useState(0);
  const [dirty, setDirty] = useState({});
  const publish = () => rerender(value => value + 1);
  const release = item => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); item.previewUrl = null; item.file = null; };
  useLayoutEffect(() => {
    const visit = {};
    generation.current = visit;
    return () => {
      generation.current = null;
      for (const item of jobs.current) { item.controller?.abort(); release(item); }
    };
  }, []);

  const refresh = async (deletedScope = null) => {
    const visit = generation.current;
    const date = dateRef.current;
    const sequence = ++refreshSequence.current;
    const current = () => visit && generation.current === visit && dateRef.current === date && refreshSequence.current === sequence;
    const saved = new Set([
      ...jobs.current.filter(item => item.state === 'saved' && item.businessDate === date),
      ...Object.values(dirty).filter(item => item.businessDate === date),
    ].map(item => item.requestId));
    try {
      const result = await refreshRef.current?.();
      if (result === false || result?.ok === false) throw new Error('截图已保存，数量刷新失败，请重试刷新');
    } catch (error) {
      if (current()) {
        for (const item of jobs.current) if (saved.has(item.requestId)) item.refreshError = '原图已保存，数量尚未刷新';
        publish();
      }
      throw error;
    }
    if (current()) {
      setDirty(value => Object.fromEntries(Object.entries(value).filter(([scope, item]) => scope !== deletedScope && !saved.has(item.requestId))));
      for (const item of jobs.current) if (saved.has(item.requestId)) item.refreshError = null;
      publish();
    }
  };

  useEffect(() => {
    if (running.current) return;
    const item = jobs.current.find(job => job.state === 'queued');
    if (!item) return;
    const visit = generation.current;
    const current = () => visit && generation.current === visit && jobs.current.includes(item);
    running.current = true;
    item.state = 'uploading';
    item.controller = new AbortController();
    const timer = setTimeout(() => item.controller.abort(), 60000);
    publish();
    void (async () => {
      try {
        const options = { signal: item.controller.signal };
        let snapshot;
        // A retry first resolves the original request. Never generate a new ID here.
        if (item.retry) snapshot = (await api.get(`${item.scope}/screenshot-backups?requestId=${item.requestId}`, options)).data?.snapshot;
        if (!snapshot) {
          if (item.deletionUnconfirmed) throw Object.assign(new Error('删除结果待核对，请刷新历史截图；不会重新上传'), { status: 409 });
          const form = new FormData();
          form.append('requestId', item.requestId);
          form.append('image', item.file, item.file.name || 'clipboard.png');
          snapshot = (await api.post(`${item.scope}/screenshot-backups`, form, options)).data?.snapshot;
          if (item.deletionUnconfirmed) throw Object.assign(new Error('删除结果待核对，请刷新历史截图；不会重新上传'), { status: 409 });
        }
        if (snapshot?.deletionPending) throw Object.assign(new Error('该截图正在删除，请在历史截图中核对，不再重传'), { status: 409, code: 'BACKUP_REQUEST_RETIRED' });
        if (!snapshot?.id || snapshot.requestId !== item.requestId) throw new Error('保存回执未确认，请重试查询原请求');
        if (!current()) return;
        item.snapshot = snapshot;
        item.state = 'saved';
        release(item);
        setDirty(value => ({ ...value, [item.scope]: { requestId: item.requestId, businessDate: item.businessDate } }));
        publish();
        // Summary reads must not hold the upload lock. refresh records its own
        // error; manual retries still receive the rejection without re-uploading.
        void refresh().catch(() => {});
      } catch (error) {
        if (current()) {
          if (error.code === 'BACKUP_REQUEST_RETIRED') { item.deletionUnconfirmed = true; release(item); }
          item.state = error.status >= 400 && error.status < 500 ? 'failed' : 'unknown';
          item.error = error.name === 'AbortError' ? '请求超时，保存结果未知；重试将先查询原回执' : error.message || '保存结果未知，请重试';
        }
      } finally {
        clearTimeout(timer);
        item.controller = null;
        running.current = false;
        if (visit && generation.current === visit) publish();
      }
    })();
  }, [revision]);

  const items = jobs.current;
  const pending = items.some(item => item.state !== 'saved');
  useEffect(() => {
    if (!pending) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  return {
    items: [...items], pending, refresh,
    afterDeletion(scope, snapshot, confirmed = true) {
      for (const item of jobs.current) {
        if (item.scope === scope && (Number(item.snapshot?.id) === Number(snapshot.id) || item.requestId === snapshot.requestId)) item.deletionUnconfirmed = true;
      }
      if (confirmed) {
        for (const item of jobs.current) {
          if (item.scope === scope && (Number(item.snapshot?.id) === Number(snapshot.id) || item.requestId === snapshot.requestId)) release(item);
        }
        jobs.current = jobs.current.filter(item => item.scope !== scope || (Number(item.snapshot?.id) !== Number(snapshot.id) && item.requestId !== snapshot.requestId));
      }
      setDirty(value => ({ ...value, [scope]: { requestId: `deleted:${snapshot.id}`, businessDate: dateRef.current, deletion: true } }));
      publish();
      return refresh(scope);
    },
    summaryFor(sheet) {
      const pending = dirty[backupScopeKey(apiBase, sheet?.id)];
      return { ...sheet?.screenshotBackup, stale: Boolean(pending), deletionStale: Boolean(pending?.deletion) };
    },
    enqueue(files, sheet) {
      const errors = [];
      if (!sheet?.id) return ['请先选择数据单'];
      for (const file of files) {
        const error = backupFileError(file);
        if (error) { errors.push(`${file.name || '截图'}：${error}`); continue; }
        if (jobs.current.filter(item => item.state !== 'saved').length >= BACKUP_QUEUE_LIMIT) {
          errors.push('最多保留 10 张未保存截图，请先重试或移除失败项'); break;
        }
        jobs.current.push({ requestId: backupRequestId(), scope: backupScopeKey(apiBase, sheet.id), businessDate: sheet.businessDate,
          label: `${apiBase.includes('qianchuan') ? '千川' : '直播'} · ${sheet.businessDate || ''} · ${sheet.accountName || ''} · ${sheet.hostName || ''} · #${sheet.id}`,
          filename: file.name || 'clipboard.png', file, previewUrl: URL.createObjectURL(file), state: 'queued' });
      }
      const saved = jobs.current.filter(item => item.state === 'saved').slice(-20);
      jobs.current = jobs.current.filter(item => item.state !== 'saved' || saved.includes(item));
      publish();
      return errors;
    },
    retry(requestId) {
      const item = jobs.current.find(job => job.requestId === requestId);
      if (!item || !['failed', 'unknown'].includes(item.state)) return;
      item.retry = true; item.state = 'queued'; item.error = null; publish();
    },
    remove(requestId) {
      const item = jobs.current.find(job => job.requestId === requestId);
      if (!item || item.state === 'uploading') return;
      if (item.state !== 'saved' && !window.confirm('移除本页未保存项？图片不会保留在本页，已经发出的请求仍可能完成。')) return;
      release(item); jobs.current = jobs.current.filter(job => job !== item); publish();
    },
  };
}

export function ScreenshotBackupLeaveGuard({ pending }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => pending && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('还有未保存截图。离开后本页图片不能恢复，已发出的请求仍可能完成。确认离开？')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  return null;
}
