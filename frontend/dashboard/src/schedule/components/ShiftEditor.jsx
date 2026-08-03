import { useEffect, useState } from "react";
import {
  Dialog,
  DialogPanel,
} from "@tremor/react";
import { api } from "@/api";
import {
  inputToMinute,
  minuteLabel,
  shanghaiDate,
} from "@/lib/date";
import { filterStreamersForRoom } from "@/lib/streamers";
import {
  ShiftAccountOperatorSection,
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
  operatorName: "",
  operatorHandoffEnabled: false,
  operatorHandoffMinute: null,
  handoffOperatorName: "",
  notes: "",
};

const CONTROL_OPERATOR_OPTIONS = ["张磊", "刘洋"];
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

function validateShiftForm(form) {
  const handoffEnabled = Boolean(form.operatorHandoffEnabled);
  const handoffMinute = Number(form.operatorHandoffMinute);
  let handoffError = "";
  if (handoffEnabled) {
    if (!String(form.operatorName || "").trim()) {
      handoffError = "请先选择原中控";
    } else if (!Number.isInteger(handoffMinute)) {
      handoffError = "请填写接班时间";
    } else if (!String(form.handoffOperatorName || "").trim()) {
      handoffError = "请选择接班中控";
    } else if (
      handoffMinute <= Number(form.startMinute) ||
      handoffMinute >= Number(form.endMinute)
    ) {
      handoffError = "接班时间必须在直播时段内";
    } else if (form.handoffOperatorName === form.operatorName) {
      handoffError = "接班中控不能和原中控相同";
    }
  }
  return {
    hostNames: form.hostNames.length !== 1 ? "请选择一位主播" : "",
    accountName: !String(form.accountName || "").trim()
      ? "请选择直播账号"
      : "",
    duration:
      Number(form.endMinute) - Number(form.startMinute) < 30
        ? "单场直播至少 30 分钟"
        : "",
    handoff: handoffError,
  };
}

function formatHandoffPreview(form) {
  const handoffMinute = Number(form.operatorHandoffMinute);
  if (
    !form.operatorHandoffEnabled ||
    !form.operatorName ||
    !form.handoffOperatorName ||
    !Number.isInteger(handoffMinute) ||
    handoffMinute <= Number(form.startMinute) ||
    handoffMinute >= Number(form.endMinute)
  ) {
    return "";
  }
  return `${form.operatorName} ${minuteLabel(form.startMinute)}-${minuteLabel(
    handoffMinute
  )} / ${form.handoffOperatorName} ${minuteLabel(handoffMinute)}-${minuteLabel(
    form.endMinute
  )}`;
}

export function ShiftEditor({
  isOpen,
  onClose,
  shift,
  rooms,
  streamers,
  operators = CONTROL_OPERATOR_OPTIONS,
  activeRoom,
  selectedDate,
  onSaved,
  onDeleted,
}) {
  const [form, setForm] = useState(emptyShift);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const isNew = !form.id;

  useEffect(() => {
    if (isOpen) {
      setError(null);
      const nextForm = shift
        ? {
          ...emptyShift,
          ...shift,
          roomName: shift.roomName || activeRoom,
        }
        : {
          ...emptyShift,
          scheduleDate: selectedDate,
          roomName: activeRoom,
        };
      nextForm.operatorHandoffEnabled = Boolean(
        nextForm.operatorHandoffMinute !== null &&
          nextForm.operatorHandoffMinute !== undefined &&
          nextForm.operatorHandoffMinute !== "" &&
          nextForm.handoffOperatorName
      );
      if (!nextForm.accountName) {
        nextForm.accountName =
          accountOptionsForRoom(rooms, nextForm.roomName)[0] || "";
      }
      setForm(nextForm);
    }
  }, [isOpen, shift, activeRoom, selectedDate, rooms]);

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

  const toggleOperatorHandoff = (checked) => {
    setForm((prev) => ({
      ...prev,
      operatorHandoffEnabled: checked,
      operatorHandoffMinute: checked
        ? prev.operatorHandoffMinute ?? ""
        : null,
      handoffOperatorName: checked ? prev.handoffOperatorName || "" : "",
    }));
  };

  const handleHandoffTimeChange = (value) => {
    const rawMinute = readTimeInputMinute(value);
    if (rawMinute === null) {
      updateField("operatorHandoffMinute", "");
      return;
    }
    setForm((prev) => {
      const minute =
        Number(prev.endMinute) >= 1440 && rawMinute <= Number(prev.startMinute)
          ? rawMinute + 1440
          : rawMinute;
      return { ...prev, operatorHandoffMinute: minute };
    });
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
    if (!isNew && form.isLocked) {
      setError("已开播，排班不可修改；请在直播数据单调整实际时间。");
      return;
    }
    const nextErrors = validateShiftForm(form);
    const firstError = Object.values(nextErrors).find(Boolean);
    if (firstError) {
      setError(firstError);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { operatorHandoffEnabled, ...payload } = form;
      if (!operatorHandoffEnabled) {
        payload.operatorHandoffMinute = null;
        payload.handoffOperatorName = "";
      }
      if (isNew) {
        await api.post("/api/schedules", payload);
      } else {
        await api.put(`/api/schedules/${form.id}`, payload);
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
  const validationErrors = validateShiftForm(form);
  const hasValidationError = Object.values(validationErrors).some(Boolean);
  const operatorOptions = [
    ...new Set(
      [
        ...(operators || CONTROL_OPERATOR_OPTIONS),
        form.operatorName,
        form.handoffOperatorName,
      ].filter(Boolean)
    ),
  ];
  const handoffPreview = formatHandoffPreview(form);

  return (
    <Dialog open={isOpen} onClose={onClose} static={true}>
      <DialogPanel className="sm:max-w-2xl">
        <ShiftEditorHeader
          isNew={isNew}
          durationMinutes={durationMinutes}
        />

        <div className="space-y-4 mt-4">
          {error && (
            <div className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
              {error}
            </div>
          )}
          {!isNew && form.isLocked && (
            <div role="status" className="rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">
              已开播，排班已只读。实际开始与结束时间请在直播数据单中调整。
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

          <ShiftAccountOperatorSection
            form={form}
            accountOptions={activeRoomAccountOptions}
            operatorOptions={operatorOptions}
            validationErrors={validationErrors}
            handoffPreview={handoffPreview}
            timeInputStepSeconds={TIME_INPUT_STEP_SECONDS}
            onFieldChange={updateField}
            onToggleOperatorHandoff={toggleOperatorHandoff}
            onHandoffTimeChange={handleHandoffTimeChange}
          />

          <ShiftNotesSection
            notes={form.notes}
            onNotesChange={(value) => updateField("notes", value)}
          />
        </div>

        <ShiftEditorActions
          isNew={isNew}
          loading={loading}
          hasValidationError={hasValidationError}
          locked={!isNew && form.isLocked}
          onDelete={handleDelete}
          onClose={onClose}
          onSave={handleSave}
        />
      </DialogPanel>
    </Dialog>
  );
}
