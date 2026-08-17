import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { refreshDataSheetPendingMessages } from "@/hooks/useDataSheetPendingMessages";

export function useUnresolvedPluginInputs({ apiBase }) {
  const [inputs, setInputs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get(`${apiBase}/unresolved-inputs`);
      if (sequence !== requestSequence.current) return [];
      const nextInputs = Array.isArray(result.data) ? result.data : [];
      setInputs(nextInputs);
      return nextInputs;
    } catch (nextError) {
      if (sequence === requestSequence.current) {
        setError(nextError);
      }
      throw nextError;
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    void refresh().catch(() => {});
  }, [refresh]);

  const assignInput = useCallback(async ({ inputVersionId, sheet }) => {
    const sheetId = Number(sheet?.id);
    if (!Number.isInteger(sheetId) || sheetId <= 0) {
      throw new Error("请先选择要归属的数据单");
    }
    const result = await api.post(
      `${apiBase}/input-submissions/${inputVersionId}/assign`,
      { sheetId, expectedRevision: sheet.revision }
    );
    await refresh();
    refreshDataSheetPendingMessages();
    return result.data || null;
  }, [apiBase, refresh]);

  return { inputs, loading, error, refresh, assignInput };
}
