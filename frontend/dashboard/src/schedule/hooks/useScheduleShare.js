import { useEffect, useState } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";
import { tomorrowShanghaiDate } from "@/lib/date";

function createRequestId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid || `share-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function useScheduleShare({ activeRoom, activeRoomRecord, onCreated }) {
  const [shareDate, setShareDate] = useState(tomorrowShanghaiDate);
  const [shareDateTouched, setShareDateTouched] = useState(false);
  const [sharingSchedule, setSharingSchedule] = useState(false);
  const [shareConfirmOpen, setShareConfirmOpen] = useState(false);
  const [readiness, setReadiness] = useState(null);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [readinessError, setReadinessError] = useState(null);

  const resetShareDate = () => {
    setShareDate(tomorrowShanghaiDate());
    setShareDateTouched(false);
  };

  const refreshReadiness = async () => {
    if (!activeRoomRecord?.slotIndex || !shareDate) return null;
    setReadinessLoading(true);
    setReadinessError(null);
    try {
      const result = await api.get(
        `/api/schedules/readiness?roomId=${encodeURIComponent(activeRoomRecord.slotIndex)}&date=${encodeURIComponent(shareDate)}`
      );
      setReadiness(result.data);
      return result.data;
    } catch (err) {
      const recovery = scheduleRecovery(err);
      setReadiness(null);
      setReadinessError(recovery);
      return null;
    } finally {
      setReadinessLoading(false);
    }
  };

  useEffect(() => {
    if (!shareConfirmOpen) return undefined;
    void refreshReadiness();
    return undefined;
  }, [shareConfirmOpen, shareDate, activeRoomRecord?.slotIndex]);

  useEffect(() => {
    if (!shareConfirmOpen || shareDateTouched) return undefined;
    const timer = window.setInterval(() => {
      setShareDate(tomorrowShanghaiDate());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [shareConfirmOpen, shareDateTouched]);

  const openShareConfirm = ({ date } = {}) => {
    if (sharingSchedule) return;
    if (!activeRoomRecord?.slotIndex) {
      setReadinessError({
        mode: "error",
        message: "请先选择一个固定直播间。",
      });
      return;
    }
    if (date) {
      setShareDate(date);
      setShareDateTouched(true);
    } else {
      resetShareDate();
    }
    setReadiness(null);
    setReadinessError(null);
    setShareConfirmOpen(true);
  };

  const handleShareDateChange = (nextDate) => {
    setShareDate(nextDate);
    setShareDateTouched(true);
  };

  const handleShareDaySchedule = async (event) => {
    event.preventDefault();
    if (sharingSchedule || !activeRoomRecord?.slotIndex) return;

    const currentReadiness = await refreshReadiness();
    if (!currentReadiness?.isReady) return;

    setSharingSchedule(true);
    setReadinessError(null);
    try {
      const result = await api.post("/api/schedule-shares", {
        requestId: createRequestId(),
        roomId: activeRoomRecord.slotIndex,
        date: shareDate,
        expectedGeneration: currentReadiness.scopeGeneration,
        expectedRoomRevision: currentReadiness.roomRevision,
      });
      setShareConfirmOpen(false);
      onCreated?.(result.data, { roomName: activeRoom, date: shareDate });
    } catch (err) {
      const recovery = scheduleRecovery(err);
      setReadinessError(recovery);
      if (recovery.action === "readiness" || recovery.action === "refresh") {
        await refreshReadiness();
      }
    } finally {
      setSharingSchedule(false);
    }
  };

  return {
    shareDate,
    sharingSchedule,
    shareConfirmOpen,
    setShareConfirmOpen,
    readiness,
    readinessLoading,
    readinessError,
    setShareDate: handleShareDateChange,
    openShareConfirm,
    refreshReadiness,
    handleShareDaySchedule,
  };
}
