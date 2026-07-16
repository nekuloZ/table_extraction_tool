import { useEffect, useState } from "react";
import { api } from "@/api";
import { tomorrowShanghaiDate } from "@/lib/date";

export function useScheduleShare({
  activeRoom,
  activeRoomRecord,
  activeRoomChatId,
}) {
  const [shareDate, setShareDate] = useState(tomorrowShanghaiDate);
  const [shareDateTouched, setShareDateTouched] = useState(false);
  const [sharingSchedule, setSharingSchedule] = useState(false);
  const [shareConfirmOpen, setShareConfirmOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(null);

  const resetShareDate = () => {
    setShareDate(tomorrowShanghaiDate());
    setShareDateTouched(false);
  };

  const handleShareDateChange = (nextDate) => {
    setShareDate(nextDate);
    setShareDateTouched(true);
  };

  useEffect(() => {
    if (!shareConfirmOpen || shareDateTouched) return undefined;
    const timer = window.setInterval(() => {
      setShareDate(tomorrowShanghaiDate());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [shareConfirmOpen, shareDateTouched]);

  const openShareConfirm = () => {
    if (sharingSchedule) return;
    if (!activeRoom || !activeRoomRecord) {
      setShareFeedback({
        mode: "error",
        message: "请先选择一个直播间。",
      });
      return;
    }
    const chatId = activeRoomChatId.trim();
    if (!chatId) {
      setShareFeedback({
        mode: "error",
        message: `请先配置 ${activeRoom} 的飞书群 chat_id。`,
      });
      return;
    }
    resetShareDate();
    setShareFeedback(null);
    setShareConfirmOpen(true);
  };

  const handleShareDaySchedule = async (event) => {
    event.preventDefault();
    if (sharingSchedule) return;
    if (!activeRoom || !activeRoomRecord) {
      setShareFeedback({
        mode: "error",
        message: "请先选择一个直播间。",
      });
      setShareConfirmOpen(false);
      return;
    }
    const chatId = activeRoomChatId.trim();
    if (!chatId) {
      setShareFeedback({
        mode: "error",
        message: `请先配置 ${activeRoom} 的飞书群 chat_id。`,
      });
      setShareConfirmOpen(false);
      return;
    }
    setSharingSchedule(true);
    setShareFeedback(null);
    const payload = {
      date: shareDate,
      roomName: activeRoom,
      target: { chatId },
    };
    try {
      const result = await api.post("/api/schedules/share-day", payload);
      setShareConfirmOpen(false);
      setShareFeedback({
        mode: "success",
        message: `已发送 ${result.data.date} ${activeRoom} 排班到飞书群，共 ${result.data.count} 条。`,
      });
    } catch (err) {
      setShareFeedback({
        mode: "error",
        message:
          err.message ||
          "发送飞书失败，请检查当前直播间群 chat_id，以及服务端飞书机器人配置。",
      });
    } finally {
      setSharingSchedule(false);
    }
  };

  return {
    shareDate,
    sharingSchedule,
    shareConfirmOpen,
    setShareConfirmOpen,
    shareFeedback,
    setShareDate: handleShareDateChange,
    openShareConfirm,
    handleShareDaySchedule,
  };
}
