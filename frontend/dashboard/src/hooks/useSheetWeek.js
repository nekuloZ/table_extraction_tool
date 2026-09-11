import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { buildSheetWeekDates, resolveWeekAccountNames } from "@/lib/sheet-week";
import { createWeekRefreshCoalescer } from "@/hooks/sheetWeekRefreshCoalescer";

export function useSheetWeek(
  selectedDate,
  { endpoint, topics, enabled = false } = {}
) {
  const dates = useMemo(() => buildSheetWeekDates(selectedDate), [selectedDate]);
  const startDate = dates[0] || "";
  const scopeKey = endpoint && startDate ? `${endpoint}::${startDate}` : "";
  const [week, setWeek] = useState({ startDate: "", days: [], failedDates: [] });
  const [initialLoading, setInitialLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [loadedScope, setLoadedScope] = useState("");
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState(null);
  const requestSequenceRef = useRef(0);
  const loadedScopeRef = useRef("");
  const realtimeCoalescerRef = useRef(null);

  const loadWeek = useCallback(
    async ({ silent = false } = {}) => {
      if (!enabled || !endpoint || !scopeKey) {
        return { ok: false, skipped: true };
      }

      const requestId = ++requestSequenceRef.current;
      const isNewScope = loadedScopeRef.current !== scopeKey;
      if (!silent) {
        if (isNewScope) {
          setInitialLoading(true);
          setRefreshing(false);
          setWeek({ startDate, days: [], failedDates: [] });
        } else {
          setRefreshing(true);
        }
        setError(null);
      }

      const results = await Promise.allSettled(
        [...dates.map(async (businessDate) => {
          const result = await api.get(
            `${endpoint}?date=${encodeURIComponent(businessDate)}`
          );
          return {
            businessDate: result.data.businessDate || businessDate,
            sheets: result.data.sheets || [],
            issues: result.data.issues || [],
          };
        }), api.get("/api/schedules/accounts")]
      );

      if (requestId !== requestSequenceRef.current) {
        return { ok: false, superseded: true };
      }

      const failedDates = [];
      const accountResult = results[dates.length];
      const accounts = accountResult.status === "fulfilled" ? accountResult.value.data : [];
      const days = results.slice(0, dates.length).map((result, index) => {
        if (result.status === "fulfilled") return result.value;
        failedDates.push(dates[index]);
        return { businessDate: dates[index], sheets: [], issues: [] };
      });

      setWeek({ startDate, days: resolveWeekAccountNames(days, accounts), failedDates });
      loadedScopeRef.current = scopeKey;
      setLoadedScope(scopeKey);
      setLastSuccessfulAt(new Date());
      setError(
        failedDates.length
          ? `本周有 ${failedDates.length} 天数据单读取失败，请重试。`
          : accountResult.status === "rejected" ? "账号名称读取失败，请刷新重试。" : null
      );
      setInitialLoading(false);
      setRefreshing(false);
      return { ok: failedDates.length === 0, partial: failedDates.length > 0 };
    },
    [dates, enabled, endpoint, scopeKey, startDate]
  );

  useEffect(() => {
    if (enabled) loadWeek();
  }, [enabled, loadWeek]);

  const refreshFromRealtime = useCallback(async () => {
    if (!enabled || !scopeKey) return { ok: false, skipped: true };
    let entry = realtimeCoalescerRef.current;
    if (!entry || entry.scopeKey !== scopeKey) {
      entry = {
        scopeKey,
        coalescer: createWeekRefreshCoalescer(() => loadWeek({ silent: true })),
      };
      realtimeCoalescerRef.current = entry;
    }
    return entry.coalescer.request();
  }, [enabled, loadWeek, scopeKey]);
  const realtime = useRealtimeRefresh({ topics: topics || [], refresh: refreshFromRealtime });

  return {
    week,
    initialLoading,
    refreshing,
    error,
    hasLoadedCurrentWeek: Boolean(scopeKey) && loadedScope === scopeKey,
    lastSuccessfulAt,
    refresh: loadWeek,
    ...realtime,
  };
}
