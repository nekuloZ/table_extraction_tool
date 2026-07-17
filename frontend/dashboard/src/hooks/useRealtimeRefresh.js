import { useCallback, useEffect, useRef, useState } from "react";
import { eventStreamUrl } from "@/api";

function isEditingDocument() {
  const element = document.activeElement;
  return Boolean(
    element &&
      (element.matches("input, textarea, select") || element.isContentEditable)
  );
}

export function useRealtimeRefresh({ topics, refresh }) {
  const refreshRef = useRef(refresh);
  const topicsRef = useRef(new Set(topics));
  const timerRef = useRef(null);
  const [remotePending, setRemotePending] = useState(false);
  const remotePendingRef = useRef(false);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    topicsRef.current = new Set(topics);
  }, [topics]);

  const runRefresh = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = window.setTimeout(async () => {
      timerRef.current = null;
      try {
        await refreshRef.current();
        remotePendingRef.current = false;
        setRemotePending(false);
      } catch {
        remotePendingRef.current = true;
        setRemotePending(true);
      }
    }, 250);
  }, []);

  const applyPending = useCallback(() => {
    runRefresh();
  }, [runRefresh]);

  useEffect(() => {
    if (typeof EventSource === "undefined") return undefined;
    if (import.meta.env.VITE_DEMO_MODE) return undefined;
    const stream = new EventSource(eventStreamUrl());
    const onChanged = (event) => {
      try {
        const payload = JSON.parse(event.data || "{}");
        if (!payload.topics?.some((topic) => topicsRef.current.has(topic))) {
          return;
        }
        if (document.hidden || isEditingDocument()) {
          remotePendingRef.current = true;
          setRemotePending(true);
          return;
        }
        runRefresh();
      } catch {
        remotePendingRef.current = true;
        setRemotePending(true);
      }
    };
    const onVisibilityChange = () => {
      if (!document.hidden && remotePendingRef.current) runRefresh();
    };
    stream.addEventListener("changed", onChanged);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stream.removeEventListener("changed", onChanged);
      stream.close();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [runRefresh]);

  return {
    remotePending,
    applyPending,
  };
}
