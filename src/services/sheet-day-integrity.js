function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function inputSheetId(input, sheetType) {
  return positiveId(
    sheetType === "live"
      ? input?.live_data_sheet_id ?? input?.liveDataSheetId
      : input?.qianchuan_data_sheet_id ?? input?.qianchuanDataSheetId
  );
}

function inputStatus(input = {}) {
  if (input.adopted_metric_version_id ?? input.adoptedMetricVersionId) return "adopted";
  if (input.ignored_review_event_id ?? input.ignoredReviewEventId) return "ignored";
  return "pending";
}

function buildSheetIntegrity({ sheet, inputs = [] }) {
  const status = String(sheet?.status || "pending");
  const latest = inputs[0] || null;
  const pendingCandidateCount = inputs.filter(
    (input) => inputStatus(input) === "pending"
  ).length;
  const adoptedInput = inputs.find((input) => inputStatus(input) === "adopted") || null;
  const hasInput = inputs.length > 0;
  const confirmed = status === "completed";

  return {
    sheetId: Number(sheet.id),
    inputState: confirmed ? "confirmed" : hasInput ? "received" : "missing",
    latestSourceType: latest?.source_type ?? latest?.sourceType ?? null,
    pendingCandidateCount,
    adoptedInputVersionId: adoptedInput ? Number(adoptedInput.id) : null,
    waitingPredecessor: status === "waiting_predecessor",
    needsReview: status === "needs_review",
  };
}

function summarize(items) {
  const counts = {
    missingInput: 0,
    pendingCandidate: 0,
    needsReview: 0,
    waitingPredecessor: 0,
  };
  for (const item of items) {
    if (item.inputState === "missing") counts.missingInput += 1;
    counts.pendingCandidate += item.pendingCandidateCount;
    if (item.needsReview) counts.needsReview += 1;
    if (item.waitingPredecessor) counts.waitingPredecessor += 1;
  }
  const state = Object.values(counts).some((value) => value > 0)
    ? "partial"
    : "complete";
  return { state, counts };
}

async function buildDayIntegrity({ sheetType, sheets, inputVersionRepository }) {
  const normalizedSheets = Array.isArray(sheets) ? sheets : [];
  const ids = normalizedSheets.map((sheet) => positiveId(sheet.id)).filter(Boolean);
  if (!inputVersionRepository?.listInputsForSheets) {
    return {
      state: "unavailable",
      reasonCode: "INPUT_VERSION_REPOSITORY_UNAVAILABLE",
      items: [],
      counts: null,
    };
  }

  try {
    const inputs = await inputVersionRepository.listInputsForSheets({
      sheetType,
      sheetIds: ids,
    });
    const bySheetId = new Map();
    for (const input of inputs) {
      const sheetId = inputSheetId(input, sheetType);
      if (!sheetId) continue;
      const bucket = bySheetId.get(sheetId) || [];
      bucket.push(input);
      bySheetId.set(sheetId, bucket);
    }
    const items = normalizedSheets.map((sheet) =>
      buildSheetIntegrity({ sheet, inputs: bySheetId.get(Number(sheet.id)) || [] })
    );
    return { ...summarize(items), items };
  } catch {
    return {
      state: "unavailable",
      reasonCode: "INPUT_VERSION_READ_FAILED",
      items: [],
      counts: null,
    };
  }
}

module.exports = {
  buildDayIntegrity,
  buildSheetIntegrity,
  inputStatus,
};
