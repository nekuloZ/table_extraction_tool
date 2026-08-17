import { useCallback, useEffect, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";

const TOPICS = ["live-data", "qianchuan-data"];
const REFRESH_EVENT = "data-sheet-pending-messages:refresh";

export function refreshDataSheetPendingMessages() {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

export function useDataSheetPendingMessages() {
  const [messages, setMessages] = useState([]);

  const refresh = useCallback(async () => {
    const result = await api.get("/api/data-sheet-pending-messages?limit=100");
    setMessages(result.data?.messages || []);
  }, []);

  useEffect(() => {
    void refresh().catch(() => {});
    const onRefresh = () => void refresh().catch(() => {});
    window.addEventListener(REFRESH_EVENT, onRefresh);
    window.addEventListener("focus", onRefresh);
    return () => {
      window.removeEventListener(REFRESH_EVENT, onRefresh);
      window.removeEventListener("focus", onRefresh);
    };
  }, [refresh]);

  useRealtimeRefresh({ topics: TOPICS, refresh });

  return { messages, refresh };
}
