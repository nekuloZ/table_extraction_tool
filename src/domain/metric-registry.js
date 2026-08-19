function metricValue(metric) {
  if (metric && typeof metric === "object" && !Array.isArray(metric)) {
    return metric.value;
  }
  return metric;
}

function hasMetricValue(metric) {
  const value = metricValue(metric);
  return value !== null && value !== undefined && value !== "";
}

function createMetricRegistry({
  domain,
  schemaVersion,
  definitions,
  inputMetricKeys,
  calculatedMetricKeys = [],
  completionRequiredKeys = [],
  groupForDefinition = (definition) => definition.module || "base",
}) {
  const inputKeys = new Set(inputMetricKeys);
  const calculatedKeys = new Set(calculatedMetricKeys);
  const completionKeys = new Set(completionRequiredKeys);
  const fields = definitions.map((definition) => ({
    key: definition.key,
    label: definition.label,
    kind: definition.kind,
    group: groupForDefinition(definition),
    acceptsInput: inputKeys.has(definition.key),
    calculated: calculatedKeys.has(definition.key),
    requiredForCompletion: completionKeys.has(definition.key),
    calculationDependencies: [...(definition.calculationDependencies || [])],
  }));
  const fieldByKey = Object.fromEntries(fields.map((field) => [field.key, field]));
  const metricDefinitionMap = Object.fromEntries(
    definitions.map((definition) => [definition.key, definition])
  );

  function validateInput(metrics = {}) {
    const errors = [];
    for (const key of Object.keys(metrics || {})) {
      const field = fieldByKey[key];
      if (!field) {
        errors.push({ code: "METRIC_UNKNOWN", metricKey: key });
      } else if (!field.acceptsInput) {
        errors.push({ code: "METRIC_NOT_INPUT", metricKey: key });
      }
    }
    return { valid: errors.length === 0, errors };
  }

  function completionBlockers(metrics = {}) {
    return fields
      .filter(
        (field) => field.requiredForCompletion && !hasMetricValue(metrics[field.key])
      )
      .map((field) => ({
        code: "METRIC_REQUIRED_MISSING",
        metricKey: field.key,
        label: field.label,
        recoveryHint: "请补录该基础指标",
      }));
  }

  function toApiMetadata() {
    return {
      domain,
      schemaVersion,
      fields: fields.map((field) => ({ ...field })),
    };
  }

  return Object.freeze({
    domain,
    schemaVersion,
    fields: Object.freeze(fields),
    inputMetricKeys: Object.freeze([...inputKeys]),
    calculatedMetricKeys: Object.freeze([...calculatedKeys]),
    fieldByKey: Object.freeze(fieldByKey),
    metricDefinitionMap: Object.freeze(metricDefinitionMap),
    validateInput,
    completionBlockers,
    toApiMetadata,
  });
}

module.exports = {
  createMetricRegistry,
};
