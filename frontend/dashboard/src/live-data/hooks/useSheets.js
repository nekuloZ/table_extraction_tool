import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import {
  chooseSelectedRoom,
  chooseSelectedSheetId,
} from "@/live-data/lib/sheets";

export function useSheets(selectedDate) {
  const [day, setDay] = useState({
    businessDate: selectedDate,
    sheets: [],
    issues: [],
  });
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState(null);
  const [loadedDate, setLoadedDate] = useState("");
  const loadedDateRef = useRef("");
  const requestSequenceRef = useRef(0);
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [dictionaryError, setDictionaryError] = useState(null);
  const [selectedRoom, setSelectedRoom] = useState("");
  const selectedRoomRef = useRef(selectedRoom);
  selectedRoomRef.current = selectedRoom;
  const [selectedId, setSelectedId] = useState(null);
  const activeSheetContextRef = useRef({ date: selectedDate, sheetId: selectedId });
  activeSheetContextRef.current = { date: selectedDate, sheetId: selectedId };

  const [uploading, setUploading] = useState(false);

  const loadDictionaries = useCallback(async () => {
    try {
      const [roomsData, streamersData] = await Promise.all([
        api.get("/api/schedules/rooms"),
        api.get("/api/schedules/streamers"),
      ]);
      setRooms(roomsData.data || []);
      setStreamers(
        (streamersData.data || []).filter((streamer) => streamer.isActive)
      );
      setDictionaryError(null);
    } catch (err) {
      setDictionaryError(err.message || "直播间和主播字典加载失败");
    }
  }, []);

  const loadDay = useCallback(
    async ({ preserveSelection = true, silent = false } = {}) => {
      const requestId = ++requestSequenceRef.current;
      const requestDate = selectedDate;
      const isInitial = loadedDateRef.current !== selectedDate;
      if (!silent) {
        if (isInitial) {
          setInitialLoading(true);
          setRefreshing(false);
          setDay({ businessDate: selectedDate, sheets: [], issues: [] });
          setSelectedId(null);
        } else {
          setRefreshing(true);
        }
        setError(null);
      }
      try {
        const result = await api.get(
          `/api/live-data-sheets?date=${encodeURIComponent(selectedDate)}`
        );
        if (
          requestId !== requestSequenceRef.current ||
          activeSheetContextRef.current.date !== requestDate
        ) {
          return { ok: false, superseded: true };
        }
        const sheets = result.data.sheets || [];
        const issues = result.data.issues || [];
        const businessDate = result.data.businessDate || selectedDate;
        const nextSelectedRoom = chooseSelectedRoom(sheets, selectedRoomRef.current);
        setSelectedRoom(nextSelectedRoom);
        setDay({ businessDate, sheets, issues });
        setSelectedId((prev) =>
          chooseSelectedSheetId(sheets, prev, {
            preserveSelection,
            selectedRoom: nextSelectedRoom,
          })
        );
        loadedDateRef.current = selectedDate;
        setLoadedDate(selectedDate);
        setLastSuccessfulAt(new Date());
        return { ok: true };
      } catch (err) {
        if (
          requestId !== requestSequenceRef.current ||
          activeSheetContextRef.current.date !== requestDate
        ) {
          return { ok: false, superseded: true };
        }
        setError(err.message || "加载失败");
        return { ok: false, error: err };
      } finally {
        if (
          requestId === requestSequenceRef.current &&
          activeSheetContextRef.current.date === requestDate
        ) {
          if (isInitial) setInitialLoading(false);
          else setRefreshing(false);
        }
      }
    },
    [selectedDate]
  );

  useEffect(() => {
    loadDictionaries();
  }, [loadDictionaries]);

  useEffect(() => {
    loadDay({ preserveSelection: false });
  }, [loadDay]);

  const selectedSheet = useMemo(() => {
    return day.sheets.find(
      (sheet) => Number(sheet.id) === Number(selectedId)
    );
  }, [day.sheets, selectedId]);

  const refresh = useCallback(
    () => loadDay({ preserveSelection: true }),
    [loadDay]
  );

  const refreshWithFeedback = useCallback(async () => {
    const result = await loadDay({ preserveSelection: true });
    if (!result.ok && !result.superseded) {
      throw result.error || new Error("刷新失败");
    }
    return result.ok;
  }, [loadDay]);
  const refreshMutationIfCurrent = useCallback(
    async (mutationDate, sheetId) => {
      const active = activeSheetContextRef.current;
      if (
        active.date !== mutationDate ||
        Number(active.sheetId) !== Number(sheetId)
      ) return false;
      return refreshWithFeedback();
    },
    [refreshWithFeedback]
  );


  const refreshFromRealtime = useCallback(async () => {
    await Promise.all([
      loadDay({ preserveSelection: true, silent: true }),
      loadDictionaries(),
    ]);
  }, [loadDay, loadDictionaries]);
  const realtime = useRealtimeRefresh({
    topics: ["live-data", "schedule", "streamers"],
    refresh: refreshFromRealtime,
  });

  const createSheet = useCallback(
    async (data) => {
      const result = await api.post("/api/live-data-sheets", {
        ...data,
        businessDate: selectedDate,
      });
      await loadDay({ preserveSelection: false });
      return result.data;
    },
    [loadDay, selectedDate]
  );

  const updateSheet = useCallback(
    async (id, data) => {
      const result = await api.put(`/api/live-data-sheets/${id}`, data);
      await loadDay({ preserveSelection: true });
      return result.data;
    },
    [loadDay]
  );

  const deleteActualSegment = useCallback(
    async (id) => {
      const result = await api.delete(`/api/live-data-sheets/${id}/actual-segment`);
      await loadDay({ preserveSelection: false });
      return result.data;
    },
    [loadDay]
  );

  const uploadFile = useCallback(
    async (file) => {
      if (!selectedSheet || !file || uploading) return;
      setUploading(true);
      try {
        const formData = new FormData();
        formData.append("image", file, file.name || "clipboard.png");
        await api.post(`/api/live-data-sheets/${selectedSheet.id}/upload`, formData);
        await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
      } finally {
        setUploading(false);
      }
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet, uploading]
  );

  const confirmSheet = useCallback(
    async (manualOverrides) => {
      if (!selectedSheet) return;
      await api.post(`/api/live-data-sheets/${selectedSheet.id}/confirm`, {
        manualOverrides,
        expectedRevision: selectedSheet.revision,
      });
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );
  const markNotStarted = useCallback(
    async ({ reason, notes }) => {
      if (!selectedSheet) return;
      await api.post(`/api/live-data-sheets/${selectedSheet.id}/not-started`, {
        reason,
        notes,
      });
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );

  const resetSheet = useCallback(async () => {
    if (!selectedSheet) return;
    await api.post(`/api/live-data-sheets/${selectedSheet.id}/reset`, {});
    await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
  }, [refreshMutationIfCurrent, selectedDate, selectedSheet]);

  const saveActualInfo = useCallback(
    async ({ context, continuation }) => {
      if (!selectedSheet) return;
      await api.patch(`/api/live-data-sheets/${selectedSheet.id}/actual-info`, {
        context,
        continuation,
        expectedRevision: selectedSheet.revision,
      });
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );
  const createActualSegment = useCallback(
    async ({ startMinute, endMinute }) => {
      if (!selectedSheet) return null;
      const result = await api.post(
        `/api/live-data-sheets/${selectedSheet.id}/actual-segments`,
        {
          startMinute,
          endMinute,
        }
      );
      const created = result.data;
      await loadDay({ preserveSelection: false });
      setSelectedId(created.id);
      return created;
    },
    [loadDay, selectedSheet]
  );
  const updateContext = useCallback(
    async (context) => {
      if (!selectedSheet) return;
      await api.patch(
        `/api/live-data-sheets/${selectedSheet.id}/context`,
        { ...context, expectedRevision: selectedSheet.revision }
      );
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );
  const setContinuation = useCallback(
    async (continuation) => {
      if (!selectedSheet) return;
      await api.patch(
        `/api/live-data-sheets/${selectedSheet.id}/continuation`,
        { ...continuation, expectedRevision: selectedSheet.revision }
      );
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );
  return {
    day,
    initialLoading,
    refreshing,
    loading: initialLoading || refreshing,
    hasLoadedCurrentDate: loadedDate === selectedDate,
    lastSuccessfulAt,
    error,
    dictionaryError,
    rooms,
    streamers,
    selectedRoom,
    setSelectedRoom,
    selectedId,
    setSelectedId,
    selectedSheet,
    uploading,
    refresh,
    refreshWithFeedback,
    refreshDictionaries: loadDictionaries,
    ...realtime,
    createSheet,
    updateSheet,
    deleteActualSegment,
    uploadFile,
    confirmSheet,
    markNotStarted,
    resetSheet,
    saveActualInfo,
    createActualSegment,
    updateContext,
    setContinuation,
  };
}
