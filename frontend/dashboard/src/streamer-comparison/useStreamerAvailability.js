import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchStreamerAvailability } from "./api";

const DEBOUNCE_MS = 250;
const CACHE_LIMIT = 20;

function availabilityScope({ source, mode, startDate, endDate, roomId }) {
  if (!roomId || !source || !mode || !startDate || !endDate) return null;
  return { source, mode, startDate, endDate, roomId };
}

function scopeKey(scope) {
  return scope
    ? [scope.roomId, scope.source, scope.mode, scope.startDate, scope.endDate].join(":")
    : "";
}

function cacheResult(cache, key, data) {
  cache.delete(key);
  cache.set(key, data);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
}

function isAbort(error) {
  return error?.name === "AbortError";
}

// 页面私有副作用：它只处理“当前草稿范围能否比较”，不参与 URL、结果快照或表格数据。
export function useStreamerAvailability(input) {
  const scope = useMemo(() => availabilityScope(input), [
    input.roomId,
    input.source,
    input.mode,
    input.startDate,
    input.endDate,
  ]);
  const key = scopeKey(scope);
  const cacheRef = useRef(new Map());
  const controllerRef = useRef(null);
  const requestIdRef = useRef(0);
  const activeKeyRef = useRef(key);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [state, setState] = useState({ key: "", status: "idle", data: null, error: "" });

  useEffect(() => {
    activeKeyRef.current = key;
  }, [key]);

  useEffect(() => {
    controllerRef.current?.abort();
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    if (!scope) {
      setState({ key: "", status: "idle", data: null, error: "" });
      return undefined;
    }

    const cached = cacheRef.current.get(key);
    if (cached) {
      cacheResult(cacheRef.current, key, cached);
      setState({ key, status: "success", data: cached, error: "" });
      return undefined;
    }

    setState((current) => ({
      key,
      status: "loading",
      data: current.key === key ? current.data : null,
      error: "",
    }));
    const controller = new AbortController();
    controllerRef.current = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetchStreamerAvailability({ ...scope, signal: controller.signal });
        if (controller.signal.aborted || requestId !== requestIdRef.current) return;
        const data = response.data || response;
        cacheResult(cacheRef.current, key, data);
        setState({ key, status: "success", data, error: "" });
      } catch (error) {
        if (controller.signal.aborted || requestId !== requestIdRef.current || isAbort(error)) return;
        setState({ key, status: "error", data: null, error: error.message || "读取场次可用性失败" });
      }
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, reloadVersion, scope]);

  const retry = useCallback(() => {
    const activeKey = activeKeyRef.current;
    if (!activeKey) return;
    cacheRef.current.delete(activeKey);
    setReloadVersion((value) => value + 1);
  }, []);

  return { ...state, scope, retry };
}
