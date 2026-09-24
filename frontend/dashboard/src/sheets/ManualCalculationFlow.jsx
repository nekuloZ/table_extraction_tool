import { useEffect, useMemo, useState } from "react";
import { Calculator, Check, Loader2, Send } from "lucide-react";
import { formatMetric } from "@/lib/metrics";

function plainValue(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value.value ?? "";
  }
  return value ?? "";
}

function updatePatch(patch, key, value) {
  if (value === "") {
    const { [key]: _, ...rest } = patch;
    return rest;
  }
  return {
    ...patch,
    [key]: value,
  };
}

function numericPatch(patch) {
  const entries = Object.entries(patch);
  if (!entries.length || entries.some(([, value]) =>
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value))
  )) return null;
  return Object.fromEntries(entries.map(([key, value]) => [key, Number(value)]));
}

function selectedKeysFor(fields, initialFieldKeys) {
  const allowed = new Set((fields || []).map((field) => field.key));
  return (initialFieldKeys || []).filter((key) => allowed.has(key));
}

export function ManualCalculationFlow({
  disabled = false,
  fields = [],
  metricValues = {},
  onSubmit,
  onCancel = null,
  initiallyOpen = false,
  initialFieldKeys = [],
  title = "人工补录 / 字段修正",
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [selectedKeys, setSelectedKeys] = useState(() =>
    selectedKeysFor(fields, initialFieldKeys)
  );
  const [patch, setPatch] = useState({});
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const basePatch = useMemo(() => numericPatch(patch), [patch]);
  const inputFields = useMemo(
    () => (fields || []).filter((field) => field.acceptsInput),
    [fields]
  );
  // Parents may rebuild field arrays on unrelated realtime/pending renders.
  // Reset only when the requested initial selection actually changes.
  const initialKeySignature = JSON.stringify(selectedKeysFor(inputFields, initialFieldKeys));
  const selectedFields = useMemo(
    () => inputFields.filter((field) => selectedKeys.includes(field.key)),
    [inputFields, selectedKeys]
  );

  useEffect(() => {
    if (!open) return;
    setSelectedKeys(JSON.parse(initialKeySignature));
    setPatch({});
    setReason("");
    setError(null);
  }, [initialKeySignature, open]);

  const close = () => {
    setOpen(false);
    setSelectedKeys([]);
    setPatch({});
    setReason("");
    setError(null);
    onCancel?.();
  };

  const toggleField = (key) => {
    setSelectedKeys((current) => {
      if (current.includes(key)) {
        setPatch((previous) => updatePatch(previous, key, ""));
        return current.filter((item) => item !== key);
      }
      return [...current, key];
    });
  };

  const submit = async () => {
    if (disabled || submitting || !reason.trim() || !basePatch) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ basePatch, reason: reason.trim() });
      close();
    } catch (nextError) {
      setError(nextError?.message || "人工修正保存失败");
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
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-warning/35 bg-ed-warning-soft px-2.5 text-xs font-semibold text-ed-warning hover:bg-ed-warning-soft/70 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Calculator className="h-3.5 w-3.5" />人工补录 / 修正
      </button>
    );
  }

  return (
    <div data-manual-calculation className="rounded-lg border border-ed-warning/35 bg-ed-warning-soft p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ed-ink">{title}</p>
          <p className="mt-1 text-xs text-ed-muted">
            先选择要修改的基础字段；系统指标会在采用后自动重算，并保留本次原因和版本。
          </p>
        </div>
        {onCancel ? (
          <button type="button" onClick={close} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">
            取消
          </button>
        ) : null}
      </div>

      <fieldset className="mt-3">
        <legend className="text-xs font-semibold text-ed-ink">选择基础字段</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {inputFields.map((field) => {
            const selected = selectedKeys.includes(field.key);
            return (
              <label
                key={field.key}
                className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-semibold transition-colors ${
                  selected
                    ? "border-ed-warning bg-ed-surface text-ed-ink"
                    : "border-ed-border bg-ed-surface-soft text-ed-ink-soft hover:bg-ed-surface"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={() => toggleField(field.key)}
                  className="sr-only"
                />
                {selected ? <Check className="h-3.5 w-3.5 text-ed-warning" /> : null}
                {field.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      {selectedFields.length ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {selectedFields.map((field) => (
            <label key={field.key} className="block min-w-0 text-xs text-ed-muted">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate" title={field.label}>{field.label}</span>
                <span className="shrink-0 text-ed-ink-soft">当前 {plainValue(metricValues[field.key]) === "" ? "未记录" : formatMetric(plainValue(metricValues[field.key]), field.kind)}</span>
              </span>
              <input
                value={plainValue(patch[field.key])}
                onChange={(event) => setPatch((current) => updatePatch(current, field.key, event.target.value))}
                inputMode="decimal"
                className="mt-1 h-9 w-full rounded-md border border-ed-border bg-ed-surface px-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                aria-label={`修正 ${field.label}`}
              />
            </label>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded border border-dashed border-ed-warning/35 bg-ed-surface/55 px-2.5 py-2 text-xs text-ed-ink-soft">
          请选择至少一个基础字段；系统计算字段不可直接改写。
        </p>
      )}

      <label className="mt-3 block text-xs font-semibold text-ed-ink">
        修正原因
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={2}
          placeholder="例如：插件异常，按后台账单修正千川消耗"
          className="mt-1 w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm font-normal text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        />
      </label>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={close} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button>
        <button type="button" disabled={disabled || submitting || !reason.trim() || !basePatch} onClick={() => void submit()} className="inline-flex h-8 items-center gap-1 rounded-md bg-ed-primary px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}保存并采用修正
        </button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-ed-danger">{error}</p> : null}
    </div>
  );
}
