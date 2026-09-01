import { useState } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";

export function useScheduleRoomSettings({
  activeRoom,
  activeRoomRecord,
  refreshDictionaries,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [roomNameDraft, setRoomNameDraft] = useState("");
  const [productNameDraft, setProductNameDraft] = useState("");
  const [accountIdsDraft, setAccountIdsDraft] = useState([]);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);

  const open = () => {
    setRoomNameDraft(activeRoomRecord?.name || activeRoom || "");
    setProductNameDraft(activeRoomRecord?.productName || "");
    setAccountIdsDraft(
      Array.isArray(activeRoomRecord?.accountIds)
        ? activeRoomRecord.accountIds.map(Number)
        : []
    );
    setError("");
    setFeedback(null);
    setIsOpen(true);
  };

  const close = () => {
    if (!saving) setIsOpen(false);
  };

  const toggleAccount = (accountId) => {
    const normalizedId = Number(accountId);
    setAccountIdsDraft((current) =>
      current.includes(normalizedId)
        ? current.filter((id) => id !== normalizedId)
        : [...current, normalizedId]
    );
  };

  const save = async (event) => {
    event.preventDefault();
    if (!activeRoomRecord || saving) return;
    setSaving(true);
    setError("");
    try {
      await api.put(`/api/schedules/rooms/${activeRoomRecord.slotIndex}`, {
        name: roomNameDraft.trim(),
        productName: productNameDraft.trim(),
        accountIds: accountIdsDraft,
      });
      await refreshDictionaries();
      setIsOpen(false);
      setFeedback({
        mode: "success",
        message: `${roomNameDraft.trim() || activeRoom} 的直播间设置已保存。`,
      });
    } catch (err) {
      setError(scheduleRecovery(err).message);
    } finally {
      setSaving(false);
    }
  };

  return {
    isOpen,
    saving,
    roomNameDraft,
    setRoomNameDraft,
    productNameDraft,
    setProductNameDraft,
    accountIdsDraft,
    error,
    feedback,
    open,
    close,
    toggleAccount,
    save,
    dismissFeedback: () => setFeedback(null),
  };
}
