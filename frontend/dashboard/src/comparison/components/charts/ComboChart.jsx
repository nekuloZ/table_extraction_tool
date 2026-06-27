import {
  ComposedChart,
  Bar,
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

export default function ComboChart({
  data,
  title,
  bars = [],
  lines = [],
  colors = CHART_COLORS,
  valueFormatter = defaultFormatter,
  barFormatter = (v) => `¥${(v / 1000).toFixed(1)}k`,
  lineFormatter = (v) => `¥${(v / 1000).toFixed(1)}k`,
  emptyText = "暂无数据",
}) {
  if (!data.length) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  const rotateLabels = data.length > 7;
  const hasLines = lines.length > 0;

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      {title ? (
        <h4 className="mb-2 md:mb-3 font-serif text-sm font-semibold text-ed-ink">{title}</h4>
      ) : null}
      <div className="h-56 md:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 16, bottom: rotateLabels ? 40 : 8, left: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e4e1d8" />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={{ stroke: "#e4e1d8" }}
              tickLine={false}
              angle={rotateLabels ? -30 : 0}
              textAnchor={rotateLabels ? "end" : "middle"}
              height={rotateLabels ? 50 : 30}
            />
            <YAxis
              yAxisId="left"
              orientation="left"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={barFormatter}
            />
            {hasLines ? (
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 12, fill: "#4a4a4a" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={lineFormatter}
              />
            ) : null}
            <Tooltip
              formatter={(value, name) => [valueFormatter(value), name]}
              labelStyle={{ color: "#1a1a1a" }}
              contentStyle={{
                background: "#fffdf9",
                border: "1px solid #e4e1d8",
                borderRadius: "0.5rem",
              }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {bars.map((bar, index) => (
              <Bar
                key={bar.dataKey}
                yAxisId="left"
                dataKey={bar.dataKey}
                name={bar.name}
                fill={bar.color || colors[index % colors.length]}
                radius={[4, 4, 0, 0]}
              />
            ))}
            {lines.map((line, index) => (
              <Line
                key={line.dataKey}
                yAxisId="right"
                type="monotone"
                dataKey={line.dataKey}
                name={line.name}
                stroke={line.color || colors[index % colors.length]}
                strokeWidth={2}
                strokeDasharray="6 4"
                dot={{ r: 3 }}
                activeDot={{ r: 5 }}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
