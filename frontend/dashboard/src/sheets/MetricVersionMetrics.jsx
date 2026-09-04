import { useState } from "react";
import { CircleDollarSign, CirclePercent, Clock3, GitFork, Landmark, MessageSquare, Pencil, TrendingUp } from "lucide-react";
import { formatMetric } from "@/lib/metrics";
import { ManualCalculationFlow } from "@/sheets/ManualCalculationFlow";
import {
  buildMetricAuditPresentation,
  buildMetricLedgerGroups,
  isCalculatedMetricField,
} from "@/sheets/metricLedgerModel";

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

function calculationStateFor(review, field) {
  const currentVersion = review?.currentVersion;
  return currentVersion?.calculationStates?.[field.key] ||
    currentVersion?.versionData?.calculationStates?.[field.key] ||
    null;
}

function calculationStateText(state, fieldsByKey) {
  if (!state) return null;
  if (state.status === "not_computable") {
    if (state.reasonCode === "zero_denominator") return "不可计算（分母为 0）";
    if (state.reasonCode === "invalid_duration") return "不可计算（实际时长无效）";
    return "不可计算";
  }
  if (state.status === "waiting_input") {
    const labels = (state.dependencyKeys || [])
      .map((key) => fieldsByKey[key]?.label || key)
      .join("、");
    return labels ? `缺少：${labels}` : "等待来源数据";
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

function sourceInputForField(review) {
  const currentVersion = review?.currentVersion;
  const sourceInputVersionId = currentVersion?.sourceInputVersionId ||
    currentVersion?.versionData?.sourceInputVersionId ||
    null;
  return (review?.inputVersions || []).find(
    (candidate) => Number(candidate.id) === Number(sourceInputVersionId)
  );
}

function auditForField(review, field) {
  const currentVersion = review?.currentVersion;
  const input = sourceInputForField(review);
  const continuationAudit = review?.continuationAudits?.[field.key] || null;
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
        continuationAudit,
        calculatedValue: metricValueFromVersion(currentVersion, field) ?? metricValue(review?.sheet, field),
      };
    }
  }
  const legacyCorrectionAudit = review?.legacyCorrectionAudits?.[field.key] || null;
  return legacyCorrectionAudit
    ? { ...legacyCorrectionAudit, continuationAudit }
    : null;
}

function metricAudit(review, field) {
  return auditForField(review, field) || review?.continuationAudits?.[field.key] || null;
}

function auditSourceLabel(audit) {
  if (audit.sourceType === "continuation") return "接播扣减";
  return audit.sourceType === "manual_calculated" ? "人工核算" : "OCR 修正";
}

function sourceToneForField(review, audit) {
  if (audit?.sourceType && audit.sourceType !== "continuation") return "warning";
  const input = sourceInputForField(review);
  return input ? "success" : null;
}

