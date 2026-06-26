import { formatMetric } from "../../metrics";
import { CHART_COLORS } from "../../constants";

const STAGES = [
  { key: "exposureCount", label: "曝光次数" },
  { key: "cumulativeViewers", label: "累计观看" },
  { key: "dealPeople", label: "成交人数" },
  { key: "netRevenue", label: "净成交金额" },
];

export default function FunnelChart({ groups }) {
  const totals = {
    exposureCount: 0,
    cumulativeViewers: 0,
    dealPeople: 0,
    netRevenue: 0,
  };

  for (const g of groups) {
    totals.exposureCount += Number(g.exposureCount) || 0;
    totals.cumulativeViewers += Number(g.cumulativeViewers) || 0;
    totals.dealPeople += Number(g.dealPeople) || 0;
    totals.netRevenue += Number(g.netRevenue) || 0;
  }

  if (!totals.exposureCount) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        暂无转化数据
      </div>
    );
  }

  const max = Math.max(totals.exposureCount, totals.cumulativeViewers, totals.dealPeople, totals.netRevenue, 1);

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-5 shadow-sm">
      <h4 className="mb-4 font-serif text-sm font-semibold text-ed-ink">转化漏斗</h4>
      <div className="space-y-3">
        {STAGES.map((stage, index) => {
          const value = totals[stage.key];
          const width = Math.min(Math.max((value / max) * 100, 1), 100);
          const color = CHART_COLORS[index % CHART_COLORS.length];
          return (
            <div key={stage.key} className="flex items-center gap-3">
              <span className="w-20 shrink-0 text-xs font-medium text-ed-muted">
                {stage.label}
              </span>
              <div className="flex-1">
                <div
                  className="flex h-9 items-center justify-end rounded-md px-3 text-xs font-medium text-white shadow-sm transition-all"
                  style={{ width: `${width}%`, backgroundColor: color }}
                >
                  {formatMetric(value, stage.key === "netRevenue" ? "currency" : "counter")}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
