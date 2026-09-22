import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import {
  chooseSelectedAccountKey,
  chooseSelectedSheetId,
  listVisibleLiveDataSheets,
} from "@/live-data/lib/sheets";

export function useSheets(selectedDate) {
  const [day, setDay] = useState({
    businessDate: selectedDate,
    sheets: [],
    issues: [],
    integrity: null,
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
  const [selectedAccountKey, setSelectedAccountKey] = useState("");
  const selectedAccountKeyRef = useRef(selectedAccountKey);
  selectedAccountKeyRef.current = selectedAccountKey;
  const [selectedId, setSelectedId] = useState(null);
  const activeSheetContextRef = useRef({ date: selectedDate, sheetId: selectedId });
  activeSheetContextRef.current = { date: selectedDate, sheetId: selectedId };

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
          setDay({ businessDate: selectedDate, sheets: [], issues: [], integrity: null });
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
        const sheets = listVisibleLiveDataSheets(result.data.sheets || []);
        const issues = result.data.issues || [];
        const businessDate = result.data.businessDate || selectedDate;
        const nextSelectedAccountKey = chooseSelectedAccountKey(sheets, selectedAccountKeyRef.current);
        setSelectedAccountKey(nextSelectedAccountKey);
        setDay({ businessDate, sheets, issues, integrity: result.data.integrity || null });
        setSelectedId((prev) =>
          chooseSelectedSheetId(sheets, prev, {
            preserveSelection,
            selectedAccountKey: nextSelectedAccountKey,
          })
        );
        loadedDateRef.current = selectedDate;
        setLoadedDate(selectedDate);
        setLastSuccessfulAt(new Date());
        setError(null);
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
    const [result] = await Promise.all([
      loadDay({ preserveSelection: true, silent: true }),
      loadDictionaries(),
    ]);
    return result.ok;
  }, [loadDay, loadDictionaries]);
  const realtime = useRealtimeRefresh({
    topics: ["live-data", "schedule", "streamers"],
    refresh: refreshFromRealtime,
    recoverOnReconnect: true,
    // A form can still own an unsaved draft after its input loses focus.
    // Keep the existing pending-update action instead of resetting that draft.
    isRefreshBlocked: () => Boolean(document.querySelector(
      '[data-ocr-supplement], [data-manual-calculation], [aria-label="数据来源与版本"] textarea, [role="dialog"] input:not([type="file"]), [role="dialog"] textarea, [role="dialog"] select'
    )),
  });

  const deleteActualSegment = useCallback(
    async (sheet) => {
      const target =
        sheet && typeof sheet === "object" ? sheet : selectedSheet;
      if (!target?.id) return null;
      const result = await api.delete(
        `/api/live-data-sheets/${target.id}/actual-segment`,
        { expectedRevision: target.revision }
      );
      await loadDay({ preserveSelection: false });
      return result.data;
    },
    [loadDay, selectedSheet]
  );

  const confirmSheet = useCallback(
    async () => {
      if (!selectedSheet) return;
      await api.post(`/api/live-data-sheets/${selectedSheet.id}/confirm`, {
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
        expectedRevision: selectedSheet.revision,
      });
      await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
    },
    [refreshMutationIfCurrent, selectedDate, selectedSheet]
  );

  const resetSheet = useCallback(async () => {
    if (!selectedSheet) return;
    await api.post(`/api/live-data-sheets/${selectedSheet.id}/reset`, {
      expectedRevision: selectedSheet.revision,
    });
    await refreshMutationIfCurrent(selectedDate, selectedSheet.id);
  }, [refreshMutationIfCurrent, selectedDate, selectedSheet]);

  const saveActualInfo = useCallback(
    async ({ context }) => {
      if (!selectedSheet) return;
      await api.patch(`/api/live-data-sheets/${selectedSheet.id}/actual-info`, {
        context,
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
          expectedRevision: selectedSheet.revision,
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
    selectedAccountKey,
    setSelectedAccountKey,
    selectedId,
    setSelectedId,
    selectedSheet,
    refresh,
    refreshWithFeedback,
    refreshDictionaries: loadDictionaries,
    ...realtime,
    deleteActualSegment,
    confirmSheet,
    markNotStarted,
    resetSheet,
    saveActualInfo,
    createActualSegment,
    updateContext,
  };
}
