import { useState } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";

function normalizeAccountNames(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).reduce((names, item) => {
    const name = String(item || "").trim();
    const key = name.toLocaleLowerCase("zh-CN");
    if (!name || seen.has(key)) return names;
    seen.add(key);
    names.push(name);
    return names;
  }, []);
}

export function useScheduleRoomSettings({
  activeRoom,
  activeRoomRecord,
  refreshDictionaries,
  onResolveAccountInUse,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [chatIdDraft, setChatIdDraft] = useState("");
  const [accountNamesDraft, setAccountNamesDraft] = useState([]);
  const [newAccountName, setNewAccountName] = useState("");
  const [error, setError] = useState("");
  const [accountInUseEntries, setAccountInUseEntries] = useState([]);
  const [feedback, setFeedback] = useState(null);

  const open = () => {
    setChatIdDraft(activeRoomRecord?.larkChatId || "");
    setAccountNamesDraft(
      normalizeAccountNames(activeRoomRecord?.accountNames)
    );
    setNewAccountName("");
    setError("");
    setAccountInUseEntries([]);
    setFeedback(null);
    setIsOpen(true);
  };

  const close = () => {
    if (saving) return;
    setIsOpen(false);
  };

  const addAccount = () => {
    const name = newAccountName.trim();
    if (!name) return;
    if (
      accountNamesDraft.some(
        (account) => account.toLocaleLowerCase("zh-CN") === name.toLocaleLowerCase("zh-CN")
      )
    ) {
      setError("这个账号已经在当前直播间中。");
      return;
    }
    setAccountNamesDraft((current) => [...current, name]);
    setNewAccountName("");
    setError("");
    setAccountInUseEntries([]);
  };

  const removeAccount = (index) => {
    setAccountNamesDraft((current) =>
      current.filter((_, accountIndex) => accountIndex !== index)
    );
    setError("");
    setAccountInUseEntries([]);
  };

  const moveAccount = (index, offset) => {
    setAccountNamesDraft((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const save = async (event) => {
    event.preventDefault();
    if (!activeRoomRecord || saving) return;
    setSaving(true);
    setError("");
    setAccountInUseEntries([]);
    try {
      await api.put(`/api/schedules/rooms/${activeRoomRecord.slotIndex}`, {
        accountNames: normalizeAccountNames(accountNamesDraft),
        larkChatId: chatIdDraft.trim(),
      });
      await refreshDictionaries();
      setIsOpen(false);
      setFeedback({
        mode: "success",
        message: `${activeRoom} 的直播间设置已保存。`,
      });
    } catch (err) {
      const recovery = scheduleRecovery(err);
      setError(recovery.message);
      if (recovery.code === "ACCOUNT_IN_USE") {
        setAccountInUseEntries(
          Array.isArray(recovery.details?.entries) ? recovery.details.entries : []
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return {
    isOpen,
    saving,
    chatIdDraft,
    setChatIdDraft,
    accountNamesDraft,
    newAccountName,
    setNewAccountName,
    error,
    accountInUseEntries,
    feedback,
    open,
    close,
    addAccount,
    removeAccount,
    moveAccount,
    save,
    resolveAccountInUse: () => {
      if (!accountInUseEntries.length || !onResolveAccountInUse) return;
      onResolveAccountInUse(accountInUseEntries);
      setIsOpen(false);
    },
    dismissFeedback: () => setFeedback(null),
  };
}
