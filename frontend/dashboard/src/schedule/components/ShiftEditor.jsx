import { useEffect, useState } from "react";
import {
  Dialog,
  DialogPanel,
} from "@tremor/react";
import { api } from "@/api";
import { inputToMinute, shanghaiDate } from "@/lib/date";
import { filterStreamersForRoom } from "@/lib/streamers";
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
  startMinute: 600,
  endMinute: 720,
  hostNames: [],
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

function accountOptionsForRoom(rooms, roomName, currentAccountName = "") {
  const configured =
    rooms.find((room) => room.name === roomName)?.accountNames || [];
  return [
    ...new Set(
      [...configured, currentAccountName]
        .map((name) => String(name || "").trim())
        .filter(Boolean)
    ),
  ];
}

function saveErrorMessage(error) {
  const message = String(error?.message || "").trim();
  if (Number(error?.status) >= 500 || /^internal server error$/i.test(message)) {
    return "保存时服务端发生错误。已保留当前内容，请刷新排班确认是否已保存后再重试。";
  }
  return message || "保存失败，请检查填写内容后重试。";
}

function validateShiftForm(form, { requireCorrectionReason = false } = {}) {
  return {
    hostNames: form.hostNames.length !== 1 ? "请选择一位主播" : "",
    accountName: !String(form.accountName || "").trim()
      ? "请选择直播账号"
      : "",
    duration:
      Number(form.endMinute) - Number(form.startMinute) < 30
        ? "单场直播至少 30 分钟"
        : "",
    correctionReason:
      requireCorrectionReason && String(form.correctionReason || "").trim().length < 2
        ? "请填写至少 2 个字符的修正原因"
        : "",
  };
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
}) {
  const [form, setForm] = useState(emptyShift);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [correctionHistory, setCorrectionHistory] = useState([]);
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
      if (!nextForm.accountName) {
        nextForm.accountName =
          accountOptionsForRoom(rooms, nextForm.roomName)[0] || "";
      }
      setForm(nextForm);
    }
  }, [isOpen, shift, activeRoom, selectedDate, rooms]);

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
      endMinute:
        prev.endMinute - start >= 30
          ? prev.endMinute
          : start + 30,
    }));
  };

  const handleEndChange = (value) => {
    const rawEnd = readTimeInputMinute(value);
    if (rawEnd === null) return;
    setForm((prev) => ({
      ...prev,
      endMinute:
        rawEnd <= prev.startMinute
          ? rawEnd + 1440
          : rawEnd,
    }));
  };

  const handleEndDayChange = (value) => {
    setForm((prev) => {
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
      endMinute: Number(prev.startMinute) + minutes,
    }));
  };

  const handleRoomChange = (value) => {
    const eligibleHostNames = new Set(
      filterStreamersForRoom(streamers, value).map((streamer) => streamer.name)
    );
    setForm((prev) => ({
      ...prev,
      roomName: value,
      hostNames: prev.hostNames.filter((name) => eligibleHostNames.has(name)),
      accountName: accountOptionsForRoom(rooms, value).includes(prev.accountName)
        ? prev.accountName
        : accountOptionsForRoom(rooms, value)[0] || "",
    }));
  };

  const selectHost = (name) => {
    setForm((prev) => ({ ...prev, hostNames: [name] }));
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
    setLoading(true);
    setError(null);
    try {
      if (isNew) {
        await api.post("/api/schedules", form);
      } else if (isCorrection) {
        await api.patch(`/api/schedules/${form.id}/correction`, {
          ...form,
          reason: form.correctionReason,
        });
      } else {
        await api.put(`/api/schedules/${form.id}`, form);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(saveErrorMessage(err));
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
      await api.delete(`/api/schedules/${form.id}`);
      onDeleted();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const activeStreamers = filterStreamersForRoom(streamers, form.roomName);
  const endDayValue = form.endMinute >= 1440 ? "next" : "same";
  const activeRoomAccountOptions = accountOptionsForRoom(
    rooms,
    form.roomName,
    form.id ? form.accountName : ""
  );
  const durationMinutes = form.endMinute - form.startMinute;
  const selectedDurationTemplate = DURATION_TEMPLATES.find(
    (template) => template.minutes === durationMinutes
  );
  const validationErrors = validateShiftForm(form, {
    requireCorrectionReason: isCorrection,
  });
  const hasValidationError = Object.values(validationErrors).some(Boolean);
  return (
    <Dialog open={isOpen} onClose={onClose} static={true}>
      <DialogPanel className="sm:max-w-2xl">
        <ShiftEditorHeader
          isNew={isNew}
          durationMinutes={durationMinutes}
          title={isCorrection ? "修正原排班" : ""}
        />

        <div className="space-y-4 mt-4">
          {error && (
            <div className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
              {error}
            </div>
          )}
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

          <ShiftStreamerSection
            activeStreamers={activeStreamers}
            selectedHostNames={form.hostNames}
            validationError={validationErrors.hostNames}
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

        <ShiftEditorActions
          isNew={isNew}
          loading={loading}
          hasValidationError={hasValidationError}
          locked={false}
          correction={isCorrection}
          onDelete={handleDelete}
          onClose={onClose}
          onSave={handleSave}
        />
      </DialogPanel>
    </Dialog>
  );
}
