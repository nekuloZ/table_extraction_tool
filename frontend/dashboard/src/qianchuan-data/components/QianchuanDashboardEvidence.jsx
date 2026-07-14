import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartNoAxesCombined, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@tremor/react";
import { formatMetric } from "@/lib/metrics";
import {
  buildQianchuanDashboardEvidenceState,
  QIANCHUAN_TREND_METRICS,
} from "@/qianchuan-data/lib/dashboardEvidence";

function formatCapturedAt(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function evidenceStatus(status) {
  if (status === "imported") return { label: "已导入", className: "bg-ed-success-soft text-ed-success" };
  if (status === "failed") return { label: "导入失败", className: "bg-ed-danger-soft text-ed-danger" };
  if (status === "processing") return { label: "导入中", className: "bg-ed-warning-soft text-ed-warning" };
  return { label: "未采集", className: "bg-ed-surface-soft text-ed-muted" };
}

function availabilityLabel(value, availableLabel, emptyLabel) {
  if (value === "available") return availableLabel;
  if (value === "no_records") return emptyLabel;
  return "未采集";
}

function compactCurrency(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  if (Math.abs(number) >= 10000) return `${(number / 10000).toFixed(1)}万`;
  return number.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  return (
    <div className="min-w-48 rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-xs shadow-lg">
      <div className="font-semibold text-ed-ink">{label}</div>
      {QIANCHUAN_TREND_METRICS.map((metric) => (
        <div key={metric.key} className="mt-1 flex items-center justify-between gap-4 text-ed-ink-soft">
          <span>{metric.label}</span>
          <strong className="text-ed-ink">{formatMetric(row[metric.key], "currency")}</strong>
        </div>
      ))}
    </div>
  );
}

function TrendChart({ points }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgb(var(--ed-border))" vertical={false} />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 12, fill: "rgb(var(--ed-muted))" }}
            tickLine={false}
            axisLine={{ stroke: "rgb(var(--ed-border))" }}
            minTickGap={28}
          />
          <YAxis
            tick={{ fontSize: 12, fill: "rgb(var(--ed-muted))" }}
            tickFormatter={compactCurrency}
            tickLine={false}
            axisLine={false}
            width={52}
          />
          <Tooltip content={<TrendTooltip />} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line
            type="monotone"
            dataKey="netRevenue"
            name="净成交金额"
            stroke="rgb(var(--ed-info))"
            strokeWidth={2}
            connectNulls={false}
            dot={false}
            activeDot={{ r: 4 }}
          />
          <Line
            type="monotone"
            dataKey="spend"
            name="消耗"
            stroke="rgb(var(--ed-success))"
            strokeWidth={2}
            connectNulls={false}
            dot={false}
            activeDot={{ r: 4 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function QianchuanDashboardEvidence({ captures, loading, error, onRefresh }) {
  const [expanded, setExpanded] = useState(false);
  const state = useMemo(
    () => buildQianchuanDashboardEvidenceState(captures),
    [captures]
  );
  const status = evidenceStatus(state.status);

  return (
    <section className="border border-ed-border bg-ed-surface">
      <div className="flex flex-col gap-3 border-b border-ed-border px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-ed-primary text-xs font-bold text-ed-surface">
            02
          </span>
          <ChartNoAxesCombined className="mt-1 h-4 w-4 text-ed-primary" />
          <div>
            <h3 className="text-sm font-bold text-ed-ink">结构化采集证据</h3>
            <p className="mt-0.5 text-xs text-ed-muted">
              仅显示最近一次千川业务全屏导入；指标仍以数据单最终计算为准。
            </p>
          </div>
        </div>
        <Button
          variant="secondary"
          icon={RefreshCw}
          onClick={onRefresh}
          loading={loading}
          className="w-full sm:w-auto"
        >
          刷新证据
        </Button>
      </div>

      {error ? (
        <div className="m-4 flex items-start gap-2 rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : state.status === "empty" ? (
        <div className="px-4 py-5 text-sm text-ed-muted">
          本场暂无结构化采集记录。截图上传与 OCR 流程不受影响。
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-px bg-ed-border sm:grid-cols-4">
            <EvidenceCell label="导入状态" value={status.label} valueClassName={status.className} />
            <EvidenceCell label="字段完整度" value={`${state.metricCount}/36`} />
            <EvidenceCell
              label="趋势"
              value={availabilityLabel(
                state.trendAvailability,
                `${state.trendPointCount} 个点`,
                "无记录"
              )}
            />
            <EvidenceCell
              label="动作日志"
              value={availabilityLabel(
                state.actionAvailability,
                `${state.actionEventCount} 条`,
                "无记录"
              )}
            />
          </div>

          <div className="flex flex-col gap-2 px-4 py-3 text-xs text-ed-muted sm:flex-row sm:items-center sm:justify-between">
            <span>最近采集：{formatCapturedAt(state.latest?.capturedAt)}</span>
            <span>导入完成：{formatCapturedAt(state.latest?.importedAt)}</span>
          </div>

          {state.status === "failed" && state.latest?.errorMessage ? (
            <div className="mx-4 mb-3 rounded-md bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
              {state.latest.errorMessage}
            </div>
          ) : null}

          {state.trendPoints.length ? (
            <div className="border-t border-ed-border">
              <div className="flex items-center justify-between px-4 py-3">
                <div>
                  <h4 className="text-sm font-semibold text-ed-ink">5 分钟趋势</h4>
                  <p className="mt-0.5 text-xs text-ed-muted">净成交金额与消耗来自页面接口，不由截图推算。</p>
                </div>
                <button
                  type="button"
                  onClick={() => setExpanded((value) => !value)}
                  className="text-sm font-medium text-ed-primary hover:underline"
                >
                  {expanded ? "收起趋势" : "展开趋势"}
                </button>
              </div>
              {expanded ? <div className="px-2 pb-3 sm:px-4"><TrendChart points={state.trendPoints} /></div> : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function EvidenceCell({ label, value, valueClassName = "" }) {
  return (
    <div className="min-w-0 bg-ed-surface px-4 py-3">
      <div className="text-xs text-ed-muted">{label}</div>
      <div className={`mt-1 text-sm font-semibold text-ed-ink ${valueClassName}`}>{value}</div>
    </div>
  );
}
