import {
  CartesianGrid,
  Legend,
  Line,
  LineChart as RechartsLineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  compactAxisValue,
  formatCurrency,
  numberOrZero,
} from "@/qianchuan-data/lib/materials";

export function TrendComparisonChart({
  data,
  leftMetric,
  rightMetric,
  granularityLabel,
  showBreakdown = true,
}) {
  const sameMetric = leftMetric.value === rightMetric.value;
  const chartData = data.map((row) => ({
    ...row,
    leftValue: numberOrZero(row[leftMetric.value]),
    rightValue: numberOrZero(row[rightMetric.value]),
  }));
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart
          data={chartData}
          margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid stroke="rgb(var(--ed-border))" vertical={false} />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 12, fill: "rgb(var(--ed-muted))" }}
            tickLine={false}
            axisLine={{ stroke: "rgb(var(--ed-border))" }}
            minTickGap={24}
          />
          <YAxis
            yAxisId="left"
            tick={{ fontSize: 12, fill: "rgb(var(--ed-muted))" }}
            tickFormatter={(value) => compactAxisValue(value)}
            axisLine={false}
            tickLine={false}
            width={64}
          />
          {!sameMetric && (
            <YAxis
              yAxisId="right"
              orientation="right"
              tick={{ fontSize: 12, fill: "rgb(var(--ed-muted))" }}
              tickFormatter={(value) => compactAxisValue(value)}
              axisLine={false}
              tickLine={false}
              width={64}
            />
          )}
          <Tooltip
            content={
              <TrendTooltip
                leftMetric={leftMetric}
                rightMetric={rightMetric}
                granularityLabel={granularityLabel}
                showBreakdown={showBreakdown}
              />
            }
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line
            yAxisId="left"
            type="monotone"
            dataKey="leftValue"
            name={leftMetric.label}
            stroke="rgb(var(--ed-info))"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
          />
          {!sameMetric && (
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="rightValue"
              name={rightMetric.label}
              stroke="rgb(var(--ed-success))"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          )}
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
}

function TrendTooltip({
  active,
  payload,
  label,
  leftMetric,
  rightMetric,
  granularityLabel,
  showBreakdown = true,
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  return (
    <div className="min-w-56 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-xs shadow-lg">
      <div className="font-semibold text-ed-ink">{label}</div>
      <div className="mt-0.5 text-[11px] text-ed-muted">{granularityLabel}</div>
      <div className="mt-2 space-y-1">
        <TooltipLine
          color="bg-ed-info"
          label={leftMetric.label}
          value={leftMetric.formatter(row[leftMetric.value])}
        />
        {leftMetric.value !== rightMetric.value && (
          <TooltipLine
            color="bg-ed-success"
            label={rightMetric.label}
            value={rightMetric.formatter(row[rightMetric.value])}
          />
        )}
      </div>
      {showBreakdown ? (
        <div className="mt-2 border-t border-ed-border pt-2 text-ed-ink-soft">
          <div className="flex justify-between gap-3">
            <span>直播间画面消耗</span>
            <span>{formatCurrency(row.liveRoomSpend)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-3">
            <span>视频素材消耗</span>
            <span>{formatCurrency(row.videoSpend)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-3">
            <span>AIGC素材消耗</span>
            <span>{formatCurrency(row.aigcSpend)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TooltipLine({ color, label, value }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="inline-flex items-center gap-2 text-ed-ink-soft">
        <span className={`h-2 w-2 rounded-sm ${color}`} />
        {label}
      </span>
      <span className="font-semibold text-ed-ink">{value}</span>
    </div>
  );
}
