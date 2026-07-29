import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { shanghaiDate } from "@/lib/date";

export function useQianchuanSheets(selectedDate) {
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
  const evidenceRequestSequenceRef = useRef(0);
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
  const [dashboardEvidence, setDashboardEvidence] = useState([]);
  const [dashboardEvidenceLoading, setDashboardEvidenceLoading] = useState(false);
  const [dashboardEvidenceError, setDashboardEvidenceError] = useState(null);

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
          `/api/qianchuan-data-sheets?date=${encodeURIComponent(selectedDate)}`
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
        const roomsInSheets = [
          ...new Set(sheets.map((sheet) => sheet.roomName).filter(Boolean)),
        ];
        const nextSelectedRoom = selectedRoomRef.current || roomsInSheets[0] || "";
        const roomSheets = nextSelectedRoom
          ? sheets.filter((sheet) => sheet.roomName === nextSelectedRoom)
          : sheets;
        setSelectedRoom(nextSelectedRoom);
        setDay({ businessDate, sheets, issues });
        setSelectedId((prev) => {
          const stillExists = roomSheets.some(
            (sheet) => Number(sheet.id) === Number(prev)
          );
          if (preserveSelection && stillExists) return prev;
          const unfinished = roomSheets.find(
            (sheet) => !["completed"].includes(sheet.status)
          );
          return unfinished?.id ?? roomSheets[0]?.id ?? null;
        });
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

  const loadDashboardEvidence = useCallback(async (sheetId, { silent = false } = {}) => {
    const requestId = ++evidenceRequestSequenceRef.current;
    if (!sheetId) {
      setDashboardEvidence([]);
      setDashboardEvidenceError(null);
      setDashboardEvidenceLoading(false);
      return { ok: true };
    }
    if (!silent) {
      setDashboardEvidence([]);
      setDashboardEvidenceLoading(true);
      setDashboardEvidenceError(null);
    }
    try {
      const result = await api.get(
        "/api/qianchuan-data-sheets/" + encodeURIComponent(sheetId) + "/dashboard-captures"
      );
      if (requestId !== evidenceRequestSequenceRef.current) {
        return { ok: false, superseded: true };
      }
      setDashboardEvidence(result.data || []);
      return { ok: true };
    } catch (err) {
      if (requestId !== evidenceRequestSequenceRef.current) {
        return { ok: false, superseded: true };
      }
      setDashboardEvidenceError(err.message || "结构化采集证据加载失败");
      return { ok: false, error: err };
    } finally {
      if (requestId === evidenceRequestSequenceRef.current && !silent) {
        setDashboardEvidenceLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadDashboardEvidence(selectedId);
  }, [loadDashboardEvidence, selectedId]);

  const refresh = useCallback(
    async () => {
      const [dayResult] = await Promise.all([
        loadDay({ preserveSelection: true }),
        loadDashboardEvidence(selectedId, { silent: true }),
      ]);
      return dayResult;
    },
    [loadDay, loadDashboardEvidence, selectedId]
  );

  const refreshWithFeedback = useCallback(async () => {
    const result = await refresh();
    if (!result.ok && !result.superseded) {
      throw result.error || new Error("刷新失败");
    }
    return result.ok;
  }, [refresh]);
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


  const refreshDashboardEvidence = useCallback(
    () => loadDashboardEvidence(selectedId),
    [loadDashboardEvidence, selectedId]
  );

  const refreshFromRealtime = useCallback(async () => {
    await Promise.all([
      loadDay({ preserveSelection: true, silent: true }),
      loadDictionaries(),
      loadDashboardEvidence(selectedId, { silent: true }),
    ]);
  }, [loadDay, loadDictionaries, loadDashboardEvidence, selectedId]);
  const realtime = useRealtimeRefresh({
    topics: ["qianchuan-data", "schedule", "streamers"],
    refresh: refreshFromRealtime,
  });

  const createSheet = useCallback(
    async (data) => {
      const result = await api.post("/api/qianchuan-data-sheets", {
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
      const result = await api.put(`/api/qianchuan-data-sheets/${id}`, data);
      await loadDay({ preserveSelection: true });
      return result.data;
    },
    [loadDay]
  );

  const deleteSheet = useCallback(
    async (id) => {
      await api.delete(`/api/qianchuan-data-sheets/${id}`);
      await loadDay({ preserveSelection: false });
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
        await api.post(
          `/api/qianchuan-data-sheets/${selectedSheet.id}/upload`,
          formData
        );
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
      await api.post(`/api/qianchuan-data-sheets/${selectedSheet.id}/confirm`, {
        manualOverrides,
        expectedRevision: selectedSheet.revision,
      });
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );
  const resetSheet = useCallback(async () => {
    if (!selectedSheet) return;
    await api.post(`/api/qianchuan-data-sheets/${selectedSheet.id}/reset`, {});
    await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
  }, [refreshMutationIfCurrent, selectedDate, selectedSheet]);

  const updateContext = useCallback(
    async (context) => {
      if (!selectedSheet) return;
      await api.patch(
        `/api/qianchuan-data-sheets/${selectedSheet.id}/context`,
        { ...context, expectedRevision: selectedSheet.revision }
      );
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );
  return {
    selectedDate,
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
    dashboardEvidence,
    dashboardEvidenceLoading,
    dashboardEvidenceError,
    refresh,
    refreshWithFeedback,
    refreshDictionaries: loadDictionaries,
    refreshDashboardEvidence,
    ...realtime,
    createSheet,
    updateSheet,
    deleteSheet,
    uploadFile,
    confirmSheet,
    resetSheet,
    updateContext,
  };
}
