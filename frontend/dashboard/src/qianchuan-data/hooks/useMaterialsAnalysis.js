import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { EMPTY_ANALYSIS, uniqueText } from "@/qianchuan-data/lib/materials";
import {
  createLatestRequestGate,
  isAbortError,
} from "@/qianchuan-data/lib/materialsRequest";

export function useQianchuanMaterialsAnalysis({ fromDate, toDate, tabType }) {
  const [selectedRoom, setSelectedRoom] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [optionAssets, setOptionAssets] = useState([]);
  const [analysis, setAnalysis] = useState(EMPTY_ANALYSIS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestGateRef = useRef(null);
  const hasSuccessfulDataRef = useRef(false);
  if (!requestGateRef.current) {
    requestGateRef.current = createLatestRequestGate();
  }

  const loadAnalysis = useCallback(
    async (signal) => {
      const params = new URLSearchParams({
        fromDate,
        toDate,
        tabType,
      });
      if (selectedRoom) params.set("roomName", selectedRoom);
      if (selectedAccount) params.set("accountName", selectedAccount);

      const optionParams = new URLSearchParams({
        fromDate,
        toDate,
        tabType: "all",
      });
      const [result, optionResult] = await Promise.all([
        api.get(`/api/qianchuan-materials/assets?${params}`, { signal }),
        api.get(`/api/qianchuan-materials/assets?${optionParams}`, { signal }),
      ]);
      return {
        analysis: result.data || EMPTY_ANALYSIS,
        optionAssets: optionResult.data?.assets || [],
      };
    },
    [fromDate, selectedAccount, selectedRoom, tabType, toDate]
  );

  const refresh = useCallback(
    async ({ silent = false } = {}) => {
      const request = requestGateRef.current.start();
      setLoading(true);
      setNotice("");
      setError("");
      try {
        const next = await loadAnalysis(request.signal);
        if (!request.isLatest()) return;
        setAnalysis(next.analysis);
        setOptionAssets(next.optionAssets);
        hasSuccessfulDataRef.current = true;
        if (!silent) setNotice("素材数据已刷新。");
      } catch (err) {
        if (!request.isLatest() || isAbortError(err)) return;
        const message = err.message || "加载素材数据失败";
        setError(
          hasSuccessfulDataRef.current
            ? `${message}，当前显示上次成功数据。`
            : message
        );
      } finally {
        if (request.isLatest()) setLoading(false);
      }
    },
    [loadAnalysis]
  );

  useEffect(() => {
    refresh({ silent: true });
  }, [refresh]);

  useEffect(
    () => () => {
      requestGateRef.current?.abort();
    },
    []
  );

  const refreshFromRealtime = useCallback(
    () => refresh({ silent: true }),
    [refresh]
  );
  const realtime = useRealtimeRefresh({
    topics: ["qianchuan-materials", "qianchuan-data"],
    refresh: refreshFromRealtime,
  });

  const roomOptions = useMemo(
    () => uniqueText(optionAssets.map((asset) => asset.roomName)),
    [optionAssets]
  );

  const accountOptions = useMemo(() => {
    const source = optionAssets.filter(
      (asset) => !selectedRoom || asset.roomName === selectedRoom
    );
    return uniqueText(source.map((item) => item.accountName));
  }, [optionAssets, selectedRoom]);

  useEffect(() => {
    if (!roomOptions.length) {
      if (selectedRoom) setSelectedRoom("");
      return;
    }
    if (!roomOptions.includes(selectedRoom)) {
      setSelectedRoom(roomOptions[0]);
    }
  }, [roomOptions, selectedRoom]);

  useEffect(() => {
    if (!accountOptions.length) {
      if (selectedAccount) setSelectedAccount("");
      return;
    }
    if (!accountOptions.includes(selectedAccount)) {
      setSelectedAccount(accountOptions[0]);
    }
  }, [accountOptions, selectedAccount]);

  return {
    analysis,
    loading,
    error,
    notice,
    refresh,
    roomOptions,
    accountOptions,
    selectedRoom,
    setSelectedRoom,
    selectedAccount,
    setSelectedAccount,
    ...realtime,
  };
}
