import { formatMetric } from "../../metrics";
import { CHART_COLORS } from "../../constants";

const STAGES = [
  { key: "exposureCount", label: "曝光次数", kind: "counter", short: "曝光" },
  { key: "cumulativeViewers", label: "累计观看", kind: "counter", short: "观看" },
  { key: "dealPeople", label: "成交人数", kind: "counter", short: "成交" },
  { key: "netRevenue", label: "净成交金额", kind: "currency", short: "净成交" },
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

function trapezoidPath(x, y, topWidth, bottomWidth, height) {
  const halfTop = topWidth / 2;
  const halfBottom = bottomWidth / 2;
  const topLeft = x - halfTop;
  const topRight = x + halfTop;
  const bottomLeft = x - halfBottom;
  const bottomRight = x + halfBottom;
  return `M ${topLeft} ${y} L ${topRight} ${y} L ${bottomRight} ${y + height} L ${bottomLeft} ${y + height} Z`;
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

  const base = values[0] || 1;
  const data = STAGES.map((stage, index) => ({
    ...stage,
    value: values[index],
    ratio: Math.max((values[index] / base) * 100, 0.5),
    nextRatio:
      index < STAGES.length - 1
        ? Math.max((values[index + 1] / base) * 100, 0.5)
        : Math.max((values[index] / base) * 100, 0.5) * 0.6,
    rateFromFirst: rates[index].fromFirst,
    rateFromPrev: rates[index].fromPrev,
  }));

  // SVG 布局参数
  const svgWidth = 320;
  const svgHeight = 280;
  const funnelCenterX = 95;
  const topY = 16;
  const stageHeight = 56;
  const gap = 4;
  const maxFunnelWidth = 160;
  const labelX = 190;

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="font-serif text-sm font-semibold text-ed-ink">{title}</h4>
        <span className="text-xs text-ed-muted">相对曝光留存</span>
      </div>

      <div className="flex justify-center">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-auto w-full max-w-[320px]"
          role="img"
          aria-label="转化漏斗"
        >
          <defs>
            {data.map((d, i) => (
              <linearGradient
                key={d.key}
                id={`funnelGrad-${d.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={d.fill} stopOpacity={0.95} />
                <stop offset="100%" stopColor={d.fill} stopOpacity={0.75} />
              </linearGradient>
            ))}
          </defs>

          {data.map((d, i) => {
            const y = topY + i * (stageHeight + gap);
            const topWidth = Math.max((d.ratio / 100) * maxFunnelWidth, 8);
            const bottomWidth = Math.max((d.nextRatio / 100) * maxFunnelWidth, 6);
            const path = trapezoidPath(
              funnelCenterX,
              y,
              topWidth,
              bottomWidth,
              stageHeight
            );
            const raw = formatMetric(d.value, d.kind);
            const rate =
              d.rateFromFirst < 1
                ? d.rateFromFirst.toFixed(2)
                : d.rateFromFirst.toFixed(1);
            const prevRate =
              d.rateFromPrev < 1
                ? d.rateFromPrev.toFixed(2)
                : d.rateFromPrev.toFixed(1);

            return (
              <g key={d.key}>
                <path
                  d={path}
                  fill={`url(#funnelGrad-${d.key})`}
                  stroke="#fff"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                {/* 漏斗块内的短名，仅当宽度足够时显示 */}
                {topWidth > 48 && (
                  <text
                    x={funnelCenterX}
                    y={y + stageHeight / 2 + 4}
                    textAnchor="middle"
                    fill="#fff"
                    fontSize="11"
                    fontWeight="600"
                    style={{ pointerEvents: "none" }}
                  >
                    {d.short}
                  </text>
                )}

                {/* 右侧标签 */}
                <text
                  x={labelX}
                  y={y + 16}
                  textAnchor="start"
                  fill="#1a1a1a"
                  fontSize="12"
                  fontWeight="600"
                >
                  {d.label}
                </text>
                <text
                  x={labelX}
                  y={y + 34}
                  textAnchor="start"
                  fill="#4a4a4a"
                  fontSize="13"
                  fontWeight="700"
                >
                  {raw}
                </text>
                <text
                  x={labelX}
                  y={y + 50}
                  textAnchor="start"
                  fill={d.fill}
                  fontSize="11"
                  fontWeight="600"
                >
                  相对曝光 {rate}%
                  {i > 0 && ` · 环比 ${prevRate}%`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <p className="mt-2 text-[10px] leading-relaxed text-ed-muted">
        漏斗宽度以曝光次数为 100%。净成交金额展示相对首环节的变现价值占比。
      </p>
    </div>
  );
}
