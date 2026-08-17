import { formatMetric } from "@/lib/metrics";

const GROUP_LABELS = {
  core: "基础数据",
  "raw-only": "基础数据",
  realtime: "实时数据",
  derived: "自动计算",
  performance: "业绩数据",
  hourly: "每小时数据",
  base: "基础数据",
  calculated: "自动计算",
};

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

function sourcesForField(sheet, field) {
  if (field.calculated) {
    return [
      sheet?.finalMetrics,
      sheet?.calculatedMetrics,
      sheet?.normalizedMetrics,
    ];
  }
  return [sheet?.rawMetrics, sheet?.normalizedMetrics, sheet?.finalMetrics];
}

function metricValue(sheet, field) {
  for (const source of sourcesForField(sheet, field)) {
    const value = source?.[field.key];
    if (hasValue(value)) return value;
  }
  return null;
}

function missingCalculationDependencies(sheet, field, fieldsByKey) {
  return (field.calculationDependencies || []).filter((key) => {
    const dependency = fieldsByKey[key] || { key, calculated: false };
    return !hasValue(metricValue(sheet, dependency));
  });
}

function groupedFields(fields = []) {
  const groups = new Map();
  for (const field of fields) {
    const key = field.group || "base";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(field);
  }
  return [...groups.entries()];
}

export function MetricVersionMetrics({ sheet, registry }) {
  const groups = groupedFields(registry?.fields || []);
  const fieldsByKey = Object.fromEntries(
    (registry?.fields || []).map((field) => [field.key, field])
  );
  if (!groups.length) {
    return (
      <div className="rounded-lg border border-dashed border-ed-border p-4 text-sm text-ed-muted">
        指标契约加载中；请刷新后查看当前版本。
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 2xl:grid-cols-3">
      {groups.map(([group, fields]) => (
        <section key={group}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-ed-ink">
              {GROUP_LABELS[group] || group}
            </h4>
            <span className="rounded bg-ed-surface-soft px-1.5 py-0.5 text-xs text-ed-muted">
              {fields.some((field) => field.acceptsInput) ? "当前版本" : "自动计算"}
            </span>
          </div>
          <div className="overflow-hidden rounded-lg border border-ed-border bg-ed-surface">
            {fields.map((field) => {
              const value = metricValue(sheet, field);
              const missing = !hasValue(value);
              const missingDependencies = missing
                ? missingCalculationDependencies(sheet, field, fieldsByKey)
                : [];
              return (
                <div
                  key={field.key}
                  className="flex items-center justify-between gap-3 border-b border-ed-border px-3 py-2.5 last:border-b-0"
                >
                  <span className="min-w-0 text-sm text-ed-ink-soft">
                    {field.label}
                  </span>
                  <strong className={missing ? "shrink-0 text-sm font-semibold text-ed-warning" : "shrink-0 text-[15px] font-semibold text-ed-ink"}>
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
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
