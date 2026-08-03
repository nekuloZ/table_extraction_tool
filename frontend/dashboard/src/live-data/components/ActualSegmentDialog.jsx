import { Fragment, useEffect, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { inputToMinute, minuteToInput, timeRange } from "@/lib/date";

const DAY_MINUTES = 1440;
const LAST_ACTUAL_MINUTE = DAY_MINUTES * 2;

function continuationRange(lastEndMinute, start, end) {
  const sourceEndMinute = Number(lastEndMinute);
  const dayBase = Math.floor(sourceEndMinute / DAY_MINUTES) * DAY_MINUTES;
  let startMinute = dayBase + inputToMinute(start);
  let endMinute = dayBase + inputToMinute(end);
  if (startMinute < sourceEndMinute) startMinute += DAY_MINUTES;
  if (endMinute <= startMinute) endMinute += DAY_MINUTES;
  return { startMinute, endMinute };
}

export function ActualSegmentDialog({ isOpen, onClose, sheet, onCreate }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sheet) return;
    const nextStart = Number(sheet.endMinute);
    setStart(minuteToInput(nextStart));
    setEnd(minuteToInput(nextStart + 120));
    setError("");
  }, [sheet, isOpen]);

  if (!sheet) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    const { startMinute, endMinute } = continuationRange(
      sheet.endMinute,
      start,
      end
    );
    if (endMinute - startMinute < 5) {
      setError("续播时段至少 5 分钟。");
      return;
    }
    if (endMinute > LAST_ACTUAL_MINUTE) {
      setError("续播实际结束时间不能晚于次日 24:00。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onCreate({ startMinute, endMinute });
      onClose();
    } catch (err) {
      setError(err.message || "新增续播失败，请稍后重试。");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Transition show={isOpen} as={Fragment}>
      <Dialog onClose={saving ? () => {} : onClose} className="relative z-50">
        <Transition.Child as={Fragment} enter="ease-out duration-200" enterFrom="opacity-0" enterTo="opacity-100" leave="ease-in duration-150" leaveFrom="opacity-100" leaveTo="opacity-0">
          <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
        </Transition.Child>
        <div className="fixed inset-0 flex items-center justify-center p-4">
          <Transition.Child as={Fragment} enter="ease-out duration-200" enterFrom="opacity-0 scale-95" enterTo="opacity-100 scale-100" leave="ease-in duration-150" leaveFrom="opacity-100 scale-100" leaveTo="opacity-0 scale-95">
            <Dialog.Panel className="w-full max-w-md rounded-xl bg-ed-surface p-6 shadow-xl">
              <Dialog.Title className="text-lg font-bold text-ed-ink">新增续播数据单</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-ed-muted">
                以当前第 {sheet.segmentNo || 1} 段（{timeRange(sheet)}）为来源，新建同一排班下不重叠的实际时段。
              </Dialog.Description>
              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs text-ed-muted">实际开始</span>
                    <input type="time" step={300} value={start} onChange={(event) => setStart(event.target.value)} required className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary" />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs text-ed-muted">实际结束</span>
                    <input type="time" step={300} value={end} onChange={(event) => setEnd(event.target.value)} required className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary" />
                  </label>
                </div>
                {error ? <p role="alert" className="rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{error}</p> : null}
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={onClose} disabled={saving} className="rounded-md border border-ed-border bg-ed-surface px-4 py-2 text-sm text-ed-ink disabled:opacity-50">取消</button>
                  <button type="submit" disabled={saving} className="rounded-md bg-ed-primary px-4 py-2 text-sm font-medium text-ed-surface disabled:opacity-50">{saving ? "正在新建…" : "新建续播"}</button>
                </div>
              </form>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
