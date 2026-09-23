import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, RotateCcw, Save, Trash2, X } from "lucide-react";
import { apiErrorCode } from "@/lib/api-recovery";
import { attentionReasons } from "@/streamers/lib/roster";
import { useStreamerDraft } from "@/streamers/hooks/useStreamerDraft";
import { lifecyclePayload, stageChangeContext, stageChangeError } from "@/streamers/lib/lifecycle-client";
import { buildHistoryCorrectionCommand, createHistoryCorrectionBase, historyCorrectionChanges, prepareHistoryCorrectionReview, resolveHistoryCorrectionReview } from "@/streamers/lib/history-correction";
import { StreamerHistoryCorrection } from "@/streamers/components/StreamerHistoryCorrection";
import {
  AttentionBadges,
  CooperationStatusSelect,
  RosterStatePill,
  StatusBadge,
} from "@/streamers/components/StreamerStatusBadges";

const NEW_STREAMER = {
  id: null,
  name: "",
  productIds: [],
  stage: "",
  startDate: "",
  notes: "",
  isActive: true,
  revision: null,
};

export function StreamerEditDrawer({
  streamer,
  products = [],
  createPending = null,
  createBlocked = false,
  onRetryCreation,
  creationError = "",
  onClose,
  isNew = false,
  onCreate,
  onUpdate,
  onDelete,
  onLifecycle,
  onLifecycleDetail,
  onArchivePreview,
  lifecycle,
  onLifecycleEditingChange,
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
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [lifecycleConfirm, setLifecycleConfirm] = useState(false);
  const [archivePreview, setArchivePreview] = useState(null);
  const [lifecycleDraft, setLifecycleDraft] = useState(null);
  const [lifecycleError, setLifecycleError] = useState("");
  const [currentStage, setCurrentStage] = useState(null);
  const [history, setHistory] = useState(null);
  const lifecycleReadRef = useRef(0);
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);
  const [conflictReview, setConflictReview] = useState(null);
  const [roomInUseEntries, setRoomInUseEntries] = useState([]);
  const subject = isNew ? { ...NEW_STREAMER, ...createPending?.body } : streamer || NEW_STREAMER;
  const subjectRef = useRef(subject);
  subjectRef.current = subject;
  const draft = useStreamerDraft(subject);
  const pendingLifecycle = Number(lifecycle?.pending?.body.streamerId) === Number(subject.id) ? lifecycle.pending : null;
  const stageError = lifecycleDraft?.action === "change_stage" && !pendingLifecycle
    ? stageChangeError(lifecycleDraft, currentStage) : "";
  let historyCommand = null, historyError = "";
  if (lifecycleDraft?.action === "correct_history" && !pendingLifecycle) {
    try {
      if (!history?.base) throw new Error("请先选择要更正的合作段。");
      historyCommand = buildHistoryCorrectionCommand(history.base, history.edited, lifecycleDraft.reason);
    } catch (error) { historyError = error.message; }
  }
  const historyBlocked = lifecycleDraft?.action === "correct_history" && !pendingLifecycle &&
    (!historyCommand || !history?.acknowledged || history?.loading || Boolean(history?.review));
  const drawerRef = useRef(null);
  const initialFocusRef = useRef(null);
  const mutationRef = useRef(false);
  const requestCloseRef = useRef(() => {});
  const handledSaveRequestRef = useRef(0);

  const draftStreamer = {
    ...subject,
    productIds: draft.productIds,
  };
  const reasons = isNew ? [] : attentionReasons(draftStreamer, products);
  const recoveringCreation = isNew && Boolean(createPending);
  // Reconcile an immutable original request even if its product is no longer in the catalog.
  // New writes are still validated by the server; a confirmed receipt only reads the current row.
  const productsValid = recoveringCreation || (draft.productIds.length > 0 &&
    draft.productIds.every(id => products.some(product => Number(product.id) === id)));
  const creationValid = !isNew || (["trialing", "part_time", "full_time"].includes(draft.stage) && Boolean(draft.startDate));
  const conflictFields = conflictReview?.status === "review"
    ? streamerConflictFields(draft, subject, products)
    : [];
  const unresolvedConflictCount = conflictFields.filter(
    (field) => conflictReview?.resolved?.[field.key]?.signature !== JSON.stringify([field.localLabel, field.latestLabel])
  ).length;
  const reviewBlocked = conflictReview?.status === "needs_refresh" || unresolvedConflictCount > 0 ||
    (draft.hasNewerVersion && (conflictReview?.status !== "review" ||
      String(conflictReview.revision) !== String(subject.revision)));

  useEffect(() => { setConflictReview(null); }, [subject.id]);
  useEffect(() => {
    lifecycleReadRef.current++;
    setHistory(null);
    setLifecycleConfirm(false); setLifecycleDraft(null); setArchivePreview(null); setLifecycleError(""); setCurrentStage(null);
    return () => { lifecycleReadRef.current++; };
  }, [subject.id]);
  useEffect(() => {
    if (pendingLifecycle) {
      setLifecycleConfirm(true); setLifecycleDraft(pendingLifecycle.body);
    }
  }, [pendingLifecycle?.requestId]);
  useEffect(() => {
    onLifecycleEditingChange?.(lifecycleConfirm || Boolean(pendingLifecycle));
    return () => onLifecycleEditingChange?.(false);
  }, [lifecycleConfirm, Boolean(pendingLifecycle), onLifecycleEditingChange]);
  useEffect(() => {
    if (draft.hasNewerVersion && draft.isDirty) {
      setConflictReview(review => review?.status === "review" && review.revision === subject.revision
        ? review : { status: "review", revision: subject.revision, resolved: {} });
    } else if (!draft.hasNewerVersion && !draft.isDirty) {
      setConflictReview((review) => review?.status === "review" ? null : review);
    }
  }, [subject.id, subject.revision, draft.hasNewerVersion, draft.isDirty]);
  const requestClose = () => {
    if (saving || createPending || lifecycleConfirm || pendingLifecycle) return;
    if (draft.isDirty) {
      setLeavePromptOpen(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    requestCloseRef.current = requestClose;
  }, [draft.isDirty, onClose, saving, createPending, lifecycleConfirm, pendingLifecycle]);

  useEffect(() => {
    onDirtyChange?.(draft.isDirty);
    return () => onDirtyChange?.(false);
  }, [draft.isDirty, onDirtyChange]);

  useEffect(() => {
    if (
      !saveRequest ||
      saveRequest === handledSaveRequestRef.current ||
      saving ||
      !productsValid || !creationValid
    ) return;
    handledSaveRequestRef.current = saveRequest;
    drawerRef.current?.querySelector("form")?.requestSubmit();
  }, [productsValid, creationValid, saveRequest, saving]);

  useEffect(() => {
    if (!discardRequest) return;
    draft.resetDraft();
    setConflictReview(null);
  }, [discardRequest]);

  useEffect(() => {
    setRoomInUseEntries([]);
  }, [draft.productIds.join(",")]);

  useEffect(() => {
    const previousActiveElement = document.activeElement;
    const focusFrame = window.requestAnimationFrame(() => {
      const target = initialFocusRef.current;
      const activeElement = document.activeElement;
      // A delayed initial focus must not interrupt a field the user already chose.
      if (!target?.getClientRects().length || target.disabled) return;
      if (activeElement !== previousActiveElement && activeElement !== document.body) return;
      target.focus();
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
    if (isNew && createBlocked) return;
    if (!productsValid || !creationValid || mutationRef.current || writesBlocked || reviewBlocked || lifecycleConfirm || pendingLifecycle) return;
    const submitted = draft.hasNewerVersion
      ? draft.rebaseReviewedVersion(conflictReview?.revision) : draft.payload();
    if (!submitted) return;
    mutationRef.current = true;
    setSaving(true);
    setSaveError("");
    setRoomInUseEntries([]);
    try {
      if (isNew) {
        const saved = await onCreate?.(submitted);
        if (!saved?.id) throw new Error("未收到当前主播档案，不能确认新增成功。");
      } else {
        const saved = await onUpdate(subject.id, submitted);
        if (subjectRef.current.id !== subject.id) return;
        if (!draft.markSaved(saved, submitted)) return;
        setConflictReview(null);
      }
      const continuedNavigation = onSaveComplete?.();
      if (!embedded && !continuedNavigation) onClose();
    } catch (error) {
      if (subjectRef.current.id !== subject.id) return;
      if (!isNew && apiErrorCode(error) === "REVISION_CONFLICT") {
        setConflictReview({ status: "needs_refresh", resolved: {} });
        return;
      }
      if (!isNew && ["STREAMER_ROOM_IN_USE", "SCHEDULE_PRODUCT_CONFLICT"].includes(apiErrorCode(error))) {
        const entries = error?.details?.entries || error?.data?.details?.entries;
        setRoomInUseEntries(Array.isArray(entries) ? entries : []);
        return;
      }
      setSaveError(error?.message || "保存失败，草稿已保留。");
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (mutationRef.current || writesBlocked) return;
    if (lifecycleConfirm || pendingLifecycle) return;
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

  const cancelLifecycle = () => {
    if (saving || pendingLifecycle) return;
    lifecycleReadRef.current++;
    setHistory(null);
    setLifecycleConfirm(false); setLifecycleDraft(null); setArchivePreview(null); setLifecycleError(""); setCurrentStage(null);
  };
  const requestLifecycle = async action => {
    if (mutationRef.current || writesBlocked || pendingLifecycle || !lifecycle?.ready) return;
    if (draft.isDirty) { setSaveError("请先保存或放弃基本资料修改，再进行生命周期操作。"); return; }
    const target = subject.id, sequence = ++lifecycleReadRef.current;
    setHistory(null);
    setLifecycleConfirm(true); setLifecycleDraft(null); setArchivePreview(null); setLifecycleError(""); setCurrentStage(null);
    try {
      const detail = await onLifecycleDetail(subject);
      if (sequence !== lifecycleReadRef.current || subjectRef.current.id !== target) return;
      const current = detail.streamer;
      if (action !== "correct_history" && ["end_cooperation", "change_stage"].includes(action) !== current.isActive) throw new Error("档案状态已变化，请取消并刷新列表。");
      const command = { streamerId: Number(target), action, expectedRevision: current.revision, reason: "" };
      if (action === "correct_history") {
        setHistory({ detail, base: null, edited: null, review: null, choices: {}, acknowledged: false, loading: false });
      } else if (action === "end_cooperation") {
        const period = detail.cooperationPeriods.find(row => row.id === detail.currentCooperationId && row.state === "open");
        if (!period) throw new Error("缺少明确的当前合作段，请先核对合作历程；不能猜测日期。");
        Object.assign(command, { cooperationId: period.id, endDate: "", endType: "cooperation_ended" });
      } else if (action === "change_stage") {
        const context = stageChangeContext(detail);
        setCurrentStage(context);
        Object.assign(command, { cooperationId: context.cooperationId, stage: "", effectiveDate: "" });
      } else if (action === "resume_cooperation") {
        Object.assign(command, { startDate: "", stage: "", productIds: [...(current.productIds || [])] });
      } else {
        const latest = detail.lifecycleOperations[0];
        if (latest?.action !== "end_cooperation") throw new Error("最近操作不是结束合作，不能快捷撤销；请核对合作历程。");
        command.targetOperationId = latest.operationId;
      }
      setLifecycleDraft(command);
    } catch (error) {
      if (sequence === lifecycleReadRef.current) setLifecycleError(error.message || "合作历程读取失败，请取消后重试。");
    }
  };
  const requestArchiveConfirmation = () => requestLifecycle("end_cooperation");
  const changeLifecycleField = (key, value) => {
    if (pendingLifecycle || saving) return;
    lifecycleReadRef.current++;
    setLifecycleDraft(previous => ({ ...previous, [key]: value }));
    setHistory(previous => previous ? { ...previous, acknowledged: false } : previous);
    setArchivePreview(null); setLifecycleError("");
  };
  const selectHistory = cooperationId => {
    if (pendingLifecycle || saving || history?.loading || history?.review) return;
    if (historyCorrectionChanges(history?.base, history?.edited).length &&
        !window.confirm("切换合作段将放弃当前尚未提交的历史修改，是否继续？")) return;
    lifecycleReadRef.current++;
    setLifecycleError("");
    try {
      const base = createHistoryCorrectionBase(history.detail, cooperationId);
      setHistory(previous => ({ ...previous, base, edited: structuredClone(base), review: null, choices: {}, acknowledged: false }));
    } catch (error) { setLifecycleError(error.message); }
  };
  const changeHistory = (stagePeriodId, key, value) => {
    if (pendingLifecycle || saving || history?.loading || history?.review) return;
    lifecycleReadRef.current++;
    setHistory(previous => {
      const edited = structuredClone(previous.edited);
      const row = stagePeriodId ? edited.stages.find(item => item.stagePeriodId === stagePeriodId) : edited.cooperation;
      row[key] = value;
      return { ...previous, edited, acknowledged: false };
    });
    setLifecycleError("");
  };
  const reloadHistory = async () => {
    if (pendingLifecycle || saving || !history?.base || history.loading) return;
    const target = subject.id, sequence = ++lifecycleReadRef.current;
    setHistory(previous => ({ ...previous, loading: true, acknowledged: false }));
    setLifecycleError("");
    try {
      const detail = await onLifecycleDetail(subject);
      if (sequence !== lifecycleReadRef.current || subjectRef.current.id !== target) return;
      const review = prepareHistoryCorrectionReview(history.base, history.edited, detail);
      setHistory(previous => ({ ...previous, detail, review, choices: {}, loading: false }));
    } catch (error) {
      if (sequence !== lifecycleReadRef.current) return;
      setHistory(previous => ({ ...previous, loading: false }));
      setLifecycleError(error.message || "最新历程读取失败，原草稿保留。");
    }
  };
  const applyHistoryReview = () => {
    if (pendingLifecycle || saving || !history?.review) return;
    try {
      const edited = resolveHistoryCorrectionReview(history.review, history.choices);
      setHistory(previous => ({ ...previous, base: previous.review.base, edited, review: null, choices: {}, acknowledged: false }));
      setLifecycleDraft(previous => ({ ...previous, expectedRevision: history.review.base.expectedRevision }));
      setLifecycleError("");
    } catch (error) { setLifecycleError(error.message); }
  };
  const checkArchivePreview = async () => {
    if (!lifecycleDraft || pendingLifecycle || saving) return;
    const sequence = ++lifecycleReadRef.current;
    setArchivePreview({ loading: true }); setLifecycleError("");
    try {
      const command = lifecyclePayload(lifecycleDraft);
      const preview = await onArchivePreview(command);
      if (sequence === lifecycleReadRef.current) setArchivePreview({ ...preview, loading: false });
    } catch (error) {
      if (sequence === lifecycleReadRef.current) setArchivePreview({ loading: false, error: error.message || "预览失败，请重新核对。" });
    }
  };
  const handleLifecycleSubmit = async () => {
    if (mutationRef.current || writesBlocked || !lifecycle?.ready || stageError || historyBlocked) return;
    if (!pendingLifecycle && lifecycleDraft?.action === "end_cooperation" &&
        (!archivePreview || archivePreview.loading || archivePreview.error || archivePreview.conflicts?.length)) return;
    mutationRef.current = true; setSaving(true); setLifecycleError("");
    try {
      const saved = await onLifecycle(pendingLifecycle?.body || historyCommand || lifecyclePayload(lifecycleDraft));
      if (!saved?.id) throw new Error("未读回当前档案，不能确认操作成功。");
      setLifecycleConfirm(false); setLifecycleDraft(null); setArchivePreview(null);
      setHistory(null);
    } catch (error) {
      setLifecycleError(error.message || "保存失败，请保留原请求核对。");
      if (apiErrorCode(error) === "STREAMER_END_DATE_CONFLICT") {
        const evidence = error.details || error.data?.details;
        setArchivePreview({ ...archivePreview, conflicts: evidence?.conflicts || [], error: "实际直播记录已变化，请重新核对结束日期。" });
      }
    } finally { mutationRef.current = false; setSaving(false); }
  };

  const refreshConflictReview = async () => {
    const refreshed = await onRefresh?.();
    if (refreshed && subjectRef.current.id === subject.id) {
      setConflictReview({ status: "review", revision: subjectRef.current.revision, resolved: {} });
    }
  };

  const resolveConflict = (field, choice) => {
    if (choice === "latest") field.applyLatest();
    setConflictReview((current) => ({
      ...current,
      revision: subject.revision,
      resolved: { ...(current?.revision === subject.revision ? current.resolved : {}), [field.key]: {
        choice, signature: JSON.stringify([field.localLabel, field.latestLabel]),
      } },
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
          <section className="max-h-[65dvh] shrink-0 overflow-y-auto border-b border-ed-border bg-ed-surface-soft px-4 py-3">
          <div className="space-y-2">
            <p className="text-sm font-medium text-ed-ink">人员生命周期</p>
            <p className="text-xs text-ed-muted">结束合作会立即归档；历史与未来排班保留，等待恢复或重新排班。再次合作会新建合作段，撤销归档恢复原段。</p>
            {!lifecycleConfirm ? <div className="flex flex-wrap gap-2">
              {isArchived ? <>
                <button type="button" disabled={saving || writesBlocked || draft.isDirty || !lifecycle?.ready} onClick={() => requestLifecycle("resume_cooperation")} className="min-h-11 rounded-md border border-ed-border px-3 text-sm disabled:opacity-50"><RotateCcw className="mr-1 inline h-4 w-4" />再次合作</button>
                <button type="button" disabled={saving || writesBlocked || draft.isDirty || !lifecycle?.ready} onClick={() => requestLifecycle("undo_archive")} className="min-h-11 rounded-md border border-ed-border px-3 text-sm disabled:opacity-50">撤销最近归档</button>
              </> : <>
                <button type="button" disabled={saving || writesBlocked || draft.isDirty || !lifecycle?.ready} onClick={() => requestLifecycle("change_stage")} className="min-h-11 rounded-md border border-ed-border px-3 text-sm disabled:opacity-50">变更合作阶段</button>
                <button type="button" disabled={saving || writesBlocked || draft.isDirty || !lifecycle?.ready} onClick={requestArchiveConfirmation} className="min-h-11 rounded-md border border-ed-warning/45 px-3 text-sm text-ed-warning disabled:opacity-50"><Archive className="mr-1 inline h-4 w-4" />归档主播</button>
              </>}
              <button type="button" disabled={saving || writesBlocked || draft.isDirty || !lifecycle?.ready} onClick={() => requestLifecycle("correct_history")} className="min-h-11 rounded-md border border-ed-border px-3 text-sm disabled:opacity-50">更正合作历史</button>
            </div> : null}
            {draft.isDirty ? <p className="text-xs text-ed-warning">请先保存或放弃基本资料修改，再操作生命周期。</p> : null}
            {lifecycle && !lifecycle.ready ? <div role="status" className="text-xs text-ed-warning">
              <p>{lifecycle.error || "正在核对生命周期请求所属员工…"}</p>
              {lifecycle.error ? <button type="button" className="min-h-11 underline" onClick={lifecycle.refresh}>重试核对生命周期请求</button> : null}
            </div> : null}
          </div>
          {lifecycleConfirm ? <div data-lifecycle-editor className="mt-3 space-y-3 border-t border-ed-border pt-3 text-sm">
            {!lifecycleDraft && !lifecycleError ? <p role="status">正在读取合作历程…</p> : null}
            {lifecycleDraft ? <>
              <p className="font-medium">{({ correct_history: "更正合作历史", change_stage: "变更合作阶段", end_cooperation: "结束合作并归档", resume_cooperation: "登记再次合作", undo_archive: "撤销最近一次归档" })[lifecycleDraft.action]}</p>
              <fieldset disabled={saving || Boolean(pendingLifecycle) || history?.loading} className="space-y-3 disabled:opacity-70">
                {lifecycleDraft.action === "correct_history" ? <StreamerHistoryCorrection {...history} pending={pendingLifecycle?.body}
                  onSelect={selectHistory} onChange={changeHistory} onReload={reloadHistory} onApplyReview={applyHistoryReview}
                  onChoice={(key, choice) => setHistory(previous => ({ ...previous, choices: { ...previous.choices, [key]: choice } }))}
                  disabled={saving || Boolean(pendingLifecycle) || history?.loading} error={historyError}
                  acknowledged={Boolean(history?.acknowledged)} onAcknowledge={acknowledged => setHistory(previous => ({ ...previous, acknowledged }))} /> : null}
                {lifecycleDraft.action === "end_cooperation" ? <>
                  <p className="text-xs text-ed-muted">合作段 #{lifecycleDraft.cooperationId} · 基准版本 {lifecycleDraft.expectedRevision}</p>
                  <label className="block">最后合作日<input aria-label="最后合作日" type="date" value={lifecycleDraft.endDate} onChange={event => changeLifecycleField("endDate", event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-ed-border bg-ed-surface px-2" /></label>
                  <label className="block">结束类型<select aria-label="结束类型" value={lifecycleDraft.endType} onChange={event => changeLifecycleField("endType", event.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-ed-border bg-ed-surface px-2"><option value="cooperation_ended">结束合作</option><option value="trial_abandoned">试播不录用</option></select></label>
                </> : null}
                {lifecycleDraft.action === "change_stage" ? <>
                  <p className="text-xs text-ed-muted">合作段 #{lifecycleDraft.cooperationId} · 基准版本 {lifecycleDraft.expectedRevision}</p>
                  {currentStage && !pendingLifecycle ? <p className="text-xs text-ed-muted">当前阶段：{({ trialing: "试播", part_time: "兼职", full_time: "全职" })[currentStage.stage]} · 开始日 {currentStage.startDate}</p> : null}
                  <label className="block">新合作阶段<select aria-label="新合作阶段" value={lifecycleDraft.stage} onChange={event => changeLifecycleField("stage", event.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-ed-border bg-ed-surface px-2"><option value="">请选择新阶段</option><option value="trialing">试播</option><option value="part_time">兼职</option><option value="full_time">全职</option></select></label>
                  <label className="block">阶段生效日期<input aria-label="阶段生效日期" type="date" value={lifecycleDraft.effectiveDate} onChange={event => changeLifecycleField("effectiveDate", event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-ed-border bg-ed-surface px-2" /></label>
                  <p className="text-xs text-ed-muted">新阶段从生效当天开始，上一阶段截至前一天；不改已有直播数据单。</p>
                  {stageError ? <p role="status" className="text-xs text-ed-warning">{stageError}</p> : null}
                </> : null}
                {lifecycleDraft.action === "resume_cooperation" ? <>
                  <label className="block">再次合作开始日<input aria-label="再次合作开始日" type="date" value={lifecycleDraft.startDate} onChange={event => changeLifecycleField("startDate", event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-ed-border bg-ed-surface px-2" /></label>
                  <label className="block">再次合作阶段<select aria-label="再次合作阶段" value={lifecycleDraft.stage} onChange={event => changeLifecycleField("stage", event.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-ed-border bg-ed-surface px-2"><option value="">请选择阶段</option><option value="trialing">试播</option><option value="part_time">兼职</option><option value="full_time">全职</option></select></label>
                  <fieldset><legend>本次归属品（可多选）</legend><div className="mt-1 flex flex-wrap gap-2">{products.map(product => <button key={product.id} type="button" aria-pressed={lifecycleDraft.productIds.includes(Number(product.id))} onClick={() => changeLifecycleField("productIds", lifecycleDraft.productIds.includes(Number(product.id)) ? lifecycleDraft.productIds.filter(id => id !== Number(product.id)) : [...lifecycleDraft.productIds, Number(product.id)])} className="min-h-11 rounded-md border border-ed-border px-3 aria-pressed:bg-ed-primary aria-pressed:text-ed-surface">{product.name}</button>)}</div></fieldset>
                  {lifecycleDraft.productIds.some(id => !products.some(product => Number(product.id) === id)) ? <p className="text-xs text-ed-warning">原归属品不在当前字典中；请取消并核对品配置，不会自动移除。</p> : null}
                </> : null}
                {lifecycleDraft.action === "undo_archive" ? <p className="text-xs text-ed-warning">仅撤销最近归档，恢复同一合作段；不改回后来更新的姓名、备注或归属品。</p> : null}
                <label className="block">操作原因<textarea aria-label="生命周期操作原因" value={lifecycleDraft.reason} onChange={event => changeLifecycleField("reason", event.target.value)} rows={2} className="mt-1 w-full rounded-md border border-ed-border bg-ed-surface p-2" /></label>
              </fieldset>
              {pendingLifecycle ? <div role="status" className="break-all text-xs text-ed-warning">
                <p>{pendingLifecycle.confirmed ? "已收到生命周期回执，重试只读取当前档案。" : "生命周期结果待核对；重试沿用原请求，不能换内容或取消。"}</p>
                <p>{pendingLifecycle.persistent ? "原请求保留在本标签页，请勿关闭标签页或清理浏览器数据。" : "原请求尚未持久保存，请勿刷新或离开。"}</p>
                <p>请求编号：{pendingLifecycle.requestId}</p>
              </div> : null}
              {lifecycleDraft.action === "end_cooperation" && !pendingLifecycle ? <div className="space-y-2">
                <button type="button" onClick={checkArchivePreview} disabled={saving || archivePreview?.loading || writesBlocked} className="min-h-11 rounded-md border border-ed-border px-3">核对归档影响</button>
                {archivePreview?.loading ? <p role="status">正在核对未来排班和实际直播日期…</p> : null}
                {archivePreview?.error ? <p role="alert" className="text-ed-danger">{archivePreview.error} 请重新核对。</p> : null}
                {archivePreview && !archivePreview.loading && !archivePreview.error ? <>
                  <p className="text-xs text-ed-muted">未来排班保留：{archiveAffectedEntries.length} 条。{archiveAffectedDates.length ? "受影响日期：" + archiveAffectedDates.join("、") : ""}</p>
                  {archivePreview.conflicts?.length ? <div role="alert" className="text-ed-danger"><p>存在晚于最后合作日的实际直播，请先核对：</p>{archivePreview.conflicts.map(row => <p key={row.liveSheetId}><Link className="underline" to={"/live-data?liveSheetId=" + row.liveSheetId}>数据单 #{row.liveSheetId}</Link> · {row.startDate}</p>)}</div> : <p className="text-xs text-ed-success">当前未发现结束日期冲突；提交时仍会再次核对。</p>}
                  {archivePreview.historyIssues?.length ? <p className="text-xs text-ed-warning">另有 {archivePreview.historyIssues.length} 条历史信息待核对，不能视为历史完整。</p> : null}
                </> : null}
              </div> : null}
              <button type="button" onClick={handleLifecycleSubmit} disabled={saving || writesBlocked || !lifecycle?.ready ||
                (!pendingLifecycle && (!lifecycleDraft.reason.trim() || Boolean(stageError) || historyBlocked ||
                 (lifecycleDraft.action === "end_cooperation" && (!archivePreview || archivePreview.loading || archivePreview.error || archivePreview.conflicts?.length)) ||
                 (lifecycleDraft.action === "resume_cooperation" && (!lifecycleDraft.startDate || !lifecycleDraft.stage || !lifecycleDraft.productIds.length || lifecycleDraft.productIds.some(id => !products.some(product => Number(product.id) === id))))))}
                className="min-h-11 w-full rounded-md bg-ed-primary px-3 font-medium text-ed-surface disabled:opacity-50">
                {saving ? "正在核对…" : pendingLifecycle ? "核对原生命周期请求" : lifecycleDraft.action === "correct_history" ? "确认历史更正" : lifecycleDraft.action === "change_stage" ? "确认变更阶段" : lifecycleDraft.action === "end_cooperation" ? "归档并标记待处理" : lifecycleDraft.action === "resume_cooperation" ? "确认再次合作" : "确认撤销归档"}
              </button>
            </> : null}
            {lifecycleError ? <p role="alert" className="break-words text-ed-danger">{lifecycleError}</p> : null}
            <button type="button" onClick={cancelLifecycle} disabled={saving || Boolean(pendingLifecycle)} className="min-h-11 rounded-md border border-ed-border px-3 disabled:opacity-50">取消生命周期操作</button>
          </div> : null}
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
                          conflictReview.resolved?.[field.key]?.choice === "local"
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
                          conflictReview.resolved?.[field.key]?.choice === "latest"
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
        {saveError ? <p role="alert" className="px-4 py-3 text-sm text-ed-danger">{saveError}</p> : null}
        {createPending ? (
          <section role="status" className="break-all border-b border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm">
            <p>{createPending.confirmed ? "已收到创建回执，待读取当前档案。再次保存只重试读取。" : "创建结果待核对；再次保存沿用原请求，不重复新增。"}</p>
            <p className="mt-1 text-xs">{createPending.persistent ? "原请求已保留在本标签页；刷新或站内返回可恢复。请勿关闭标签页或清理浏览器数据。" : "原请求尚未保存到本标签页，请勿刷新或离开。"}</p>
            <p className="mt-1 text-xs">请求编号：{createPending.requestId}</p>
          </section>
        ) : null}
        {isNew && createBlocked ? <section role="status" className="px-4 py-3 text-sm text-ed-warning">
          <p>{creationError || "正在核对原员工，暂不能发送创建请求。"}</p>
          {creationError ? <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" onClick={onRetryCreation} className="min-h-11 rounded-md border border-ed-border px-3">重试核对创建请求</button>
            <Link to="/login?returnPath=%2Fstreamers" className="inline-flex min-h-11 items-center underline">登录与退出</Link>
          </div> : null}
        </section> : null}
        {writesBlocked ? (
          <section className="border-b border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm text-ed-warning">
            刷新失败，当前列表可能不是最新状态。重新读取成功前，新增、保存和生命周期操作均已暂停。
          </section>
        ) : null}
        {roomInUseEntries.length > 0 ? (
          <section className="border-b border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm text-ed-warning">
            <p className="font-medium">暂不能修改该归属品</p>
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
            isNew={isNew}
            subject={subject}
            fieldsLocked={lifecycleConfirm || Boolean(pendingLifecycle) || (isNew && (saving || Boolean(createPending) || createBlocked))}
            recoveringCreation={recoveringCreation}
            blockedLabel={reviewBlocked ? "请先核对冲突" : "保存"}
            nameInputRef={initialFocusRef}
            products={products}
            saving={saving}
            onSubmit={handleSubmit}
            onCancel={requestClose}
            saveBlocked={
              reviewBlocked || !productsValid || !creationValid || (isNew && createBlocked) ||
              writesBlocked || lifecycleConfirm || Boolean(pendingLifecycle)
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
                  disabled={!productsValid || !creationValid || saving}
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

function streamerConflictFields(draft, latest, products) {
  const label = ids => [...ids].sort((a, b) => a - b)
    .map(id => products.find(product => Number(product.id) === Number(id))?.name || `品 #${id}`).join("、") || "未选择";
  return [
    { key: "name", label: "主播姓名", localLabel: draft.name || "未填写",
      latestLabel: latest.name || "未填写", different: draft.name !== (latest.name || ""),
      applyLatest: () => draft.setName(latest.name || "") },
    { key: "productIds", label: "归属品", localLabel: label(draft.productIds),
      latestLabel: label(latest.productIds || []),
      different: [...draft.productIds].sort().join(",") !== [...(latest.productIds || [])].sort().join(","),
      applyLatest: () => draft.setProductIds((latest.productIds || []).map(Number)) },
    { key: "notes", label: "人员备注", localLabel: draft.notes || "未填写",
      latestLabel: latest.notes || "未填写", different: draft.notes !== (latest.notes || ""),
      applyLatest: () => draft.setNotes(latest.notes || "") },
  ].filter(field => field.different);
}

function StreamerEditorForm({
  draft,
  isNew,
  subject,
  fieldsLocked,
  recoveringCreation = false,
  blockedLabel,
  nameInputRef,
  products,
  saving,
  onSubmit,
  onCancel,
  saveBlocked = false,
  dense = false,
  drawer = false,
}) {
  const missingProductIds = draft.productIds.filter(id => !products.some(product => Number(product.id) === id));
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
            disabled={fieldsLocked}
            value={draft.name}
            onChange={(e) => draft.setName(e.target.value)}
            maxLength={40}
            required
            className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>

        <div>
          <span className="mb-1 block text-xs text-ed-muted">归属品（可多选）</span>
          <div className="flex flex-wrap gap-2">
            {products.map((product) => {
              const selected = draft.productIds.includes(Number(product.id));
              return (
                <button
                  key={product.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={fieldsLocked}
                  onClick={() => draft.toggleProduct(product.id)}
                  className={`h-9 rounded-full border px-3 text-sm transition ${
                    selected
                      ? "border-ed-primary bg-ed-primary text-ed-surface"
                      : "border-ed-border bg-ed-surface text-ed-ink-soft hover:text-ed-ink"
                  }`}
                >
                  {product.name}
                </button>
              );
            })}
          </div>
          {!products.length ? <p className="text-xs text-ed-warning">暂无可用品，请先配置经营品或重新读取。</p> : null}
          {missingProductIds.length > 0 ? (
            <p role="alert" className="text-xs text-ed-warning">
              原归属品已不在可用字典中（ID：{missingProductIds.join("、")}）。
              {recoveringCreation
                ? "原品和请求编号保持不变；再次保存只核对原请求，已收到回执时只读取档案。若服务端仍拒绝，请保留请求编号人工核查，勿另建请求。"
                : "请刷新并核对后再保存。"}
            </p>
          ) : null}
          {!draft.productIds.length && (
            <p className="mt-1 text-xs text-ed-danger">至少选择一个归属品；未配置不代表全部品。</p>
          )}
        </div>

        <div className={drawer ? "grid gap-3" : "grid gap-2 sm:grid-cols-2"}>
          <div className={drawer ? "" : "sm:col-span-2"}>
            {isNew ? <>
              <CooperationStatusSelect value={draft.stage} onChange={draft.setStage}
                label="初始合作阶段" emptyLabel="请选择阶段" disabled={fieldsLocked} />
              <label className="mt-3 block text-sm">
                <span className="mb-1 block text-xs text-ed-muted">合作开始日期</span>
                <input type="date" required value={draft.startDate} disabled={fieldsLocked}
                  onChange={event => draft.setStartDate(event.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-ed-ink" />
              </label>
              <p className="mt-1 text-xs text-ed-muted">按已核实的合作开始日填写，不自动推算试播日期。</p>
            </> : <div>
              <span className="mb-1 block text-xs text-ed-muted">当前合作阶段</span>
              <StatusBadge streamer={subject} showRoster={false} />
              <p className="mt-1 text-xs text-ed-muted">基本资料保存不更改合作阶段或历史日期。</p>
            </div>}
          </div>
          <label className={`text-sm ${drawer ? "" : "sm:col-span-2"}`}>
            <span className="mb-1 block text-xs text-ed-muted">人员备注</span>
            <input
              type="text"
              disabled={fieldsLocked}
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
            disabled={!draft.productIds.length || saving || saveBlocked}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
          >
            <Save className="h-4 w-4" />
            {saving ? "保存中" : blockedLabel || "保存"}
          </button>
        </div>
    </form>
  );
}
