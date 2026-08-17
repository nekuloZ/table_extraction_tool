import { formatMetric } from "@/lib/metrics";

function hasValue(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return hasValue(value.value);
  }
  return value !== null && value !== undefined && value !== "";
}

function displayValue(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value.value
    : value;
}

function metricValue(sheet, field) {
  const sources = field.calculated
    ? [sheet?.finalMetrics, sheet?.calculatedMetrics, sheet?.normalizedMetrics]
    : [sheet?.rawMetrics, sheet?.normalizedMetrics, sheet?.finalMetrics];
  for (const source of sources) {
    const value = source?.[field.key];
    if (hasValue(value)) return value;
  }
  return null;
}

function metricValueFromVersion(version, field) {
  if (!version) return null;
  const sources = field.calculated
    ? [version.finalMetrics, version.calculatedMetrics, version.baseMetrics]
    : [version.baseMetrics, version.finalMetrics, version.calculatedMetrics];
  for (const source of sources) {
    const value = source?.[field.key];
    if (hasValue(value)) return value;
  }
  return null;
}

function sameValue(left, right) {
  const first = displayValue(left);
  const second = displayValue(right);
  if (!hasValue(first) || !hasValue(second)) return false;
  const firstNumber = Number(first);
  const secondNumber = Number(second);
  if (Number.isFinite(firstNumber) && Number.isFinite(secondNumber)) {
    return Math.abs(firstNumber - secondNumber) < 0.000001;
  }
  return String(first) === String(second);
}

function formatValue(value, field) {
  return hasValue(value) ? formatMetric(displayValue(value), field.kind) : "未记录";
}

function isCalculatedField(field) {
  return Boolean(field.calculated) || ["derived", "performance", "hourly", "calculated"].includes(field.group);
}

function auditForField(review, field) {
  const currentVersion = review?.currentVersion;
  const input = (review?.inputVersions || []).find(
    (candidate) => Number(candidate.id) === Number(currentVersion?.sourceInputVersionId)
  );
  if (!input) return null;
  const originalValue = input.originalBasePatch?.[field.key];
  const correctedValue = input.basePatch?.[field.key];
  const correctedFromOcr = input.sourceType === "ocr_manual" &&
    hasValue(originalValue) && hasValue(correctedValue) && !sameValue(originalValue, correctedValue);
  const manualCalculated = input.sourceType === "manual_calculated" && hasValue(correctedValue);
  if (!correctedFromOcr && !manualCalculated) return null;
  return {
    sourceType: input.sourceType,
    originalValue,
    correctedValue,
    predecessorValue: review?.predecessorVersion?.baseMetrics?.[field.key],
    calculatedValue: metricValueFromVersion(currentVersion, field),
  };
}

function missingCalculationDependencies(sheet, review, field, fieldsByKey) {
  return (field.calculationDependencies || []).filter((key) => {
    const dependency = fieldsByKey[key] || { key, calculated: false };
    const value = metricValueFromVersion(review?.currentVersion, dependency) ?? metricValue(sheet, dependency);
    return !hasValue(value);
  });
}

