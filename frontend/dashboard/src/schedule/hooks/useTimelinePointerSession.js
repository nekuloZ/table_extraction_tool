import { useCallback, useEffect, useRef } from "react";
import { startPointerSession } from "@/schedule/lib/pointer-session";

export function useTimelinePointerSession() {
  const interactionRef = useRef(null);
  const sessionControlRef = useRef(null);

  const clearPointerSession = useCallback(() => {
    sessionControlRef.current?.stop();
    sessionControlRef.current = null;
    interactionRef.current = null;
  }, []);

  const beginPointerSession = useCallback(
    (session, handlers = {}) => {
      clearPointerSession();
      interactionRef.current = session;
      sessionControlRef.current = startPointerSession({
        target: typeof window === "undefined" ? null : window,
        session,
        onMove: handlers.onMove,
        onUp: (event, activeSession) => {
          try {
            handlers.onUp?.(event, activeSession);
          } finally {
            sessionControlRef.current = null;
            interactionRef.current = null;
          }
        },
        onCancel: (event, activeSession) => {
          try {
            handlers.onCancel?.(event, activeSession);
          } finally {
            sessionControlRef.current = null;
            interactionRef.current = null;
          }
        },

      });
    },
    [clearPointerSession]
  );

  useEffect(() => clearPointerSession, [clearPointerSession]);

  return {
    interactionRef,
    beginPointerSession,
    clearPointerSession,
  };
}
