import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "@/api";
import { inputToMinute, minuteLabel, shanghaiDate } from "@/lib/date";
import { scheduleRecovery } from "@/lib/api-recovery";
import { filterScheduleStreamers, scheduleSelectionState } from "@/schedule/productEligibility";
import {
  ShiftAccountSection,
  ShiftDateRoomSection,
  ShiftEditorActions,
  ShiftEditorHeader,
  ShiftNotesSection,
  ShiftStreamerSection,
  ShiftTimeSection,
} from "@/schedule/components/ShiftEditorSections";

const emptyShift = {
  id: null,
  scheduleDate: shanghaiDate(),
  roomName: "",
  startMinute: "",
  endMinute: "",
  hostNames: [],
  streamerId: null,
  hostNameSnapshot: "",
  accountId: null,
  accountName: "",
  notes: "",
};

const DURATION_TEMPLATES = [
  { label: "1小时", minutes: 60 },
  { label: "2小时", minutes: 120 },
  { label: "2.5小时", minutes: 150 },
  { label: "3小时", minutes: 180 },
  { label: "4小时", minutes: 240 },
];
const TIME_INPUT_STEP_SECONDS = 60;

function readTimeInputMinute(value) {
  const minute = inputToMinute(value);
  return Number.isFinite(minute) ? minute : null;
}

function accountOptionsForRoom(rooms, roomName, currentAccountId = null, currentAccountName = "") {
  const configured = (rooms.find((room) => room.name === roomName)?.accounts || [])
    .filter((account) => account.status === "confirmed")
    .map((account) => ({ id: Number(account.id), displayName: String(account.displayName || "").trim() }))
    .filter((account) => Number.isSafeInteger(account.id) && account.id > 0 && account.displayName);
  const currentName = String(currentAccountName || "").trim();
  if (
    currentName &&
    !configured.some((account) => Number(account.id) === Number(currentAccountId) || account.displayName === currentName)
  ) {
    configured.push({ id: null, displayName: currentName, legacy: true });
  }
  return configured;
}

function validateShiftForm(form, { requireCorrectionReason = false } = {}) {
  const hasTimeRange =
    Number.isInteger(form.startMinute) && Number.isInteger(form.endMinute);
  return {
    hostNames: form.hostNames.length !== 1 ? "请选择一位主播" : "",
    accountName: "",
    duration: !hasTimeRange
      ? "请填写开始和结束时间"
      : Number(form.endMinute) - Number(form.startMinute) < 30
        ? "单场直播至少 30 分钟"
        : "",
    correctionReason:
      requireCorrectionReason && String(form.correctionReason || "").trim().length < 2
        ? "请填写至少 2 个字符的修正原因"
        : "",
  };
}

function overlappingEntries(form, entries) {
  if (
    !form.scheduleDate ||
    !form.roomName ||
    !Number.isInteger(form.startMinute) ||
    !Number.isInteger(form.endMinute)
  ) {
    return [];
  }
  const draftDay = Date.parse(`${form.scheduleDate}T00:00:00Z`);
  if (!Number.isFinite(draftDay)) return [];
  const draftStart = draftDay + form.startMinute * 60_000;
  const draftEnd = draftDay + form.endMinute * 60_000;
  if (draftEnd <= draftStart) return [];

  return entries.filter((entry) => {
    if (
      String(entry.id) === String(form.id || "") ||
      entry.roomName !== form.roomName ||
      !entry.scheduleDate
    ) {
      return false;
    }
    const entryDay = Date.parse(`${entry.scheduleDate}T00:00:00Z`);
    const entryStart = entryDay + Number(entry.startMinute) * 60_000;
    const entryEnd = entryDay + Number(entry.endMinute) * 60_000;
    return (
      Number.isFinite(entryStart) &&
      Number.isFinite(entryEnd) &&
      entryStart < draftEnd &&
      entryEnd > draftStart
    );
  });
}

function draftFingerprint(form) {
  return JSON.stringify({
    scheduleDate: form.scheduleDate || "",
    roomName: form.roomName || "",
    startMinute: Number.isInteger(form.startMinute) ? form.startMinute : null,
    endMinute: Number.isInteger(form.endMinute) ? form.endMinute : null,
    hostNames: Array.isArray(form.hostNames) ? form.hostNames : [],
    accountId: Number(form.accountId) || null,
    accountName: form.accountName || "",
    notes: form.notes || "",
    correctionReason: form.correctionReason || "",
  });
}

