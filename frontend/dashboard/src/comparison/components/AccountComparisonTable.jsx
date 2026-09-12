import { useMemo } from "react";
import DataTable from "./DataTable";
import { formatMetric } from "../comparisonMetricSchema";

function valueWithChange(metric, comparison, metricKey) {
  const change = comparison?.metrics?.[metricKey];
  const delta = change?.delta;
  const hasDelta = Number.isFinite(delta);
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <strong className="font-mono font-medium text-ed-ink">
        {formatMetric(metric, metricKey)}
      </strong>
      <small className={hasDelta ? (delta >= 0 ? "text-ed-success" : "text-ed-danger") : "text-ed-muted"}>
        {hasDelta ? `${delta >= 0 ? "↑" : "↓"} ${formatMetric({ ...metric, value: Math.abs(delta) }, metricKey)}` : "基准不可用"}
      </small>
    </span>
  );
}

function metricPair(left, right, comparison, leftKey, rightKey) {
  return (
    <span className="grid min-w-0 grid-cols-2 gap-2 text-xs">
      <span className="min-w-0"><small className="block text-ed-muted">{left.label}</small>{valueWithChange(left.metric, comparison, leftKey)}</span>
      <span className="min-w-0"><small className="block text-ed-muted">{right.label}</small>{valueWithChange(right.metric, comparison, rightKey)}</span>
    </span>
  );
}

function metricSpec(source) {
  return source === "qianchuan"
    ? [
      { key: "trafficVolume", label: "曝光次数 / 观看人数", left: ["曝光次数", "qianchuanExposureCount"], right: ["观看人数", "qianchuanViewers"] },
      { key: "traffic", label: "曝光进入 / 观看成交", left: ["曝光观看率", "qianchuanExposureViewRate"], right: ["观看成交率", "qianchuanViewConversionRate"] },
      { key: "orders", label: "成交 / 净成交订单", left: ["成交订单", "qianchuanTotalDealOrders"], right: ["净成交订单", "qianchuanNetDealOrders"] },
      { key: "quality", label: "退款金额 / 退款率", left: ["直播退款", "qianchuanLiveRefundAmount"], right: ["直播退款率", "qianchuanLiveRefundRate"] },
      { key: "delivery", label: "消耗 / ROI", left: ["消耗", "qianchuanSpend"], right: ["整体 ROI", "qianchuanPaymentRoi"] },
      { key: "cost", label: "千次成本 / 净 ROI", left: ["千次成本", "qianchuanCostPerThousandExposure"], right: ["净 ROI", "qianchuanNetRevenueRoi"] },
    ]
    : [
      { key: "trafficVolume", label: "曝光次数 / 累计观看人数", left: ["曝光次数", "exposureCount"], right: ["累计观看人数", "cumulativeViewers"] },
      { key: "traffic", label: "曝光进入 / 观看成交", left: ["进入率", "exposureEntryRate"], right: ["成交率", "viewConversionRate"] },
      { key: "business", label: "成交 / 净成交", left: ["成交", "liveRevenue"], right: ["净成交", "netRevenue"] },
      { key: "orders", label: "成交人数 / 件数", left: ["人数", "dealPeople"], right: ["件数", "dealItems"] },
      { key: "quality", label: "退款金额 / 退款率", left: ["退款金额", "refundAmount"], right: ["退款率", "returnRate"] },
      { key: "delivery", label: "消耗 / 千次曝光成本", left: ["消耗", "qianchuanSpend"], right: ["千次成本", "costPerThousandExposure"] },
      { key: "roi", label: "整体 ROI / 净 ROI", left: ["整体 ROI", "paymentRoi"], right: ["净 ROI", "netRevenueRoi"] },
    ];
}

export default function AccountComparisonTable({
  source,
  summary,
  comparison,
  selectedAccountId,
  selectedGroupKey,
  tableId = "",
  selectionAnnouncement = "",
  periodSummaryId,
  onSelectAccount,
  onViewPeriod,
  sortKey,
  sortDirection,
  onSort,
}) {
  const comparisonByAccount = useMemo(() => new Map(
    (comparison?.accountTotals || []).map((account) => [account.groupKey || account.accountId, account])
  ), [comparison]);
  const rows = summary?.accountTotals || [];
  const headingId = tableId ? `${tableId}-title` : "comparison-account-table-title";
  const selectedAccount = rows.find((row) => Number(row.accountId) === Number(selectedAccountId)) || null;
  const columns = useMemo(() => [
    {
      key: "accountName",
      label: "账号",
      width: 186,
      fixed: true,
      fixedLocked: true,
      mono: false,
      format: (value, row) => (
        <span className="flex min-w-0 flex-col gap-0.5">
          <strong className="truncate" title={value || "账号未确认"}>{value || "账号未确认"}</strong>
          <small className="text-ed-muted">{row.chainCount || 0} 条直播链 · {row.accountId ? `ID ${row.accountId}` : "身份待确认"}</small>
        </span>
      ),
    },
    ...metricSpec(source).map((spec) => ({
      key: spec.key,
      label: spec.label,
      width: 218,
      sortValue: (row) => row.metrics?.[spec.left[1]]?.value,
      truncate: false,
      mono: false,
      format: (_value, row) => {
        const accountComparison = comparisonByAccount.get(row.groupKey || row.accountId);
        const [leftLabel, leftKey] = spec.left;
        const [rightLabel, rightKey] = spec.right;
        return metricPair(
          { label: leftLabel, metric: row.metrics?.[leftKey] },
          { label: rightLabel, metric: row.metrics?.[rightKey] },
          accountComparison,
          leftKey,
          rightKey
        );
      },
    })),
  ], [comparisonByAccount, source]);

  return (
    <section className="comparison-panel" aria-labelledby={headingId}>
      <header className="comparison-panel-head">
        <div>
          <h2 id={headingId}>账号经营对比</h2>
          <p>一行一个账号；每格同时显示两项常用指标。选择账号后查看完整指标与场次证据。</p>
        </div>
        <div className="comparison-account-selection-actions">
          <span className="comparison-counter">{rows.length} 个账号</span>
          <span className="comparison-account-selection-status" aria-live="polite" aria-atomic="true">
            {selectionAnnouncement}
          </span>
          {selectedAccount && onViewPeriod ? (
            <button
              type="button"
              className="comparison-account-period-action"
              aria-controls={periodSummaryId}
              onClick={onViewPeriod}
            >
              查看周期表现
            </button>
          ) : null}
        </div>
      </header>
      <DataTable
        tableId={tableId}
        columnOrderVersion="account-traffic-first-v1"
        columns={columns}
        rows={rows}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={onSort}
        getRowKey={(row) => row.groupKey || row.accountId || `unresolved:${row.accountName}`}
        onRowActivate={(row) => onSelectAccount?.(row.accountId, row)}
        getRowClassName={(row) => (selectedGroupKey ? row.groupKey === selectedGroupKey : selectedAccountId != null && row.accountId === selectedAccountId) ? "bg-ed-surface-soft" : ""}
        emptyText="当前范围没有账号汇总"
      />
    </section>
  );
}
