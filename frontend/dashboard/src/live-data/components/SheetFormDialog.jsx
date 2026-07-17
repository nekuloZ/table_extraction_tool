import { Fragment, useEffect, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { Button } from "@tremor/react";

function minutesToTime(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function timeToMinutes(time) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function SheetFormDialog({
  isOpen,
  onClose,
  sheet,
  rooms,
  streamers,
  accounts,
  onSubmit,
  title = "新建数据单",
}) {
  const [form, setForm] = useState({
    roomName: "",
    hostName: "",
    accountName: "",
    startTime: "08:00",
    endTime: "10:00",
    productName: "",
    status: "pending",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (sheet) {
      setForm({
        roomName: sheet.roomName || "",
        hostName: sheet.hostName || "",
        accountName: sheet.accountName || "",
        startTime: minutesToTime(sheet.startMinute || 480),
        endTime: minutesToTime(sheet.endMinute || 600),
        productName: sheet.productName || "",
        status: sheet.status || "pending",
      });
    } else {
      setForm({
        roomName: rooms[0]?.name || "",
        hostName: "",
        accountName: "",
        startTime: "08:00",
        endTime: "10:00",
        productName: "",
        status: "pending",
      });
    }
  }, [isOpen, sheet, rooms]);

  const roomNames = rooms.map((r) => r.name);
  const selectedRoomAccounts = accounts[form.roomName] || ["大号"];
  const availableStreamers = streamers.filter(
    (s) => !s.roomNames?.length || s.roomNames.includes(form.roomName)
  );

  const handleChange = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "roomName") {
        next.accountName = (accounts[value] || ["大号"])[0];
        next.hostName = "";
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSubmit({
        ...form,
        startMinute: timeToMinutes(form.startTime),
        endMinute: timeToMinutes(form.endTime),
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
          <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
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
            <Dialog.Panel className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-4 text-ed-ink shadow-xl">
              <Dialog.Title className="text-lg font-bold text-ed-ink mb-4">
                {title}
              </Dialog.Title>
              <form onSubmit={handleSubmit} className="space-y-4">
                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">直播间</span>
                  <select
                    value={form.roomName}
                    onChange={(e) => handleChange("roomName", e.target.value)}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  >
                    {roomNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">主播</span>
                  <select
                    value={form.hostName}
                    onChange={(e) => handleChange("hostName", e.target.value)}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                    required
                  >
                    <option value="">请选择主播</option>
                    {availableStreamers.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">账号</span>
                  <select
                    value={form.accountName}
                    onChange={(e) => handleChange("accountName", e.target.value)}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  >
                    {selectedRoomAccounts.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">开始时间</span>
                    <input
                      type="time"
                      value={form.startTime}
                      onChange={(e) => handleChange("startTime", e.target.value)}
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                      required
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">结束时间</span>
                    <input
                      type="time"
                      value={form.endTime}
                      onChange={(e) => handleChange("endTime", e.target.value)}
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                      required
                    />
                  </label>
                </div>

                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">商品</span>
                  <input
                    type="text"
                    value={form.productName}
                    onChange={(e) => handleChange("productName", e.target.value)}
                    placeholder="例如：氨基酸温和洁面慕斯"
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  />
                </label>

                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">状态</span>
                  <select
                    value={form.status}
                    onChange={(e) => handleChange("status", e.target.value)}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  >
                    <option value="pending">待上传</option>
                    <option value="needs_review">待确认</option>
                    <option value="completed">已完成</option>
                  </select>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="secondary" type="button" onClick={onClose}>
                    取消
                  </Button>
                  <Button type="submit" loading={saving}>
                    保存
                  </Button>
                </div>
              </form>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