function AuditTrail({ audit, field }) {
  if (!audit) return null;
  const presentation = buildMetricAuditPresentation(audit);
  const isOcrCorrection = !presentation.isContinuation && !presentation.isManualCalculation;
  const isCorrectedValue = !presentation.isContinuation;

  return (
    <details className={`mt-2 border-t pt-2 text-xs ${
      presentation.isContinuation ? "border-ed-border text-ed-muted" : "border-ed-warning/30 text-ed-warning"
    }`}>
      <summary className="cursor-pointer list-none font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus">
        <span className={isOcrCorrection ? "text-ed-danger line-through" : undefined}>{presentation.sourceLabel}</span>
        <span className="px-1" aria-hidden="true">→</span>
        <span>{presentation.currentLabel}</span>
        <strong className={`ml-1 font-mono tabular-nums ${isCorrectedValue ? "text-ed-warning" : "text-ed-ink"}`}>{formatValue(presentation.currentValue, field)}</strong>
        <span className="ml-1.5 text-ed-muted">审计明细</span>
      </summary>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-current/15 pt-2 text-ed-muted">
        <span className={isOcrCorrection ? "text-ed-danger" : undefined}>{presentation.sourceLabel}</span>
        <strong className={`font-mono tabular-nums ${isOcrCorrection ? "text-ed-danger line-through" : isCorrectedValue ? "text-ed-warning" : "text-ed-ink"}`}>{formatValue(presentation.sourceValue, field)}</strong>
        {presentation.showCorrectedValue ? <>
          <span className="text-ed-warning">修正值</span>
          <strong className="font-mono tabular-nums text-ed-warning">{formatValue(audit.correctedValue, field)}</strong>
        </> : null}
        {presentation.hasContinuationDeduction ? <>
          <span>前序值</span>
          <strong className="font-mono tabular-nums text-ed-ink">{formatValue(presentation.predecessorValue, field)}</strong>
          <span>系统计算值</span>
          <strong className="font-mono tabular-nums text-ed-ink">{formatValue(presentation.calculatedValue, field)}</strong>
        </> : null}
      </div>
    </details>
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
  const audit = field.acceptsInput ? metricAudit(review, field) : null;
  const isCorrectionAudit = audit && audit.sourceType !== "continuation";
  const isMissingInput = missing && field.acceptsInput;
  const sourceTone = field.acceptsInput ? sourceToneForField(review, audit) : null;
  const missingDependencies = missing
    ? missingCalculationDependencies(sheet, review, field, fieldsByKey)
    : [];
  const persistedCalculationState = missing
    ? calculationStateFor(review, field)
    : null;
  const persistedCalculationText = calculationStateText(
    persistedCalculationState,
    fieldsByKey
  );
  const canCorrect = field.acceptsInput && onCorrectField;

  return (
    <div className={`min-w-0 rounded-xl border bg-ed-surface px-3 py-2.5 shadow-sm transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-md hover:shadow-ed-ink/10 motion-reduce:transform-none motion-reduce:transition-none ${
      isMissingInput
        ? "border-ed-danger/45 bg-ed-danger-soft/20"
        : isCorrectionAudit
          ? "border-ed-warning/45 bg-ed-warning-soft/20"
          : "border-ed-border"
    }`}>
      <div className="flex min-w-0 items-center gap-1.5">
        {sourceTone ? <span
          className={`h-2 w-2 shrink-0 rounded-full ${sourceTone === "warning" ? "bg-ed-warning" : "bg-ed-success"}`}
          title={sourceTone === "warning" ? "人工修正来源" : "插件或 OCR 来源"}
          aria-label={sourceTone === "warning" ? "人工修正来源" : "插件或 OCR 来源"}
        /> : null}
        <span className="min-w-0 flex-1 truncate text-sm text-ed-muted" title={field.label}>{field.label}</span>
        {isMissingInput ? <span className="shrink-0 text-[11px] font-semibold text-ed-danger">待补录</span> : null}
        {isCorrectionAudit ? <span className="shrink-0 text-[11px] font-semibold text-ed-warning">已修正</span> : null}
        {audit && !isCorrectionAudit ? <span className="shrink-0 text-[11px] font-semibold text-ed-muted">{auditSourceLabel(audit)}</span> : null}
      </div>
      <div className="mt-1.5 flex min-w-0 items-center gap-1">
        <strong className={missing
          ? `min-w-0 flex-1 text-lg font-semibold leading-5 ${isMissingInput ? "text-ed-danger" : "text-ed-warning"}`
          : `min-w-0 flex-1 truncate font-mono text-lg font-semibold leading-5 tabular-nums ${isCorrectionAudit ? "text-ed-warning" : "text-ed-ink"} xl:text-xl`
        } title={missing ? undefined : String(displayValue(value))}>
          {missing
            ? field.calculated
              ? persistedCalculationText || (missingDependencies.length
                ? `缺少：${missingDependencies.map((key) => fieldsByKey[key]?.label || key).join("、")}`
                : "不可计算")
              : "待补录"
            : formatMetric(displayValue(value), field.kind)}
        </strong>
        {canCorrect ? (
          <button
            type="button"
            disabled={correctionDisabled}
            onClick={() => onCorrectField(field.key)}
            title={`修正 ${field.label}`}
            aria-label={`修正 ${field.label}`}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ed-muted/80 hover:text-ed-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      <AuditTrail audit={audit} field={field} />
    </div>
  );
}

const groupIcons = {
  commerce: CircleDollarSign,
  refunds: CirclePercent,
  traffic: TrendingUp,
  engagement: MessageSquare,
  "cost-roi": CircleDollarSign,
  quality: CirclePercent,
  funnel: GitFork,
  hourly: Clock3,
  "deal-refund": CircleDollarSign,
  "traffic-spend": TrendingUp,
  business: Landmark,
  input: Landmark,
};

function LedgerGroup({ group, sheet, review, fieldsByKey, onCorrectField, correctionDisabled }) {
  const count = group.fields.length;
  const Icon = groupIcons[group.key] || Landmark;
  const gridClass = count >= 7
    ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5"
    : "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4";
  return (
    <section id={`metric-group-${group.section}-${group.key}`} className="scroll-mt-20 min-w-0 rounded-xl border border-ed-border bg-ed-surface p-2.5 shadow-sm">
      <h5 className="mb-2 flex items-center gap-2 text-xs font-semibold text-ed-ink">
        <Icon className="h-3.5 w-3.5 text-ed-primary" aria-hidden="true" />
        <span>{group.label}</span>
        <span className="rounded-full bg-ed-surface-soft px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-ed-muted">{count}</span>
      </h5>
      <div className={`grid gap-2 ${gridClass}`}>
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

function LedgerSection({ title, hint, groups, sheet, review, fieldsByKey, onCorrectField, correctionDisabled }) {
  if (!groups.length) return null;
  return (
    <section className="rounded-2xl border border-ed-border bg-ed-surface-soft/45 p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h4 className="text-sm font-bold text-ed-ink">{title}</h4>
        <span className="text-xs text-ed-muted">{hint}</span>
      </div>
      <div className="space-y-3">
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

function MetricGroupAnchors({ groups }) {
  if (groups.length < 2) return null;
  return (
    <nav aria-label="指标分组导航" className="sticky top-0 z-10 -mx-1 mb-3 flex gap-1 overflow-x-auto rounded-xl border border-ed-border/80 bg-ed-surface/95 p-1 shadow-sm backdrop-blur">
      {groups.map((group) => (
        <button
          key={`${group.section}-${group.key}`}
          type="button"
          onClick={() => {
            const target = document.getElementById(`metric-group-${group.section}-${group.key}`);
            const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            target?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
          }}
          className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
        >
          {group.label} <span className="font-mono tabular-nums">{group.fields.length}</span>
        </button>
      ))}
    </nav>
  );
}

function MetricLedgerSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在读取指标契约"
      className="animate-pulse rounded-2xl border border-ed-border bg-ed-surface p-3"
    >
      <div className="h-4 w-28 rounded bg-ed-surface-soft" />
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[1, 2, 3, 4].map((key) => (
          <div key={key} className="h-20 rounded-lg bg-ed-surface-soft" />
        ))}
      </div>
    </div>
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
  const inputFields = fields.filter((field) => !isCalculatedMetricField(field));
  const calculatedFields = fields.filter((field) => isCalculatedMetricField(field));
  const inputGroups = buildMetricLedgerGroups({
    fields,
    groups: registry?.groups || [],
    section: "input",
  });
  const calculatedGroups = buildMetricLedgerGroups({
    fields,
    groups: registry?.groups || [],
    section: "calculated",
  });
  const currentBaseMetrics = review?.currentVersion?.baseMetrics || {};
  const sourceMetrics = Object.keys(currentBaseMetrics).length
    ? currentBaseMetrics
    : sheet?.rawMetrics || {};
  const correctionField = fieldsByKey[correctionFieldKey] || null;
  if (!fields.length) {
    return <MetricLedgerSkeleton />;
  }
  return (
    <div id="metric-ledger" className="space-y-3">
      <MetricGroupAnchors groups={[...inputGroups, ...calculatedGroups]} />
      <LedgerSection
        title="录入数据"
        hint={onSubmitManual ? "来源值 · 可单项修正" : "来源值"}
        groups={inputGroups}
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
        groups={calculatedGroups}
        sheet={sheet}
        review={review}
        fieldsByKey={fieldsByKey}
      />
    </div>
  );
}
