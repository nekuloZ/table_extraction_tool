import { Fragment, useEffect, useMemo, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { timeRange } from "@/lib/date";

function candidateLabel(candidate) {
  return `${candidate.businessDate} · ${candidate.roomName} · ${candidate.accountName} · ${candidate.hostName} · ${timeRange(candidate)}`;
}

export function LiveDataSheetLinkDialog({
  isOpen,
  onClose,
  sheet,
  candidates = [],
  loading = false,
  onSave,
}) {
  const [selectedId, setSelectedId] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedCandidate = useMemo(
    () => candidates.find((item) => Number(item.id) === Number(selectedId)) || null,
    [candidates, selectedId]
  );

  useEffect(() => {
    if (!isOpen) return;
    const currentId = Number(sheet?.liveDataSheetId);
    const currentCandidate = candidates.find((item) => Number(item.id) === currentId);
    setSelectedId(currentCandidate ? String(currentCandidate.id) : "");
    setReason("");
  }, [candidates, isOpen, sheet?.id, sheet?.liveDataSheetId]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!selectedCandidate) return;
    setSaving(true);
    try {
      await onSave({
        liveDataSheetId: selectedCandidate.id,
        liveExpectedRevision: selectedCandidate.revision,
        reason,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Transition show={isOpen} as={Fragment}>
      <Dialog onClose={onClose} className="relative z-50">
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
        </Transition.Child>
        <div className="fixed inset-0 flex items-center justify-center p-4">
          <Transition.Child
            as={Fragment}
            enter="ease-out duration-200"
            enterFrom="opacity-0 scale-95"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-150"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
          >
            <Dialog.Panel className="w-full max-w-xl rounded-xl bg-ed-surface p-6 shadow-xl">
              <Dialog.Title className="text-lg font-bold text-ed-ink">
                关联实际直播数据单
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-ed-muted">
                手动选择真实直播场次，仅用于千川对比归属；不会同步时间、主播或任一指标。
              </Dialog.Description>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-ed-muted">实际直播数据单</span>
                  <select
                    value={selectedId}
                    onChange={(event) => setSelectedId(event.target.value)}
                    disabled={loading || saving || candidates.length === 0}
                    required
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary disabled:opacity-60"
                  >
                    <option value="">
                      {loading ? "正在加载可关联场次…" : "请选择实际直播数据单"}
                    </option>
                    {candidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidateLabel(candidate)}
                      </option>
                    ))}
                  </select>
                </label>
                {!loading && candidates.length === 0 && (
                  <p className="rounded-md border border-ed-warning/30 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">
                    当前日期附近没有已实际录入的直播数据单，不能按排班、姓名或时段自动关联。
                  </p>
                )}
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-ed-muted">关联原因</span>
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="例如：核对后台投放归属后关联"
                    rows={3}
                    required
                    disabled={loading || saving}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary disabled:opacity-60"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving}
                    className="rounded-md border border-ed-border bg-ed-surface px-4 py-2 text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={loading || saving || !selectedCandidate || !reason.trim()}
                    className="rounded-md bg-ed-primary px-4 py-2 text-sm font-medium text-ed-surface hover:bg-ed-primary/90 disabled:opacity-50"
                  >
                    {saving ? "正在关联…" : "确认关联"}
                  </button>
                </div>
              </form>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
