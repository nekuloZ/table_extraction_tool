import { useState } from "react";
import { Pencil } from "lucide-react";
import { formatMetric } from "@/lib/metrics";
import { ManualCalculationFlow } from "@/sheets/ManualCalculationFlow";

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
  const sources = [
    sheet?.finalMetrics,
    sheet?.calculatedMetrics,
    sheet?.normalizedMetrics,
    sheet?.rawMetrics,
  ];
  for (const source of sources) {
    const value = source?.[field.key];
    if (hasValue(value)) return value;
  }
  return null;
}

function metricValueFromVersion(version, field) {
  if (!version) return null;
  const sources = [
    version.finalMetrics,
    version.calculatedMetrics,
    version.baseMetrics,
  ];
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
  const sourceInputVersionId = currentVersion?.sourceInputVersionId ||
    currentVersion?.versionData?.sourceInputVersionId ||
    null;
  const input = (review?.inputVersions || []).find(
    (candidate) => Number(candidate.id) === Number(sourceInputVersionId)
  );
  if (input) {
    const originalValue = input.originalBasePatch?.[field.key];
    const correctedValue = input.basePatch?.[field.key];
    const correctedFromOcr = input.sourceType === "ocr_manual" &&
      hasValue(originalValue) && hasValue(correctedValue) && !sameValue(originalValue, correctedValue);
    const manualCalculated = input.sourceType === "manual_calculated" && hasValue(correctedValue);
    if (correctedFromOcr || manualCalculated) {
      return {
        sourceType: input.sourceType,
        originalValue,
        correctedValue,
        predecessorValue: review?.predecessorVersion?.baseMetrics?.[field.key],
        calculatedValue: metricValueFromVersion(currentVersion, field) ?? metricValue(review?.sheet, field),
      };
    }
  }
  return review?.legacyCorrectionAudits?.[field.key] || null;
}

function auditEntries(review, fields) {
  return fields
    .map((field) => ({
      field,
      audit: auditForField(review, field) || review?.continuationAudits?.[field.key] || null,
    }))
    .filter(({ audit }) => Boolean(audit));
}

function auditSourceLabel(audit) {
  if (audit.sourceType === "continuation") return "接播扣减";
  return audit.sourceType === "manual_calculated" ? "人工核算" : "OCR 修正";
}

