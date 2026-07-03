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
  shanghaiDate,
  snapMinute,
} from "@/lib/date";
import { SNAP_MINUTES as SCHEDULE_TIME_STEP_MINUTES } from "@/lib/timeline";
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
  notes: "",
};

const DEFAULT_ACCOUNT_OPTIONS = ["大号", "小号"];
const TIME_INPUT_STEP_SECONDS = SCHEDULE_TIME_STEP_MINUTES * 60;

function formatDuration(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "0 分钟";
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest} 分钟`;
  if (!rest) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分钟`;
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
    const start = snapMinute(inputToMinute(value), SCHEDULE_TIME_STEP_MINUTES);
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
    const rawEnd = snapMinute(inputToMinute(value), SCHEDULE_TIME_STEP_MINUTES);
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
    if (form.hostNames.length !== 1) {
      setError("请选择一位主播");
      return;
    }
    if (!String(form.accountName || "").trim()) {
      setError("请选择直播账号");
      return;
    }
    if (form.endMinute - form.startMinute < 30) {
      setError("单场直播至少 30 分钟");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload = { ...form };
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

  return (
    <Dialog open={isOpen} onClose={onClose} static={true}>
      <DialogPanel className="sm:max-w-lg">
        <h2 className="text-lg font-semibold text-ed-ink">
          {isNew ? "新增排班" : "编辑排班"}
        </h2>

        <div className="space-y-4 mt-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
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

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                开始时间
              </label>
              <input
                type="time"
                step={TIME_INPUT_STEP_SECONDS}
                value={minuteToInput(form.startMinute)}
                onChange={(e) => handleStartChange(e.target.value)}
                className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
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
                className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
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

          <p className="text-xs text-ed-muted">
            时间按 30 分钟对齐；结束时间早于开始时间时，会按次日处理。
          </p>

          <div className="rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm text-ed-ink-soft">
            直播时长：{formatDuration(durationMinutes)}
            {form.endMinute >= 1440 && (
              <span className="ml-2 text-ed-accent">跨日班次</span>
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
          </div>

          <div className="grid grid-cols-2 gap-4">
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
            </div>
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                运营
              </label>
              <TextInput
                value={form.operatorName}
                onChange={(e) => updateField("operatorName", e.target.value)}
                placeholder="运营负责人"
              />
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

        <div className="mt-6 flex justify-end gap-2">
          {!isNew && (
            <Button variant="secondary" color="rose" onClick={handleDelete}>
              删除
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button onClick={handleSave} loading={loading}>
            保存
          </Button>
        </div>
      </DialogPanel>
    </Dialog>
  );
}
