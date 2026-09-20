import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { refreshDataSheetPendingMessages } from "@/hooks/useDataSheetPendingMessages";
import { isSheetRevisionConflict } from "@/sheets/revisionConflict";

export function useSheetReview({ apiBase, selectedSheet, refreshDay }) {
  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [revisionConflict, setRevisionConflict] = useState(null);
  const requestSequence = useRef(0);
  // Scope is a visit, not just an ID: switching A → B → A must retire A's old callbacks.
  const selection = useMemo(() => ({}), [apiBase, selectedSheet?.id]);
  const activeSelection = useRef(null);
  useLayoutEffect(() => {
    activeSelection.current = selection;
    setReview(null);
    setError(null);
    setLoading(false);
    setRevisionConflict(null);
    return () => {
      activeSelection.current = null;
      requestSequence.current++;
    };
  }, [selection]);
  const isCurrentSelection = useCallback(
    () => activeSelection.current === selection,
    [selection]
  );

  const refreshReview = useCallback(async () => {
    if (!isCurrentSelection()) return null;
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId) || sheetId <= 0) {
      setReview(null);
      setError(null);
      return null;
    }
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get(`${apiBase}/${sheetId}/review`);
      if (!isCurrentSelection() || sequence !== requestSequence.current) return null;
      setReview(result.data || null);
      return result.data || null;
    } catch (nextError) {
      if (isCurrentSelection() && sequence === requestSequence.current) {
        setError(nextError);
      }
      throw nextError;
    } finally {
      if (isCurrentSelection() && sequence === requestSequence.current) setLoading(false);
    }
  }, [apiBase, isCurrentSelection, selectedSheet?.id, selectedSheet?.revision]);

  useEffect(() => {
    void refreshReview().catch(() => {});
  }, [refreshReview]);

  useEffect(() => {
    setRevisionConflict(null);
  }, [apiBase, selectedSheet?.id, selectedSheet?.revision]);

  const refreshAfterMutation = useCallback(async () => {
    if (!isCurrentSelection()) return;
    await Promise.all([refreshDay?.(), refreshReview()]);
    if (!isCurrentSelection()) return;
    refreshDataSheetPendingMessages();
  }, [isCurrentSelection, refreshDay, refreshReview]);
  const reportRevisionConflict = useCallback((nextError) => {
    if (!isCurrentSelection()) return false;
    if (isSheetRevisionConflict(nextError)) {
      setRevisionConflict({ message: nextError.message || "版本已更新" });
      return true;
    }
    return false;
  }, [isCurrentSelection]);
  const runMutation = useCallback(async (run) => {
    try {
      return await run();
    } catch (nextError) {
      reportRevisionConflict(nextError);
      throw nextError;
    }
  }, [reportRevisionConflict]);
  const refreshAfterConflict = useCallback(async () => {
    if (!isCurrentSelection()) return;
    await Promise.all([refreshDay?.(), refreshReview()]);
    if (!isCurrentSelection()) return;
    setRevisionConflict(null);
    refreshDataSheetPendingMessages();
  }, [isCurrentSelection, refreshDay, refreshReview]);

  const prepareOcr = useCallback(async (file) => {
    const sheetId = Number(selectedSheet?.id);
    if (!isCurrentSelection() || !Number.isInteger(sheetId) || sheetId <= 0 || !file) return null;
    const formData = new FormData();
    formData.append("image", file, file.name || "ocr-supplement.png");
    return runMutation(async () => {
      const result = await api.post(`${apiBase}/${sheetId}/ocr-previews`, formData);
      return isCurrentSelection() ? result.data || null : null;
    });
  }, [apiBase, isCurrentSelection, runMutation, selectedSheet?.id]);

  const prepareSavedOcr = useCallback(async (snapshotId) => {
    const sheetId = Number(selectedSheet?.id);
    if (!isCurrentSelection() || !Number.isInteger(sheetId) || sheetId <= 0) return null;
    return runMutation(async () => {
      const result = await api.post(`${apiBase}/${sheetId}/ocr-previews`, { snapshotId });
      return isCurrentSelection() ? result.data || null : null;
    });
  }, [apiBase, isCurrentSelection, runMutation, selectedSheet?.id]);

  const refreshCandidateAfterAdoptionFailure = useCallback(async () => {
    // 候选已成功写入，但完成态数据单会拒绝普通采用；立即刷新以显示整链重开入口。
    await refreshReview().catch(() => {});
  }, [refreshReview]);

  const submitAndAdoptCandidate = useCallback(async (sheetId, candidateUrl, payload) => {
    try {
      return await runMutation(async () => {
        const candidate = await api.post(candidateUrl, payload);
        const inputVersionId = Number(candidate.data?.inputVersionId);
        if (!Number.isInteger(inputVersionId) || inputVersionId <= 0) {
          return candidate.data || null;
        }
        const latestRevision = Number(
          candidate.data?.sheet?.revision ?? candidate.data?.revision
        );
        const result = await api.post(
          `${apiBase}/${sheetId}/input-candidates/${inputVersionId}/adopt`,
          {
            expectedRevision:
              Number.isInteger(latestRevision) && latestRevision > 0
                ? latestRevision
                : payload.expectedRevision,
          }
        );
        await refreshAfterMutation();
        return result.data || null;
      });
    } catch (error) {
      await refreshCandidateAfterAdoptionFailure();
      throw error;
    }
  }, [apiBase, refreshAfterMutation, refreshCandidateAfterAdoptionFailure, runMutation]);

  const submitOcr = useCallback(async ({ previewId, basePatch }) => {
    const sheetId = Number(selectedSheet?.id);
    if (!isCurrentSelection() || !Number.isInteger(sheetId) || sheetId <= 0 || !previewId) return null;
    return runMutation(async () => {
      const candidate = await api.post(`${apiBase}/${sheetId}/ocr-inputs`, {
        previewId,
        basePatch,
        expectedRevision: selectedSheet.revision,
      });
      const candidateId = Number(candidate.data?.inputVersionId);
      if (!Number.isInteger(candidateId) || candidateId <= 0) {
        const nextError = new Error("候选提交结果未知，请刷新候选记录核对，不要重复提交");
        nextError.code = "OCR_CANDIDATE_RESULT_UNKNOWN";
        throw nextError;
      }
      // The write has completed. A failed read must not turn it into a retryable write.
      let refreshError = null;
      try {
        await refreshAfterMutation();
      } catch (nextError) {
        refreshError = nextError.message || "候选已创建，但刷新失败";
      }
      return { ...candidate.data, candidateCreated: true, refreshError };
    });
  }, [apiBase, isCurrentSelection, refreshAfterMutation, runMutation, selectedSheet]);

  const submitManual = useCallback(async ({ basePatch, reason }) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId)) return null;
    return submitAndAdoptCandidate(sheetId, `${apiBase}/${sheetId}/manual-inputs`, {
      basePatch,
      reason,
      expectedRevision: selectedSheet.revision,
    });
  }, [apiBase, selectedSheet, submitAndAdoptCandidate]);

  const adoptCandidate = useCallback(async (inputVersionId) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId)) return null;
    return runMutation(async () => {
      const result = await api.post(
        `${apiBase}/${sheetId}/input-candidates/${inputVersionId}/adopt`,
        { expectedRevision: selectedSheet.revision }
      );
      await refreshAfterMutation();
      return result.data || null;
    });
  }, [apiBase, refreshAfterMutation, runMutation, selectedSheet]);

  const reopenAndAdoptCandidate = useCallback(async (inputVersionId) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId)) return null;
    const completedRevisions = Object.fromEntries(
      (review?.reopenPlan?.completedSheets || []).map((item) => [
        item.id,
        item.revision,
      ])
    );
    return runMutation(async () => {
      const result = await api.post(
        `${apiBase}/${sheetId}/input-candidates/${inputVersionId}/reopen-and-adopt`,
        { expectedRevision: selectedSheet.revision, completedRevisions }
      );
      await refreshAfterMutation();
      return result.data || null;
    });
  }, [apiBase, refreshAfterMutation, review?.reopenPlan?.completedSheets, runMutation, selectedSheet]);

  const restoreMetricVersion = useCallback(async (metricVersionId) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId)) return null;
    const completedRevisions = Object.fromEntries(
      (review?.reopenPlan?.completedSheets || []).map((item) => [
        item.id,
        item.revision,
      ])
    );
    return runMutation(async () => {
      const result = await api.post(
        `${apiBase}/${sheetId}/metric-versions/${metricVersionId}/restore`,
        {
          expectedRevision: selectedSheet.revision,
          reopen: Boolean(review?.reopenPlan?.required),
          completedRevisions,
        }
      );
      await refreshAfterMutation();
      return result.data || null;
    });
  }, [apiBase, refreshAfterMutation, review?.reopenPlan, runMutation, selectedSheet]);

  const ignoreCandidate = useCallback(async ({ inputVersionId, reason }) => {
    return runMutation(async () => {
      const result = await api.post(`${apiBase}/input-candidates/${inputVersionId}/ignore`, {
        reason,
      });
      await refreshAfterMutation();
      return result.data || null;
    });
  }, [apiBase, refreshAfterMutation, runMutation]);

  return {
    review,
    reviewSheet: review?.sheet || selectedSheet || null,
    reviewLoading: loading,
    reviewError: error,
    revisionConflict,
    refreshReview,
    refreshAfterConflict,
    reportRevisionConflict,
    prepareOcr,
    prepareSavedOcr,
    submitOcr,
    submitManual,
    adoptCandidate,
    reopenAndAdoptCandidate,
    restoreMetricVersion,
    ignoreCandidate,
  };
}
