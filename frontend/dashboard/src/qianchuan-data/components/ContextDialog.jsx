import { Fragment, useEffect, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { minuteToInput, inputToMinute } from "@/lib/date";
import { accountOptionsForRoom, configuredAccountNames } from "@/lib/roomAccounts";
import { filterStreamersForRoom, isStreamerInRoom } from "@/lib/streamers";

export function ContextDialog({
  isOpen,
  onClose,
  sheet,
  rooms,
  streamers,
  onSave,
}) {
  const [roomName, setRoomName] = useState("");
  const [hostName, setHostName] = useState("");
  const [accountName, setAccountName] = useState("大号");
  const [operatorName, setOperatorName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!sheet) return;
    const nextRoomName = sheet.roomName || rooms[0]?.name || "";
    const roomStreamers = filterStreamersForRoom(streamers, nextRoomName);
    setRoomName(nextRoomName);
    setHostName(sheet.hostName || roomStreamers[0]?.name || "");
    setAccountName(sheet.accountName || "大号");
    setOperatorName(sheet.operatorName || "");
    setStart(minuteToInput(sheet.startMinute));
    setEnd(minuteToInput(sheet.endMinute));
    setNotes(sheet.notes || "");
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
        roomName,
        hostName,
        accountName,
        operatorName,
        startMinute,
        endMinute,
        notes,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!sheet) return null;

  const isLiveLinked = Boolean(sheet.liveDataSheetId);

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
                {isLiveLinked ? "实际信息由直播数据单管理" : "调整千川数据单信息"}
              </Dialog.Title>
              <Dialog.Description className="text-sm text-ed-muted mt-1">
                {isLiveLinked
                  ? "此千川数据单已关联直播数据单。实际时间及上下文会自动同步，请到直播数据单修改。"
                  : "直播间、主播、账号和时间与排班同步，特殊情况下可人工修正。"}
              </Dialog.Description>

              {isLiveLinked ? (
                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-md border border-ed-border bg-ed-surface text-sm text-ed-ink hover:bg-ed-surface-soft"
                  >
                    知道了
                  </button>
                </div>
              ) : (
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
                    {saving ? "正在保存…" : "保存调整"}
                  </button>
                </div>
              </form>
              )}
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