function scheduleMutationPayload(form) {
  const { hostNameSnapshot, ...payload } = form;
  // hostNames 仅作为客户端选择与 streamerId 的一致性校验；
  // 历史名称快照必须由服务端按稳定主播 ID 生成。
  return payload;
}

function shiftConflictFields(form, latest) {
  if (!latest) return [];
  const fields = [
    {
      key: "scheduleDate",
      label: "日期",
      localLabel: form.scheduleDate || "未填写",
      latestLabel: latest.scheduleDate || "未填写",
      different: form.scheduleDate !== latest.scheduleDate,
      latestValue: latest.scheduleDate || "",
    },
    {
      key: "roomName",
      label: "直播间",
      localLabel: form.roomName || "未填写",
      latestLabel: latest.roomName || "未填写",
      different: form.roomName !== latest.roomName,
      latestValue: latest.roomName || "",
    },
    {
      key: "timeRange",
      label: "直播时段",
      localLabel: `${minuteLabel(form.startMinute)}–${minuteLabel(form.endMinute)}`,
      latestLabel: `${minuteLabel(latest.startMinute)}–${minuteLabel(latest.endMinute)}`,
      different:
        Number(form.startMinute) !== Number(latest.startMinute) ||
        Number(form.endMinute) !== Number(latest.endMinute),
      latestValue: {
        startMinute: latest.startMinute,
        endMinute: latest.endMinute,
      },
    },
    {
      key: "hostNames",
      label: "主播",
      localLabel: (form.hostNames || []).join("、") || "未选择",
      latestLabel: (latest.hostNames || []).join("、") || "未选择",
      different:
        (form.hostNames || []).join("\u0000") !==
        (latest.hostNames || []).join("\u0000"),
      latestValue: latest.hostNames || [],
    },
    {
      key: "accountName",
      label: "账号",
      localLabel: form.accountName || "账号待指定",
      latestLabel: latest.accountName || "账号待指定",
      different: (form.accountName || "") !== (latest.accountName || ""),
      latestValue: latest.accountName || "",
    },
    {
      key: "notes",
      label: "备注",
      localLabel: form.notes || "未填写",
      latestLabel: latest.notes || "未填写",
      different: (form.notes || "") !== (latest.notes || ""),
      latestValue: latest.notes || "",
    },
  ];
  return fields.filter((field) => field.different);
}

