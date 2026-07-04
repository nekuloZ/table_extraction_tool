import { formatMetric } from "../metrics";

export default function AccountSummary({ account, summary }) {
  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-1 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <span className="text-sm font-semibold text-ed-ink">{account}</span>
        {summary.caption && (
          <span className="truncate text-xs text-ed-muted" title={summary.caption}>
            {summary.caption}
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 grid-rows-3 gap-1 p-1 pt-0">
        <div className="col-span-2 row-span-2 flex flex-col justify-between rounded-lg bg-ed-surface-soft p-3 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-xs text-ed-muted">整体支付金额 / 净成交金额</span>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-serif text-2xl md:text-3xl font-semibold text-ed-ink leading-none">
            <span>{formatMetric(summary.totalPaidAmount, "currency")}</span>
            <span className="text-ed-muted">/</span>
            <span>{formatMetric(summary.netRevenue, "currency")}</span>
          </div>
        </div>

        {/* Spend + ROI combined */}
        <div className="flex flex-col justify-between rounded-lg bg-ed-surface-soft p-2 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-[10px] text-ed-muted">消耗 / ROI</span>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
            <span>{formatMetric(summary.spend, "currency")}</span>
            <span className="text-ed-muted">/</span>
            <span>{formatMetric(summary.paymentRoi, "multiple")}</span>
          </div>
        </div>

        {/* Refund rate + net ROI */}
        <div className="flex flex-col justify-between rounded-lg bg-ed-surface-soft p-2 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-[10px] text-ed-muted">退款率 / 净成交ROI</span>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
            <span>{formatMetric(summary.returnRate, "ratio")}</span>
            <span className="text-ed-muted">/</span>
            <span>{formatMetric(summary.netRevenueRoi, "multiple")}</span>
          </div>
        </div>

        {/* Deal people + items */}
        <div className="flex flex-col justify-between rounded-lg bg-ed-surface-soft p-2 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-[10px] text-ed-muted">成交</span>
          <div className="mt-1 flex items-baseline gap-x-1.5 text-sm font-mono font-medium text-ed-ink">
            <span>{formatMetric(summary.dealPeople, "counter")}</span>
            <span className="text-ed-muted">人</span>
            <span className="text-ed-muted">/</span>
            <span>{formatMetric(summary.dealItems, "counter")}</span>
            <span className="text-ed-muted">件</span>
          </div>
        </div>

        {/* Viewers */}
        <div className="flex flex-col justify-between rounded-lg bg-ed-surface-soft p-2 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-[10px] text-ed-muted">累计观看</span>
          <span className="mt-1 font-mono text-sm font-medium text-ed-ink">
            {formatMetric(summary.viewers, "counter")}
          </span>
        </div>

        {/* AOV */}
        <div className="flex flex-col justify-between rounded-lg bg-ed-surface-soft p-2 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-[10px] text-ed-muted">客单价</span>
          <span className="mt-1 font-mono text-sm font-medium text-ed-ink">
            {formatMetric(summary.gmvAverageOrderValue, "currency")}
          </span>
        </div>
      </div>
    </div>
  );
}
