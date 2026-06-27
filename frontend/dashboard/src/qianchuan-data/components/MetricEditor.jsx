import { useEffect, useState } from "react";
import {
  formatMetric,
  formatMetricInputValue,
} from "@/lib/metrics";
import {
  QIANCHUAN_METRIC_META,
  qianchuanMetricEntries,
} from "@/qianchuan-data/lib/metrics";

export function MetricEditor({ sheet, editable, onOverridesChange }) {
  const [expandedKeys, setExpandedKeys] = useState(() => {
    const manualKeys = Object.keys(sheet.manualOverrides || {});
    const manual = QIANCHUAN_METRIC_META.qianchuanNetRevenue.manual
      ? ["qianchuanNetRevenue"]
      : [];
    return new Set([...manual, ...manualKeys]);
  });

  const [draftOverrides, setDraftOverrides] = useState(
    sheet.manualOverrides || {}
  );
  useEffect(() => {
    setDraftOverrides(sheet.manualOverrides || {});
  }, [sheet.id, sheet.manualOverrides]);

  const mergedSheet = {
    ...sheet,
    finalMetrics: {
      ...(sheet.finalMetrics || {}),
      ...(sheet.normalizedMetrics || {}),
      ...Object.fromEntries(
        Object.entries(draftOverrides).map(([key, value]) => [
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

  const entries = qianchuanMetricEntries(mergedSheet, "performance");
  const hasRecognition = entries.length > 0;

  const toggle = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const updateDraft = (key, value, normalizedValue) => {
    const num = value === "" ? null : Number(value);
    const hasNormalized = Number.isFinite(Number(normalizedValue));
    const next = { ...draftOverrides };
    if (
      value === "" ||
      (hasNormalized && num === Number(normalizedValue)) ||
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
        上传截图后显示核心指标
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg border border-ed-border overflow-hidden">
      {entries.map(([key, meta, metric]) => {
        const normalizedMetric = sheet.normalizedMetrics?.[key];
        const normalizedValue = normalizedMetric?.value;
        const isAdjusted = Object.prototype.hasOwnProperty.call(
          draftOverrides,
          key
        );
        const sourceLabel = meta.manual
          ? "人工录入"
          : isAdjusted
            ? "已修正"
            : "OCR";
        const expanded = expandedKeys.has(key);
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
                  {Number.isFinite(Number(normalizedValue)) ? (
                    <p className="text-xs text-ed-muted">
                      OCR 识别值：
                      <strong className="text-ed-ink ml-1">
                        {formatMetric(normalizedValue, meta.kind)}
                      </strong>
                    </p>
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
                          updateDraft(key, e.target.value, normalizedValue)
                        }
                        className="w-32 outline-none text-sm"
                      />
                      {meta.kind === "ratio" && (
                        <i className="text-ed-muted">%</i>
                      )}
                    </span>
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
