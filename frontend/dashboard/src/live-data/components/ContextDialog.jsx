import { Fragment, useEffect, useRef, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { minuteToInput, inputToMinute } from "@/lib/date";
import { filterStreamersForRoom } from "@/lib/streamers";

function configuredAccountOptions(room) {
  return (room?.accounts || [])
    .filter((account) => account.status === "confirmed")
    .map((account) => ({
      id: Number(account.id),
      displayName: String(account.displayName || "").trim(),
    }))
    .filter((account) => Number.isSafeInteger(account.id) && account.id > 0 && account.displayName);
}

function accountOptionsForRoom(rooms, roomName, currentAccountName, currentAccountId) {
  const configured = configuredAccountOptions(
    rooms.find((room) => room.name === roomName)
  );
  if (
    currentAccountName &&
    !configured.some(
      (account) =>
        account.id === Number(currentAccountId) ||
        account.displayName === currentAccountName
    )
  ) {
    configured.unshift({ id: null, displayName: currentAccountName, legacy: true });
  }
  return configured;
}

export function ContextDialog({
  isOpen,
  onClose,
  sheet,
  rooms,
  streamers,
  onSave,
  focusActualStreamer = false,
}) {
  const [roomName, setRoomName] = useState("");
  const [hostName, setHostName] = useState("");
  const [actualStreamerId, setActualStreamerId] = useState("");
  const [accountName, setAccountName] = useState("大号");
  const [accountId, setAccountId] = useState(null);
  const [productName, setProductName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const actualStreamerRef = useRef(null);

  useEffect(() => {
    if (!sheet) return;
    const nextRoomName = sheet.roomName || rooms[0]?.name || "";
    const roomStreamers = filterStreamersForRoom(streamers, nextRoomName);
    setRoomName(nextRoomName);
    setHostName(sheet.hostName || roomStreamers[0]?.name || "");
    setActualStreamerId(
      sheet.actualStreamerId == null ? "" : String(sheet.actualStreamerId)
    );
    const nextAccountName = sheet.accountName || "大号";
    const matchedAccount = accountOptionsForRoom(
      rooms,
      nextRoomName,
      nextAccountName,
      sheet.accountId
    ).find((account) => !account.legacy && account.displayName === nextAccountName);
    setAccountName(nextAccountName);
    setAccountId(Number(sheet.accountId) || Number(matchedAccount?.id) || null);
    setProductName(sheet.productName || "");
    setStart(minuteToInput(sheet.startMinute));
    setEnd(minuteToInput(sheet.endMinute));
    setNotes(sheet.notes || "");
  }, [sheet, rooms, streamers]);

  const streamerOptions = (() => {
    const roomStreamers = filterStreamersForRoom(streamers, roomName);
    const selectedStreamer = streamers.find(
      (streamer) => String(streamer.id) === actualStreamerId
    ) || (actualStreamerId
      ? {
          id: actualStreamerId,
          name: sheet?.actualStreamerNameSnapshot || sheet?.hostName || "历史主播档案",
        }
      : null);
    if (
      selectedStreamer &&
      !roomStreamers.some(
        (streamer) => String(streamer.id) === String(selectedStreamer.id)
      )
    ) {
      return [selectedStreamer, ...roomStreamers];
    }
    return roomStreamers;
  })();

  const accountOptions = accountOptionsForRoom(
    rooms,
    roomName,
    accountName,
    accountId
  );

  const handleRoomChange = (value) => {
    setRoomName(value);
    const nextAccounts = configuredAccountOptions(
      rooms.find((room) => room.name === value)
    );
    const retained = nextAccounts.find((account) => Number(account.id) === Number(accountId));
    const next = retained || nextAccounts[0] || null;
    setAccountId(next ? Number(next.id) : null);
    setAccountName(next ? String(next.displayName || "") : "");
    const roomStreamers = filterStreamersForRoom(streamers, value);
    setActualStreamerId((current) => {
      if (roomStreamers.some((streamer) => String(streamer.id) === String(current))) {
        return current;
      }
      setHostName(roomStreamers[0]?.name || "");
      return "";
    });
  };

  const handleActualStreamerChange = (value) => {
    setActualStreamerId(value);
    const streamer = streamers.find((candidate) => String(candidate.id) === value);
    if (streamer) setHostName(streamer.name);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let startMinute = inputToMinute(start);
      let endMinute = inputToMinute(end);
      if (endMinute <= startMinute) endMinute += 1440;
      const context = {
        roomName,
        hostName,
        accountName,
        accountId,
        productName,
        startMinute,
        endMinute,
        notes,
      };
      if (actualStreamerId) {
        context.actualStreamerId = Number(actualStreamerId);
      } else if (sheet.actualStreamerId != null) {
        context.actualStreamerId = null;
        context.markActualStreamerUnresolved = true;
      }
      await onSave({ context });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!sheet) return null;

  return (
    <Transition show={isOpen} as={Fragment}>
      <Dialog
        onClose={onClose}
        className="relative z-50"
        initialFocus={focusActualStreamer ? actualStreamerRef : undefined}
      >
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
                此处维护实际直播信息，保存后影响实际数据导出，不会修改排班或已发送的飞书计划。主播身份使用名册的稳定 ID；未确认的场次仍保留直播数据，但不进入主播对比。接播会按同直播间、同账号且前后时段精确相接自动核对；保存本段实际结束时间后可新增续播。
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
                      实际主播
                    </span>
                    <select
                      ref={actualStreamerRef}
                      value={actualStreamerId}
                      onChange={(e) => handleActualStreamerChange(e.target.value)}
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    >
                      <option value="">身份未确认（不参与主播对比）</option>
                      {streamerOptions.map((streamer) => (
                        <option key={streamer.id} value={String(streamer.id)}>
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
                      value={
                        accountId
                          ? String(accountId)
                          : accountName
                            ? `legacy:${accountName}`
                            : ""
                      }
                      onChange={(e) => {
                        const account = accountOptions.find(
                          (candidate) =>
                            (candidate.id
                              ? String(candidate.id)
                              : `legacy:${candidate.displayName}`) === e.target.value
                        );
                        setAccountId(account?.id || null);
                        setAccountName(account?.displayName || "");
                      }}
                      required
                      className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
                    >
                      {accountOptions.map((account) => (
                        <option
                          key={account.id || `legacy:${account.displayName}`}
                          value={account.id ? String(account.id) : `legacy:${account.displayName}`}
                        >
                          {account.displayName}{account.legacy ? "（待确认）" : ""}
                        </option>
                      ))}
                    </select>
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
