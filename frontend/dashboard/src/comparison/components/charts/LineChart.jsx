import {
  LineChart as ReLineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";
import { CHART_COLORS } from "../../constants";

function defaultFormatter(v) {
  return new Intl.NumberFormat("zh-CN").format(v);
}

export default function LineChart({
  series,
  categories,
  leftFormatter = defaultFormatter,
  rightFormatter = defaultFormatter,
  leftAxisName = "",
  rightAxisName = "",
  emptyText = "暂无趋势数据",
}) {
  const hasRightAxis = series.some((s) => s.yAxisIndex === 1);

  const chartData = categories.map((cat, index) => {
    const point = { name: cat };
    for (const s of series) {
      point[s.name] = s.data[index] ?? null;
    }
    return point;
  });

  if (!categories.length || !series.length) {
    return (
      <div className="flex h-72 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      <div className="h-60 md:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ReLineChart data={chartData} margin={{ top: 8, right: hasRightAxis ? 48 : 16, bottom: 8, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e4e1d8" />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={{ stroke: "#e4e1d8" }}
              tickLine={false}
            />
            <YAxis
              yAxisId="left"
              orientation="left"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={leftFormatter}
              label={{ value: leftAxisName, angle: -90, position: "insideLeft", fill: "#8a8884", fontSize: 12 }}
            />
            {hasRightAxis ? (
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 12, fill: "#4a4a4a" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={rightFormatter}
                label={{ value: rightAxisName, angle: 90, position: "insideRight", fill: "#8a8884", fontSize: 12 }}
              />
            ) : null}
            <Tooltip
              contentStyle={{
                background: "#fffdf9",
                border: "1px solid #e4e1d8",
                borderRadius: "0.5rem",
              }}
            />
            <Legend wrapperStyle={{ paddingTop: "1rem" }} />
            {series.map((s, index) => (
              <Line
                key={s.name}
                type="monotone"
                dataKey={s.name}
                yAxisId={s.yAxisIndex === 1 ? "right" : "left"}
                stroke={CHART_COLORS[index % CHART_COLORS.length]}
                strokeWidth={2}
                dot={{ r: 3 }}
                activeDot={{ r: 5 }}
                connectNulls
              />
            ))}
          </ReLineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
