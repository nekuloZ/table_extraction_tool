import { useEffect, useState } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";
import { tomorrowShanghaiDate } from "@/lib/date";

function createRequestId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid || `share-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function defaultSendConfigId(configs, activeRoomId) {
  const available = Array.isArray(configs) ? configs : [];
  const matching = available.find((config) =>
    (config.rooms || []).some((room) => Number(room.slotIndex) === Number(activeRoomId))
  );
  return Number(matching?.id || available[0]?.id || 0) || null;
}

export function useScheduleShare({
  activeRoomRecord,
  sendConfigs,
  refreshSendConfigs,
  onCreated,
}) {
  const [shareDate, setShareDate] = useState(tomorrowShanghaiDate);
  const [shareDateTouched, setShareDateTouched] = useState(false);
  const [sendConfigId, setSendConfigId] = useState(null);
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
    if (!sendConfigId || !shareDate) return null;
    setReadinessLoading(true);
    setReadinessError(null);
    try {
      const result = await api.get(
        `/api/schedule-shares/readiness?sendConfigId=${encodeURIComponent(sendConfigId)}&date=${encodeURIComponent(shareDate)}`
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
    if (!shareConfirmOpen || !sendConfigId) return undefined;
    void refreshReadiness();
    return undefined;
  }, [shareConfirmOpen, shareDate, sendConfigId]);

  useEffect(() => {
    if (!shareConfirmOpen || shareDateTouched) return undefined;
    const timer = window.setInterval(() => {
      setShareDate(tomorrowShanghaiDate());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [shareConfirmOpen, shareDateTouched]);

  const openShareConfirm = async ({ date } = {}) => {
    if (sharingSchedule) return;
    if (date) {
      setShareDate(date);
      setShareDateTouched(true);
    } else {
      resetShareDate();
    }
    setReadiness(null);
    setReadinessError(null);
    const refreshed = await refreshSendConfigs?.();
    const configs = refreshed?.sendConfigs || sendConfigs || [];
    const nextSendConfigId = defaultSendConfigId(configs, activeRoomRecord?.slotIndex);
    setSendConfigId(nextSendConfigId);
    if (!nextSendConfigId) {
      setReadinessError({
        mode: "error",
        message: "请先新增一个包含直播间的发送配置。",
      });
    }
    setShareConfirmOpen(true);
  };

  const handleShareDateChange = (nextDate) => {
    setShareDate(nextDate);
    setShareDateTouched(true);
  };

  const handleSendConfigChange = (nextId) => {
    setSendConfigId(Number(nextId) || null);
    setReadiness(null);
    setReadinessError(null);
  };

  const handleShareDaySchedule = async (event) => {
    event.preventDefault();
    if (sharingSchedule || !sendConfigId) return;

    const currentReadiness = await refreshReadiness();
    if (!currentReadiness?.isReady) return;

    setSharingSchedule(true);
    setReadinessError(null);
    try {
      const result = await api.post("/api/schedule-shares", {
        requestId: createRequestId(),
        sendConfigId,
        date: shareDate,
        expectedConfigRevision: currentReadiness.sendConfig.revision,
        expectedRooms: (currentReadiness.rooms || []).map((room) => ({
          roomId: room.roomId,
          roomRevision: room.roomRevision,
          scopeGeneration: room.scopeGeneration,
        })),
      });
      setShareConfirmOpen(false);
      onCreated?.(result.data, {
        sendConfigName: currentReadiness.sendConfig.name,
        date: shareDate,
      });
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
    sendConfigId,
    sharingSchedule,
    shareConfirmOpen,
    setShareConfirmOpen,
    readiness,
    readinessLoading,
    readinessError,
    setShareDate: handleShareDateChange,
    setSendConfigId: handleSendConfigChange,
    openShareConfirm,
    refreshReadiness,
    handleShareDaySchedule,
  };
}
