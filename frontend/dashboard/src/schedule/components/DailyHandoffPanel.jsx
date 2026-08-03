import { Fragment, useCallback, useEffect, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { api } from "@/api";
import { inputToMinute, minuteLabel, minuteToInput } from "@/lib/date";

function durationLabel(minutes) {
  const value = Number(minutes) || 0;
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest} 分钟`;
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

export function DailyHandoffPanel({ date, refreshSignal = "" }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [handoffTime, setHandoffTime] = useState("");
  const [earlyOperator, setEarlyOperator] = useState("");
  const [lateOperator, setLateOperator] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get(`/api/schedules/daily-handoff?date=${encodeURIComponent(date)}`);
      setReport(response.data);
    } catch (err) {
      setError(err.message || "中控交接读取失败");
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const openEditor = () => {
    setHandoffTime(minuteToInput(report?.effective?.handoffMinute ?? 0));
    setEarlyOperator(report?.effective?.earlyOperator || "");
    setLateOperator(report?.effective?.lateOperator || "");
    setReason(report?.overrideReason || "");
    setFormError("");
    setOpen(true);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!reason.trim()) {
      setFormError("请说明人工调整原因。");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const response = await api.put(`/api/schedules/daily-handoff/${date}`, {
        handoffMinute: inputToMinute(handoffTime),
        earlyOperator,
        lateOperator,
        reason,
      });
      setReport(response.data);
      setOpen(false);
    } catch (err) {
      setFormError(err.message || "保存交接设置失败");
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    setSaving(true);
    try {
      const response = await api.delete(`/api/schedules/daily-handoff/${date}`);
      setReport(response.data);
      setOpen(false);
    } catch (err) {
      setFormError(err.message || "恢复自动交接失败");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <section role="status" className="mb-3 animate-pulse rounded-lg border border-ed-border bg-ed-surface px-4 py-3 text-sm text-ed-muted">正在计算中控交接与工时…</section>;
  }
  if (error) {
    return <section role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-4 py-3 text-sm text-ed-danger"><span>{error}</span><button type="button" onClick={load} className="font-semibold underline">重试</button></section>;
  }
  if (report?.status === "rest") {
    return <section className="mb-3 rounded-lg border border-ed-border bg-ed-surface px-4 py-3 text-sm text-ed-muted"><strong className="text-ed-ink">中控值班</strong> · 当天无排班，休</section>;
  }

  return (
    <>
      <section className="mb-3 rounded-lg border border-ed-border bg-ed-surface p-3 md:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-ed-ink">中控值班与交接</h2>
              <span className={`rounded-full px-2 py-0.5 text-xs ${report.overridden ? "bg-ed-warning-soft text-ed-warning" : "bg-ed-info-soft text-ed-info"}`}>
                {report.overridden ? "人工覆盖" : "按排班自动"}
              </span>
              <span className="text-xs text-ed-muted">交接 {minuteLabel(report.effective.handoffMinute)}</span>
            </div>
            <p className="mt-1 text-xs text-ed-muted">计划时长来自排班；实际时长只统计已在直播数据单保存的实际时段，续播段会累计且不计中断空档。</p>
          </div>
          <button type="button" onClick={openEditor} className="rounded-md border border-ed-border px-3 py-2 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft">调整交接</button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[{ label: "早班", value: report.early }, { label: "晚班", value: report.late }].map(({ label, value }) => (
            <div key={label} className="rounded-md bg-ed-surface-soft px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-semibold text-ed-ink">{label} · {value.operatorName || "待安排"}</span><span className="text-xs text-ed-muted">计划 {durationLabel(value.plannedMinutes)}</span></div>
              <p className="mt-1 text-xs text-ed-ink-soft">实际 {durationLabel(value.actualMinutes)}</p>
            </div>
          ))}
        </div>
      </section>

      <Transition show={open} as={Fragment}>
        <Dialog onClose={saving ? () => {} : () => setOpen(false)} className="relative z-50">
          <Transition.Child as={Fragment} enter="ease-out duration-200" enterFrom="opacity-0" enterTo="opacity-100" leave="ease-in duration-150" leaveFrom="opacity-100" leaveTo="opacity-0"><div className="fixed inset-0 bg-black/30" /></Transition.Child>
          <div className="fixed inset-0 flex items-center justify-center p-4"><Transition.Child as={Fragment} enter="ease-out duration-200" enterFrom="opacity-0 scale-95" enterTo="opacity-100 scale-100" leave="ease-in duration-150" leaveFrom="opacity-100 scale-100" leaveTo="opacity-0 scale-95"><Dialog.Panel className="w-full max-w-md rounded-xl bg-ed-surface p-6 shadow-xl">
            <Dialog.Title className="text-lg font-bold text-ed-ink">调整中控交接</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-ed-muted">覆盖仅影响当天值班与工时归属，不会修改排班或实际数据单。</Dialog.Description>
            <form onSubmit={save} className="mt-4 space-y-4">
              <label className="block text-sm"><span className="mb-1 block text-xs text-ed-muted">交接时间</span><input type="time" step={300} value={handoffTime} onChange={(event) => setHandoffTime(event.target.value)} required className="w-full rounded-md border border-ed-border px-3 py-2 outline-none focus:border-ed-primary" /></label>
              <div className="grid grid-cols-2 gap-3"><label className="block text-sm"><span className="mb-1 block text-xs text-ed-muted">早班中控</span><input value={earlyOperator} onChange={(event) => setEarlyOperator(event.target.value)} className="w-full rounded-md border border-ed-border px-3 py-2 outline-none focus:border-ed-primary" /></label><label className="block text-sm"><span className="mb-1 block text-xs text-ed-muted">晚班中控</span><input value={lateOperator} onChange={(event) => setLateOperator(event.target.value)} className="w-full rounded-md border border-ed-border px-3 py-2 outline-none focus:border-ed-primary" /></label></div>
              <label className="block text-sm"><span className="mb-1 block text-xs text-ed-muted">调整原因</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} required rows={3} className="w-full rounded-md border border-ed-border px-3 py-2 outline-none focus:border-ed-primary" /></label>
              {formError ? <p role="alert" className="rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{formError}</p> : null}
              <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={clear} disabled={saving || !report.overridden} className="rounded-md border border-ed-border px-3 py-2 text-sm disabled:opacity-50">恢复自动</button><button type="button" onClick={() => setOpen(false)} disabled={saving} className="rounded-md border border-ed-border px-3 py-2 text-sm">取消</button><button type="submit" disabled={saving} className="rounded-md bg-ed-primary px-3 py-2 text-sm font-semibold text-ed-surface disabled:opacity-50">{saving ? "保存中…" : "保存覆盖"}</button></div>
            </form>
          </Dialog.Panel></Transition.Child></div>
        </Dialog>
      </Transition>
    </>
  );
}
