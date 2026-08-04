import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogPanel } from "@tremor/react";
import { inputToMinute, minuteToInput } from "@/lib/date";
import { controlShiftMinuteLabel } from "@/schedule/lib/control-shifts";

const emptyForm = {
  earlyOperator: "",
  lateOperator: "",
  startTime: "00:00",
  handoffTime: "00:00",
  endTime: "00:00",
};

function formFromReport(report) {
  if (!report) return emptyForm;
  return {
    earlyOperator: String(report.earlyOperator || ""),
    lateOperator: String(report.lateOperator || ""),
    startTime: minuteToInput(report.startMinute),
    handoffTime: minuteToInput(report.handoffMinute),
    endTime: minuteToInput(report.endMinute),
  };
}

function normalizeTimes(form) {
  const startMinute = inputToMinute(form.startTime);
  let handoffMinute = inputToMinute(form.handoffTime);
  let endMinute = inputToMinute(form.endTime);

  if (![startMinute, handoffMinute, endMinute].every(Number.isInteger)) {
    throw new Error("请填写完整的中控班时间");
  }
  if (handoffMinute <= startMinute) handoffMinute += 1440;
  while (endMinute <= handoffMinute) endMinute += 1440;
  if (endMinute > 2880) {
    throw new Error("结束时间不能超过次日 24:00");
  }
  return { startMinute, handoffMinute, endMinute };
}

function previewShift(form) {
  try {
    return normalizeTimes(form);
  } catch {
    return null;
  }
}

export function ControlShiftEditor({
  isOpen,
  onClose,
  report,
  operatorOptions = [],
  onSave,
  onReset,
  onSync,
}) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setForm(formFromReport(report));
    setError("");
    setNotice("");
  }, [isOpen, report]);

  const operatorSuggestions = useMemo(
    () =>
      [...new Set([...operatorOptions, form.earlyOperator, form.lateOperator]
        .map((name) => String(name || "").trim())
        .filter(Boolean))],
    [form.earlyOperator, form.lateOperator, operatorOptions]
  );
  const preview = previewShift(form);

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError("");
    setNotice("");
  };

  const handleSync = async () => {
    if (!report?.date || typeof onSync !== "function") return;
    try {
      setSyncing(true);
      setError("");
      const latest = await onSync(report.date);
      if (!latest?.shift) {
        throw new Error("当天无排班，无法同步中控时间");
      }
      setForm((current) => ({
        ...current,
        startTime: minuteToInput(latest.shift.startMinute),
        handoffTime: minuteToInput(latest.shift.handoffMinute),
        endTime: minuteToInput(latest.shift.endMinute),
      }));
      setNotice("已按最新排班重算开始、交接和结束时间；早班和晚班中控保持不变，确认后保存即可生效。");
    } catch (syncError) {
      setError(syncError.message || "同步最新排班失败");
    } finally {
      setSyncing(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    const earlyOperator = form.earlyOperator.trim();
    const lateOperator = form.lateOperator.trim();
    if (!earlyOperator || !lateOperator) {
      setError("请填写早班和晚班中控");
      return;
    }
    let timePayload;
    try {
      timePayload = normalizeTimes(form);
    } catch (formError) {
      setError(formError.message);
      return;
    }
    try {
      setSaving(true);
      await onSave(report.date, { ...timePayload, earlyOperator, lateOperator });
      onClose();
    } catch (saveError) {
      setError(saveError.message || "保存中控调整失败");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm("恢复自动计算？这一天会重新按最早和最晚排班计算中控班。")) return;
    try {
      setSaving(true);
      setNotice("");
      await onReset(report.date);
      onClose();
    } catch (resetError) {
      setError(resetError.message || "恢复自动计算失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onClose={onClose} static={true}>
      <DialogPanel className="sm:max-w-xl">
        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <h2 className="text-lg font-bold text-ed-ink">调整中控班次</h2>
            <p className="mt-1 text-sm leading-6 text-ed-ink-soft">
              {report?.date} 默认按全部直播间最早与最晚排班计算。此处调整只覆盖当天中控班，不会修改主播排班或实际数据单。
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
              {error}
            </div>
          )}

          {notice && (
            <div role="status" className="rounded-lg border border-ed-info/30 bg-ed-info-soft px-3 py-2 text-sm leading-6 text-ed-info">
              {notice}
            </div>
          )}

          <datalist id="control-shift-operator-options">
            {operatorSuggestions.map((name) => <option key={name} value={name} />)}
          </datalist>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm font-medium text-ed-ink">
              <span>早班中控</span>
              <input
                value={form.earlyOperator}
                onChange={(event) => updateField("earlyOperator", event.target.value)}
                list="control-shift-operator-options"
                className="h-11 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-base outline-none focus:border-ed-primary"
                placeholder="输入或选择中控"
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-ed-ink">
              <span>晚班中控</span>
              <input
                value={form.lateOperator}
                onChange={(event) => updateField("lateOperator", event.target.value)}
                list="control-shift-operator-options"
                className="h-11 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-base outline-none focus:border-ed-primary"
                placeholder="输入或选择中控"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {[
              ["startTime", "开始时间"],
              ["handoffTime", "交接时间"],
              ["endTime", "结束时间"],
            ].map(([field, label]) => (
              <label key={field} className="space-y-2 text-sm font-medium text-ed-ink">
                <span>{label}</span>
                <input
                  type="time"
                  value={form[field]}
                  onChange={(event) => updateField(field, event.target.value)}
                  className="h-11 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-base outline-none focus:border-ed-primary"
                />
              </label>
            ))}
          </div>

          {preview && (
            <div className="rounded-lg border border-ed-info/30 bg-ed-info-soft px-3 py-2 text-sm leading-6 text-ed-info">
              调整后：早班 {form.earlyOperator || "未填写"} · {controlShiftMinuteLabel(preview.startMinute)}–{controlShiftMinuteLabel(preview.handoffMinute)}；晚班 {form.lateOperator || "未填写"} · {controlShiftMinuteLabel(preview.handoffMinute)}–{controlShiftMinuteLabel(preview.endMinute)}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ed-border pt-4">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleSync}
                disabled={saving || syncing}
                className="h-10 rounded-lg border border-ed-info/45 px-4 text-sm font-semibold text-ed-info hover:bg-ed-info-soft disabled:opacity-50"
              >
                {syncing ? "同步中…" : "同步最新排班"}
              </button>
              {report?.isManual && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={saving || syncing}
                  className="h-10 rounded-lg border border-ed-warning/45 px-4 text-sm font-semibold text-ed-warning hover:bg-ed-warning-soft disabled:opacity-50"
                >
                  恢复自动
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={onClose} disabled={saving || syncing} className="h-10 rounded-lg border border-ed-border px-4 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50">
                取消
              </button>
              <button type="submit" disabled={saving || syncing} className="h-10 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-surface hover:opacity-90 disabled:opacity-50">
              {saving ? "保存中…" : "保存中控调整"}
              </button>
            </div>
          </div>
        </form>
      </DialogPanel>
    </Dialog>
  );
}
