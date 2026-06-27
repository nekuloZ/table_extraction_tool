import {
  ScatterChart as ReScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
  Cell,
  ZAxis,
} from "recharts";
import { formatMetric } from "../../metrics";
import { CHART_COLORS } from "../../constants";

export default function ScatterChart({
  groups,
  xKey = "qianchuanSpend",
  yKey = "paymentRoi",
  sizeKey = "liveRevenue",
}) {
  const data = groups
    .filter((g) => Number.isFinite(g[xKey]) && Number.isFinite(g[yKey]))
    .map((g) => ({
      label: g.label,
      x: g[xKey],
      y: g[yKey],
      size: g[sizeKey] ?? 0,
    }));

  if (!data.length) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        暂无散点数据
      </div>
    );
  }

  const avgX = data.reduce((s, d) => s + d.x, 0) / data.length;
  const avgY = data.reduce((s, d) => s + d.y, 0) / data.length;

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      <div className="h-64 md:h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ReScatterChart margin={{ top: 16, right: 24, bottom: 16, left: 16 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e1d8" />
            <XAxis
              type="number"
              dataKey="x"
              name="消耗"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={{ stroke: "#e4e1d8" }}
              tickLine={false}
              tickFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
            />
            <YAxis
              type="number"
              dataKey="y"
              name="支付 ROI"
              tick={{ fontSize: 12, fill: "#4a4a4a" }}
              axisLine={{ stroke: "#e4e1d8" }}
              tickLine={false}
            />
            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const p = payload[0].payload;
                return (
                  <div className="rounded-lg border border-ed-border bg-ed-surface p-3 text-xs shadow-lg">
                    <div className="font-medium text-ed-ink">{p.label}</div>
                    <div className="mt-1 text-ed-muted">
                      消耗: <span className="font-mono text-ed-ink">{formatMetric(p.x, "currency")}</span>
                    </div>
                    <div className="text-ed-muted">
                      支付 ROI: <span className="font-mono text-ed-ink">{formatMetric(p.y, "multiple")}</span>
                    </div>
                    <div className="text-ed-muted">
                      GMV: <span className="font-mono text-ed-ink">{formatMetric(p.size, "currency")}</span>
                    </div>
                  </div>
                );
              }}
            />
            <ReferenceLine x={avgX} stroke="#8a8884" strokeDasharray="4 4" />
            <ReferenceLine y={avgY} stroke="#8a8884" strokeDasharray="4 4" />
            <ZAxis type="number" dataKey="size" range={[80, 600]} />
            <Scatter data={data} fill={CHART_COLORS[0]}>
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={CHART_COLORS[index % CHART_COLORS.length]}
                />
              ))}
            </Scatter>
          </ReScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