export function ShiftEditor({
  isOpen,
  onClose,
  shift,
  rooms,
  streamers,
  activeRoom,
  selectedDate,
  onSaved,
  onDeleted,
  onRefresh,
  entries = [],
  onConflictEntryIdsChange,
}) {
  const [form, setForm] = useState(emptyShift);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [correctionHistory, setCorrectionHistory] = useState([]);
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);
  const [conflictReview, setConflictReview] = useState(null);
  const initialDraftRef = useRef(null);
  const initialPlacementRef = useRef(null);
  const isNew = !form.id;
  const isCorrection = !isNew && Boolean(form.isLocked);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      const nextForm = shift
        ? {
          ...emptyShift,
          ...shift,
          correctionReason: "",
          roomName: shift.roomName || activeRoom,
        }
        : {
          ...emptyShift,
          scheduleDate: selectedDate,
          roomName: activeRoom,
        };
      setForm(nextForm);
      initialPlacementRef.current = nextForm;
      initialDraftRef.current = draftFingerprint(nextForm);
      setLeavePromptOpen(false);
      setConflictReview(null);
    }
  }, [isOpen, shift?.id, activeRoom, selectedDate]);

  useEffect(() => {
    if (!isOpen || !shift?.id || !shift?.isLocked) {
      setCorrectionHistory([]);
      return undefined;
    }
    let active = true;
    api
      .get(`/api/schedules/${shift.id}/corrections`)
      .then((result) => {
        const rows = result?.data ?? result;
        if (active) setCorrectionHistory(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (active) setCorrectionHistory([]);
      });
    return () => {
      active = false;
    };
  }, [isOpen, shift?.id, shift?.isLocked]);

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleStartChange = (value) => {
    const start = readTimeInputMinute(value);
    if (start === null) return;
    setForm((prev) => ({
      ...prev,
      startMinute: start,
      endMinute: Number.isInteger(prev.endMinute) && prev.endMinute - start >= 30
        ? prev.endMinute
        : "",
    }));
  };

  const handleEndChange = (value) => {
    const rawEnd = readTimeInputMinute(value);
    if (rawEnd === null) return;
    setForm((prev) => ({
      ...prev,
      endMinute: rawEnd <= prev.startMinute
          ? rawEnd + 1440
          : rawEnd,
    }));
  };

  const handleEndDayChange = (value) => {
    setForm((prev) => {
      if (!Number.isInteger(prev.startMinute) || !Number.isInteger(prev.endMinute)) {
        return prev;
      }
      const rawEnd = prev.endMinute % 1440;
      let endMinute = value === "next" ? rawEnd + 1440 : rawEnd;
      if (endMinute <= prev.startMinute) {
        endMinute = prev.startMinute + 30;
      }
      return { ...prev, endMinute };
    });
  };

  const applyDurationTemplate = (minutes) => {
    setForm((prev) => ({
      ...prev,
      endMinute: Number.isInteger(prev.startMinute)
        ? prev.startMinute + minutes
        : prev.endMinute,
    }));
  };

  const handleRoomChange = (value) => {
    const selectedRoom = rooms.find(room => room.name === value);
    const eligibleStreamers = filterScheduleStreamers(streamers, selectedRoom);
    setForm((prev) => {
      const selectedStreamer = eligibleStreamers.find(
        (streamer) => Number(streamer.id) === Number(prev.streamerId)
      );
      return {
        ...prev,
        roomName: value,
        roomId: selectedRoom?.slotIndex ?? null,
        hostNames: selectedStreamer ? [selectedStreamer.name] : [],
        streamerId: selectedStreamer ? selectedStreamer.id : null,
        hostNameSnapshot: selectedStreamer ? selectedStreamer.name : "",
        ...(accountOptionsForRoom(rooms, value, prev.accountId, prev.accountName)
          .some((account) => Number(account.id) === Number(prev.accountId))
          ? {}
          : { accountId: null, accountName: "" }),
      };
    });
  };

  const selectHost = (streamer) => {
    setForm((prev) => ({
      ...prev,
      hostNames: [streamer.name],
      streamerId: streamer.id,
      hostNameSnapshot: streamer.name,
    }));
  };

  const handleSave = async () => {
    const nextErrors = validateShiftForm(form, {
      requireCorrectionReason: isCorrection,
    });
    const firstError = Object.values(nextErrors).find(Boolean);
    if (firstError) {
      setError(firstError);
      return;
    }
    if (selection.error) {
      setError(selection.error);
      return;
    }
    if (timeConflictError) {
      setError({
        code: "SCHEDULE_OVERLAP",
        mode: "warning",
        message: "当前时段与已有排班重叠。请调整后再保存。",
      });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let result;
      const payload = scheduleMutationPayload(form);
      if (isNew) {
        result = await api.post("/api/schedules", payload);
      } else if (isCorrection) {
        result = await api.patch(`/api/schedules/${form.id}/correction`, {
          ...payload,
          reason: form.correctionReason,
        });
      } else {
        result = await api.put(`/api/schedules/${form.id}`, payload);
      }
      onSaved(result?.data ?? result);
      onClose();
    } catch (err) {
      const recovery = scheduleRecovery(err);
      setError(recovery);
      if (recovery.code === "REVISION_CONFLICT") {
        setConflictReview({ status: "needs_refresh", resolved: {} });
      } else if (recovery.code === "SCHEDULE_OVERLAP") {
        await onRefresh?.({ silent: true });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id) return;
    if (form.isLocked) {
      setError("已开播，排班不可修改；请在直播数据单调整实际时间。");
      return;
    }
    if (!window.confirm(`确定删除这条排班？`)) return;
    setLoading(true);
    try {
      await api.delete(`/api/schedules/${form.id}`, {
        revision: form.revision,
      });
      onDeleted();
      onClose();
    } catch (err) {
      setError(scheduleRecovery(err));
    } finally {
      setLoading(false);
    }
  };

  const selection = scheduleSelectionState({
    form, initial: initialPlacementRef.current, rooms, streamers,
  });
  const activeStreamers = selection.candidates;
  const endDayValue = Number(form.endMinute) >= 1440 ? "next" : "same";
  const activeRoomAccountOptions = accountOptionsForRoom(
    rooms,
    form.roomName,
    form.id ? form.accountId : null,
    form.id ? form.accountName : ""
  );
  const durationMinutes = Number(form.endMinute) - Number(form.startMinute);
  const selectedDurationTemplate = DURATION_TEMPLATES.find(
    (template) => template.minutes === durationMinutes
  );
  const validationErrors = validateShiftForm(form, {
    requireCorrectionReason: isCorrection,
  });
  const timeOverlaps = useMemo(
    () => overlappingEntries(form, entries),
    [entries, form]
  );
  const timeConflictError = timeOverlaps.length
    ? `与 ${timeOverlaps
      .map(
        (entry) =>
          `${entry.scheduleDate} ${minuteLabel(entry.startMinute)}–${minuteLabel(entry.endMinute)}`
      )
      .join("、")} 的排班重叠`
    : "";
  const latestShift = form.id
    ? entries.find((entry) => String(entry.id) === String(form.id)) || null
    : null;
  const conflictFields = conflictReview?.status === "review"
    ? shiftConflictFields(form, latestShift)
    : [];
  const unresolvedConflictCount = conflictFields.filter(
    (field) => !conflictReview?.resolved?.[field.key]
  ).length;
  const hasValidationError =
    Boolean(selection.error) ||
    Object.values(validationErrors).some(Boolean) ||
    Boolean(timeConflictError) ||
    conflictReview?.status === "needs_refresh" ||
    unresolvedConflictCount > 0;
  const isDirty =
    initialDraftRef.current !== null &&
    initialDraftRef.current !== draftFingerprint(form);
  const requestClose = () => {
    if (loading) return;
    if (isDirty) {
      setLeavePromptOpen(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen) {
      onConflictEntryIdsChange?.(new Set());
      return undefined;
    }
    onConflictEntryIdsChange?.(new Set(timeOverlaps.map((entry) => entry.id)));
    return () => onConflictEntryIdsChange?.(new Set());
  }, [isOpen, onConflictEntryIdsChange, timeOverlaps]);

  const refreshConflictReview = async () => {
    await onRefresh?.({ silent: true });
    setConflictReview({ status: "review", resolved: {} });
  };

  const resolveConflict = (field, choice) => {
    if (choice === "latest") {
      if (field.key === "timeRange") {
        updateField("startMinute", field.latestValue.startMinute);
        updateField("endMinute", field.latestValue.endMinute);
      } else {
        updateField(field.key, field.latestValue);
      }
    }
    setConflictReview((current) => ({
      ...current,
      resolved: { ...current?.resolved, [field.key]: choice },
    }));
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      requestClose();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isDirty, loading, onClose]);

  if (!isOpen) return null;

  const dialogTitle = isCorrection
    ? "修正原排班"
    : isNew
      ? "新增排班"
      : "编辑排班";
  return (
    <div className="fixed inset-0 z-[80] flex justify-end">
      <button
        type="button"
        aria-label="关闭排班编辑器"
        onClick={requestClose}
        className="absolute inset-0 bg-ed-ink/35 backdrop-blur-[1px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={dialogTitle}
        className="relative flex h-[100dvh] w-full max-w-2xl flex-col border-l border-ed-border bg-ed-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-ed-border px-4 py-4 sm:px-6">
          <ShiftEditorHeader
            isNew={isNew}
            durationMinutes={durationMinutes}
            title={isCorrection ? "修正原排班" : ""}
          />
          <button
            type="button"
            aria-label="关闭排班编辑器"
            onClick={requestClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ed-muted transition hover:bg-ed-surface-soft hover:text-ed-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ed-primary/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="space-y-4">
          {error && (
            <div
              role="alert"
              className={`rounded-lg border px-3 py-2 text-sm ${
                error.mode === "warning"
                  ? "border-ed-warning/35 bg-ed-warning-soft text-ed-warning"
                  : "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
              }`}
            >
              <p>{error.message || error}</p>
              {error.action === "refresh" && onRefresh ? (
                <button
                  type="button"
                  onClick={
                    conflictReview?.status === "needs_refresh"
                      ? refreshConflictReview
                      : () => onRefresh({ silent: true })
                  }
                  className="mt-2 inline-flex h-8 items-center rounded-md border border-current/35 bg-ed-surface px-2.5 text-xs font-semibold hover:bg-ed-surface-soft"
                >
                  刷新排班并保留草稿
                </button>
              ) : null}
            </div>
          )}
          {conflictReview?.status === "review" ? (
            <section className="rounded-lg border border-ed-warning/35 bg-ed-warning-soft p-3 text-sm">
              <p className="font-medium text-ed-warning">请核对排班字段</p>
              {conflictFields.length ? (
                <div className="mt-3 space-y-3">
                  <p className="text-xs text-ed-ink-soft">
                    请选择 {unresolvedConflictCount} 个差异字段保留本地修改或采用最新值。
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
                <p className="mt-1 text-xs text-ed-ink-soft">刷新后的排班与本地草稿没有字段差异，可重新保存。</p>
              )}
            </section>
          ) : null}
          {isCorrection && (
            <div role="status" className="rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">
              已开播，只能修正原计划。实际开始与结束时间请在直播数据单调整；本次保存不会改写实际数据单、实际导出或已发送的飞书计划。
            </div>
          )}

          <ShiftDateRoomSection
            form={form}
            rooms={rooms}
            onFieldChange={updateField}
            onRoomChange={handleRoomChange}
          />

          <ShiftTimeSection
            form={form}
            validationError={validationErrors.duration}
            endDayValue={endDayValue}
            selectedDurationTemplate={selectedDurationTemplate}
            durationTemplates={DURATION_TEMPLATES}
            timeInputStepSeconds={TIME_INPUT_STEP_SECONDS}
            onStartChange={handleStartChange}
            onEndChange={handleEndChange}
            onEndDayChange={handleEndDayChange}
            onApplyDurationTemplate={applyDurationTemplate}
          />

          {timeConflictError ? (
            <section className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft p-3 text-sm text-ed-danger">
              <p className="font-medium">时段与当前直播间的已有排班重叠</p>
              <p className="mt-1 text-xs text-ed-ink-soft">
                {timeConflictError}。主时间线已高亮受影响班次；请调整开始或结束时间后再保存。
              </p>
            </section>
          ) : null}

          <ShiftStreamerSection
            activeStreamers={activeStreamers}
            selectedStreamerId={form.streamerId}
            retainedLabel={selection.retainedLabel}
            unchangedPlacement={selection.unchanged}
            roomHasProduct={Boolean(selection.room?.productId)}
            validationError={selection.error || validationErrors.hostNames}
            onSelectHost={selectHost}
          />

          <ShiftAccountSection
            form={form}
            accountOptions={activeRoomAccountOptions}
            validationErrors={validationErrors}
            onFieldChange={updateField}
          />

          <ShiftNotesSection
            notes={form.notes}
            onNotesChange={(value) => updateField("notes", value)}
          />

          {isCorrection && (
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                修正原因
              </label>
              <textarea
                value={form.correctionReason || ""}
                onChange={(event) =>
                  updateField("correctionReason", event.target.value)
                }
                placeholder="例如：录入时选错账号，按当天直播记录更正"
                rows={3}
                className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                  validationErrors.correctionReason
                    ? "border-ed-danger"
                    : "border-ed-border"
                }`}
              />
              {validationErrors.correctionReason && (
                <p className="mt-2 text-xs text-ed-danger">
                  {validationErrors.correctionReason}
                </p>
              )}
            </div>
          )}

            {isCorrection && correctionHistory.length > 0 && (
              <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3">
                <div className="text-xs font-medium text-ed-muted">修正历史</div>
                <ul className="mt-2 space-y-1 text-sm text-ed-ink-soft">
                  {correctionHistory.map((item) => (
                    <li key={item.id}>
                      v{item.correctionRevision} · {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-ed-border bg-ed-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <ShiftEditorActions
            isNew={isNew}
            loading={loading}
            hasValidationError={hasValidationError}
            locked={false}
            correction={isCorrection}
            onDelete={handleDelete}
            onClose={requestClose}
            onSave={handleSave}
          />
        </div>

        {leavePromptOpen ? (
          <div className="absolute inset-0 z-10 flex items-end bg-ed-ink/30 p-4 sm:items-center sm:justify-center">
            <section
              role="alertdialog"
              aria-modal="true"
              aria-label="未保存排班修改"
              className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-4 shadow-xl"
            >
              <h3 className="text-base font-semibold text-ed-ink">保留未保存修改？</h3>
              <p className="mt-2 text-sm text-ed-ink-soft">
                当前排班尚未保存。保存后再关闭，或明确放弃本次修改。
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
                    handleSave();
                  }}
                  disabled={hasValidationError || loading}
                  className="h-10 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
                >
                  {loading ? "保存中…" : "保存并关闭"}
                </button>
              </div>
            </section>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
