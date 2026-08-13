import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, RotateCcw, Save, Trash2, X } from "lucide-react";
import { apiErrorCode } from "@/lib/api-recovery";
import { attentionReasons } from "@/streamers/lib/roster";
import { useStreamerDraft } from "@/streamers/hooks/useStreamerDraft";
import {
  AttentionBadges,
  CooperationStatusSelect,
  RosterStatePill,
  StatusBadge,
} from "@/streamers/components/StreamerStatusBadges";

const NEW_STREAMER = {
  id: null,
  name: "",
  roomIds: [],
  cooperationStatus: "trialing",
  notes: "",
  isActive: true,
  revision: null,
};

export function StreamerEditDrawer({
  streamer,
  rooms,
  onClose,
  isNew = false,
  onCreate,
  onUpdate,
  onDelete,
  onArchive,
  onArchivePreview,
  onRestore,
  onResolveRoomInUse,
  onRefresh,
  fallbackFocusRef,
  embedded = false,
  onDirtyChange,
  saveRequest = 0,
  discardRequest = 0,
  onSaveComplete,
  detailHref = "",
  writesBlocked = false,
}) {
  const [saving, setSaving] = useState(false);
  const [lifecycleConfirm, setLifecycleConfirm] = useState(false);
  const [archivePreview, setArchivePreview] = useState(null);
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);
  const [conflictReview, setConflictReview] = useState(null);
  const [roomInUseEntries, setRoomInUseEntries] = useState([]);
  const subject = streamer || NEW_STREAMER;
  const draft = useStreamerDraft(subject, rooms);
  const drawerRef = useRef(null);
  const initialFocusRef = useRef(null);
  const mutationRef = useRef(false);
  const requestCloseRef = useRef(() => {});
  const handledSaveRequestRef = useRef(0);

  const draftStreamer = {
    ...subject,
    roomIds: draft.roomIds,
    cooperationStatus: draft.cooperationStatus,
  };
  const reasons = isNew ? [] : attentionReasons(draftStreamer);
  const conflictFields = conflictReview?.status === "review"
    ? streamerConflictFields(draft, subject)
    : [];
  const unresolvedConflictCount = conflictFields.filter(
    (field) => !conflictReview?.resolved?.[field.key]
  ).length;
  const requestClose = () => {
    if (saving) return;
    if (draft.isDirty) {
      setLeavePromptOpen(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    requestCloseRef.current = requestClose;
  }, [draft.isDirty, onClose, saving]);

  useEffect(() => {
    onDirtyChange?.(draft.isDirty);
    return () => onDirtyChange?.(false);
  }, [draft.isDirty, onDirtyChange]);

  useEffect(() => {
    if (
      !saveRequest ||
      saveRequest === handledSaveRequestRef.current ||
      saving ||
      !draft.roomIds.length
    ) return;
    handledSaveRequestRef.current = saveRequest;
    drawerRef.current?.querySelector("form")?.requestSubmit();
  }, [draft.roomIds.length, saveRequest, saving]);

  useEffect(() => {
    if (!discardRequest) return;
    draft.resetDraft();
    setConflictReview(null);
  }, [discardRequest]);

  useEffect(() => {
    setRoomInUseEntries([]);
  }, [draft.roomIds.join(",")]);

  useEffect(() => {
    const previousActiveElement = document.activeElement;
    const focusFrame = window.requestAnimationFrame(() => {
      initialFocusRef.current?.focus();
    });

    if (embedded) {
      const handleKeyDown = (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        requestCloseRef.current();
      };
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        window.cancelAnimationFrame(focusFrame);
        document.removeEventListener("keydown", handleKeyDown);
        const focusTarget =
          previousActiveElement?.isConnected &&
          previousActiveElement !== document.body
            ? previousActiveElement
            : fallbackFocusRef?.current;
        focusTarget?.focus?.();
      };
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestCloseRef.current();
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
  }, [embedded, fallbackFocusRef]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!draft.roomIds.length || mutationRef.current || writesBlocked) return;
    mutationRef.current = true;
    setSaving(true);
    setRoomInUseEntries([]);
    try {
      if (isNew) {
        await onCreate?.(draft.payload());
      } else {
        await onUpdate(subject.id, draft.payload());
        draft.markSaved();
      }
      const continuedNavigation = onSaveComplete?.();
      if (!embedded && !continuedNavigation) onClose();
    } catch (error) {
      if (!isNew && apiErrorCode(error) === "REVISION_CONFLICT") {
        setConflictReview({ status: "needs_refresh", resolved: {} });
        return;
      }
      if (!isNew && apiErrorCode(error) === "STREAMER_ROOM_IN_USE") {
        const entries = error?.details?.entries || error?.data?.details?.entries;
        setRoomInUseEntries(Array.isArray(entries) ? entries : []);
        return;
      }
      throw error;
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (mutationRef.current || writesBlocked) return;
    let archiveSuggested = false;
    mutationRef.current = true;
    setSaving(true);
    try {
      const result = await onDelete(streamer);
      if (result?.removed) onClose();
      archiveSuggested = Boolean(result?.archiveSuggested);
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
    if (archiveSuggested) void requestArchiveConfirmation();
  };

  const requestArchiveConfirmation = async () => {
    if (mutationRef.current || writesBlocked) return;
    setLifecycleConfirm(true);
    setArchivePreview({ loading: true, error: "", affectedEntries: [] });
    try {
      const preview = await onArchivePreview?.(streamer);
      if (!preview) throw new Error("未能取得归档影响预览");
      setArchivePreview({
        loading: false,
        error: "",
        affectedEntries: Array.isArray(preview.affectedEntries)
          ? preview.affectedEntries
          : [],
      });
    } catch (error) {
      setArchivePreview({
        loading: false,
        error: String(error?.message || "无法核对未来排班，请重试。"),
        affectedEntries: [],
      });
    }
  };

  const handleArchive = async () => {
    if (mutationRef.current || writesBlocked) return;
    mutationRef.current = true;
    setSaving(true);
    try {
      const archived = await onArchive(streamer);
      if (archived) {
        setLifecycleConfirm(false);
        setArchivePreview(null);
      }
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  const handleRestore = async () => {
    if (mutationRef.current || writesBlocked) return;
    mutationRef.current = true;
    setSaving(true);
    try {
      await onRestore(streamer);
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  const refreshConflictReview = async () => {
    const refreshed = await onRefresh?.();
    if (refreshed) setConflictReview({ status: "review", resolved: {} });
  };

  const resolveConflict = (field, choice) => {
    if (choice === "latest") field.applyLatest();
    setConflictReview((current) => ({
      ...current,
      resolved: { ...current?.resolved, [field.key]: choice },
    }));
  };

  const isArchived = !subject.isActive;
  const archiveAffectedEntries = Array.isArray(archivePreview?.affectedEntries)
    ? archivePreview.affectedEntries
    : [];
  const archiveAffectedDates = [
    ...new Set(
      archiveAffectedEntries
        .map((entry) => String(entry.scheduleDate || ""))
        .filter(Boolean)
    ),
  ];
  const roomInUseDates = [
    ...new Set(
      roomInUseEntries
        .map((entry) => String(entry.scheduleDate || ""))
        .filter(Boolean)
    ),
  ];

  return (
    <div className={embedded ? "relative min-h-0" : "fixed inset-0 z-50 flex justify-end"}>
      {!embedded ? (
        <button
          type="button"
          className="absolute inset-0 bg-black/25"
          aria-label="关闭主播编辑"
          onClick={requestClose}
        />
      ) : null}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal={embedded ? undefined : "true"}
        aria-labelledby="streamer-edit-title"
        tabIndex={-1}
        className={`relative flex w-full flex-col border-ed-border bg-ed-surface ${
          embedded
            ? "h-full min-h-0 border-0 shadow-none"
            : "z-10 h-full max-w-xl border-l shadow-xl"
        }`}
      >
        <header className="border-b border-ed-border px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ed-muted">
                {isNew ? "新建主播" : "主播档案"}
              </p>
              <h2
                id="streamer-edit-title"
                className="mt-1 truncate text-xl font-bold text-ed-ink"
                title={isNew ? "新增主播" : subject.name}
              >
                {isNew ? "新增主播" : subject.name}
              </h2>
              {!isNew ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <StatusBadge streamer={draftStreamer} showRoster={false} />
                  <RosterStatePill streamer={draftStreamer} />
                </div>
              ) : null}
              {!isNew && detailHref ? (
                <Link
                  to={detailHref}
                  className="mt-3 inline-flex text-xs font-medium text-ed-primary hover:underline"
                >
                  查看历史详情
                </Link>
              ) : null}
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="rounded-lg p-2 text-ed-muted transition hover:bg-ed-surface-soft hover:text-ed-ink"
              aria-label="关闭编辑抽屉"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {!isNew ? (
            <div className="mt-3">
              <AttentionBadges reasons={reasons} />
            </div>
          ) : null}
        </header>
        {!isNew ? (
          <section className="border-b border-ed-border bg-ed-surface-soft px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-ed-ink">人员生命周期</p>
              <p className="mt-1 text-xs text-ed-muted">
                {isArchived
                  ? "已归档，不会进入新的排班候选；恢复不会修改已有历史引用。"
                  : "归档会移出新的排班候选；已有历史和未来引用会保留可追溯记录。"}
              </p>
            </div>
            {isArchived ? (
              <button
                type="button"
                onClick={handleRestore}
                disabled={saving || writesBlocked}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-primary/35 bg-ed-surface px-3 text-sm font-medium text-ed-primary hover:bg-ed-primary/10 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                恢复录用
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void requestArchiveConfirmation()}
                disabled={saving || writesBlocked}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-warning/45 bg-ed-surface px-3 text-sm font-medium text-ed-warning hover:bg-ed-warning-soft disabled:opacity-50"
              >
                <Archive className="h-4 w-4" />
                归档主播
              </button>
            )}
          </div>
          {lifecycleConfirm && !isArchived && (
            <div className="mt-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft p-3 text-sm text-ed-warning">
              {archivePreview?.loading ? (
                <p role="status">正在核对未来排班，请稍候…</p>
              ) : archivePreview?.error ? (
                <div>
                  <p role="alert">{archivePreview.error}</p>
                  <button type="button" onClick={() => void requestArchiveConfirmation()} disabled={saving || writesBlocked} className="mt-2 rounded-md border border-current/35 bg-ed-surface px-3 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft">重新核对</button>
                </div>
              ) : (
                <div>
                  <p>
                    确认归档后，主播将立即移出新排班候选；未来已关联的班次不会被删除，
                    {archiveAffectedEntries.length
                      ? `共 ${archiveAffectedEntries.length} 条会标记为“主播已归档”，等待恢复或重新排班。`
                      : "当前没有未来已关联班次。"}
                  </p>
                  {archiveAffectedDates.length > 0 ? (
                    <p className="mt-2 text-xs text-ed-ink-soft">
                      受影响日期：{archiveAffectedDates.join("、")}
                    </p>
                  ) : null}
                </div>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => setLifecycleConfirm(false)} disabled={saving || writesBlocked} className="rounded-md border border-current/35 bg-ed-surface px-3 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft">取消</button>
                <button type="button" onClick={handleArchive} disabled={saving || writesBlocked || archivePreview?.loading || archivePreview?.error} className="rounded-md bg-ed-warning px-3 py-2 text-sm font-medium text-ed-surface disabled:opacity-50">{saving ? "归档中…" : "归档并标记待处理"}</button>
              </div>
            </div>
          )}
          {onDelete ? (
            <details className="mt-3 border-t border-ed-border pt-3">
              <summary className="cursor-pointer text-xs font-medium text-ed-muted hover:text-ed-ink">
                更多操作
              </summary>
              <p className="mt-2 text-xs text-ed-muted">
                仅未被排班引用的主播可以永久删除；如仍有引用，系统会保留档案并引导改为归档。
              </p>
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving || writesBlocked}
                className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-danger/35 bg-ed-surface px-3 text-sm font-medium text-ed-danger hover:bg-ed-danger-soft disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                永久删除
              </button>
            </details>
          ) : null}
          </section>
        ) : null}
        {conflictReview ? (
          <section className="border-b border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm">
            <p className="font-medium text-ed-warning">档案已被其他人更新</p>
            {conflictReview.status === "needs_refresh" ? (
              <>
                <p className="mt-1 text-xs text-ed-ink-soft">
                  本地草稿仍在。刷新后逐字段核对，系统不会自动覆盖最新资料。
                </p>
                <button
                  type="button"
                  onClick={refreshConflictReview}
                  disabled={saving}
                  className="mt-3 h-9 rounded-md border border-ed-warning/45 bg-ed-surface px-3 text-sm font-medium text-ed-warning hover:bg-ed-warning-soft disabled:opacity-50"
                >
                  刷新并开始核对
                </button>
              </>
            ) : conflictFields.length ? (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-ed-ink-soft">
                  请为 {unresolvedConflictCount} 个差异字段选择保留本地修改或采用最新值。
                </p>
                {conflictFields.map((field) => (
                  <div key={field.key} className="rounded-lg border border-ed-warning/25 bg-ed-surface p-3">
                    <p className="font-medium text-ed-ink">{field.label}</p>
                    <p className="mt-1 text-xs text-ed-muted">我的修改：{field.localLabel}</p>
                    <p className="mt-1 text-xs text-ed-muted">最新值：{field.latestLabel}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => resolveConflict(field, "local")}
                        className={`h-8 rounded-md border px-2.5 text-xs font-medium ${
                          conflictReview.resolved?.[field.key] === "local"
                            ? "border-ed-primary bg-ed-primary text-ed-surface"
                            : "border-ed-border bg-ed-surface text-ed-ink-soft hover:bg-ed-surface-soft"
                        }`}
                      >
                        保留我的修改
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveConflict(field, "latest")}
                        className={`h-8 rounded-md border px-2.5 text-xs font-medium ${
                          conflictReview.resolved?.[field.key] === "latest"
                            ? "border-ed-primary bg-ed-primary text-ed-surface"
                            : "border-ed-border bg-ed-surface text-ed-ink-soft hover:bg-ed-surface-soft"
                        }`}
                      >
                        采用最新值
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-ed-ink-soft">刷新后的资料与本地草稿没有字段差异，可重新保存。</p>
            )}
          </section>
        ) : null}
        {writesBlocked ? (
          <section className="border-b border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm text-ed-warning">
            刷新失败，当前列表可能不是最新状态。重新读取成功前，新增、保存和生命周期操作均已暂停。
          </section>
        ) : null}
        {roomInUseEntries.length > 0 ? (
          <section className="border-b border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm text-ed-warning">
            <p className="font-medium">暂不能移除该直播间归属</p>
            <p className="mt-1 text-xs text-ed-ink-soft">
              受影响条目：{roomInUseEntries.length} 条未来排班。受影响日期：{roomInUseDates.join("、")}。
            </p>
            <button
              type="button"
              onClick={() => onResolveRoomInUse?.(roomInUseEntries)}
              className="mt-3 h-9 rounded-md border border-ed-warning/45 bg-ed-surface px-3 text-sm font-medium text-ed-warning hover:bg-ed-warning-soft"
            >
              去处理关联排班
            </button>
          </section>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <StreamerEditorForm
            draft={draft}
            nameInputRef={initialFocusRef}
            rooms={rooms}
            saving={saving}
            onSubmit={handleSubmit}
            onCancel={requestClose}
            saveBlocked={
              conflictReview?.status === "needs_refresh" ||
              unresolvedConflictCount > 0 ||
              writesBlocked
            }
            drawer
          />
        </div>
        {leavePromptOpen ? (
          <div className="absolute inset-0 z-20 flex items-end bg-ed-ink/30 p-4 sm:items-center sm:justify-center">
            <section
              role="alertdialog"
              aria-modal="true"
              aria-label="未保存主播修改"
              className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-4 shadow-xl"
            >
              <h3 className="text-base font-semibold text-ed-ink">保留未保存修改？</h3>
              <p className="mt-2 text-sm text-ed-ink-soft">
                当前主播配置尚未保存。保存后再关闭，或明确放弃本次修改。
              </p>
              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setLeavePromptOpen(false)}
                  className="h-10 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink-soft hover:bg-ed-surface-soft"
                >
                  继续编辑
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 text-sm font-medium text-ed-danger hover:bg-ed-danger-soft"
                >
                  放弃修改
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLeavePromptOpen(false);
                    drawerRef.current?.querySelector("form")?.requestSubmit();
                  }}
                  disabled={!draft.roomIds.length || saving}
                  className="h-10 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
                >
                  {saving ? "保存中…" : "保存并关闭"}
                </button>
              </div>
            </section>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function streamerConflictFields(draft, latest) {
  const normalizedLatestRoomIds = Array.isArray(latest.roomIds)
    ? latest.roomIds.map(Number).filter(Number.isSafeInteger).sort((left, right) => left - right)
    : [];
  const normalizedDraftRoomIds = [...draft.roomIds].sort((left, right) => left - right);
  const fields = [
    {
      key: "name",
      label: "主播姓名",
      localLabel: draft.name || "未填写",
      latestLabel: latest.name || "未填写",
      different: draft.name !== latest.name,
      applyLatest: () => draft.setName(latest.name || ""),
    },
    {
      key: "cooperationStatus",
      label: "合作阶段",
      localLabel: draft.cooperationStatus || "未填写",
      latestLabel: latest.cooperationStatus || "未填写",
      different: draft.cooperationStatus !== latest.cooperationStatus,
      applyLatest: () => draft.setCooperationStatus(latest.cooperationStatus || "trialing"),
    },
    {
      key: "roomIds",
      label: "可排班直播间",
      localLabel: normalizedDraftRoomIds.join("、") || "未选择",
      latestLabel: normalizedLatestRoomIds.join("、") || "未选择",
      different: normalizedDraftRoomIds.join(",") !== normalizedLatestRoomIds.join(","),
      applyLatest: () => draft.setRoomIds(normalizedLatestRoomIds),
    },
    {
      key: "notes",
      label: "人员备注",
      localLabel: draft.notes || "未填写",
      latestLabel: latest.notes || "未填写",
      different: draft.notes !== (latest.notes || ""),
      applyLatest: () => draft.setNotes(latest.notes || ""),
    },
  ];
  return fields.filter((field) => field.different);
}

function StreamerEditorForm({
  draft,
  nameInputRef,
  rooms,
  saving,
  onSubmit,
  onCancel,
  saveBlocked = false,
  dense = false,
  drawer = false,
}) {
  return (
    <form
      onSubmit={onSubmit}
      className={
        drawer
          ? "flex min-h-full flex-col"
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
              const selected = draft.roomIds.includes(Number(room.slotIndex));
              return (
                <button
                  key={room.slotIndex}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => draft.toggleRoom(room.slotIndex)}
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
          {!draft.roomIds.length && (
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
      </div>

        <div
          className={
            drawer
              ? "sticky bottom-0 z-10 mt-auto -mx-4 flex flex-wrap gap-2 border-t border-ed-border bg-ed-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4"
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
            disabled={!draft.roomIds.length || saving || saveBlocked}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
          >
            <Save className="h-4 w-4" />
            {saving ? "保存中" : saveBlocked ? "请先核对冲突" : "保存"}
          </button>
        </div>
    </form>
  );
}
