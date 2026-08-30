import { Fragment, useEffect, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { Loader2, X } from "lucide-react";

export function CompetitorNoteDialog({ profile, displayName, onClose, onSave }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setNote(String(profile?.note || ""));
    setError("");
  }, [profile]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!profile?.uid) return;
    setSaving(true);
    setError("");
    try {
      await onSave(note);
    } catch (saveError) {
      setError(saveError?.message || "保存备注失败，请稍后重试。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Transition show={Boolean(profile)} as={Fragment}>
      <Dialog onClose={saving ? () => {} : onClose} className="relative z-50">
        <Transition.Child as={Fragment} enter="ease-out duration-150" enterFrom="opacity-0" enterTo="opacity-100" leave="ease-in duration-100" leaveFrom="opacity-100" leaveTo="opacity-0">
          <div className="fixed inset-0 bg-ed-ink/35" aria-hidden="true" />
        </Transition.Child>
        <div className="fixed inset-0 overflow-y-auto p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <Transition.Child as={Fragment} enter="ease-out duration-150" enterFrom="translate-y-2 opacity-0" enterTo="translate-y-0 opacity-100" leave="ease-in duration-100" leaveFrom="translate-y-0 opacity-100" leaveTo="translate-y-2 opacity-0">
              <Dialog.Panel className="w-full max-w-lg rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <Dialog.Title className="text-base font-bold text-ed-ink">账号备注</Dialog.Title>
                    <Dialog.Description className="mt-1 text-xs text-ed-muted">{displayName || profile?.uid} · 仅作为运营标注，不参与同类产品筛选或采集数据。</Dialog.Description>
                  </div>
                  <button type="button" onClick={onClose} disabled={saving} aria-label="关闭账号备注" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-ed-border text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60 sm:h-10 sm:w-10">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <form className="mt-4" onSubmit={handleSubmit}>
                  <label htmlFor="competitor-account-note" className="text-sm font-semibold text-ed-ink">备注内容</label>
                  <textarea id="competitor-account-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={6} placeholder="例如：主推高端吹风机，晚间场转化更高" className="mt-2 w-full resize-y rounded-lg border border-ed-border bg-ed-background px-3 py-2 text-sm text-ed-ink outline-none placeholder:text-ed-muted focus:border-ed-primary focus:ring-2 focus:ring-ed-focus" />
                  <div className="mt-1 flex justify-between text-xs text-ed-muted"><span>支持清空后保存。</span><span>{note.length}/500</span></div>
                  {error ? <p role="alert" className="mt-3 text-sm text-ed-danger">{error}</p> : null}
                  <div className="mt-5 flex justify-end gap-2">
                    <button type="button" onClick={onClose} disabled={saving} className="h-11 rounded-lg border border-ed-border px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60 sm:h-10">取消</button>
                    <button type="submit" disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background hover:opacity-90 disabled:opacity-60 sm:h-10">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}保存备注</button>
                  </div>
                </form>
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
}