import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPaste, FileImage, Loader2, Send, Upload } from "lucide-react";

function plainValue(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value.value ?? ""
    : value ?? "";
}

function updatePatchValue(patch, key, value) {
  const current = patch[key];
  const normalized = value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : value;
  return {
    ...patch,
    [key]: current && typeof current === "object" && !Array.isArray(current)
      ? { ...current, value: normalized }
      : normalized,
  };
}

export function OcrSupplementFlow({
  disabled = false,
  fields = [],
  onPrepare,
  onSubmit,
}) {
  const fileRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const [draftPatch, setDraftPatch] = useState({});
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const fieldByKey = useMemo(
    () => Object.fromEntries((fields || []).map((field) => [field.key, field])),
    [fields]
  );

  useEffect(() => {
    setPreview(null);
    setDraftPatch({});
    setError(null);
  }, [disabled]);

  const prepareFile = useCallback(async (file) => {
    if (!file || preparing || disabled) return;
    setPreparing(true);
    setError(null);
    try {
      const nextPreview = await onPrepare(file);
      setPreview(nextPreview);
      setDraftPatch(nextPreview?.basePatch || {});
    } catch (nextError) {
      setError(nextError?.message || "OCR 预览生成失败");
    } finally {
      setPreparing(false);
    }
  }, [disabled, onPrepare, preparing]);

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    void prepareFile(file);
  };

  const handleClipboard = async () => {
    if (!navigator.clipboard?.read) {
      setError("当前浏览器无法读取剪贴板，请选择截图文件");
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((candidate) => candidate.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        await prepareFile(new File([blob], "clipboard.png", { type }));
        return;
      }
      setError("剪贴板中没有图片");
    } catch (nextError) {
      setError(nextError?.message || "无法读取剪贴板，请选择截图文件");
    }
  };

  useEffect(() => {
    if (preview || disabled) return undefined;
    const onPaste = (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, [contenteditable='true']")) return;
      const file = Array.from(event.clipboardData?.files || []).find((item) =>
        item.type.startsWith("image/")
      );
      if (!file) return;
      event.preventDefault();
      void prepareFile(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [disabled, prepareFile, preview]);

  const handleSubmit = async () => {
    if (!preview?.id || submitting || disabled) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ previewId: preview.id, basePatch: draftPatch });
      setPreview(null);
      setDraftPatch({});
    } catch (nextError) {
      setError(nextError?.message || "OCR 候选提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        onChange={handleFile}
      />
      {!preview ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-ed-ink">OCR 人工补录 / 修正</p>
            <p className="mt-1 text-xs text-ed-muted">粘贴或上传截图后核对 OCR 结果，再确认保存修正。</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              disabled={disabled || preparing}
              onClick={() => void handleClipboard()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ClipboardPaste className="h-4 w-4" />粘贴截图
            </button>
            <button
              type="button"
              disabled={disabled || preparing}
              onClick={() => fileRef.current?.click()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface disabled:cursor-not-allowed disabled:opacity-50"
            >
              {preparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {preparing ? "正在识别…" : "选择截图"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ed-ink">OCR 预览已就绪</p>
              <p className="mt-0.5 text-xs text-ed-muted">可直接修改识别值；确认保存后会留下原图与修正版本。</p>
            </div>
            <a
              href={`/api/snapshots/${preview.snapshotId}/image`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-ed-primary hover:underline"
            >
              <FileImage className="h-3.5 w-3.5" /> 查看原图
            </a>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.keys(draftPatch).map((key) => {
              const field = fieldByKey[key];
              return (
                <label key={key} className="block min-w-0 text-xs text-ed-muted">
                  <span className="block truncate" title={field?.label || key}>{field?.label || key}</span>
                  <input
                    value={plainValue(draftPatch[key])}
                    onChange={(event) => setDraftPatch((current) => updatePatchValue(current, key, event.target.value))}
                    className="mt-1 h-9 w-full rounded-md border border-ed-border bg-ed-surface px-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  />
                </label>
              );
            })}
          </div>
          <details className="rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-xs text-ed-muted">
            <summary className="cursor-pointer font-semibold text-ed-ink">查看 OCR 原文</summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5">{JSON.stringify(preview.sourceMetadata?.ocrRaw ?? null, null, 2)}</pre>
          </details>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => { setPreview(null); setDraftPatch({}); }} className="h-9 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft">放弃本次预览</button>
            <button type="button" disabled={disabled || submitting} onClick={handleSubmit} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-ed-primary px-3 text-sm font-semibold text-ed-surface hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {submitting ? "正在保存…" : "确认保存修正"}
            </button>
          </div>
        </div>
      )}
      {error ? <p role="alert" className="mt-3 text-sm text-ed-danger">{error}</p> : null}
    </div>
  );
}
