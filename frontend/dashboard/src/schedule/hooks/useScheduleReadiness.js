import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";

export function useScheduleReadiness({
  roomId,
  from,
  to,
  enabled = true,
  revisionKey = "",
}) {
  const [readiness, setReadiness] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const requestSequenceRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestSequenceRef.current;
    if (!enabled || !roomId || !from || !to) {
      setReadiness(null);
      setError(null);
      setLoading(false);
      return null;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await api.get(
        `/api/schedules/readiness?roomId=${encodeURIComponent(roomId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      if (requestSequenceRef.current !== requestId) return null;
      setReadiness(result.data);
      return result.data;
    } catch (requestError) {
      if (requestSequenceRef.current !== requestId) return null;
      setReadiness(null);
      setError(scheduleRecovery(requestError));
      return null;
    } finally {
      if (requestSequenceRef.current === requestId) setLoading(false);
    }
  }, [enabled, from, revisionKey, roomId, to]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequenceRef.current += 1;
    };
  }, [refresh]);

  return { readiness, loading, error, refresh };
}
