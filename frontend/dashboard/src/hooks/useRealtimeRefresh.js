import { useCallback, useEffect, useRef, useState } from "react";
import { eventStreamUrl } from "@/api";
import { subscribeRealtimeEvents } from "./realtimeEventStream.js";

function isEditingDocument() {
  const element = document.activeElement;
  return Boolean(
    element &&
      (element.matches("input, textarea, select") || element.isContentEditable)
  );
}

export function useRealtimeRefresh({ topics, refresh, recoverOnReconnect = false, refreshWhileEditing = false, isRefreshBlocked }) {
  const refreshRef = useRef(refresh);
  const blockedRef = useRef(isRefreshBlocked);
  blockedRef.current = isRefreshBlocked;
  const topicsRef = useRef(new Set(topics));
  const timerRef = useRef(null);
  const revisionRef = useRef(0);
  const [remotePending, setRemotePending] = useState(false);
  const remotePendingRef = useRef(false);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    topicsRef.current = new Set(topics);
  }, [topics]);

  const runRefresh = useCallback((manual = false) => {
    if (timerRef.current) return;
    timerRef.current = window.setTimeout(async () => {
      timerRef.current = null;
      const revision = ++revisionRef.current;
      // Focus can change during the debounce; reconnect/focus must use the same
      // draft protection as changed events. Explicit refresh remains available.
      if (!manual && (document.hidden || blockedRef.current?.() ||
          (!refreshWhileEditing && isEditingDocument()))) {
        remotePendingRef.current = true;
        setRemotePending(true);
        return;
      }
      try {
        const result = await refreshRef.current();
        if (recoverOnReconnect && result === false) throw new Error("Refresh incomplete");
        if (revision !== revisionRef.current) return;
        remotePendingRef.current = false;
        setRemotePending(false);
      } catch {
        if (revision !== revisionRef.current) return;
        remotePendingRef.current = true;
        setRemotePending(true);
      }
    }, 250);
  }, [recoverOnReconnect, refreshWhileEditing]);

  // applyPending also works without SSE (Demo/unsupported browser); cancel its timer on unmount.
  useEffect(() => () => {
    revisionRef.current += 1;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const applyPending = useCallback(() => {
    runRefresh(true);
  }, [runRefresh]);

  useEffect(() => {
    if (typeof EventSource === "undefined") return undefined;
    if (import.meta.env.VITE_DEMO_MODE) return undefined;
    const onChanged = (event) => {
      try {
        const payload = JSON.parse(event.data || "{}");
        if (!payload.topics?.some((topic) => topicsRef.current.has(topic))) {
          return;
        }
        revisionRef.current += 1;
        if (document.hidden || (!refreshWhileEditing && isEditingDocument())) {
          remotePendingRef.current = true;
          setRemotePending(true);
          return;
        }
        runRefresh();
      } catch {
        revisionRef.current += 1;
        remotePendingRef.current = true;
        setRemotePending(true);
      }
    };
    const onVisibilityChange = () => {
      if (!document.hidden && (recoverOnReconnect || remotePendingRef.current)) runRefresh();
    };
    const onFocusOut = () => {
      if (recoverOnReconnect && remotePendingRef.current) runRefresh();
    };
    const onReady = () => {
      if (!recoverOnReconnect) return;
      revisionRef.current += 1;
      remotePendingRef.current = true;
      setRemotePending(true);
      if (!document.hidden && (refreshWhileEditing || !isEditingDocument())) runRefresh();
    };
    const onDisconnected = () => {
      if (!recoverOnReconnect) return;
      revisionRef.current += 1;
      remotePendingRef.current = true;
      setRemotePending(true);
    };
    const unsubscribe = subscribeRealtimeEvents(eventStreamUrl(), {
      ready: onReady, error: onDisconnected, changed: onChanged,
    });
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (recoverOnReconnect) document.addEventListener("focusout", onFocusOut);
    if (recoverOnReconnect) window.addEventListener("focus", onVisibilityChange);
    return () => {
      revisionRef.current += 1;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("focus", onVisibilityChange);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [runRefresh, recoverOnReconnect, refreshWhileEditing]);

  return {
    remotePending,
    applyPending,
  };
}
