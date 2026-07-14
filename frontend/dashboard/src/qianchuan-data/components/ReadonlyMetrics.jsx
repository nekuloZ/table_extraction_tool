import { formatMetric } from "@/lib/metrics";
import {
  qianchuanMetricEntries,
  QIANCHUAN_CUMULATIVE_METRIC_KEYS,
} from "@/qianchuan-data/lib/metrics";

export function ReadonlyMetrics({ sheet, group, emptyText }) {
  const entries = qianchuanMetricEntries(sheet, group);
  const isContinuation = Boolean(sheet?.predecessorSheetId);
  if (!entries.length) {
    return (
      <div className="p-6 text-center text-sm text-ed-muted bg-ed-surface rounded-lg border border-ed-border">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="bg-ed-surface rounded-lg border border-ed-border overflow-hidden">
      {entries.map(([key, meta, metric]) => {
        const isCumulative = QIANCHUAN_CUMULATIVE_METRIC_KEYS.has(key);
        return (
          <div
            key={key}
            className="flex items-center justify-between px-3 py-2.5 border-b border-ed-border last:border-b-0"
          >
            <span className="flex items-center gap-2 text-sm text-ed-ink-soft">
              {meta.label}
              {isContinuation && isCumulative && (
                <span className="text-[10px] px-1 py-0.5 rounded bg-ed-primary/10 text-ed-primary">
                  接播扣减
                </span>
              )}
            </span>
            <strong className="text-[15px] font-semibold text-ed-ink">
              {formatMetric(metric?.value, meta.kind)}
            </strong>
          </div>
        );
      })}
    </div>
  );
}
