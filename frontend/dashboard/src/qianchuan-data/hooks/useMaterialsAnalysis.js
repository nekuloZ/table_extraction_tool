import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { EMPTY_ANALYSIS, uniqueText } from "@/qianchuan-data/lib/materials";

export function useQianchuanMaterialsAnalysis({ fromDate, toDate, tabType }) {
  const [selectedRoom, setSelectedRoom] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [optionAssets, setOptionAssets] = useState([]);
  const [analysis, setAnalysis] = useState(EMPTY_ANALYSIS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadAnalysis = useCallback(async () => {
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
      api.get(`/api/qianchuan-materials/assets?${params}`),
      api.get(`/api/qianchuan-materials/assets?${optionParams}`),
    ]);
    setAnalysis(result.data || EMPTY_ANALYSIS);
    setOptionAssets(optionResult.data?.assets || []);
  }, [fromDate, selectedAccount, selectedRoom, tabType, toDate]);

  const refresh = useCallback(
    async ({ silent = false } = {}) => {
      setLoading(true);
      setError("");
      try {
        await loadAnalysis();
        if (!silent) setNotice("素材数据已刷新。");
      } catch (err) {
        setError(err.message || "加载素材数据失败");
        setAnalysis(EMPTY_ANALYSIS);
        setOptionAssets([]);
      } finally {
        setLoading(false);
      }
    },
    [loadAnalysis]
  );

  useEffect(() => {
    refresh({ silent: true });
  }, [refresh]);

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
