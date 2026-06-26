import { useEffect, useState } from "react";
import {
  METRIC_META,
  formatMetric,
  formatMetricInputValue,
  metricEntries,
} from "@/lib/metrics";

export function MetricEditor({ sheet, editable, onOverridesChange }) {
  const [expandedKeys, setExpandedKeys] = useState(() => {
    const manualKeys = Object.keys(sheet.manualOverrides || {});
    const manual = METRIC_META.netRevenue.manual ? ["netRevenue"] : [];
    return new Set([...manual, ...manualKeys]);
  });

  // 本地维护输入框草稿，刷新 sheet 时重置为已保存值
  const [draftOverrides, setDraftOverrides] = useState(sheet.manualOverrides || {});
  useEffect(() => {
    setDraftOverrides(sheet.manualOverrides || {});
  }, [sheet.id, sheet.manualOverrides]);

  // 合并后的指标值：草稿覆盖计算值
  const mergedSheet = {
    ...sheet,
    finalMetrics: {
      ...(sheet.finalMetrics || {}),
      ...(sheet.calculatedMetrics || {}),
      ...Object.fromEntries(
        Object.entries(draftOverrides).map(([key, value]) => [
          key,
          { ...(sheet.finalMetrics?.[key] || sheet.calculatedMetrics?.[key] || {}), value },
        ])
      ),
    },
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
        const normalizedMetric = sheet.normalizedMetrics?.[key];
        const calculatedMetric = sheet.calculatedMetrics?.[key];
        const normalizedValue = normalizedMetric?.value;
        const calculatedValue = calculatedMetric?.value;
        const isContinuation = Boolean(sheet.predecessorSheetId);
        const predecessorValue =
          isContinuation &&
          Number.isFinite(Number(normalizedValue)) &&
          Number.isFinite(Number(calculatedValue))
            ? Number(
                (Number(normalizedValue) - Number(calculatedValue)).toFixed(4)
              )
            : null;
        const isAdjusted = Object.prototype.hasOwnProperty.call(
          draftOverrides,
          key
        );
        const sourceLabel = meta.manual
          ? "人工录入"
          : isAdjusted
            ? "已修正"
            : isContinuation
              ? "接播扣减"
              : "OCR";
        const expanded = expandedKeys.has(key);

        const auditSteps = [];
        if (Number.isFinite(Number(normalizedValue))) {
          auditSteps.push({
            label: isContinuation ? "OCR 累计值" : "OCR 识别值",
            value: normalizedValue,
          });
        }
        if (predecessorValue !== null && Number.isFinite(predecessorValue)) {
          auditSteps.push({ label: "前序确认值", value: predecessorValue });
        }
        if (
          Number.isFinite(Number(calculatedValue)) &&
          (isContinuation || isAdjusted)
        ) {
          auditSteps.push({ label: "系统计算值", value: calculatedValue });
        }

        const inputValue = formatMetricInputValue(metric?.value, meta.kind);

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
                      {meta.manual
                        ? "该指标由运营人工录入。"
                        : "当前没有可核对的识别值。"}
                    </p>
                  )}

                  <label className="block">
                    <span className="text-xs text-ed-muted block mb-1">
                      最终保存值
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-md border border-ed-border bg-white px-3 py-2">
                      {meta.kind === "currency" && (
                        <i className="text-ed-muted">¥</i>
                      )}
                      <input
                        type="number"
                        step="any"
                        disabled={!editable}
                        required={meta.manual}
                        placeholder={meta.manual ? "请输入" : "未识别"}
                        value={inputValue}
                        onChange={(e) =>
                          updateDraft(key, e.target.value, calculatedValue)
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
