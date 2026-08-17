import { useEffect, useRef, useState } from "react";
import { nextPluginInputDeadline } from "@/sheets/dataCompleteness";

const MAX_TIMEOUT_MS = 2_147_000_000;

export function useDataCompletenessClock({
  enabled = false,
  integrity,
  sheets = [],
  businessDate,
  onDeadline,
} = {}) {
  const [tick, setTick] = useState(0);
  const onDeadlineRef = useRef(onDeadline);
  onDeadlineRef.current = onDeadline;

  useEffect(() => {
    if (!enabled || !businessDate || !integrity) return undefined;
    const deadline = nextPluginInputDeadline({ integrity, sheets, businessDate });
    if (!deadline) return undefined;
    const delay = Math.max(0, Math.min(deadline - Date.now(), MAX_TIMEOUT_MS));
    const timer = window.setTimeout(() => {
      setTick((current) => current + 1);
      void onDeadlineRef.current?.();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [businessDate, enabled, integrity, sheets, tick]);

  return tick;
}
