const legacyCalculatedGroups = [
  { key: "business", label: "经营结果", order: 110 },
  { key: "hourly", label: "每小时效率", order: 120 },
];

export function isCalculatedMetricField(field = {}) {
  return Boolean(field.calculated) || ["derived", "performance", "hourly", "calculated"].includes(field.group);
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