function MetricCell({ sheet, review, field, fieldsByKey }) {
  const value = metricValueFromVersion(review?.currentVersion, field) ?? metricValue(sheet, field);
  const missing = !hasValue(value);
  const audit = field.acceptsInput ? auditForField(review, field) : null;
  const missingDependencies = missing
    ? missingCalculationDependencies(sheet, review, field, fieldsByKey)
    : [];

  if (audit) {
    const continuation = hasValue(audit.predecessorValue);
    const ocrLabel = continuation ? "OCR 累计值" : "OCR 识别值";
    const correctedLabel = continuation ? "修正累计值" : "修正识别值";
    return (
      <details open className="min-w-0 border-b border-r border-ed-border bg-ed-warning-soft/55 last:border-b-0">
        <summary className="flex cursor-pointer items-center justify-between gap-2 px-2 py-2 marker:hidden">
          <span className="min-w-0 text-xs font-semibold text-ed-ink-soft">{field.label}<span className="ml-1.5 text-ed-warning">{audit.sourceType === "ocr_manual" ? "已修正" : "人工修正"}</span></span>
          <strong className="shrink-0 font-mono text-sm text-ed-ink">{formatValue(audit.calculatedValue, field)}</strong>
        </summary>
        <div className="border-t border-ed-warning/20 bg-ed-surface-soft px-2 py-2 text-xs leading-5 text-ed-ink-soft">
          {audit.sourceType === "ocr_manual" ? <p>{ocrLabel} <strong className="text-ed-ink">{formatValue(audit.originalValue, field)}</strong> <span className="text-ed-muted">→</span> {correctedLabel} <strong className="text-ed-ink">{formatValue(audit.correctedValue, field)}</strong></p> : <p>人工核算值 <strong className="text-ed-ink">{formatValue(audit.correctedValue, field)}</strong></p>}
          {hasValue(audit.predecessorValue) ? <p>前序输入值 <strong className="text-ed-ink">{formatValue(audit.predecessorValue, field)}</strong> <span className="text-ed-muted">→</span> 系统计算值 <strong className="text-ed-ink">{formatValue(audit.calculatedValue, field)}</strong></p> : <p>系统计算值 <strong className="text-ed-ink">{formatValue(audit.calculatedValue, field)}</strong></p>}
        </div>
      </details>
    );
  }

  return (
    <div className="min-w-0 border-b border-r border-ed-border bg-ed-surface px-2 py-2 last:border-b-0">
      <p className="truncate text-xs text-ed-muted" title={field.label}>{field.label}</p>
      <strong className={missing ? "mt-1 block text-sm font-semibold text-ed-warning" : "mt-1 block truncate font-mono text-sm font-semibold text-ed-ink"} title={missing ? undefined : String(displayValue(value))}>
        {missing
          ? field.calculated
            ? missingDependencies.length
              ? `缺少：${missingDependencies.map((key) => fieldsByKey[key]?.label || key).join("、")}`
              : "等待计算"
            : "待补录"
          : formatMetric(displayValue(value), field.kind)}
      </strong>
    </div>
  );
}

function LedgerSection({ title, hint, fields, sheet, review, fieldsByKey }) {
  if (!fields.length) return null;
  return (
    <section>
      <div className="flex items-center justify-between border-b border-ed-border bg-ed-surface-soft px-3 py-2">
        <h4 className="text-sm font-bold text-ed-ink">{title}</h4>
        <span className="text-xs text-ed-muted">{hint}</span>
      </div>
      <div className="grid grid-cols-2 overflow-hidden md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {fields.map((field) => <MetricCell key={field.key} sheet={sheet} review={review} field={field} fieldsByKey={fieldsByKey} />)}
      </div>
    </section>
  );
}

export function MetricVersionMetrics({ sheet, registry, review = null }) {
  const fields = registry?.fields || [];
  const fieldsByKey = Object.fromEntries(fields.map((field) => [field.key, field]));
  const inputFields = fields.filter((field) => !isCalculatedField(field));
  const calculatedFields = fields.filter((field) => isCalculatedField(field));
  if (!fields.length) {
    return <div className="border border-dashed border-ed-border p-4 text-sm text-ed-muted">指标契约加载中；请刷新后查看当前版本。</div>;
  }
  return (
    <div id="metric-ledger" className="overflow-hidden border border-ed-border bg-ed-surface">
      <LedgerSection title="录入数据" hint="来源值" fields={inputFields} sheet={sheet} review={review} fieldsByKey={fieldsByKey} />
      <LedgerSection title="系统计算" hint="只读 · 采用后自动计算" fields={calculatedFields} sheet={sheet} review={review} fieldsByKey={fieldsByKey} />
    </div>
  );
}
