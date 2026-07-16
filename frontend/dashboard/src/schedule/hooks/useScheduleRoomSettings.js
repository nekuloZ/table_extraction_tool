import { useState } from "react";
import { api } from "@/api";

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
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [chatIdDraft, setChatIdDraft] = useState("");
  const [accountNamesDraft, setAccountNamesDraft] = useState([]);
  const [newAccountName, setNewAccountName] = useState("");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);

  const open = () => {
    setChatIdDraft(activeRoomRecord?.larkChatId || "");
    setAccountNamesDraft(
      normalizeAccountNames(activeRoomRecord?.accountNames)
    );
    setNewAccountName("");
    setError("");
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
  };

  const removeAccount = (index) => {
    setAccountNamesDraft((current) =>
      current.filter((_, accountIndex) => accountIndex !== index)
    );
    setError("");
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
      setError(err.message || "保存直播间设置失败。");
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
    feedback,
    open,
    close,
    addAccount,
    removeAccount,
    moveAccount,
    save,
  };
}
