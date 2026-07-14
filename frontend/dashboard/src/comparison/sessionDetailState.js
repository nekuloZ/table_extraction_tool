function normalizeEvidenceError(value) {
  if (!value) return "";
  return typeof value === "string"
    ? value
    : value?.message || String(value);
}

export function readSessionMetric(sheet, key) {
  if (!sheet) return null;
  const sources = [
    sheet.finalMetrics || sheet.final_metrics,
    sheet.calculatedMetrics || sheet.calculated_metrics,
    sheet.normalizedMetrics || sheet.normalized_metrics,
    sheet.rawMetrics || sheet.raw_metrics,
    sheet.metrics,
  ].filter(Boolean);

  for (const source of sources) {
    const raw = source[key];
    const value =
      raw &&
      typeof raw === "object" &&
      Object.prototype.hasOwnProperty.call(raw, "value")
        ? raw.value
        : raw;
    if (value === null || value === undefined || value === "") continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

export function buildSessionSummaryValues(liveSheet, qianchuanSheet) {
  return {
    liveRevenue: readSessionMetric(liveSheet, "liveRevenue"),
    qianchuanSpend: readSessionMetric(qianchuanSheet, "qianchuanSpend"),
    paymentRoi: readSessionMetric(qianchuanSheet, "qianchuanPaymentRoi"),
    returnRate: readSessionMetric(liveSheet, "returnRate"),
    dealPeople: readSessionMetric(liveSheet, "dealPeople"),
    cumulativeViewers: readSessionMetric(liveSheet, "cumulativeViewers"),
  };
}

export function buildSessionEvidenceState(data = {}) {
  const liveSheet = data?.liveSheet || null;
  const qianchuanSheet = data?.qianchuanSheet || null;
  const materialSheets = Array.isArray(data?.materialSheets)
    ? data.materialSheets
    : [];
  const qianchuanError = normalizeEvidenceError(
    data?.evidenceErrors?.qianchuan
  );
  const materialLoaderConnected = data?.materialLoaderConnected === true;

  return {
    hasLiveSheet: Boolean(liveSheet?.id),
    snapshotId: liveSheet?.currentSnapshotId || null,
    qianchuan: {
      status: qianchuanError
        ? "error"
        : qianchuanSheet
          ? "ready"
          : "partial",
      error: qianchuanError,
    },
    materials: {
      status: materialLoaderConnected ? "ready" : "partial",
      loaderConnected: materialLoaderConnected,
      count: materialSheets.length,
    },
  };
}

export async function loadSessionEvidenceData(
  sheetId,
  { fetchLiveSheet, fetchQianchuanSheets }
) {
  const liveSheet = await fetchLiveSheet(sheetId);
  if (!liveSheet) return null;
  let qianchuanSheet = null;
  const evidenceErrors = {};

  if (liveSheet?.businessDate) {
    try {
      const qianchuanResult = await fetchQianchuanSheets(
        liveSheet.businessDate
      );
      const qianchuanSheets = Array.isArray(qianchuanResult)
        ? qianchuanResult
        : [];
      qianchuanSheet =
        qianchuanSheets.find(
          (sheet) => Number(sheet.liveDataSheetId) === Number(liveSheet.id)
        ) || null;
    } catch (error) {
      evidenceErrors.qianchuan =
        normalizeEvidenceError(error) || "关联千川数据读取失败";
    }
  }

  return {
    liveSheet,
    qianchuanSheet,
    materialSheets: [],
    materialLoaderConnected: false,
    evidenceErrors,
  };
}

export function resolveSessionDetailBranch({
  value,
  initialLoading,
  error,
} = {}) {
  if (value?.liveSheet) return "content";
  if (initialLoading) return "loading";
  if (error) return "error";
  return "not-found";
}

export function buildSessionReturnTarget({
  returnState,
  currentSearch = "",
  restoreNavigation,
} = {}) {
  const navigation =
    returnState?.navigation && typeof restoreNavigation === "function"
      ? restoreNavigation(returnState.navigation)
      : null;

  return {
    to: {
      pathname: "/live-comparison",
      search: returnState?.search || currentSearch,
    },
    options: {
      state: navigation ? { restoreState: navigation } : undefined,
      replace: true,
    },
  };
}
