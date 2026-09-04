import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { weekStart as calcWeekStart, addDays, monthStart } from "@/lib/date";
import { buildMonthGridDays } from "@/schedule/lib/month-calendar";
import { createLatestRequestGuard } from "@/schedule/lib/requestSequence";

export function useSchedules(selectedDate, { viewMode = "week" } = {}) {
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [activeRoom, setActiveRoom] = useState("");
  const [entries, setEntries] = useState([]);
  const [controlShifts, setControlShifts] = useState([]);
  const [projectionTasks, setProjectionTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [controlShiftError, setControlShiftError] = useState(null);
  const [projectionError, setProjectionError] = useState(null);
  const [retryingProjectionKey, setRetryingProjectionKey] = useState("");
  const [errorScope, setErrorScope] = useState("");
  const [dictionaryLoading, setDictionaryLoading] = useState(true);
  const [dictionaryError, setDictionaryError] = useState(null);
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState(null);
  const [loadedScope, setLoadedScope] = useState("");
  const loadedScopeRef = useRef("");
  const requestGuardRef = useRef(createLatestRequestGuard());

  const currentWeekStart = calcWeekStart(selectedDate);
  const currentMonthStart = monthStart(selectedDate);
  const monthDays = buildMonthGridDays(selectedDate);
  const currentRangeStart =
    viewMode === "month" ? monthDays[0] : currentWeekStart;
  const currentRangeEnd =
    viewMode === "month" ? addDays(currentRangeStart, monthDays.length) : addDays(currentWeekStart, 7);
  const currentScopeKey = activeRoom
    ? `${viewMode}::${currentRangeStart}::${currentRangeEnd}::${activeRoom}`
    : "";

  const loadDictionaries = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setDictionaryLoading(true);
      setDictionaryError(null);
    }
    try {
      const [{ data: roomsData }, { data: streamersData }] = await Promise.all([
        api.get("/api/schedules/rooms"),
        api.get("/api/schedules/streamers"),
      ]);
      const nextRooms = Array.isArray(roomsData) ? roomsData : [];
      setRooms(nextRooms);
      setStreamers(Array.isArray(streamersData) ? streamersData : []);
      setActiveRoom((prev) => {
        if (prev && nextRooms.some((room) => room.name === prev)) return prev;
        return nextRooms[0]?.name ?? "";
      });
      if (!nextRooms.length) {
        setDictionaryError("暂无可用直播间，请先创建直播间后重试。");
        return { ok: false, empty: true };
      }
      setDictionaryError(null);
      return { ok: true };
    } catch (err) {
      setDictionaryError(scheduleRecovery(err).message);
      return { ok: false, error: err };
    } finally {
      if (!silent) setDictionaryLoading(false);
    }
  }, []);

  useEffect(() => {
    const requestGuard = requestGuardRef.current;
    loadDictionaries();
    return () => {
      requestGuard.invalidate();
    };
  }, [loadDictionaries]);

  const loadSchedule = useCallback(async ({ silent = false } = {}) => {
    if (!activeRoom) return { ok: false, skipped: true };
    void silent;
    const requestId = requestGuardRef.current.begin();

    if (loadedScopeRef.current !== currentScopeKey) {
      loadedScopeRef.current = "";
      setLoadedScope("");
      setEntries([]);
      setControlShifts([]);
      setProjectionTasks([]);
    }
    setLoading(true);
    setError(null);

    setErrorScope("");
    try {
      const schedulePath =
        viewMode === "month"
          ? `/api/schedules/range?start=${encodeURIComponent(
              currentRangeStart
            )}&end=${encodeURIComponent(currentRangeEnd)}&room=${encodeURIComponent(activeRoom)}`
          : `/api/schedules/week?start=${encodeURIComponent(
              currentWeekStart
            )}&room=${encodeURIComponent(activeRoom)}`;
      const controlShiftPath = `/api/schedules/control-shifts?start=${encodeURIComponent(
        currentRangeStart
      )}&end=${encodeURIComponent(currentRangeEnd)}`;
      const projectionPath = `/api/schedules/projections?start=${encodeURIComponent(
        currentRangeStart
      )}&end=${encodeURIComponent(currentRangeEnd)}`;
      const [{ data }, controlShiftResult, projectionResult] = await Promise.all([
        api.get(schedulePath),
        api.get(controlShiftPath).catch((controlShiftRequestError) => ({
          data: [],
          error: controlShiftRequestError,
        })),
        api.get(projectionPath).catch((projectionRequestError) => ({
          data: [],
          error: projectionRequestError,
        })),
      ]);
      if (!requestGuardRef.current.isCurrent(requestId)) {
        return { ok: false, superseded: true };
      }
      setEntries(data);
      setControlShifts(Array.isArray(controlShiftResult.data) ? controlShiftResult.data : []);
      setControlShiftError(
        controlShiftResult.error?.message || ""
      );
      setProjectionTasks(
        Array.isArray(projectionResult.data) ? projectionResult.data : []
      );
      setProjectionError(
        projectionResult.error ? scheduleRecovery(projectionResult.error) : null
      );
      loadedScopeRef.current = currentScopeKey;
      setLoadedScope(currentScopeKey);
      setLastSuccessfulAt(new Date());
      return { ok: true };
    } catch (err) {
      if (!requestGuardRef.current.isCurrent(requestId)) {
        return { ok: false, superseded: true };
      }
      setError(scheduleRecovery(err).message);
      setErrorScope(currentScopeKey);
      return { ok: false };
    } finally {
      if (requestGuardRef.current.isCurrent(requestId)) {
        setLoading(false);
      }
    }
  }, [
    activeRoom,
    currentRangeEnd,
    currentRangeStart,
    currentScopeKey,
    currentWeekStart,
    viewMode,
  ]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule]);

  const saveControlShift = useCallback(async (date, payload) => {
    const { data } = await api.put(
      `/api/schedules/control-shifts/${encodeURIComponent(date)}`,
      payload
    );
    await loadSchedule({ silent: true });
    return data;
  }, [loadSchedule]);

  const resetControlShift = useCallback(async (date) => {
    const { data } = await api.delete(
      `/api/schedules/control-shifts/${encodeURIComponent(date)}`
    );
    await loadSchedule({ silent: true });
    return data;
  }, [loadSchedule]);

  const previewLatestControlShift = useCallback(async (date) => {
    const { data } = await api.get(
      `/api/schedules/control-shifts/${encodeURIComponent(date)}/latest`
    );
    return data;
  }, []);

  const retryProjection = useCallback(async (task) => {
    const businessDate = String(task?.businessDate || "").trim();
    const projectionType = String(task?.projectionType || "").trim();
    if (!businessDate || !projectionType) return { ok: false };
    const key = `${businessDate}:${projectionType}`;
    setRetryingProjectionKey(key);
    setProjectionError(null);
    try {
      await api.post(
        `/api/schedules/projections/${encodeURIComponent(businessDate)}/${encodeURIComponent(projectionType)}/retry`,
        { generation: task.generation }
      );
      await loadSchedule({ silent: true });
      return { ok: true };
    } catch (err) {
      setProjectionError(scheduleRecovery(err));
      return { ok: false };
    } finally {
      setRetryingProjectionKey("");
    }
  }, [loadSchedule]);

  const refreshFromRealtime = useCallback(async () => {
    await Promise.all([
      loadSchedule({ silent: true }),
      loadDictionaries({ silent: true }),
    ]);
  }, [loadDictionaries, loadSchedule]);

  const reorderRooms = useCallback(async (slotIndexes) => {
    try {
      const { data } = await api.put("/api/schedules/rooms/order", { slotIndexes });
      const nextRooms = Array.isArray(data) ? data : [];
      if (nextRooms.length) setRooms(nextRooms);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: scheduleRecovery(err) };
    }
  }, []);
  const realtime = useRealtimeRefresh({
    topics: ["schedule", "streamers"],
    refresh: refreshFromRealtime,
  });

  const weekDays = Array.from({ length: 7 }, (_, i) =>
    addDays(currentWeekStart, i)
  );
  const hasLoadedCurrentScope =
    Boolean(currentScopeKey) && loadedScope === currentScopeKey;
  const currentError = errorScope === currentScopeKey ? error : null;
  const refreshing = loading && hasLoadedCurrentScope;

  return {
    rooms,
    streamers,
    activeRoom,
    setActiveRoom,
    entries,
    controlShifts,
    projectionTasks,
    setEntries,
    loading,
    refreshing,
    error: currentError,
    controlShiftError,
    projectionError,
    retryingProjectionKey,
    dictionaryLoading,
    dictionaryError,
    lastSuccessfulAt,
    hasLoadedCurrentScope,
    currentWeekStart,
    currentMonthStart,
    weekDays,
    monthDays,
    refresh: loadSchedule,
    refreshDictionaries: loadDictionaries,
    reorderRooms,
    saveControlShift,
    resetControlShift,
    previewLatestControlShift,
    retryProjection,
    ...realtime,
  };
}
