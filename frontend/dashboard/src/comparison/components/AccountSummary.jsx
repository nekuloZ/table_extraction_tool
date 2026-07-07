import { formatMetric } from "../metrics";

function MetricTile({ label, children, className = "" }) {
  return (
    <div
      className={[
        "flex min-h-[64px] flex-col justify-between rounded-lg bg-ed-surface-soft p-2",
        className,
      ].join(" ")}
    >
      <span className="text-[10px] text-ed-muted">{label}</span>
      {children}
    </div>
  );
}

export default function AccountSummary({ account, summary, variant = "account" }) {
  const isOverall = variant === "overall";

  return (
    <div
      className={[
        "overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-sm",
        isOverall ? "p-1.5" : "p-1",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <span
          className={[
            "font-semibold text-ed-ink",
            isOverall ? "text-base" : "text-sm",
          ].join(" ")}
        >
          {account}
        </span>
        {summary.caption && (
          <span
            className="truncate rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs text-ed-muted"
            title={summary.caption}
          >
            {summary.caption}
          </span>
        )}
      </div>
      <div
        className={[
          "grid gap-1.5 p-1 pt-0",
          isOverall
            ? "lg:grid-cols-[minmax(420px,1.05fr)_minmax(0,1fr)]"
            : "",
        ].join(" ")}
      >
        <div
          className={[
            "flex flex-col justify-between rounded-lg bg-ed-surface-soft p-3",
            isOverall ? "min-h-[118px] md:p-4" : "min-h-[92px]",
          ].join(" ")}
        >
          <span className="text-xs text-ed-muted">整体支付金额 / 净成交金额</span>
          <div
            className={[
              "mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-serif font-semibold leading-none text-ed-ink md:flex-nowrap",
              isOverall ? "text-3xl md:text-4xl" : "text-2xl md:text-3xl",
            ].join(" ")}
          >
            <span className="whitespace-nowrap">
              {formatMetric(summary.totalPaidAmount, "currency")}
            </span>
            <span className="text-ed-muted">/</span>
            <span className="whitespace-nowrap">
              {formatMetric(summary.netRevenue, "currency")}
            </span>
          </div>
        </div>

        <div
          className={[
            "grid gap-1.5",
            isOverall ? "grid-cols-2 md:grid-cols-3" : "grid-cols-2 xl:grid-cols-3",
          ].join(" ")}
        >
          <MetricTile label="消耗 / ROI">
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
              <span>{formatMetric(summary.spend, "currency")}</span>
              <span className="text-ed-muted">/</span>
              <span>{formatMetric(summary.paymentRoi, "multiple")}</span>
            </div>
          </MetricTile>

          <MetricTile label="退款率 / 净成交ROI">
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
              <span>{formatMetric(summary.returnRate, "ratio")}</span>
              <span className="text-ed-muted">/</span>
              <span>{formatMetric(summary.netRevenueRoi, "multiple")}</span>
            </div>
          </MetricTile>

          <MetricTile label="成交">
            <div className="mt-1 flex items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
              <span>{formatMetric(summary.dealPeople, "counter")}</span>
              <span className="text-ed-muted">人</span>
              <span className="text-ed-muted">/</span>
              <span>{formatMetric(summary.dealItems, "counter")}</span>
              <span className="text-ed-muted">件</span>
            </div>
          </MetricTile>

          <MetricTile label="累计观看 / 下播人数">
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
              <span>{formatMetric(summary.viewers, "counter")}</span>
              <span className="text-ed-muted">/</span>
              <span>{formatMetric(summary.onlineViewers, "counter")}</span>
            </div>
          </MetricTile>

          <MetricTile label="客单价 / 千展消耗" className="col-span-2">
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
              <span>{formatMetric(summary.gmvAverageOrderValue, "currency")}</span>
              <span className="text-ed-muted">/</span>
              <span>{formatMetric(summary.costPerThousandExposure, "currency")}</span>
            </div>
          </MetricTile>
        </div>
      </div>
    </div>
  );
}
