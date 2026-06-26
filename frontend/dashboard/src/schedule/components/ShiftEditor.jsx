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
import { minuteToInput, inputToMinute, shanghaiDate } from "@/lib/date";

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
  const isNew = !form.id;

  useEffect(() => {
    if (isOpen) {
      setError(null);
      if (shift) {
        setForm({
          ...emptyShift,
          ...shift,
          roomName: shift.roomName || activeRoom,
        });
      } else {
        setForm({
          ...emptyShift,
          scheduleDate: selectedDate,
          roomName: activeRoom,
        });
      }
    }
  }, [isOpen, shift, activeRoom, selectedDate]);

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleStartChange = (value) => {
    const start = inputToMinute(value);
    setForm((prev) => ({
      ...prev,
      startMinute: start,
      endMinute: Math.max(prev.endMinute, start + 30),
    }));
  };

  const handleEndChange = (value) => {
    setForm((prev) => ({ ...prev, endMinute: inputToMinute(value) }));
  };

  const toggleHost = (name) => {
    setForm((prev) => {
      const has = prev.hostNames.includes(name);
      if (has) {
        return { ...prev, hostNames: prev.hostNames.filter((n) => n !== name) };
      }
      return { ...prev, hostNames: [...prev.hostNames, name] };
    });
  };

  const handleSave = async () => {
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

  const activeStreamers = streamers.filter((s) => s.isActive);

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
                onValueChange={(value) => updateField("roomName", value)}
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

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-ed-muted mb-1">
                开始时间
              </label>
              <input
                type="time"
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
                value={minuteToInput(form.endMinute)}
                onChange={(e) => handleEndChange(e.target.value)}
                className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ed-muted mb-1">
              主播
            </label>
            <div className="flex flex-wrap gap-2">
              {activeStreamers.length === 0 && (
                <span className="text-sm text-ed-muted">暂无可用主播</span>
              )}
              {activeStreamers.map((streamer) => (
                <button
                  key={streamer.id}
                  type="button"
                  onClick={() => toggleHost(streamer.name)}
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
              <TextInput
                value={form.accountName}
                onChange={(e) => updateField("accountName", e.target.value)}
                placeholder="直播账号"
              />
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
