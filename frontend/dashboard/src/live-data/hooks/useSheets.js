import { useCallback, useEffect, useMemo, useState } from "react";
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState("");
  const [selectedId, setSelectedId] = useState(null);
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
    } catch {
      setRooms([]);
      setStreamers([]);
    }
  }, []);

  const loadDay = useCallback(
    async ({ preserveSelection = true, silent = false } = {}) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const result = await api.get(
          `/api/live-data-sheets?date=${encodeURIComponent(selectedDate)}`
        );
        const sheets = result.data.sheets || [];
        const issues = result.data.issues || [];
        const businessDate = result.data.businessDate || selectedDate;
        setSelectedRoom((prev) => chooseSelectedRoom(sheets, prev));
        setDay({ businessDate, sheets, issues });
        setSelectedId((prev) =>
          chooseSelectedSheetId(sheets, prev, { preserveSelection })
        );
      } catch (err) {
        setError(err.message || "加载失败");
        if (!silent) {
          setDay({ businessDate: selectedDate, sheets: [], issues: [] });
        }
      } finally {
        if (!silent) setLoading(false);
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
    await loadDay({ preserveSelection: true });
    return true;
  }, [loadDay]);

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

  const uploadFile = useCallback(
    async (file) => {
      if (!selectedSheet || !file || uploading) return;
      setUploading(true);
      try {
        const formData = new FormData();
        formData.append("image", file, file.name || "clipboard.png");
        await api.post(`/api/live-data-sheets/${selectedSheet.id}/upload`, formData);
        await refresh();
      } finally {
        setUploading(false);
      }
    },
    [selectedSheet, uploading, refresh]
  );

  const confirmSheet = useCallback(
    async (manualOverrides) => {
      if (!selectedSheet) return;
      await api.post(`/api/live-data-sheets/${selectedSheet.id}/confirm`, {
        manualOverrides,
        expectedRevision: selectedSheet.revision,
      });
      await refresh();
    },
    [selectedSheet, refresh]
  );
  const markNotStarted = useCallback(
    async ({ reason, notes }) => {
      if (!selectedSheet) return;
      await api.post(`/api/live-data-sheets/${selectedSheet.id}/not-started`, {
        reason,
        notes,
      });
      await refresh();
    },
    [selectedSheet, refresh]
  );

  const resetSheet = useCallback(async () => {
    if (!selectedSheet) return;
    await api.post(`/api/live-data-sheets/${selectedSheet.id}/reset`, {});
    await refresh();
  }, [selectedSheet, refresh]);

  const saveActualInfo = useCallback(
    async ({ context, continuation }) => {
      if (!selectedSheet) return;
      await api.patch(`/api/live-data-sheets/${selectedSheet.id}/actual-info`, {
        context,
        continuation,
        expectedRevision: selectedSheet.revision,
      });
      await refresh();
    },
    [selectedSheet, refresh]
  );
  const updateContext = useCallback(
    async (context) => {
      if (!selectedSheet) return;
      await api.patch(
        `/api/live-data-sheets/${selectedSheet.id}/context`,
        { ...context, expectedRevision: selectedSheet.revision }
      );
      await refresh();
    },
    [selectedSheet, refresh]
  );
  const setContinuation = useCallback(
    async (continuation) => {
      if (!selectedSheet) return;
      await api.patch(
        `/api/live-data-sheets/${selectedSheet.id}/continuation`,
        { ...continuation, expectedRevision: selectedSheet.revision }
      );
      await refresh();
    },
    [selectedSheet, refresh]
  );
  return {
    day,
    loading,
    error,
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
    ...realtime,
    uploadFile,
    confirmSheet,
    markNotStarted,
    resetSheet,
    saveActualInfo,
    updateContext,
    setContinuation,
  };
}
