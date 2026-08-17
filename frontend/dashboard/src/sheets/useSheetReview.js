import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { refreshDataSheetPendingMessages } from "@/hooks/useDataSheetPendingMessages";
import { isSheetRevisionConflict } from "@/sheets/revisionConflict";

export function useSheetReview({ apiBase, selectedSheet, refreshDay }) {
  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [revisionConflict, setRevisionConflict] = useState(null);
  const requestSequence = useRef(0);

  const refreshReview = useCallback(async () => {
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
      if (sequence !== requestSequence.current) return null;
      setReview(result.data || null);
      return result.data || null;
    } catch (nextError) {
      if (sequence === requestSequence.current) {
        setReview(null);
        setError(nextError);
      }
      throw nextError;
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [apiBase, selectedSheet?.id, selectedSheet?.revision]);

  useEffect(() => {
    void refreshReview().catch(() => {});
  }, [refreshReview]);

  useEffect(() => {
    setRevisionConflict(null);
  }, [apiBase, selectedSheet?.id, selectedSheet?.revision]);

  const refreshAfterMutation = useCallback(async () => {
    await Promise.all([refreshDay?.(), refreshReview()]);
    refreshDataSheetPendingMessages();
  }, [refreshDay, refreshReview]);
  const reportRevisionConflict = useCallback((nextError) => {
    if (isSheetRevisionConflict(nextError)) {
      setRevisionConflict({ message: nextError.message || "版本已更新" });
      return true;
    }
    return false;
  }, []);
  const runMutation = useCallback(async (run) => {
    try {
      return await run();
    } catch (nextError) {
      reportRevisionConflict(nextError);
      throw nextError;
    }
  }, [reportRevisionConflict]);
  const refreshAfterConflict = useCallback(async () => {
    await Promise.all([refreshDay?.(), refreshReview()]);
    setRevisionConflict(null);
    refreshDataSheetPendingMessages();
  }, [refreshDay, refreshReview]);

  const prepareOcr = useCallback(async (file) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId) || !file) return null;
    const formData = new FormData();
    formData.append("image", file, file.name || "ocr-supplement.png");
    return runMutation(async () => {
      const result = await api.post(`${apiBase}/${sheetId}/ocr-previews`, formData);
      return result.data || null;
    });
  }, [apiBase, runMutation, selectedSheet?.id]);

  const refreshCandidateAfterAdoptionFailure = useCallback(async () => {
    // 候选已成功写入，但完成态数据单会拒绝普通采用；立即刷新以显示整链重开入口。
    await refreshReview().catch(() => {});
  }, [refreshReview]);

  const submitOcr = useCallback(async ({ previewId, basePatch }) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId) || !previewId) return null;
    try {
      return await runMutation(async () => {
        const candidate = await api.post(`${apiBase}/${sheetId}/ocr-inputs`, {
          previewId,
          basePatch,
          expectedRevision: selectedSheet.revision,
        });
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
                : selectedSheet.revision,
          }
        );
        await refreshAfterMutation();
        return result.data || null;
      });
    } catch (error) {
      await refreshCandidateAfterAdoptionFailure();
      throw error;
    }
  }, [apiBase, refreshAfterMutation, refreshCandidateAfterAdoptionFailure, runMutation, selectedSheet]);

  const submitManual = useCallback(async ({ basePatch, reason }) => {
    const sheetId = Number(selectedSheet?.id);
    if (!Number.isInteger(sheetId)) return null;
    try {
      return await runMutation(async () => {
        const candidate = await api.post(`${apiBase}/${sheetId}/manual-inputs`, {
          basePatch,
          reason,
          expectedRevision: selectedSheet.revision,
        });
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
                : selectedSheet.revision,
          }
        );
        await refreshAfterMutation();
        return result.data || null;
      });
    } catch (error) {
      await refreshCandidateAfterAdoptionFailure();
      throw error;
    }
  }, [apiBase, refreshAfterMutation, refreshCandidateAfterAdoptionFailure, runMutation, selectedSheet]);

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
    submitOcr,
    submitManual,
    adoptCandidate,
    reopenAndAdoptCandidate,
    restoreMetricVersion,
    ignoreCandidate,
  };
}
