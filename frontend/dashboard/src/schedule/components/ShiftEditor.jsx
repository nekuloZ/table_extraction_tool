import { useEffect, useState } from "react";
import {
  Dialog,
  DialogPanel,
  Button,
  TextInput,
  Textarea,
  Select,
  SelectItem,
} from "@tremor/react";
import { api } from "@/api";
import {
  minuteToInput,
  inputToMinute,
  minuteLabel,
  shanghaiDate,
} from "@/lib/date";
import { filterStreamersForRoom, isStreamerInRoom } from "@/lib/streamers";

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

const DEFAULT_ACCOUNT_OPTIONS = ["大号", "小号"];
const CONTROL_OPERATOR_OPTIONS = ["陈豪", "陈欣怡"];
const DURATION_TEMPLATES = [
  { label: "2小时", minutes: 120 },
  { label: "2.5小时", minutes: 150 },
  { label: "4小时", minutes: 240 },
];
const TIME_INPUT_STEP_SECONDS = 60;

function readTimeInputMinute(value) {
  const minute = inputToMinute(value);
  return Number.isFinite(minute) ? minute : null;
}

function optionalMinuteToInput(value) {
  if (value === undefined || value === null || value === "") return "";
  return minuteToInput(value);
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

function formatDuration(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "0 分钟";
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest} 分钟`;
  if (!rest) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分钟`;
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
  const [accountMode, setAccountMode] = useState("preset");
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
      setForm(nextForm);
      setAccountMode(
        nextForm.accountName &&
          !DEFAULT_ACCOUNT_OPTIONS.includes(nextForm.accountName)
          ? "custom"
          : "preset"
      );
    }
  }, [isOpen, shift, activeRoom, selectedDate]);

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
    setForm((prev) => ({
      ...prev,
      roomName: value,
      hostNames: prev.hostNames.filter((name) =>
        streamers.some(
          (streamer) =>
            streamer.name === name &&
            streamer.isActive &&
            isStreamerInRoom(streamer, value)
        )
      ),
    }));
  };

  const selectHost = (name) => {
    setForm((prev) => ({ ...prev, hostNames: [name] }));
  };

  const handleAccountModeChange = (value) => {
    if (value === "__custom__") {
      setAccountMode("custom");
      if (DEFAULT_ACCOUNT_OPTIONS.includes(form.accountName)) {
        updateField("accountName", "");
      }
      return;
    }
    setAccountMode("preset");
    updateField("accountName", value);
  };

  const handleSave = async () => {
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
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id) return;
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
  const accountSelectValue =
    accountMode === "custom" ? "__custom__" : form.accountName || "";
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
        <div className="flex flex-col gap-3 border-b border-ed-border pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-ed-ink">
              {isNew ? "新增排班" : "编辑排班"}
            </h2>
          </div>
          <div className="rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm sm:text-right">
            <div className="text-xs text-ed-muted">直播时长</div>
            <div className="font-semibold text-ed-ink">
              {formatDuration(durationMinutes)}
            </div>
          </div>
        </div>

        <div className="space-y-4 mt-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                日期
              </label>
              <input
                type="date"
                value={form.scheduleDate}
                onChange={(e) => updateField("scheduleDate", e.target.value)}
                className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                直播间
              </label>
              <Select
                value={form.roomName}
                onValueChange={handleRoomChange}
                placeholder="选择直播间"
              >
                {rooms.map((room) => (
                  <SelectItem key={room.slotIndex} value={room.name}>
                    {room.name}
                  </SelectItem>
                ))}
              </Select>
            </div>
          </div>

          <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-ed-muted mb-1">
                  开始时间
                </label>
                <input
                  type="time"
                  step={TIME_INPUT_STEP_SECONDS}
                  value={minuteToInput(form.startMinute)}
                  onChange={(e) => handleStartChange(e.target.value)}
                  className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                    validationErrors.duration
                      ? "border-red-300"
                      : "border-ed-border"
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ed-muted mb-1">
                  结束时间
                </label>
                <input
                  type="time"
                  step={TIME_INPUT_STEP_SECONDS}
                  value={minuteToInput(form.endMinute)}
                  onChange={(e) => handleEndChange(e.target.value)}
                  className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                    validationErrors.duration
                      ? "border-red-300"
                      : "border-ed-border"
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ed-muted mb-1">
                  结束归属
                </label>
                <select
                  value={endDayValue}
                  onChange={(e) => handleEndDayChange(e.target.value)}
                  className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                >
                  <option value="same">当天</option>
                  <option value="next">次日</option>
                </select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-ed-muted">
                快速时长
              </span>
              {DURATION_TEMPLATES.map((template) => (
                <button
                  key={template.minutes}
                  type="button"
                  onClick={() => applyDurationTemplate(template.minutes)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedDurationTemplate?.minutes === template.minutes
                      ? "border-ed-primary bg-ed-primary text-white"
                      : "border-ed-border bg-ed-surface text-ed-ink-soft hover:border-ed-primary hover:text-ed-primary"
                  }`}
                >
                  {template.label}
                </button>
              ))}
              {form.endMinute >= 1440 && (
                <span className="ml-auto text-xs font-medium text-ed-accent">
                  跨日班次
                </span>
              )}
            </div>
            {validationErrors.duration && (
              <p className="mt-2 text-xs text-red-600">
                {validationErrors.duration}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-ed-muted mb-1">
              主播（当前直播间）
            </label>
            <div className="flex flex-wrap gap-2">
              {activeStreamers.length === 0 && (
                <span className="text-sm text-ed-muted">
                  当前直播间暂无可用主播，请先到主播管理分配。
                </span>
              )}
              {activeStreamers.map((streamer) => (
                <button
                  key={streamer.id}
                  type="button"
                  onClick={() => selectHost(streamer.name)}
                  className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
                    form.hostNames.includes(streamer.name)
                      ? "bg-ed-primary text-white border-ed-primary"
                      : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                  }`}
                >
                  {streamer.name}
                </button>
              ))}
            </div>
            {validationErrors.hostNames && (
              <p className="mt-2 text-xs text-red-600">
                {validationErrors.hostNames}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                账号
              </label>
              <select
                value={accountSelectValue}
                onChange={(e) => handleAccountModeChange(e.target.value)}
                className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
              >
                <option value="">选择账号</option>
                {DEFAULT_ACCOUNT_OPTIONS.map((account) => (
                  <option key={account} value={account}>
                    {account}
                  </option>
                ))}
                <option value="__custom__">自定义</option>
              </select>
              {accountMode === "custom" && (
                <div className="mt-2">
                  <TextInput
                    value={form.accountName}
                    onChange={(e) =>
                      updateField("accountName", e.target.value)
                    }
                    placeholder="输入自定义账号"
                  />
                </div>
              )}
              {validationErrors.accountName && (
                <p className="mt-2 text-xs text-red-600">
                  {validationErrors.accountName}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                中控
              </label>
              <select
                value={form.operatorName}
                onChange={(e) => updateField("operatorName", e.target.value)}
                className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
              >
                <option value="">选择中控</option>
                {operatorOptions.map((operator) => (
                  <option key={operator} value={operator}>
                    {operator}
                  </option>
                ))}
              </select>
              <label className="mt-2 flex items-center gap-2 text-xs font-medium text-ed-ink-soft">
                <input
                  type="checkbox"
                  checked={form.operatorHandoffEnabled}
                  onChange={(e) => toggleOperatorHandoff(e.target.checked)}
                  className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
                />
                分段接班
              </label>
              {form.operatorHandoffEnabled && (
                <div className="mt-2 rounded-lg border border-ed-border bg-ed-surface-soft p-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-ed-muted mb-1">
                        接班时间
                      </label>
                      <input
                        type="time"
                        step={TIME_INPUT_STEP_SECONDS}
                        value={optionalMinuteToInput(form.operatorHandoffMinute)}
                        onChange={(e) => handleHandoffTimeChange(e.target.value)}
                        className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                          validationErrors.handoff
                            ? "border-red-300"
                            : "border-ed-border"
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ed-muted mb-1">
                        接班中控
                      </label>
                      <select
                        value={form.handoffOperatorName}
                        onChange={(e) =>
                          updateField("handoffOperatorName", e.target.value)
                        }
                        className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                          validationErrors.handoff
                            ? "border-red-300"
                            : "border-ed-border"
                        }`}
                      >
                        <option value="">选择接班中控</option>
                        {operatorOptions.map((operator) => (
                          <option key={operator} value={operator}>
                            {operator}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {handoffPreview && (
                    <p className="mt-2 text-xs text-ed-ink-soft">
                      保存后显示：{handoffPreview}
                    </p>
                  )}
                  {validationErrors.handoff && (
                    <p className="mt-2 text-xs text-red-600">
                      {validationErrors.handoff}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ed-muted mb-1">
              备注
            </label>
            <Textarea
              value={form.notes}
              onChange={(e) => updateField("notes", e.target.value)}
              placeholder="备注信息"
              rows={3}
            />
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 border-t border-ed-border pt-4 sm:flex-row sm:justify-end">
          {!isNew && (
            <Button variant="secondary" color="rose" onClick={handleDelete}>
              删除
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button onClick={handleSave} loading={loading} disabled={hasValidationError}>
            保存
          </Button>
        </div>
      </DialogPanel>
    </Dialog>
  );
}
