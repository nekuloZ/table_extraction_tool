import { useEffect, useState } from "react";
import {
  formatMetric,
  formatMetricInputValue,
  metricEntries,
} from "@/lib/metrics";
import {
  buildDraftFinalMetrics,
  buildMetricAuditModel,
  buildNextDraftOverrides,
} from "@/live-data/lib/metricEditorModel";

export function MetricEditor({ sheet, predecessor, editable, onOverridesChange }) {
  const [expandedKeys, setExpandedKeys] = useState(() => {
    const manualKeys = Object.keys(sheet.manualOverrides || {});
    return new Set([...manualKeys]);
  });

  // 本地维护输入框草稿，刷新 sheet 时重置为已保存值
  const [draftOverrides, setDraftOverrides] = useState(sheet.manualOverrides || {});
  useEffect(() => {
    const manualKeys = Object.keys(sheet.manualOverrides || {});
    setDraftOverrides(sheet.manualOverrides || {});
    setExpandedKeys(new Set(manualKeys));
  }, [sheet.id, sheet.manualOverrides]);

  const mergedSheet = {
    ...sheet,
    finalMetrics: buildDraftFinalMetrics(sheet, draftOverrides, predecessor),
  };

  const entries = metricEntries(mergedSheet, "basic");
  const hasRecognition = entries.length > 0;

  const toggle = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const updateDraft = (key, value, calculatedValue, meta) => {
    if (meta?.computed) return;
    const next = buildNextDraftOverrides(
      draftOverrides,
      key,
      value,
      calculatedValue
    );
    setDraftOverrides(next);
    onOverridesChange(next);
  };

  if (!hasRecognition) {
    return (
      <div className="p-6 text-center text-sm text-ed-muted bg-white rounded-lg border border-ed-border">
        上传截图后显示基础数据
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg border border-ed-border overflow-hidden">
      {entries.map(([key, meta, metric]) => {
        const {
          calculatedValue,
          correctedSourceValue,
          normalizedValue,
          isContinuation,
          isAdjusted,
          sourceLabel,
          auditSteps,
        } = buildMetricAuditModel({
          sheet,
          key,
          meta,
          draftOverrides,
          predecessor,
        });
        const expanded = expandedKeys.has(key);

        const inputValue = formatMetricInputValue(
          meta.computed ? metric?.value : correctedSourceValue,
          meta.kind
        );

        return (
          <div
            key={key}
            className="border-b border-ed-border last:border-b-0"
          >
            <button
              type="button"
              onClick={() => toggle(key)}
              className={`w-full flex items-center justify-between p-3 text-left transition-colors ${
                isAdjusted ? "bg-orange-50/50" : "hover:bg-ed-surface-soft"
              }`}
            >
              <div className="flex items-center gap-2">
                <strong className="text-sm text-ed-ink">{meta.label}</strong>
                <span
                  className={`text-xs px-1.5 py-0.5 rounded ${
                    isAdjusted
                      ? "bg-orange-100 text-orange-700"
                      : meta.manual
                        ? "bg-blue-100 text-blue-700"
                        : isContinuation
                          ? "bg-purple-100 text-purple-700"
                          : "bg-gray-100 text-gray-600"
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
                      {meta.computed
                        ? "该指标由整体成交金额 - 退款金额自动计算。"
                        : meta.manual
                        ? "该指标由运营人工录入。"
                        : "这里修正截图识别到的源值，系统会再做接播扣减和派生计算。"}
                    </p>
                  )}

                  <label className="block">
                    <span className="text-xs text-ed-muted block mb-1">
                      {isContinuation ? "修正 OCR 累计值" : "修正 OCR 识别值"}
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-md border border-ed-border bg-white px-3 py-2">
                      {meta.kind === "currency" && (
                        <i className="text-ed-muted">¥</i>
                      )}
                      <input
                        type="number"
                        step="any"
                        disabled={!editable || meta.computed}
                        required={meta.manual}
                        placeholder={
                          meta.computed
                            ? "自动计算"
                            : meta.manual
                              ? "请输入"
                              : "未识别"
                        }
                        value={inputValue}
                        onChange={(e) =>
                          updateDraft(key, e.target.value, normalizedValue, meta)
                        }
                        className="w-32 outline-none text-sm"
                      />
                      {meta.kind === "ratio" && (
                        <i className="text-ed-muted">%</i>
                      )}
                    </span>
                    {isAdjusted && calculatedValue !== undefined && (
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
