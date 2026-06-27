import { formatMetric } from "@/lib/metrics";
import { qianchuanMetricEntries } from "@/qianchuan-data/lib/metrics";

export function ReadonlyMetrics({ sheet, group, emptyText }) {
  const entries = qianchuanMetricEntries(sheet, group);
  if (!entries.length) {
    return (
      <div className="p-6 text-center text-sm text-ed-muted bg-white rounded-lg border border-ed-border">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="bg-white rounded-lg border border-ed-border overflow-hidden">
      {entries.map(([key, meta, metric]) => (
        <div
          key={key}
          className="flex items-center justify-between px-3 py-2.5 border-b border-ed-border last:border-b-0"
        >
          <span className="text-sm text-ed-ink-soft">{meta.label}</span>
          <strong className="text-[15px] font-semibold text-ed-ink">
            {formatMetric(metric?.value, meta.kind)}
          </strong>
        </div>
      ))}
    </div>
  );
}
