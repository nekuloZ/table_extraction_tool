import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Calculator, ImagePlus, X } from "lucide-react";
import { OcrSupplementFlow } from "@/sheets/OcrSupplementFlow";
import { ManualCalculationFlow } from "@/sheets/ManualCalculationFlow";

export function FallbackCorrectionPanel({
  sheetId,
  disabled = false,
  fields = [],
  onPrepareOcr,
  onPrepareSavedOcr,
  ocrEntryRef,
  onSubmitOcr,
  onRefreshOcr,
  onSubmitManual,
  metricValues = {},
  variant = "default",
}) {
  const [mode, setMode] = useState("");
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [entryError, setEntryError] = useState(null);
  const flowState = useRef({});
  const workspace = useRef(null);
  const updateFlowState = useCallback(state => { flowState.current = state; }, []);
  const focusWorkspace = () => {
    workspace.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    workspace.current?.focus({ preventScroll: true });
  };
  const canLeave = () => {
    if (flowState.current.busy) {
      setEntryError('OCR 正在处理，请等待本次操作结束。');
      return false;
    }
    if (flowState.current.uncertain) {
      setEntryError('提交结果未知，请先刷新候选核对；不要重新识别或重复提交。');
      return false;
    }
    return !(mode === 'manual' || flowState.current.hasDraft) ||
      window.confirm('当前有未提交的补录内容，切换将放弃这份草稿。是否继续？');
  };
  const leave = () => {
    if (!canLeave()) return;
    setMode(''); setSavedSnapshot(null); setEntryError(null); flowState.current = {};
  };
  useImperativeHandle(ocrEntryRef, () => ({
    openSaved(snapshot) {
      if (disabled || !snapshot?.id) return;
      if (mode === 'ocr' && savedSnapshot?.id === snapshot.id) { focusWorkspace(); return; }
      if (!canLeave()) { focusWorkspace(); return; }
      flowState.current = {};
      setEntryError(null); setSavedSnapshot(snapshot); setMode('ocr');
    },
  }));
  useEffect(() => {
    if (mode === 'ocr') focusWorkspace();
  }, [mode, savedSnapshot]);

  useEffect(() => {
    setMode("");
    setSavedSnapshot(null); setEntryError(null); flowState.current = {};
  }, [sheetId]);

  if (variant === "source") {
    if (mode === "ocr") {
      return (
        <div ref={workspace} tabIndex={-1} className="col-span-full rounded-lg border border-ed-border bg-ed-surface-soft p-3">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ed-ink">OCR 辅助</p>
            <button type="button" onClick={leave} className="inline-flex h-8 items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink"><X className="h-3.5 w-3.5" />返回数据来源</button>
          </div>
          <OcrSupplementFlow
            savedSnapshot={savedSnapshot}
            autoRecognize={Boolean(savedSnapshot)}
            onPrepareSaved={onPrepareSavedOcr}
            onStateChange={updateFlowState}
            scopeKey={sheetId}
            metricValues={metricValues}
            onRefresh={onRefreshOcr}
            disabled={disabled}
            fields={fields.filter((field) => field.acceptsInput)}
            onPrepare={onPrepareOcr}
            onSubmit={onSubmitOcr}
          />
          {entryError ? <p role="alert" className="mt-2 text-sm text-ed-danger">{entryError}</p> : null}
        </div>
      );
    }
    if (mode === "manual") {
      return (
        <div className="col-span-full rounded-lg border border-ed-warning/35 bg-ed-warning-soft p-3">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ed-ink">人工补录 / 字段修正</p>
            <button type="button" onClick={() => setMode("")} className="inline-flex h-8 items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink"><X className="h-3.5 w-3.5" />返回数据来源</button>
          </div>
          <ManualCalculationFlow
            disabled={disabled}
            fields={fields}
            metricValues={metricValues}
            onSubmit={onSubmitManual}
            initiallyOpen
            title="人工补录 / 字段修正"
            onCancel={() => setMode("")}
          />
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-ed-border bg-ed-surface sm:grid-cols-2">
        <button type="button" disabled={disabled} onClick={() => setMode("ocr")} className="border-b border-ed-border p-2.5 text-left transition-colors hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-50 sm:border-b-0 sm:border-r">
          <span className="block text-sm font-semibold text-ed-ink">OCR 辅助</span>
          <span className="mt-0.5 block text-xs leading-4 text-ed-muted">已有截图但插件异常时，提取为新候选。</span>
        </button>
        <button type="button" disabled={disabled} onClick={() => setMode("manual")} className="p-2.5 text-left transition-colors hover:bg-ed-warning-soft/45 disabled:cursor-not-allowed disabled:opacity-50">
          <span className="block text-sm font-semibold text-ed-ink">人工补录 / 字段修正</span>
          <span className="mt-0.5 block text-xs leading-4 text-ed-muted">截图缺失时补录，或只修正一个来源字段；需填写原因。</span>
        </button>
        <p className="col-span-full border-t border-ed-info/30 bg-ed-info-soft px-3 py-2 text-xs text-ed-info">不会覆盖已采用版本；每次补录都会保留来源与版本。</p>
      </div>
    );
  }

  return (
    <section className="rounded-lg border border-ed-border bg-ed-surface p-3 md:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-ed-ink">补录与校正</h3>
          <p className="mt-1 text-xs text-ed-muted">
            插件自动上传为主；人工修正会保留原图、版本和操作记录。
          </p>
        </div>
        {mode ? (
          <button
            type="button"
            onClick={leave}
            className="inline-flex h-8 w-fit items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink"
          >
            <X className="h-3.5 w-3.5" />返回选择
          </button>
        ) : null}
      </div>

      {!mode ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMode("ocr")}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />截图 OCR 补录
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMode("manual")}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-ed-warning/35 bg-ed-warning-soft px-3 text-sm font-semibold text-ed-warning hover:bg-ed-warning-soft/70 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Calculator className="h-4 w-4" />人工补录 / 修正
          </button>
        </div>
      ) : null}

      {mode === "ocr" ? (
        <div ref={workspace} tabIndex={-1} className="mt-3">
          <OcrSupplementFlow
            savedSnapshot={savedSnapshot}
            autoRecognize={Boolean(savedSnapshot)}
            onPrepareSaved={onPrepareSavedOcr}
            onStateChange={updateFlowState}
            scopeKey={sheetId}
            metricValues={metricValues}
            onRefresh={onRefreshOcr}
            disabled={disabled}
            fields={fields.filter((field) => field.acceptsInput)}
            onPrepare={onPrepareOcr}
            onSubmit={onSubmitOcr}
          />
          {entryError ? <p role="alert" className="mt-2 text-sm text-ed-danger">{entryError}</p> : null}
        </div>
      ) : null}
      {mode === "manual" ? (
        <div className="mt-3">
          <ManualCalculationFlow
            disabled={disabled}
            fields={fields}
            metricValues={metricValues}
            onSubmit={onSubmitManual}
            initiallyOpen
            title="人工补录 / 字段修正"
            onCancel={() => setMode("")}
          />
        </div>
      ) : null}
    </section>
  );
}
