import { useEffect, useState } from "react";
import {
  formatMetric,
  formatMetricInputValue,
} from "@/lib/metrics";
import {
  qianchuanMetricEntries,
  QIANCHUAN_CUMULATIVE_METRIC_KEYS,
} from "@/qianchuan-data/lib/metrics";

export function MetricEditor({
  sheet,
  group = "commerce",
  editable,
  draftOverrides = {},
  onOverridesChange,
}) {
  const [expandedKeys, setExpandedKeys] = useState(() => {
    const manualKeys = Object.keys(sheet.manualOverrides || {});
    return new Set([...manualKeys]);
  });

  useEffect(() => {
    setExpandedKeys(new Set(Object.keys(sheet.manualOverrides || {})));
  }, [sheet.id]);

  const isRawContinuationKey = (key) =>
    Boolean(sheet.predecessorSheetId) &&
    QIANCHUAN_CUMULATIVE_METRIC_KEYS.has(key);
  const displayDraftOverrides = Object.fromEntries(
    Object.entries(draftOverrides).filter(
      ([key]) => !isRawContinuationKey(key)
    )
  );

  const mergedSheet = {
    ...sheet,
    finalMetrics: {
      ...(sheet.finalMetrics || {}),
      ...(sheet.normalizedMetrics || {}),
      ...Object.fromEntries(
        Object.entries(displayDraftOverrides).map(([key, value]) => [
          key,
          {
            ...(sheet.finalMetrics?.[key] ||
              sheet.normalizedMetrics?.[key] ||
              {}),
            value,
          },
        ])
      ),
    },
  };

  const entries = qianchuanMetricEntries(mergedSheet, group);
  const hasRecognition = entries.length > 0;

  const toggle = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const updateDraft = (key, value, calculatedValue) => {
    const num = value === "" ? null : Number(value);
    const hasCalculated = Number.isFinite(Number(calculatedValue));
    const next = { ...draftOverrides };
    if (
      value === "" ||
      (hasCalculated && num === Number(calculatedValue)) ||
      !Number.isFinite(num)
    ) {
      delete next[key];
    } else {
      next[key] = num;
    }
    onOverridesChange(next);
  };

  if (!hasRecognition) {
    return (
      <div className="p-6 text-center text-sm text-ed-muted bg-ed-surface rounded-lg border border-ed-border">
        上传截图后显示核心指标
      </div>
    );
  }

  return (
    <div className="bg-ed-surface rounded-lg border border-ed-border overflow-hidden">
      {entries.map(([key, meta, metric]) => {
        const rawMetric = sheet.rawMetrics?.[key];
        const rawValue = rawMetric?.value;
        const calculatedValue = metric?.value;
        const isContinuation = Boolean(sheet.predecessorSheetId);
        const isCumulative = QIANCHUAN_CUMULATIVE_METRIC_KEYS.has(key);
        const editsRawContinuationValue = isContinuation && isCumulative;
        const predecessorValue =
          isContinuation &&
          isCumulative &&
          Number.isFinite(Number(rawValue)) &&
          Number.isFinite(Number(calculatedValue))
            ? Number((Number(rawValue) - Number(calculatedValue)).toFixed(4))
            : null;
        const isAdjusted = Object.prototype.hasOwnProperty.call(
          draftOverrides,
          key
        );
        const sourceLabel = meta.manual
          ? "人工录入"
          : isAdjusted
            ? "已修正"
            : isContinuation && isCumulative
              ? "接播扣减"
              : "OCR";
        const expanded = expandedKeys.has(key);
        const canEditMetric = editable && meta.editable;
        const inputReferenceValue = editsRawContinuationValue
          ? rawValue
          : calculatedValue;
        const inputValue = formatMetricInputValue(
          isAdjusted ? draftOverrides[key] : inputReferenceValue,
          meta.kind
        );

        const auditSteps = [];
        if (
          editsRawContinuationValue &&
          isAdjusted &&
          Number.isFinite(Number(draftOverrides[key]))
        ) {
          auditSteps.push({
            label: "修正累计值",
            value: draftOverrides[key],
          });
        } else if (Number.isFinite(Number(rawValue))) {
          auditSteps.push({
            label: isContinuation && isCumulative ? "OCR 累计值" : "OCR 识别值",
            value: rawValue,
          });
        }
        if (predecessorValue !== null && Number.isFinite(predecessorValue)) {
          auditSteps.push({ label: "前序确认值", value: predecessorValue });
        }
        if (
          Number.isFinite(Number(calculatedValue)) &&
          ((editsRawContinuationValue && !isAdjusted) ||
            (!editsRawContinuationValue &&
              ((isContinuation && isCumulative) || isAdjusted)))
        ) {
          auditSteps.push({ label: "系统计算值", value: calculatedValue });
        }

        return (
          <div
            key={key}
            className="border-b border-ed-border last:border-b-0"
          >
            <button
              type="button"
              onClick={() => toggle(key)}
              aria-expanded={expanded}
              className={`w-full flex items-center justify-between p-3 text-left transition-colors ${
                isAdjusted ? "bg-ed-warning-soft" : "hover:bg-ed-surface-soft"
              }`}
            >
              <div className="flex items-center gap-2">
                <strong className="text-sm text-ed-ink">{meta.label}</strong>
                <span
                  className={`text-xs px-1.5 py-0.5 rounded ${
                    isAdjusted
                      ? "bg-ed-warning-soft text-ed-warning"
                      : meta.manual
                        ? "bg-ed-info-soft text-ed-info"
                        : isContinuation && isCumulative
                          ? "bg-ed-primary/10 text-ed-primary"
                          : "bg-ed-surface-soft text-ed-muted"
                  }`}
                >
                  {sourceLabel}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-ed-ink">
                  {formatMetric(metric?.value, meta.kind)}
                </span>
                <span className="text-ed-muted">{expanded ? "⌄" : "›"}</span>
              </div>
            </button>

            {expanded && (
              <div className="px-3 pb-3">
                <div className="rounded-md bg-ed-surface-soft p-3 space-y-3">
                  {auditSteps.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ed-muted">
                      {auditSteps.map((step, idx) => (
                        <span key={idx} className="flex items-center gap-1">
                          <small>{step.label}</small>
                          <strong className="text-ed-ink">
                            {formatMetric(step.value, meta.kind)}
                          </strong>
                          {idx < auditSteps.length - 1 && (
                            <span className="mx-1">→</span>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-ed-muted">
                      {meta.manual
                        ? "该指标由运营人工录入。"
                        : "当前没有可核对的识别值。"}
                    </p>
                  )}

                  <label className="block">
                    <span className="text-xs text-ed-muted block mb-1">
                      {editsRawContinuationValue ? "截图累计值" : "最终保存值"}
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 py-2 focus-within:border-ed-primary">
                      {meta.kind === "currency" && (
                        <i className="text-ed-muted">¥</i>
                      )}
                      <input
                        type="number"
                        step="any"
                        disabled={!canEditMetric}
                        required={meta.manual}
                        placeholder={meta.manual ? "请输入" : "未识别"}
                        value={inputValue}
                        onChange={(e) =>
                          updateDraft(key, e.target.value, inputReferenceValue)
                        }
                        className="w-32 outline-none text-sm disabled:bg-transparent disabled:text-ed-muted"
                      />
                      {meta.kind === "ratio" && (
                        <i className="text-ed-muted">%</i>
                      )}
                    </span>
                    {isAdjusted &&
                      !editsRawContinuationValue &&
                      calculatedValue !== undefined && (
                      <span className="block text-xs text-ed-muted mt-1">
                        系统计算值：{formatMetric(calculatedValue, meta.kind)}
                      </span>
                    )}
                  </label>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