function AuditHistory({ entries }) {
  if (!entries.length) return null;
  const hasContinuation = entries.some(({ audit }) => audit.sourceType === "continuation");
  const hasCorrection = entries.some(({ audit }) => audit.sourceType !== "continuation");
  const title = hasContinuation && hasCorrection
    ? "修正与接播核算"
    : hasContinuation
      ? "接播核算"
      : "修正历史";
  return (
    <section aria-label={title} className="border border-ed-warning/35 bg-ed-warning-soft/35">
      <div className="flex items-center justify-between gap-3 border-b border-ed-warning/25 bg-ed-surface-soft px-3 py-2">
        <h4 className="text-sm font-bold text-ed-ink">{title}</h4>
        <span className="text-xs font-semibold text-ed-warning">{entries.length} 项</span>
      </div>
      <div className="grid divide-y divide-ed-warning/20 md:grid-cols-2 md:divide-x md:divide-y-0 2xl:grid-cols-3">
        {entries.map(({ field, audit }) => {
          const isManualCalculation = audit.sourceType === "manual_calculated";
          const isContinuation = audit.sourceType === "continuation";
          const sourceLabel = isContinuation
            ? "本场累计值"
            : isManualCalculation
              ? "人工核算值"
              : "OCR 原值";
          const sourceValue = isContinuation
            ? audit.sourceValue
            : isManualCalculation
              ? audit.correctedValue
              : audit.originalValue;
          return (
            <article key={field.key} className="min-w-0 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <h5 className="truncate text-sm font-semibold text-ed-ink" title={field.label}>{field.label}</h5>
                <span className="shrink-0 text-xs font-medium text-ed-warning">{auditSourceLabel(audit)}</span>
              </div>
              <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs text-ed-muted">
                <span>{sourceLabel}</span>
                <strong className="font-mono text-base font-semibold tabular-nums text-ed-ink">{formatValue(sourceValue, field)}</strong>
                {!isManualCalculation && !isContinuation ? <><span aria-hidden="true">→</span><span>修正值</span><strong className="font-mono text-base font-semibold tabular-nums text-ed-ink">{formatValue(audit.correctedValue, field)}</strong></> : null}
                <span aria-hidden="true">→</span><span>前序值</span><strong className="font-mono text-base font-semibold tabular-nums text-ed-ink">{formatValue(audit.predecessorValue, field)}</strong>
                <span aria-hidden="true">→</span><span>系统计算值</span><strong className="font-mono text-base font-semibold tabular-nums text-ed-ink">{formatValue(audit.calculatedValue, field)}</strong>
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function missingCalculationDependencies(sheet, review, field, fieldsByKey) {
  return (field.calculationDependencies || []).filter((key) => {
    const dependency = fieldsByKey[key] || { key, calculated: false };
    const value = metricValueFromVersion(review?.currentVersion, dependency) ?? metricValue(sheet, dependency);
    return !hasValue(value);
  });
}

function MetricCell({ sheet, review, field, fieldsByKey, onCorrectField, correctionDisabled }) {
  const value = metricValueFromVersion(review?.currentVersion, field) ?? metricValue(sheet, field);
  const missing = !hasValue(value);
  const audit = field.acceptsInput ? auditForField(review, field) : null;
  const missingDependencies = missing
    ? missingCalculationDependencies(sheet, review, field, fieldsByKey)
    : [];
  const canCorrect = field.acceptsInput && onCorrectField;

  const label = (
    <div className="flex min-w-0 items-center justify-between gap-1.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-sm text-ed-muted" title={field.label}>{field.label}</span>
        {audit ? <span className="shrink-0 text-[11px] font-semibold text-ed-warning">已修正</span> : null}
      </span>
      {canCorrect ? (
        <button
          type="button"
          disabled={correctionDisabled}
          onClick={() => onCorrectField(field.key)}
          title={`修正 ${field.label}`}
          aria-label={`修正 ${field.label}`}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ed-muted hover:bg-ed-warning-soft hover:text-ed-warning disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );

  return (
    <div className={`min-w-0 border-b border-r border-ed-border px-3 py-2.5 ${audit ? "bg-ed-warning-soft/35" : "bg-ed-surface"}`}>
      {label}
      <strong className={missing ? "mt-1.5 block text-lg font-semibold leading-5 text-ed-warning" : "mt-1.5 block truncate font-mono text-lg font-semibold leading-5 tabular-nums text-ed-ink xl:text-xl"} title={missing ? undefined : String(displayValue(value))}>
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

function ledgerGroups(fields, calculated) {
  if (!calculated) return [{ key: "input", title: "来源数据", fields }];
  const hourly = fields.filter((field) => field.group === "hourly");
  const business = fields.filter((field) => field.group !== "hourly");
  return [
    business.length ? { key: "business", title: "经营结果", fields: business } : null,
    hourly.length ? { key: "hourly", title: "每小时效率", fields: hourly } : null,
  ].filter(Boolean);
}

function LedgerGroup({ group, sheet, review, fieldsByKey, onCorrectField, correctionDisabled }) {
  const count = group.fields.length;
  const gridClass = count === 10
    ? "grid-cols-2 sm:grid-cols-4 2xl:grid-cols-5"
    : count === 7
      ? "grid-cols-2 sm:grid-cols-4 2xl:grid-cols-7"
      : "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4";
  return (
    <section className="min-w-0 border border-ed-border bg-ed-surface">
      <h5 className="border-b border-ed-border bg-ed-surface-soft px-2.5 py-1.5 text-xs font-semibold text-ed-ink">
        {group.title}
      </h5>
      <div className={`grid overflow-hidden ${gridClass}`}>
        {group.fields.map((field) => (
          <MetricCell
            key={field.key}
            sheet={sheet}
            review={review}
            field={field}
            fieldsByKey={fieldsByKey}
            onCorrectField={onCorrectField}
            correctionDisabled={correctionDisabled}
          />
        ))}
      </div>
    </section>
  );
}

function LedgerSection({ title, hint, fields, sheet, review, fieldsByKey, onCorrectField, correctionDisabled, calculated = false }) {
  if (!fields.length) return null;
  const groups = ledgerGroups(fields, calculated);
  return (
    <section className="border-t border-ed-border first:border-t-0">
      <div className="flex items-center justify-between gap-3 bg-ed-surface-soft px-3 py-2">
        <h4 className="text-sm font-bold text-ed-ink">{title}</h4>
        <span className="text-xs text-ed-muted">{hint}</span>
      </div>
      <div className="space-y-2 p-2">
        {groups.map((group) => (
          <LedgerGroup
            key={group.key}
            group={group}
            sheet={sheet}
            review={review}
            fieldsByKey={fieldsByKey}
            onCorrectField={onCorrectField}
            correctionDisabled={correctionDisabled}
          />
        ))}
      </div>
    </section>
  );
}

export function MetricVersionMetrics({
  sheet,
  registry,
  review = null,
  onSubmitManual = null,
  manualDisabled = false,
}) {
  const [correctionFieldKey, setCorrectionFieldKey] = useState(null);
  const fields = registry?.fields || [];
  const fieldsByKey = Object.fromEntries(fields.map((field) => [field.key, field]));
  const inputFields = fields.filter((field) => !isCalculatedField(field));
  const calculatedFields = fields.filter((field) => isCalculatedField(field));
  const ledgerAudits = auditEntries(review, inputFields);
  const currentBaseMetrics = review?.currentVersion?.baseMetrics || {};
  const sourceMetrics = Object.keys(currentBaseMetrics).length
    ? currentBaseMetrics
    : sheet?.rawMetrics || {};
  const correctionField = fieldsByKey[correctionFieldKey] || null;
  if (!fields.length) {
    return <div className="border border-dashed border-ed-border p-4 text-sm text-ed-muted">指标契约加载中；请刷新后查看当前版本。</div>;
  }
  return (
    <div id="metric-ledger" className="overflow-hidden border border-ed-border bg-ed-surface">
      <AuditHistory entries={ledgerAudits} />
      <LedgerSection
        title="录入数据"
        hint={onSubmitManual ? "来源值 · 可单项修正" : "来源值"}
        fields={inputFields}
        sheet={sheet}
        review={review}
        fieldsByKey={fieldsByKey}
        onCorrectField={onSubmitManual ? setCorrectionFieldKey : null}
        correctionDisabled={manualDisabled}
      />
      {correctionField ? (
        <div className="border-t border-ed-border p-2">
          <ManualCalculationFlow
            key={`${sheet?.id || "sheet"}-${correctionField.key}`}
            initiallyOpen
            initialFieldKeys={[correctionField.key]}
            fields={inputFields}
            metricValues={sourceMetrics}
            title={`修正 ${correctionField.label}`}
            disabled={manualDisabled}
            onSubmit={onSubmitManual}
            onCancel={() => setCorrectionFieldKey(null)}
          />
        </div>
      ) : null}
      <LedgerSection
        title="系统计算"
        hint="只读 · 采用后自动计算"
        fields={calculatedFields}
        sheet={sheet}
        review={review}
        fieldsByKey={fieldsByKey}
        calculated
      />
    </div>
  );
}
