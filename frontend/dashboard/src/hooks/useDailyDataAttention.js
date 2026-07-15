import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { shanghaiDate } from "../lib/date";
import { useRealtimeRefresh } from "./useRealtimeRefresh";
import { buildDailyDataAttention } from "./dailyDataAttention";

export const DAILY_DATA_ATTENTION_TOPICS = [
  "live-data",
  "qianchuan-data",
  "schedule",
];

export default function useDailyDataAttention() {
  const [attention, setAttention] = useState(() =>
    buildDailyDataAttention()
  );
  const requestSequenceRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestSequenceRef.current;
    const today = shanghaiDate();
    const [liveResult, qianchuanResult] = await Promise.all([
      api.get(`/api/live-data-sheets?date=${encodeURIComponent(today)}`),
      api.get(
        `/api/qianchuan-data-sheets?date=${encodeURIComponent(today)}`
      ),
    ]);
    if (requestId !== requestSequenceRef.current) return null;

    const nextAttention = buildDailyDataAttention({
      liveSheets: liveResult.data?.sheets,
      qianchuanSheets: qianchuanResult.data?.sheets,
    });
    setAttention(nextAttention);
    return nextAttention;
  }, []);

  useEffect(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  useEffect(() => {
    const handleFocus = () => refresh().catch(() => undefined);
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refresh]);

  useRealtimeRefresh({
    topics: DAILY_DATA_ATTENTION_TOPICS,
    refresh,
  });

  return attention;
}
