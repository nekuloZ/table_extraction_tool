import { useCallback, useEffect, useState } from "react";
import { api } from "@/api";

export function useQianchuanMaterialDetail({
  assetKey,
  assetType,
  roomName,
  accountName,
  fromDate,
  toDate,
}) {
  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!assetKey) {
      setAsset(null);
      setLoading(false);
      return;
    }
    const params = new URLSearchParams({
      fromDate,
      toDate,
      tabType: assetType,
    });
    if (roomName) params.set("roomName", roomName);
    if (accountName) params.set("accountName", accountName);

    setLoading(true);
    setError("");
    try {
      const result = await api.get(`/api/qianchuan-materials/assets?${params}`);
      const assets = result.data?.assets || [];
      setAsset(assets.find((item) => item.assetKey === assetKey) || null);
    } catch (err) {
      setError(err.message || "加载详情失败");
    } finally {
      setLoading(false);
    }
  }, [accountName, assetKey, assetType, fromDate, roomName, toDate]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    asset,
    loading,
    error,
    refresh,
  };
}
