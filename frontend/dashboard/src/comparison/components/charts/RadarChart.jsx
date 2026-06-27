import {
  RadarChart as ReRadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ResponsiveContainer,
  Legend,
  Tooltip,
} from "recharts";
import { ABILITY_DIMENSIONS, CHART_COLORS } from "../../constants";

export default function RadarChart({ groups }) {
  const topGroups = [...groups]
    .filter((g) => Number.isFinite(g.liveRevenue))
    .sort((a, b) => b.liveRevenue - a.liveRevenue)
    .slice(0, 5);

  if (!topGroups.length) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        暂无能力矩阵数据
      </div>
    );
  }

  const maxValues = {};
  for (const dim of ABILITY_DIMENSIONS) {
    const values = topGroups.map((g) => g[dim.key]).filter(Number.isFinite);
    maxValues[dim.key] = values.length ? Math.max(...values) : 1;
  }

  const data = ABILITY_DIMENSIONS.map((dim) => {
    const point = { subject: dim.label, fullMark: 100 };
    for (const g of topGroups) {
      const value = g[dim.key];
      let score = 0;
      if (Number.isFinite(value)) {
        const max = maxValues[dim.key] || 1;
        score = max ? (value / max) * 100 : 0;
        score = dim.higherBetter ? score : 100 - score;
      }
      point[g.label] = score;
    }
    return point;
  });

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      <div className="h-64 md:h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ReRadarChart data={data} margin={{ top: 16, right: 24, bottom: 24, left: 24 }}>
            <PolarGrid stroke="#e4e1d8" />
            <PolarAngleAxis dataKey="subject" tick={{ fontSize: 12, fill: "#4a4a4a" }} />
            <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
            <Tooltip
              contentStyle={{
                background: "#fffdf9",
                border: "1px solid #e4e1d8",
                borderRadius: "0.5rem",
              }}
              formatter={(value) => [`${Number(value).toFixed(1)}`, "得分"]}
            />
            <Legend wrapperStyle={{ paddingTop: "0.5rem" }} />
            {topGroups.map((g, index) => (
              <Radar
                key={g.label}
                name={g.label}
                dataKey={g.label}
                stroke={CHART_COLORS[index % CHART_COLORS.length]}
                fill={CHART_COLORS[index % CHART_COLORS.length]}
                fillOpacity={0.15}
              />
            ))}
          </ReRadarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
