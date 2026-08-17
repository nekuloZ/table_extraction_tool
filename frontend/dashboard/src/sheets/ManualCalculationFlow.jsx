import { useMemo, useState } from "react";
import { Calculator, Loader2, Send } from "lucide-react";

function plainValue(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value.value ?? ""
    : value ?? "";
}

function updatePatch(patch, key, value) {
  if (value === "") {
    const { [key]: _, ...rest } = patch;
    return rest;
  }
  return {
    ...patch,
    [key]: Number.isFinite(Number(value)) ? Number(value) : value,
  };
}

export function ManualCalculationFlow({
  disabled = false,
  fields = [],
  onSubmit,
  initiallyOpen = false,
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [patch, setPatch] = useState({});
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const inputFields = useMemo(
    () => (fields || []).filter((field) => field.acceptsInput),
    [fields]
  );

  const close = () => {
    setOpen(false);
    setPatch({});
    setReason("");
    setError(null);
  };

  const submit = async () => {
    if (disabled || submitting || !reason.trim() || !Object.keys(patch).length) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ basePatch: patch, reason: reason.trim() });
      close();
    } catch (nextError) {
      setError(nextError?.message || "人工核算候选提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Calculator className="h-3.5 w-3.5" />无截图，手工核算
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-ed-warning/35 bg-ed-warning-soft p-3">
      <p className="text-sm font-semibold text-ed-ink">无截图时的人工核算</p>
      <p className="mt-1 text-xs text-ed-muted">填写已人工核算的基础字段和原因后，只会创建待确认候选；仍需显式采用和确认，不会静默覆盖当前数据。</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {inputFields.map((field) => (
          <label key={field.key} className="block min-w-0 text-xs text-ed-muted">
            <span className="block truncate" title={field.label}>{field.label}</span>
            <input
              value={plainValue(patch[field.key])}
              onChange={(event) => setPatch((current) => updatePatch(current, field.key, event.target.value))}
              className="mt-1 h-9 w-full rounded-md border border-ed-border bg-ed-surface px-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
        ))}
      </div>
      <label className="mt-3 block text-xs font-semibold text-ed-ink">
        人工核算原因
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={2}
          placeholder="例如：插件异常且无可用截图，按后台账单人工核算"
          className="mt-1 w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm font-normal text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        />
      </label>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={close} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button>
        <button type="button" disabled={disabled || submitting || !reason.trim() || !Object.keys(patch).length} onClick={() => void submit()} className="inline-flex h-8 items-center gap-1 rounded-md bg-ed-primary px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}提交人工核算候选
        </button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-ed-danger">{error}</p> : null}
    </div>
  );
}
