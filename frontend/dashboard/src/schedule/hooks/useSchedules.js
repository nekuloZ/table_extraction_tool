import { useEffect, useState, useCallback } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { weekStart as calcWeekStart, addDays } from "@/lib/date";

const FALLBACK_OPERATORS = ["陈豪", "陈欣怡"];

export function useSchedules(selectedDate) {
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [operators, setOperators] = useState(FALLBACK_OPERATORS);
  const [activeRoom, setActiveRoom] = useState("");
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const currentWeekStart = calcWeekStart(selectedDate);

  const loadDictionaries = useCallback(async () => {
    const [
      { data: roomsData },
      { data: streamersData },
      operatorsResult,
    ] = await Promise.all([
      api.get("/api/schedules/rooms"),
      api.get("/api/schedules/streamers"),
      api.get("/api/schedules/operators").catch(() => ({
        data: FALLBACK_OPERATORS,
      })),
    ]);
    setRooms(roomsData);
    setStreamers(streamersData);
    setOperators(
      Array.isArray(operatorsResult.data) && operatorsResult.data.length
        ? operatorsResult.data
        : FALLBACK_OPERATORS
    );
    setActiveRoom((prev) => {
      if (prev && roomsData.some((r) => r.name === prev)) return prev;
      return roomsData[0]?.name ?? "";
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadDictionaries().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadDictionaries]);

  const loadWeek = useCallback(async ({ silent = false } = {}) => {
    if (!activeRoom) return;
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get(
        `/api/schedules/week?start=${encodeURIComponent(
          currentWeekStart
        )}&room=${encodeURIComponent(activeRoom)}`
      );
      setEntries(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [activeRoom, currentWeekStart]);

  useEffect(() => {
    loadWeek();
  }, [loadWeek]);

  const refreshFromRealtime = useCallback(async () => {
    await Promise.all([loadWeek({ silent: true }), loadDictionaries()]);
  }, [loadDictionaries, loadWeek]);
  const realtime = useRealtimeRefresh({
    topics: ["schedule", "streamers"],
    refresh: refreshFromRealtime,
  });

  const weekDays = Array.from({ length: 7 }, (_, i) =>
    addDays(currentWeekStart, i)
  );

  return {
    rooms,
    streamers,
    operators,
    activeRoom,
    setActiveRoom,
    entries,
    setEntries,
    loading,
    error,
    currentWeekStart,
    weekDays,
    refresh: loadWeek,
    refreshDictionaries: loadDictionaries,
    ...realtime,
  };
}
