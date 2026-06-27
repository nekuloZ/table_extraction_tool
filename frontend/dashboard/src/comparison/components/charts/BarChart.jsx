import {
  BarChart as ReBarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { CHART_COLORS } from "../../constants";

function defaultFormatter(v) {
  return new Intl.NumberFormat("zh-CN").format(v);
}

export default function BarChart({
  data,
  title,
  color = CHART_COLORS[0],
  valueFormatter = defaultFormatter,
  yFormatter = defaultFormatter,
  emptyText = "暂无数据",
}) {
  if (!data.length) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  const rotateLabels = data.length > 6;

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      {title ? (
        <h4 className="mb-2 md:mb-3 font-serif text-sm font-semibold text-ed-ink">{title}</h4>
      ) : null}
      <div className="h-56 md:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ReBarChart data={data} margin={{ top: 8, right: 16, bottom: rotateLabels ? 40 : 8, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e4e1d8" />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={{ stroke: "#e4e1d8" }}
              tickLine={false}
              angle={rotateLabels ? -30 : 0}
              textAnchor={rotateLabels ? "end" : "middle"}
              height={rotateLabels ? 50 : 30}
            />
            <YAxis
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={yFormatter}
            />
            <Tooltip
              formatter={(value) => [valueFormatter(value), "数值"]}
              labelStyle={{ color: "#1a1a1a" }}
              contentStyle={{
                background: "#fffdf9",
                border: "1px solid #e4e1d8",
                borderRadius: "0.5rem",
              }}
            />
            <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} />
          </ReBarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
