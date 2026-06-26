import {
  FunnelChart as ReFunnelChart,
  Funnel,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import { formatMetric } from "../../metrics";
import { CHART_COLORS } from "../../constants";

const STAGES = [
  { key: "exposureCount", label: "曝光次数" },
  { key: "cumulativeViewers", label: "累计观看" },
  { key: "dealPeople", label: "成交人数" },
];

export default function FunnelChart({ groups }) {
  const totals = {
    exposureCount: 0,
    cumulativeViewers: 0,
    dealPeople: 0,
  };

  for (const g of groups) {
    totals.exposureCount += Number(g.exposureCount) || 0;
    totals.cumulativeViewers += Number(g.cumulativeViewers) || 0;
    totals.dealPeople += Number(g.dealPeople) || 0;
  }

  if (!totals.exposureCount) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        暂无转化数据
      </div>
    );
  }

  const data = STAGES.map((stage, index) => ({
    name: stage.label,
    value: totals[stage.key],
    fill: CHART_COLORS[index % CHART_COLORS.length],
  }));

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-5 shadow-sm">
      <h4 className="mb-2 font-serif text-sm font-semibold text-ed-ink">转化漏斗</h4>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ReFunnelChart>
            <Tooltip
              formatter={(value, _name, props) => {
                const label = props?.payload?.name || _name;
                return [formatMetric(Number(value), "counter"), label];
              }}
              contentStyle={{
                background: "#fffdf9",
                border: "1px solid #e4e1d8",
                borderRadius: "0.5rem",
              }}
            />
            <Funnel
              dataKey="value"
              data={data}
              isAnimationActive
            >
              <LabelList
                position="inside"
                fill="#fff"
                stroke="none"
                dataKey="name"
                formatter={(value, entry) =>
                  `${value}: ${formatMetric(Number(entry?.value), "counter")}`
                }
              />
            </Funnel>
          </ReFunnelChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
