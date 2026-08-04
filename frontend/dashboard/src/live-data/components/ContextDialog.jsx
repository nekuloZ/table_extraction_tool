import { Fragment, useEffect, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { timeRange, minuteToInput, inputToMinute } from "@/lib/date";
import { accountOptionsForRoom, configuredAccountNames } from "@/lib/roomAccounts";
import { filterStreamersForRoom, isStreamerInRoom } from "@/lib/streamers";

export function ContextDialog({
  isOpen,
  onClose,
  sheet,
  rooms,
  streamers,
  candidates,
  onSave,
}) {
  const [roomName, setRoomName] = useState("");
  const [hostName, setHostName] = useState("");
  const [accountName, setAccountName] = useState("大号");
  const [operatorName, setOperatorName] = useState("");
  const [productName, setProductName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [continuationMode, setContinuationMode] = useState("auto");
  const [predecessorSheetId, setPredecessorSheetId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!sheet) return;
    const nextRoomName = sheet.roomName || rooms[0]?.name || "";
    const roomStreamers = filterStreamersForRoom(streamers, nextRoomName);
    setRoomName(nextRoomName);
    setHostName(sheet.hostName || roomStreamers[0]?.name || "");
    setAccountName(sheet.accountName || "大号");
    setOperatorName(sheet.operatorName || "");
    setProductName(sheet.productName || "");
    setStart(minuteToInput(sheet.startMinute));
    setEnd(minuteToInput(sheet.endMinute));
    setNotes(sheet.notes || "");
    setContinuationMode(sheet.continuationMode || "auto");
    setPredecessorSheetId(sheet.predecessorSheetId || "");
  }, [sheet, rooms, streamers]);

  const hostOptions = (() => {
    const roomStreamers = filterStreamersForRoom(streamers, roomName);
    if (
      hostName &&
      !roomStreamers.some((streamer) => streamer.name === hostName)
    ) {
      return [{ id: `current-${hostName}`, name: hostName }, ...roomStreamers];
    }
    return roomStreamers;
  })();

  const accountOptions = accountOptionsForRoom(rooms, roomName, accountName);

  const handleRoomChange = (value) => {
    setRoomName(value);
    setAccountName((current) => {
      const nextAccounts = configuredAccountNames(rooms, value);
      return nextAccounts.includes(current) ? current : nextAccounts[0] || current;
    });
    setHostName((current) => {
      const currentStreamer = streamers.find(
        (streamer) => streamer.name === current
      );
      if (currentStreamer && isStreamerInRoom(currentStreamer, value)) {
        return current;
      }
      return filterStreamersForRoom(streamers, value)[0]?.name || "";
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let startMinute = inputToMinute(start);
      let endMinute = inputToMinute(end);
      if (endMinute <= startMinute) endMinute += 1440;
      await onSave({
        context: {
          roomName,
          hostName,
          accountName,
          operatorName,
          productName,
          startMinute,
          endMinute,
          notes,
        },
        continuation: {
          mode: continuationMode,
          predecessorSheetId:
            continuationMode === "manual_yes" ? Number(predecessorSheetId) : null,
        },
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!sheet) return null;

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
          <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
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
            <Dialog.Panel className="w-full max-w-xl rounded-xl bg-ed-surface p-6 shadow-xl">
              <Dialog.Title className="text-lg font-bold text-ed-ink">
                编辑数据单
              </Dialog.Title>
              <Dialog.Description className="text-sm text-ed-muted mt-1">
                此处维护实际直播信息，保存后影响实际数据导出，不会修改排班或已发送的飞书计划。保存本段实际结束时间后，可新增续播补录下一段。
              </Dialog.Description>

              <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      直播间
                    </span>
                    <select
                      value={roomName}
                      onChange={(e) => handleRoomChange(e.target.value)}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    >
                      {rooms.map((room) => (
                        <option key={room.slotIndex} value={room.name}>
                          {room.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      主播
                    </span>
                    <select
                      value={hostName}
                      onChange={(e) => setHostName(e.target.value)}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    >
                      {hostOptions.map((streamer) => (
                        <option key={streamer.id} value={streamer.name}>
                          {streamer.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      直播账号
                    </span>
                    <select
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    >
                      {accountOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      直播运营
                    </span>
                    <input
                      type="text"
                      value={operatorName}
                      onChange={(e) => setOperatorName(e.target.value)}
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      开始时间
                    </span>
                    <input
                      type="time"
                      step={300}
                      value={start}
                      onChange={(e) => setStart(e.target.value)}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      结束时间
                    </span>
                    <input
                      type="time"
                      step={300}
                      value={end}
                      onChange={(e) => setEnd(e.target.value)}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    />
                  </label>
                </div>
                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">
                    产品
                  </span>
                  <input
                    type="text"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="识别后自动带入，也可人工修正"
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                  />
                </label>
                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">
                    接播判断
                  </span>
                  <select
                    value={continuationMode}
                    onChange={(e) => setContinuationMode(e.target.value)}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                  >
                    <option value="auto">按排班自动判断</option>
                    <option value="manual_no">明确不是接播</option>
                    <option value="manual_yes">明确是接播</option>
                  </select>
                </label>
                {continuationMode === "manual_yes" && (
                  <label className="block text-sm">
                    <span className="block text-xs text-ed-muted mb-1">
                      前序数据单
                    </span>
                    <select
                      value={predecessorSheetId}
                      onChange={(e) => setPredecessorSheetId(e.target.value)}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    >
                      <option value="">请选择前序数据单</option>
                      {candidates.map((item) => (
                        <option key={item.id} value={item.id}>
                          {timeRange(item)} · {item.hostName}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-sm">
                  <span className="block text-xs text-ed-muted mb-1">
                    备注
                  </span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving}
                    className="px-4 py-2 rounded-md border border-ed-border bg-ed-surface text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-md bg-ed-primary text-ed-surface text-sm font-medium hover:bg-ed-primary/90 disabled:opacity-50"
                  >
                    {saving ? "正在保存…" : "保存数据单"}
                  </button>
                </div>
              </form>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
