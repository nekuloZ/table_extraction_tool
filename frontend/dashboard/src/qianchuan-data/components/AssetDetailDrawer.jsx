import { useEffect, useMemo, useRef } from "react";
import { X } from "lucide-react";
import {
  STATUS_META,
  assetTypeLabel,
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatRatio,
} from "@/qianchuan-data/lib/materials";

function MetricCard({ label, value, changePercent, formatter }) {
  const hasChange = Number.isFinite(changePercent);
  const isPositive = changePercent > 0;
  const changeText = hasChange
    ? `${isPositive ? "+" : ""}${formatPercent(changePercent / 100)}`
    : null;
  return (
    <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3">
      <p className="text-xs text-ed-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ed-ink">{formatter(value)}</p>
      {hasChange ? (
        <p
          className={`mt-0.5 text-xs font-medium ${
            isPositive ? "text-ed-success" : "text-ed-danger"
          }`}
        >
          {changeText} 较上期
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-ed-muted">— 较上期</p>
      )}
    </div>
  );
}

function computeChange(current, previous) {
  if (!previous || !Number.isFinite(previous) || previous === 0) return null;
  return Number(((current - previous) / previous).toFixed(4));
}

export function AssetDetailDrawer({ asset, onClose }) {
  const drawerRef = useRef(null);
  const initialFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!asset) return undefined;
    const previousActiveElement = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const focusFrame = window.requestAnimationFrame(() => {
      initialFocusRef.current?.focus();
    });
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusableElements = Array.from(
        drawerRef.current.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        )
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements.at(-1);
      if (!firstElement) {
        event.preventDefault();
        drawerRef.current.focus();
      } else if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const focusTarget =
        previousActiveElement?.isConnected && previousActiveElement !== document.body
          ? previousActiveElement
          : null;
      focusTarget?.focus?.();
    };
  }, [asset]);

  const latest = asset?.latest || {};
  const previous = useMemo(() => {
    const sorted = [...(asset?.history || [])].sort(
      (a, b) => new Date(b.capturedAt) - new Date(a.capturedAt)
    );
    return sorted[0] || null;
  }, [asset]);

  const statusMeta = STATUS_META[asset?.status] || STATUS_META.watch;

  const metrics = useMemo(
    () => [
      { label: "整体展现次数", key: "impressions", formatter: formatNumber },
      { label: "整体点击次数", key: "clicks", formatter: formatNumber },
      { label: "整体点击率", key: "clickRate", formatter: formatPercent },
      { label: "整体转化率", key: "conversionRate", formatter: formatPercent },
      { label: "整体消耗", key: "spend", formatter: formatCurrency },
      { label: "整体支付 ROI", key: "payRoi", formatter: formatRatio },
      { label: "整体成交金额", key: "revenue", formatter: formatCurrency },
      { label: "整体成交订单数", key: "orders", formatter: formatNumber },
      { label: "整体成交订单成本", key: "costPerOrder", formatter: formatCurrency },
      { label: "整体点击单价", key: "costPerClick", formatter: formatCurrency },
      { label: "整体千次展现费用", key: "cpm", formatter: formatCurrency },
      { label: "净成交金额", key: "netRevenue", formatter: formatCurrency },
      { label: "净成交 ROI", key: "netRoi", formatter: formatRatio },
      { label: "1小时内退款率", key: "refundRate", formatter: formatPercent },
    ],
    []
  );

  const historyRows = useMemo(() => {
    return [...(asset?.history || [])]
      .sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt))
      .slice(0, 5);
  }, [asset]);

  if (!asset) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label="关闭资产详情"
        onClick={onClose}
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="asset-detail-title"
        tabIndex={-1}
        className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-ed-border bg-ed-surface shadow-xl"
      >
        <header className="border-b border-ed-border px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ed-muted">
                {assetTypeLabel(asset.assetType)} · {asset.roomName} · {asset.accountName}
              </p>
              <h2
                id="asset-detail-title"
                className="mt-1 truncate text-xl font-bold text-ed-ink"
                title={asset.assetType === "live_room" ? "直播间画面" : asset.title || "素材"}
              >
                {asset.assetType === "live_room" ? "直播间画面" : asset.title || "素材"}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ed-muted">
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 font-medium ring-1 ${statusMeta.className}`}
                >
                  {statusMeta.label}
                </span>
                <span>素材ID：{asset.materialId || "—"}</span>
                <span>最近抓取：{formatDateTime(latest.capturedAt)}</span>
              </div>
            </div>
            <button
              ref={initialFocusRef}
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-ed-muted transition hover:bg-ed-surface-soft hover:text-ed-ink"
              aria-label="关闭资产详情"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <section>
            <h3 className="text-sm font-semibold text-ed-ink">数据概览</h3>
            <p className="mt-0.5 text-xs text-ed-muted">当前资产最新累计指标及较上次抓取的变化</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {metrics.map((metric) => (
                <MetricCard
                  key={metric.key}
                  label={metric.label}
                  value={latest[metric.key]}
                  changePercent={computeChange(latest[metric.key], previous?.[metric.key])}
                  formatter={metric.formatter}
                />
              ))}
            </div>
          </section>

          <section className="mt-6">
            <h3 className="text-sm font-semibold text-ed-ink">最近抓取记录</h3>
            <p className="mt-0.5 text-xs text-ed-muted">最近 5 个抓取点的核心指标</p>
            {historyRows.length > 0 ? (
              <div className="mt-3 overflow-x-auto rounded-lg border border-ed-border">
                <table className="min-w-full text-sm">
                  <thead className="bg-ed-surface-soft text-xs text-ed-muted">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">时间</th>
                      <th className="px-3 py-2 text-right font-medium">消耗</th>
                      <th className="px-3 py-2 text-right font-medium">成交</th>
                      <th className="px-3 py-2 text-right font-medium">ROI</th>
                      <th className="px-3 py-2 text-right font-medium">展现</th>
                      <th className="px-3 py-2 text-right font-medium">点击</th>
                      <th className="px-3 py-2 text-right font-medium">订单</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ed-border">
                    {historyRows.map((row) => (
                      <tr key={row.capturedAt} className="hover:bg-ed-surface-soft/50">
                        <td className="px-3 py-2 text-ed-ink-soft">
                          {formatDateTime(row.capturedAt)}
                        </td>
                        <td className="px-3 py-2 text-right text-ed-ink">
                          {formatCurrency(row.spend)}
                        </td>
                        <td className="px-3 py-2 text-right text-ed-ink">
                          {formatCurrency(row.revenue)}
                        </td>
                        <td className="px-3 py-2 text-right text-ed-ink">
                          {formatRatio(row.payRoi)}
                        </td>
                        <td className="px-3 py-2 text-right text-ed-ink">
                          {formatNumber(row.impressions)}
                        </td>
                        <td className="px-3 py-2 text-right text-ed-ink">
                          {formatNumber(row.clicks)}
                        </td>
                        <td className="px-3 py-2 text-right text-ed-ink">
                          {formatNumber(row.orders)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-6 text-center text-sm text-ed-muted">
                暂无历史抓取记录
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
