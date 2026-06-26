import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { FunnelChart as ECFunnelChart } from "echarts/charts";
import {
  TooltipComponent,
  LegendComponent,
  TitleComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { formatMetric } from "../../metrics";
import { CHART_COLORS } from "../../constants";

echarts.use([
  ECFunnelChart,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  CanvasRenderer,
]);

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
  const chartRef = useRef(null);
  const chartInstance = useRef(null);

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
  const base = values[0] || 1;

  const data = STAGES.map((stage, index) => ({
    name: stage.label,
    key: stage.key,
    kind: stage.kind,
    rawValue: values[index],
    value: Math.max((values[index] / base) * 100, 0.5),
    rateFromFirst: rates[index].fromFirst,
    rateFromPrev: rates[index].fromPrev,
    itemStyle: { color: CHART_COLORS[index % CHART_COLORS.length] },
  }));

  useEffect(() => {
    if (!chartRef.current || !totals.exposureCount) return;

    const instance = echarts.init(chartRef.current, undefined, {
      renderer: "canvas",
    });
    chartInstance.current = instance;

    const option = {
      tooltip: {
        trigger: "item",
        backgroundColor: "#fffdf9",
        borderColor: "#e4e1d8",
        borderWidth: 1,
        textStyle: { color: "#1a1a1a", fontSize: 12 },
        padding: [8, 12],
        formatter: (params) => {
          const p = data[params.dataIndex];
          const lines = [
            `<div class="font-medium">${p.name}</div>`,
            `<div class="text-ed-ink-soft">数值：<span class="font-medium text-ed-ink">${formatMetric(p.rawValue, p.kind)}</span></div>`,
            `<div class="text-ed-ink-soft">相对曝光：<span class="font-medium text-ed-ink">${p.rateFromFirst.toFixed(p.rateFromFirst < 1 ? 2 : 1)}%</span></div>`,
          ];
          if (p.rateFromPrev !== 100) {
            lines.push(
              `<div class="text-ed-ink-soft">相对上一环节：<span class="font-medium text-ed-ink">${p.rateFromPrev.toFixed(p.rateFromPrev < 1 ? 2 : 1)}%</span></div>`
            );
          }
          return lines.join("");
        },
      },
      series: [
        {
          name: title,
          type: "funnel",
          left: "8%",
          width: "55%",
          top: 24,
          bottom: 24,
          min: 0,
          max: 100,
          minSize: "0%",
          maxSize: "100%",
          sort: "none",
          gap: 4,
          label: {
            show: true,
            position: "right",
            color: "#1a1a1a",
            fontSize: 12,
            lineHeight: 18,
            formatter: (params) => {
              const p = data[params.dataIndex];
              const raw = formatMetric(p.rawValue, p.kind);
              const rate =
                p.rateFromFirst < 1
                  ? p.rateFromFirst.toFixed(2)
                  : p.rateFromFirst.toFixed(1);
              return `{name|${p.name}}\n{value|${raw}}  {rate|${rate}%}`;
            },
            rich: {
              name: {
                color: "#4a4a4a",
                fontSize: 11,
                fontWeight: 500,
                lineHeight: 16,
              },
              value: {
                color: "#1a1a1a",
                fontSize: 14,
                fontWeight: 700,
                lineHeight: 20,
              },
              rate: {
                color: "#6b7280",
                fontSize: 11,
                fontWeight: 500,
              },
            },
          },
          labelLine: {
            show: true,
            length: 12,
            lineStyle: {
              color: "#d1d5db",
              width: 1,
            },
          },
          itemStyle: {
            borderColor: "#fff",
            borderWidth: 2,
            shadowBlur: 4,
            shadowColor: "rgba(0,0,0,0.06)",
            shadowOffsetY: 2,
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 12,
              shadowColor: "rgba(0,0,0,0.12)",
            },
            label: {
              fontWeight: 700,
            },
          },
          data,
        },
      ],
    };

    instance.setOption(option);

    const handleResize = () => instance.resize();
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      instance.dispose();
      chartInstance.current = null;
    };
  }, [data, title, totals.exposureCount]);

  if (!totals.exposureCount) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ed-border bg-ed-surface text-sm text-ed-muted">
        暂无转化数据
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-5 shadow-sm">
      <div className="mb-1 flex items-center justify-between">
        <h4 className="font-serif text-sm font-semibold text-ed-ink">{title}</h4>
        <span className="text-xs text-ed-muted">相对曝光留存</span>
      </div>
      <div ref={chartRef} className="h-72 w-full" />
      <p className="mt-1 text-[10px] leading-relaxed text-ed-muted">
        漏斗宽度以曝光次数为 100%。净成交金额展示相对首环节的变现价值占比。
      </p>
    </div>
  );
}
