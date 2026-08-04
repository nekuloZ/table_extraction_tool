import { useEffect, useState } from "react";
import { api } from "@/api";
import { tomorrowShanghaiDate } from "@/lib/date";

function recallableDeliveries(result) {
  const deliveries = Array.isArray(result?.deliveries)
    ? result.deliveries
    : result?.messageId
      ? [{ messageId: result.messageId, target: result.target || null }]
      : [];
  return deliveries.filter((delivery) => String(delivery?.messageId || "").trim());
}

function deliveryLabel(delivery) {
  const rooms = Array.isArray(delivery?.rooms)
    ? delivery.rooms.map((room) => String(room || "").trim()).filter(Boolean)
    : [];
  return rooms.join("、") || delivery?.target?.chatId || "未命名飞书群";
}

export function useScheduleShare({
  activeRoom,
  activeRoomRecord,
  activeRoomChatId,
}) {
  const [shareDate, setShareDate] = useState(tomorrowShanghaiDate);
  const [shareDateTouched, setShareDateTouched] = useState(false);
  const [sharingSchedule, setSharingSchedule] = useState(false);
  const [recallingSchedule, setRecallingSchedule] = useState(false);
  const [shareConfirmOpen, setShareConfirmOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(null);
  const [lastShare, setLastShare] = useState(null);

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
    if (sharingSchedule || recallingSchedule) return;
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
    if (sharingSchedule || recallingSchedule) return;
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
      const deliveries = recallableDeliveries(result.data);
      setLastShare(
        deliveries.length
          ? {
              date: result.data.date,
              roomName: activeRoom,
              deliveries,
            }
          : null
      );
      setShareConfirmOpen(false);
      setShareFeedback({
        mode: "success",
        message: `已发送 ${result.data.date} ${activeRoom} 排班到飞书群，共 ${result.data.count} 条。${
          deliveries.length ? "可撤回本次发送。" : "飞书未返回消息 ID，无法在此撤回。"
        }`,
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

  const handleRevokeLastShare = async () => {
    if (recallingSchedule || !lastShare?.deliveries?.length) return;
    const scope = `${lastShare.date} ${lastShare.roomName || "排班"}`;
    if (
      !window.confirm(
        `确定撤回 ${scope} 本次发送的 ${lastShare.deliveries.length} 条飞书消息吗？`
      )
    ) {
      return;
    }

    setRecallingSchedule(true);
    setShareFeedback(null);
    try {
      const result = await api.post("/api/schedules/share-day/revoke", {
        deliveries: lastShare.deliveries,
      });
      const failedDeliveries = (result.data.deliveries || []).filter(
        (delivery) => delivery.status !== "revoked"
      );
      if (failedDeliveries.length) {
        setLastShare({ ...lastShare, deliveries: failedDeliveries });
        const failedText = failedDeliveries
          .map((delivery) => `${deliveryLabel(delivery)}：${delivery.error || "撤回失败"}`)
          .join("；");
        setShareFeedback({
          mode: "partial",
          message: `已撤回 ${result.data.revokedCount} 条；${result.data.failedCount} 条未撤回。${failedText}`,
        });
      } else {
        setLastShare(null);
        setShareFeedback({
          mode: "success",
          message: `已撤回本次发送的 ${result.data.revokedCount} 条飞书排班消息。`,
        });
      }
    } catch (err) {
      setShareFeedback({
        mode: "error",
        message:
          err.message ||
          "撤回飞书消息失败，请确认机器人具有撤回权限后重试。",
      });
    } finally {
      setRecallingSchedule(false);
    }
  };

  return {
    shareDate,
    sharingSchedule,
    recallingSchedule,
    shareConfirmOpen,
    setShareConfirmOpen,
    shareFeedback,
    setShareDate: handleShareDateChange,
    openShareConfirm,
    handleShareDaySchedule,
    canRevokeLastShare: Boolean(lastShare?.deliveries?.length),
    lastShareCount: lastShare?.deliveries?.length || 0,
    handleRevokeLastShare,
  };
}
