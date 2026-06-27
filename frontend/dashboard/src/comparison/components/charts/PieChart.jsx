import {
  PieChart as RePieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { CHART_COLORS } from "../../constants";

function defaultFormatter(v) {
  return new Intl.NumberFormat("zh-CN").format(v);
}

export default function PieChart({
  data,
  title,
  valueFormatter = defaultFormatter,
  emptyText = "暂无数据",
}) {
  if (!data.length) {
    return (
      <div className="flex h-56 md:h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  const total = data.reduce((sum, item) => sum + (Number(item.value) || 0), 0);

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      {title ? (
        <h4 className="mb-2 md:mb-3 font-serif text-sm font-semibold text-ed-ink">{title}</h4>
      ) : null}
      <div className="h-56 md:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <RePieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius="40%"
              outerRadius="70%"
              paddingAngle={2}
              label={({ label, percent }) =>
                `${label} ${(percent * 100).toFixed(0)}%`
              }
              labelLine={false}
            >
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={CHART_COLORS[index % CHART_COLORS.length]}
                />
              ))}
            </Pie>
            <Tooltip
              formatter={(value) => [valueFormatter(value), "GMV"]}
              contentStyle={{
                background: "#fffdf9",
                border: "1px solid #e4e1d8",
                borderRadius: "0.5rem",
              }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
          </RePieChart>
        </ResponsiveContainer>
      </div>
      {total > 0 && (
        <p className="mt-2 text-center text-xs text-ed-muted">
          合计 {valueFormatter(total)}
        </p>
      )}
    </div>
  );
}
