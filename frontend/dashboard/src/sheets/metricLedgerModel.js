const legacyCalculatedGroups = [
  { key: "business", label: "经营结果", order: 110 },
  { key: "hourly", label: "每小时效率", order: 120 },
];

export function isCalculatedMetricField(field = {}) {
  return Boolean(field.calculated) || ["derived", "performance", "hourly", "calculated"].includes(field.group);
}

export function buildMetricAuditPresentation(audit = {}) {
  const isContinuation = audit.sourceType === "continuation";
  const isManualCalculation = audit.sourceType === "manual_calculated";
  const continuationAudit = isContinuation ? audit : audit.continuationAudit || null;
  const hasContinuationDeduction = Boolean(continuationAudit);
  const calculatedValue = continuationAudit?.calculatedValue ?? audit.calculatedValue;

  return {
    isContinuation,
    isManualCalculation,
    hasContinuationDeduction,
    sourceLabel: isContinuation
      ? "本场累计值"
      : isManualCalculation
        ? "人工核算值"
        : "OCR 原值",
    sourceValue: isContinuation
      ? audit.sourceValue
      : isManualCalculation
        ? audit.correctedValue
        : audit.originalValue,
    currentLabel: hasContinuationDeduction
      ? "系统计算值"
      : isManualCalculation
        ? "当前值"
        : "修正值",
    currentValue: hasContinuationDeduction
      ? calculatedValue
      : isManualCalculation
        ? audit.calculatedValue
        : audit.correctedValue,
    showCorrectedValue: !isContinuation && !isManualCalculation,
    predecessorValue: continuationAudit?.predecessorValue ?? null,
    calculatedValue,
  };
}

function legacyGroups(fields, section) {
  if (section === "input") {
    return fields.length
      ? [{ key: "input", label: "来源数据", section, order: 10, fields }]
      : [];
  }
  return legacyCalculatedGroups
    .map((group) => ({
      ...group,
      section,
      fields: fields.filter((field) =>
        group.key === "hourly" ? field.group === "hourly" : field.group !== "hourly"
      ),
    }))
    .filter((group) => group.fields.length);
}

export function buildMetricLedgerGroups({ fields = [], groups = [], section }) {
  const fieldsInSection = fields.filter((field) =>
    section === "calculated" ? isCalculatedMetricField(field) : !isCalculatedMetricField(field)
  );
  const registryGroups = groups
    .filter((group) => group?.section === section && group?.key)
    .slice()
    .sort((left, right) => Number(left.order || 0) - Number(right.order || 0) || String(left.key).localeCompare(String(right.key)));

  if (!registryGroups.length) return legacyGroups(fieldsInSection, section);

  const knownKeys = new Set(registryGroups.map((group) => group.key));
  const mapped = registryGroups
    .map((group) => ({
      key: group.key,
      label: group.label,
      section,
      order: Number(group.order || 0),
      fields: fieldsInSection.filter((field) => field.group === group.key),
    }))
    .filter((group) => group.fields.length);
  const ungrouped = fieldsInSection.filter((field) => !knownKeys.has(field.group));

  return ungrouped.length
    ? [...mapped, { key: `other-${section}`, label: "其他指标", section, order: 999, fields: ungrouped }]
    : mapped;
}
