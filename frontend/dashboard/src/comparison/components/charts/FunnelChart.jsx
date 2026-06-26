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
  { key: "exposureCount", label: "曝光次数", kind: "counter" },
  { key: "cumulativeViewers", label: "累计观看", kind: "counter" },
  { key: "dealPeople", label: "成交人数", kind: "counter" },
  { key: "netRevenue", label: "净成交金额", kind: "currency" },
];

function computeRates(values) {
  const base = values[0] || 1;
  return values.map((value, index) => {
    const fromFirst = base ? (value / base) * 100 : 0;
    const prev = index > 0 ? values[index - 1] : null;
    const fromPrev = prev ? (value / prev) * 100 : 100;
    return { fromFirst, fromPrev };
  });
}

export default function FunnelChart({ groups, title = "转化漏斗" }) {
  const totals = STAGES.reduce((acc, stage) => {
    acc[stage.key] = 0;
    return acc;
  }, {});

  for (const g of groups) {
    for (const stage of STAGES) {
      totals[stage.key] += Number(g[stage.key]) || 0;
    }
  }

  const values = STAGES.map((stage) => totals[stage.key]);
  const rates = computeRates(values);

  if (!totals.exposureCount) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        暂无转化数据
      </div>
    );
  }

  // 漏斗宽度以首环节（曝光）为 100%，后续环节按相对首环节比例递减。
  // 净成交金额作为货币指标，这里展示的是“相对首环节的价值占比”。
  const base = values[0] || 1;
  const data = STAGES.map((stage, index) => ({
    name: stage.label,
    key: stage.key,
    kind: stage.kind,
    rawValue: values[index],
    value: Math.max((values[index] / base) * 100, 0.5),
    fill: CHART_COLORS[index % CHART_COLORS.length],
    rateFromFirst: rates[index].fromFirst,
    rateFromPrev: rates[index].fromPrev,
  }));

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-5 shadow-sm">
      <div className="mb-1 flex items-center justify-between">
        <h4 className="font-serif text-sm font-semibold text-ed-ink">{title}</h4>
        <span className="text-xs text-ed-muted">相对曝光留存</span>
      </div>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ReFunnelChart>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const p = payload[0].payload;
                return (
                  <div className="rounded-lg border border-ed-border bg-white px-3 py-2 text-xs shadow-lg">
                    <div className="font-medium text-ed-ink">{p.name}</div>
                    <div className="mt-1 text-ed-ink-soft">
                      数值：
                      <span className="font-medium text-ed-ink">
                        {formatMetric(p.rawValue, p.kind)}
                      </span>
                    </div>
                    <div className="text-ed-ink-soft">
                      相对曝光：
                      <span className="font-medium text-ed-ink">
                        {p.rateFromFirst.toFixed(p.rateFromFirst < 1 ? 2 : 1)}%
                      </span>
                    </div>
                    {p.rateFromPrev !== 100 && (
                      <div className="text-ed-ink-soft">
                        相对上一环节：
                        <span className="font-medium text-ed-ink">
                          {p.rateFromPrev.toFixed(p.rateFromPrev < 1 ? 2 : 1)}%
                        </span>
                      </div>
                    )}
                  </div>
                );
              }}
            />
            <Funnel
              dataKey="value"
              data={data}
              isAnimationActive
              animationDuration={600}
              sort={false}
            >
              <LabelList
                position="inside"
                fill="#fff"
                stroke="none"
                dataKey="name"
                formatter={(value, entry) => {
                  const p = entry?.payload;
                  if (!p) return value;
                  const raw = formatMetric(p.rawValue, p.kind);
                  const rate =
                    p.rateFromFirst < 1
                      ? p.rateFromFirst.toFixed(2)
                      : p.rateFromFirst.toFixed(1);
                  return `${p.name}\n${raw}\n${rate}%`;
                }}
              />
            </Funnel>
          </ReFunnelChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-ed-muted">
        漏斗宽度以曝光次数为基准。净成交金额展示相对首环节的变现价值占比。
      </p>
    </div>
  );
}
