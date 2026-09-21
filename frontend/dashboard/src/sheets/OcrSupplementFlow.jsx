import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ImageDialog, SnapshotImage } from "@/live-data/components/ImageDialog";
import { metricNumber, selectedOcrPatch, ocrSubmissionUncertain } from "./ocrSupplementModel";
import "./ocrSupplement.css";

// A visit owns its preview; A → B → A and different original images never share drafts.
export function OcrSupplementFlow(props) {
  return <OcrFlow key={`${props.scopeKey || 'current'}:${props.savedSnapshot?.id || 'upload'}`} {...props} />;
}

function OcrFlow({ disabled = false, fields = [], metricValues = {}, savedSnapshot,
  onPrepare, onPrepareSaved, onSubmit, onRefresh, autoRecognize = false, onStateChange }) {
  const input = useRef(null);
  const visit = useRef(0);
  const busy = useRef(false);
  const autoStarted = useRef(false);
  const [preview, setPreview] = useState(null);
  const [draft, setDraft] = useState({});
  const [selected, setSelected] = useState({});
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);
  const [uncertain, setUncertain] = useState(false);
  const [uncertainChecked, setUncertainChecked] = useState(false);
  const [zoom, setZoom] = useState(false);
  useLayoutEffect(() => { visit.current++; return () => { visit.current++; }; }, []);
  const inputFields = fields.filter(field => field.acceptsInput);
  const locked = disabled || phase !== 'idle' || Boolean(created) || uncertain;
  const snapshotId = preview?.snapshotId || savedSnapshot?.id;
  useLayoutEffect(() => {
    onStateChange?.({ busy: phase !== 'idle', hasDraft: Boolean(preview) && !created, uncertain: uncertain && !uncertainChecked });
  }, [phase, preview, created, uncertain, uncertainChecked, onStateChange]);

  const prepare = useCallback(async (file) => {
    if (disabled || busy.current || (!file && !savedSnapshot)) return;
    busy.current = true;
    const token = visit.current;
    setPhase('preparing'); setError(null);
    try {
      const next = savedSnapshot ? await onPrepareSaved(savedSnapshot.id) : await onPrepare(file);
      if (token !== visit.current) return;
      if (!next?.id) throw new Error('OCR 预览未返回，请重试识别');
      setPreview(next);
      setDraft(Object.fromEntries(Object.entries(next.basePatch || {}).map(([key,value]) => [key,metricNumber(value) ?? ''])));
      setSelected({});
    } catch (nextError) {
      if (token === visit.current) setError(nextError.message || '识别失败，原图仍保留');
    } finally {
      if (token === visit.current) { busy.current = false; setPhase('idle'); }
    }
  }, [disabled, savedSnapshot, onPrepare, onPrepareSaved]);

  useEffect(() => {
    // StrictMode retires the first effect before the microtask starts a request.
    let current = true;
    queueMicrotask(() => {
      if (!current || !autoRecognize || !savedSnapshot || disabled || autoStarted.current) return;
      autoStarted.current = true;
      void prepare();
    });
    return () => { current = false; };
  }, [autoRecognize, savedSnapshot, disabled, prepare]);

  const clipboard = async () => {
    const token = visit.current;
    try {
      if (!navigator.clipboard?.read) throw new Error('当前浏览器无法读取剪贴板，请选择截图文件');
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(type => ['image/png','image/jpeg'].includes(type));
        if (!type) continue;
        const blob = await item.getType(type);
        if (token === visit.current) await prepare(new File([blob], 'clipboard.png', {type}));
        return;
      }
      if (token === visit.current) setError('剪贴板中没有 PNG/JPEG 图片');
    } catch (nextError) { if (token === visit.current) setError(nextError.message); }
  };

  useEffect(() => {
    if (preview || disabled || savedSnapshot) return;
    const onPaste = event => {
      if (event.defaultPrevented || event.target?.closest?.('input,textarea,[contenteditable="true"],[role="dialog"]')) return;
      const file = Array.from(event.clipboardData?.files || []).find(file => ['image/png','image/jpeg'].includes(file.type));
      if (file) { event.preventDefault(); void prepare(file); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [preview, disabled, savedSnapshot, prepare]);

  const submit = async () => {
    if (locked || busy.current || !preview?.id) return;
    let basePatch;
    try { basePatch = selectedOcrPatch(inputFields, preview.basePatch || {}, draft, selected); }
    catch (nextError) { setError(nextError.message); return; }
    busy.current = true;
    const token = visit.current;
    setPhase('submitting'); setError(null);
    try {
      const result = await onSubmit({previewId:preview.id, basePatch});
      if (token !== visit.current) return;
      if (!result?.candidateCreated) throw new Error('候选提交结果未知，请刷新候选记录核对');
      setCreated(result);
    } catch (nextError) {
      if (token === visit.current) {
        setError(nextError.message || '候选提交失败');
        setUncertain(ocrSubmissionUncertain(nextError));
      }
    } finally { if (token === visit.current) {busy.current = false; setPhase('idle');} }
  };

  const refresh = async () => {
    if (!onRefresh || busy.current) return;
    busy.current = true; const token = visit.current; setPhase('refreshing'); setError(null);
    try {
      await onRefresh();
      if (token === visit.current) {
        setCreated(value => value ? {...value,refreshError:null} : value);
        // A successful read permits leaving, never replaying this uncertain preview.
        setUncertainChecked(true);
      }
    } catch (nextError) { if (token === visit.current) setError(nextError.message || '候选刷新失败'); }
    finally { if (token === visit.current) {busy.current=false;setPhase('idle');} }
  };

  return <div data-ocr-supplement className="ocr-supplement rounded-lg border border-ed-border bg-ed-surface-soft p-3">
    <h4 className="text-sm font-semibold text-ed-ink">{savedSnapshot ? `历史截图 #${savedSnapshot.id} · OCR 补数据` : 'OCR 人工补录 / 修正'}</h4>
    <p className="my-2 text-xs text-ed-muted">先对照原图，再勾选字段创建候选；不会自动采用或覆盖当前版本。</p>
    {!preview ? <div className="ocr-actions">
      {savedSnapshot ? <button type="button" disabled={locked} onClick={() => void prepare()}>识别这张截图</button> : <>
        <input ref={input} type="file" className="sr-only" tabIndex={-1} accept="image/png,image/jpeg" aria-label="选择 OCR 截图" onChange={event => { const file=event.target.files?.[0];event.target.value='';void prepare(file); }} />
        <button type="button" disabled={locked} onClick={() => void clipboard()}>粘贴截图</button>
        <button type="button" disabled={locked} onClick={() => input.current?.click()}>选择截图</button>
      </>}
    </div> : null}
    {phase !== 'idle' ? <p role="status" className="my-2 text-sm text-ed-muted">{phase === 'preparing' ? '正在识别…' : phase === 'submitting' ? '正在创建候选…' : '正在刷新候选…'}</p> : null}
    <div className="ocr-compare">
      {snapshotId ? <div className="ocr-original">
        <div className="ocr-image"><SnapshotImage key={snapshotId} snapshotId={snapshotId} /></div>
        <button type="button" onClick={() => setZoom(true)}>放大原图</button>
      </div> : null}
      {preview ? <div className="ocr-fields">
        <p className="text-sm font-semibold text-ed-ink">字段核对 · 默认不选</p>
        {inputFields.map(field => {
          const current = metricNumber(metricValues[field.key]);
          const recognized = metricNumber(preview.basePatch?.[field.key]);
          return <fieldset key={field.key} data-ocr-field={field.key} disabled={locked}>
            <label className="ocr-check"><input type="checkbox" checked={Boolean(selected[field.key])} onChange={event => setSelected(value => ({...value,[field.key]:event.target.checked}))} /><span>{field.label || field.key}</span></label>
            <div className="ocr-values"><span>当前值：{current ?? '缺失'}</span><span>OCR：{recognized ?? '未识别'}</span></div>
            <label className="ocr-edit"><span>本次值</span><input inputMode="decimal" aria-label={`${field.label || field.key}本次值`} value={draft[field.key] ?? ''} onChange={event => setDraft(value => ({...value,[field.key]:event.target.value}))} /></label>
            {selected[field.key] && current !== null ? <p className="text-xs text-ed-warning">已选择替换现有值；采用候选后才生效。</p> : null}
            {recognized === null ? <p className="text-xs text-ed-muted">未识别到有效数值，可对照原图填写；留空不按 0 处理。</p> : null}
          </fieldset>;
        })}
        {!inputFields.length ? <p role="alert">字段定义暂不可用，请刷新当前数据单后核对。</p> : null}
        {!created && !uncertain ? <button type="button" disabled={locked || !Object.values(selected).some(Boolean)} onClick={() => void submit()}>创建候选</button> : null}
      </div> : null}
    </div>
    {preview ? <details className="my-3 text-xs text-ed-muted"><summary>查看 OCR 原文</summary><pre className="whitespace-pre-wrap break-words">{JSON.stringify(preview.sourceMetadata?.ocrRaw ?? null, null, 2)}</pre></details> : null}
    {created ? <p role="status" className="my-3 text-sm text-ed-success">候选 #{created.inputVersionId} 已创建，请在本单“待采用输入”中核对采用。</p> : null}
    {created?.refreshError ? <p role="alert" className="text-sm text-ed-warning">候选已创建，但刷新失败。无需再次提交。{created.refreshError}</p> : null}
    {uncertain ? <p role="alert" className="text-sm text-ed-warning">提交结果待核对，本预览不再重复提交。请刷新候选记录确认。</p> : null}
    {(created || uncertain) && onRefresh ? <button type="button" disabled={phase !== 'idle'} onClick={() => void refresh()}>刷新候选</button> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-ed-danger">{error}</p> : null}
    <ImageDialog isOpen={zoom} onClose={() => setZoom(false)} snapshotId={snapshotId} />
  </div>;
}
