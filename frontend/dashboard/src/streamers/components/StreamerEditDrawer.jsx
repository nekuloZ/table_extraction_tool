import { useEffect, useRef, useState } from "react";
import { Save, Trash2, X } from "lucide-react";
import { attentionReasons } from "@/streamers/lib/roster";
import { useStreamerDraft } from "@/streamers/hooks/useStreamerDraft";
import {
  AttentionBadges,
  CooperationStatusSelect,
  RosterStatePill,
  StatusBadge,
} from "@/streamers/components/StreamerStatusBadges";

export function StreamerEditDrawer({
  streamer,
  rooms,
  onClose,
  onUpdate,
  onDelete,
  fallbackFocusRef,
}) {
  const [saving, setSaving] = useState(false);
  const draft = useStreamerDraft(streamer, rooms);
  const drawerRef = useRef(null);
  const initialFocusRef = useRef(null);
  const mutationRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const draftStreamer = {
    ...streamer,
    roomNames: draft.roomNames,
    cooperationStatus: draft.cooperationStatus,
    isActive: draft.isActive,
  };
  const reasons = attentionReasons(draftStreamer);
  useEffect(() => {
    const previousActiveElement = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const focusFrame = window.requestAnimationFrame(() => {
      initialFocusRef.current?.focus();
    });

    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusableElements = Array.from(
        drawerRef.current.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        )
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements.at(-1);

      if (!firstElement) {
        event.preventDefault();
        drawerRef.current.focus();
      } else if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const focusTarget =
        previousActiveElement?.isConnected &&
        previousActiveElement !== document.body
          ? previousActiveElement
          : fallbackFocusRef?.current;
      focusTarget?.focus?.();
    };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!draft.roomNames.length || mutationRef.current) return;
    mutationRef.current = true;
    setSaving(true);
    try {
      await onUpdate(streamer.id, draft.payload());
      onClose();
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (mutationRef.current) return;
    mutationRef.current = true;
    setSaving(true);
    try {
      const deleted = await onDelete(streamer);
      if (deleted) onClose();
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/25"
        aria-label="关闭主播编辑"
        onClick={onClose}
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="streamer-edit-title"
        tabIndex={-1}
        className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-ed-border bg-ed-surface shadow-xl"
      >
        <header className="border-b border-ed-border px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ed-muted">主播档案</p>
              <h2
                id="streamer-edit-title"
                className="mt-1 truncate text-xl font-bold text-ed-ink"
                title={streamer.name}
              >
                {streamer.name}
              </h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <StatusBadge streamer={draftStreamer} showRoster={false} />
                <RosterStatePill streamer={draftStreamer} />
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-ed-muted transition hover:bg-ed-surface-soft hover:text-ed-ink"
              aria-label="关闭编辑抽屉"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3">
            <AttentionBadges reasons={reasons} />
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <StreamerEditorForm
            draft={draft}
            nameInputRef={initialFocusRef}
            rooms={rooms}
            saving={saving}
            onSubmit={handleSubmit}
            onCancel={onClose}
            onDelete={handleDelete}
            drawer
          />
        </div>
      </aside>
    </div>
  );
}

function StreamerEditorForm({
  draft,
  nameInputRef,
  rooms,
  saving,
  onSubmit,
  onCancel,
  onDelete,
  dense = false,
  drawer = false,
}) {
  return (
    <form
      onSubmit={onSubmit}
      className={
        drawer
          ? "space-y-4"
          : `mt-3 border-t border-ed-border pt-3 ${
              dense ? "mt-0 border-t-0 pt-0" : ""
            }`
      }
    >
      <div
        className={
          drawer
            ? "grid gap-4"
            : "grid gap-3 lg:grid-cols-[200px_minmax(220px,1fr)_minmax(320px,1.1fr)_auto] lg:items-start"
        }
      >
        <label className="text-sm">
          <span className="mb-1 block text-xs text-ed-muted">主播姓名</span>
          <input
            ref={nameInputRef}
            type="text"
            value={draft.name}
            onChange={(e) => draft.setName(e.target.value)}
            maxLength={40}
            required
            className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>

        <div>
          <span className="mb-1 block text-xs text-ed-muted">可排班直播间</span>
          <div className="flex flex-wrap gap-2">
            {rooms.map((room) => {
              const selected = draft.roomNames.includes(room.name);
              return (
                <button
                  key={room.slotIndex}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => draft.toggleRoom(room.name)}
                  className={`h-9 rounded-full border px-3 text-sm transition ${
                    selected
                      ? "border-ed-primary bg-ed-primary text-ed-surface"
                      : "border-ed-border bg-ed-surface text-ed-ink-soft hover:text-ed-ink"
                  }`}
                >
                  {room.name}
                </button>
              );
            })}
          </div>
          {!draft.roomNames.length && (
            <p className="mt-1 text-xs text-ed-danger">至少选择一个直播间。</p>
          )}
        </div>

        <div className={drawer ? "grid gap-3" : "grid gap-2 sm:grid-cols-2"}>
          <div className={drawer ? "" : "sm:col-span-2"}>
            <CooperationStatusSelect
              value={draft.cooperationStatus}
              onChange={draft.setCooperationStatus}
              label="合作阶段"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs text-ed-muted">录用状态</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={draft.isActive}
                onClick={() => draft.setIsActive(true)}
                className={`h-10 rounded-lg border text-sm font-medium transition ${
                  draft.isActive
                    ? "border-ed-primary bg-ed-primary text-ed-surface"
                    : "border-ed-border bg-ed-surface text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
                }`}
              >
                录用池
              </button>
              <button
                type="button"
                aria-pressed={!draft.isActive}
                onClick={() => draft.setIsActive(false)}
                className={`h-10 rounded-lg border text-sm font-medium transition ${
                  !draft.isActive
                    ? "border-ed-danger bg-ed-danger-soft text-ed-danger"
                    : "border-ed-border bg-ed-surface text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
                }`}
              >
                归档
              </button>
            </div>
          </div>
          <label className={`text-sm ${drawer ? "" : "sm:col-span-2"}`}>
            <span className="mb-1 block text-xs text-ed-muted">人员备注</span>
            <input
              type="text"
              value={draft.notes}
              onChange={(e) => draft.setNotes(e.target.value)}
              maxLength={200}
              placeholder="可记录来源、试播结论或跟进事项"
              className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
        </div>

        <div
          className={
            drawer
              ? "flex flex-wrap gap-2 border-t border-ed-border pt-4"
              : "flex flex-wrap gap-2 lg:justify-end"
          }
        >
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <X className="h-4 w-4" />
            取消
          </button>
          <button
            type="submit"
            disabled={!draft.roomNames.length || saving}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
          >
            <Save className="h-4 w-4" />
            {saving ? "保存中" : "保存"}
          </button>
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              disabled={saving}
              className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ed-danger transition hover:bg-ed-danger-soft"
            >
              <Trash2 className="h-4 w-4" />
              删除
            </button>
          ) : null}
        </div>
      </div>
    </form>
  );
}
