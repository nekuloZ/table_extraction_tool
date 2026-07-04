function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function hasDraftOverride(draftOverrides = {}, key) {
  return Object.prototype.hasOwnProperty.call(draftOverrides || {}, key);
}

export function buildDraftFinalMetrics(sheet = {}, draftOverrides = {}) {
  const finalMetrics = {
    ...(sheet.finalMetrics || {}),
    ...(sheet.calculatedMetrics || {}),
  };

  for (const [key, value] of Object.entries(draftOverrides || {})) {
    finalMetrics[key] = {
      ...(sheet.finalMetrics?.[key] || sheet.calculatedMetrics?.[key] || {}),
      value,
    };
  }

  return finalMetrics;
}

export function buildNextDraftOverrides(
  draftOverrides = {},
  key,
  rawValue,
  calculatedValue
) {
  const next = { ...(draftOverrides || {}) };
  const inputValue = typeof rawValue === "string" ? rawValue.trim() : rawValue;
  const shouldClear =
    inputValue === "" || inputValue === null || inputValue === undefined;

  if (shouldClear) {
    delete next[key];
    return next;
  }

  const number = Number(inputValue);
  const calculatedNumber = finiteNumber(calculatedValue);
  if (!Number.isFinite(number) || number === calculatedNumber) {
    delete next[key];
    return next;
  }

  next[key] = number;
  return next;
}

export function buildPredecessorValue(sheet = {}, key) {
  if (!sheet.predecessorSheetId) return null;

  const normalizedValue = finiteNumber(sheet.normalizedMetrics?.[key]?.value);
  const calculatedValue = finiteNumber(sheet.calculatedMetrics?.[key]?.value);
  if (normalizedValue === null || calculatedValue === null) return null;

  return Number((normalizedValue - calculatedValue).toFixed(4));
}

export function buildMetricSourceLabel({ meta = {}, isAdjusted, isContinuation }) {
  if (meta.computed) return "自动";
  if (meta.manual) return "人工录入";
  if (isAdjusted) return "已修正";
  if (isContinuation) return "接播扣减";
  return "OCR";
}

export function buildMetricAuditSteps({
  normalizedValue,
  calculatedValue,
  predecessorValue,
  isContinuation,
  isAdjusted,
  isComputed,
}) {
  const steps = [];

  if (finiteNumber(normalizedValue) !== null) {
    steps.push({
      label: isContinuation ? "OCR 累计值" : "OCR 识别值",
      value: normalizedValue,
    });
  }

  if (predecessorValue !== null && finiteNumber(predecessorValue) !== null) {
    steps.push({ label: "前序确认值", value: predecessorValue });
  }

  if (
    finiteNumber(calculatedValue) !== null &&
    (isContinuation || isAdjusted || isComputed)
  ) {
    steps.push({ label: "系统计算值", value: calculatedValue });
  }

  return steps;
}

export function buildMetricAuditModel({ sheet = {}, key, meta = {}, draftOverrides }) {
  const normalizedValue = sheet.normalizedMetrics?.[key]?.value;
  const calculatedValue = sheet.calculatedMetrics?.[key]?.value;
  const isContinuation = Boolean(sheet.predecessorSheetId);
  const predecessorValue = buildPredecessorValue(sheet, key);
  const isAdjusted = hasDraftOverride(draftOverrides, key);

  return {
    normalizedValue,
    calculatedValue,
    isContinuation,
    predecessorValue,
    isAdjusted,
    sourceLabel: buildMetricSourceLabel({ meta, isAdjusted, isContinuation }),
    auditSteps: buildMetricAuditSteps({
      normalizedValue,
      calculatedValue,
      predecessorValue,
      isContinuation,
      isAdjusted,
      isComputed: Boolean(meta.computed),
    }),
  };
}
