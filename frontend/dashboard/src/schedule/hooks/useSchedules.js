import { useEffect, useState, useCallback } from "react";
import { api } from "@/api";
import { weekStart as calcWeekStart, addDays } from "@/lib/date";

export function useSchedules(selectedDate) {
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [activeRoom, setActiveRoom] = useState("");
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const currentWeekStart = calcWeekStart(selectedDate);

  const loadDictionaries = useCallback(async () => {
    const [{ data: roomsData }, { data: streamersData }] = await Promise.all([
      api.get("/api/schedules/rooms"),
      api.get("/api/schedules/streamers"),
    ]);
    setRooms(roomsData);
    setStreamers(streamersData);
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

  const loadWeek = useCallback(async () => {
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

  const weekDays = Array.from({ length: 7 }, (_, i) =>
    addDays(currentWeekStart, i)
  );

  return {
    rooms,
    streamers,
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
  };
}
