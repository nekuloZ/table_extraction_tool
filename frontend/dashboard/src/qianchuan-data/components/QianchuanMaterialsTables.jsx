import { useMemo, useState } from "react";
import DataTable from "@/comparison/components/DataTable";
import { RefreshCw } from "lucide-react";
import {
  STATUS_META,
  assetTypeLabel,
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatRatio,
} from "@/qianchuan-data/lib/materials";

export function AssetTable({
  title,
  description,
  assets,
  emptyText,
  onOpen,
  showMaterialId = false,
  onEmptyAction,
  emptyActionLabel = "刷新导入结果",
}) {
  const [sortKey, setSortKey] = useState("spend");
  const [sortDirection, setSortDirection] = useState("desc");
  const rows = useMemo(
    () => assets.map((asset) => assetToTableRow(asset)),
    [assets]
  );
  const columns = useMemo(
    () => buildAssetTableColumns({ showMaterialId, onOpen }),
    [showMaterialId, onOpen]
  );

  function handleSort(nextKey) {
    if (sortKey === nextKey) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(nextKey);
    setSortDirection("desc");
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">{title}</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">{description}</p>
        </div>
        <span className="text-xs text-ed-muted">{assets.length} 条</span>
      </div>
      <DataTable
        tableId={
          showMaterialId
            ? "qianchuan-materials.video-assets"
            : "qianchuan-materials.live-room-assets"
        }
        columns={columns}
        rows={rows}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={handleSort}
        emptyText={emptyText}
        maxHeight="520px"
        getSubRows={(row) => row.historyRows || []}
        getRowClassName={(_row, entry) =>
          entry.depth > 0 ? "text-ed-ink-soft" : ""
        }
      />
      {!assets.length && onEmptyAction ? (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={onEmptyAction}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft"
          >
            <RefreshCw className="h-4 w-4" />
            {emptyActionLabel}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function AssetDetailTable({
  assetType,
  detailRows,
  granularityLabel,
  onEmptyAction,
}) {
  const [sortKey, setSortKey] = useState("capturedAt");
  const [sortDirection, setSortDirection] = useState("desc");
  const columns = useMemo(() => buildDetailTableColumns(), []);

  function handleSort(nextKey) {
    if (sortKey === nextKey) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(nextKey);
    setSortDirection("desc");
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">千川明细</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">
            当前按 {granularityLabel} 汇总；字段名保持千川原始指标口径。
          </p>
        </div>
        <span className="text-xs text-ed-muted">{detailRows.length} 行</span>
      </div>
      <DataTable
        tableId={`qianchuan-materials.detail.${assetType}`}
        columns={columns}
        rows={detailRows}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={handleSort}
        emptyText="当前粒度下没有明细数据。"
        maxHeight="560px"
      />
      {!detailRows.length && onEmptyAction ? (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={onEmptyAction}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft"
          >
            <RefreshCw className="h-4 w-4" />
            刷新导入结果
          </button>
        </div>
      ) : null}
    </section>
  );
}

function buildAssetTableColumns({ showMaterialId, onOpen }) {
  return [
    {
      key: "assetName",
      label: showMaterialId ? "素材 / 素材ID" : "资产",
      width: 360,
      fixed: true,
      fixedLocked: true,
      mono: false,
      hideable: false,
      format: (_value, row) =>
        row.rowType === "interval" ? (
          <span className="block min-w-0 text-left">
            <span className="block truncate font-medium text-ed-ink-soft">
              {row.assetName}
            </span>
            <span className="mt-1 block truncate text-xs text-ed-muted">
              {row.materialIdText}
            </span>
          </span>
        ) : (
          <button
            type="button"
            className="block min-w-0 text-left"
            onClick={() => onOpen(row.asset)}
          >
            <span className="block truncate font-semibold text-ed-ink">
              {row.assetName}
            </span>
            <span className="mt-1 block truncate text-xs text-ed-muted">
              {showMaterialId ? row.materialIdText : "账号级页面资产"}
            </span>
          </button>
        ),
    },
    {
      key: "roomName",
      label: "直播间",
      width: 130,
      mono: false,
    },
    {
      key: "accountName",
      label: "抖音号 / 账号",
      width: 130,
      mono: false,
    },
    {
      key: "status",
      label: "状态",
      width: 156,
      truncate: false,
      align: "center",
      mono: false,
      format: (value, row) =>
        row.rowType === "interval" ? (
          <span className="text-xs text-ed-muted">区间</span>
        ) : (
          <span className="flex flex-col items-center gap-1">
            <StatusPill status={value} />
            {row.missingHalfHourIntervalCount > 0 ? (
              <span className="text-[11px] text-ed-warning">
                缺 {row.missingHalfHourIntervalCount} 个30分钟明细
              </span>
            ) : null}
          </span>
        ),
    },
    {
      key: "spend",
      label: "消耗",
      width: 112,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "spendShare",
      label: "消耗占比",
      width: 100,
      align: "right",
      format: formatPercent,
    },
    {
      key: "revenue",
      label: "成交金额",
      width: 112,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "revenueShare",
      label: "成交金额占比",
      width: 124,
      align: "right",
      format: formatPercent,
    },
    {
      key: "payRoi",
      label: "支付 ROI",
      width: 98,
      align: "right",
      format: formatRatio,
    },
    {
      key: "impressions",
      label: "展现",
      width: 112,
      align: "right",
      format: formatNumber,
    },
    {
      key: "clicks",
      label: "点击",
      width: 100,
      align: "right",
      format: formatNumber,
    },
    {
      key: "clickRate",
      label: "点击率",
      width: 92,
      align: "right",
      format: formatPercent,
    },
    {
      key: "conversionRate",
      label: "转化率",
      width: 92,
      align: "right",
      format: formatPercent,
    },
    {
      key: "orders",
      label: "成交订单",
      width: 100,
      align: "right",
      format: formatNumber,
    },
    {
      key: "averageOrderValue",
      label: "客单价",
      width: 98,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "costPerOrder",
      label: "成交订单成本",
      width: 124,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "thousandImpressionRevenue",
      label: "千次展现成交金额",
      width: 150,
      align: "right",
      format: formatCurrency,
      defaultHidden: true,
    },
    {
      key: "thousandImpressionOrders",
      label: "千次展现成交订单",
      width: 150,
      align: "right",
      format: formatNumber,
      defaultHidden: true,
    },
    {
      key: "oneHourRefundRate",
      label: "1小时退款率",
      width: 112,
      align: "right",
      format: formatPercent,
      defaultHidden: true,
    },
    {
      key: "capturedAt",
      label: "抓取时间",
      width: 122,
      align: "right",
      mono: false,
      format: formatDateTime,
    },
    {
      key: "detail",
      label: "详情",
      width: 78,
      align: "center",
      sortable: false,
      draggable: false,
      mono: false,
      format: (_value, row) =>
        row.rowType === "interval" ? (
          <span className="text-xs text-ed-muted">-</span>
        ) : (
          <button
            type="button"
            className="rounded-md px-2 py-1 text-xs font-medium text-ed-primary hover:bg-ed-info-soft"
            onClick={() => onOpen(row.asset)}
          >
            查看
          </button>
        ),
    },
  ];
}

function buildDetailTableColumns() {
  return [
    {
      key: "capturedAt",
      label: "时间",
      width: 150,
      fixed: true,
      fixedLocked: true,
      mono: false,
      hideable: false,
      format: (_value, row) => row.time || "-",
    },
    {
      key: "spend",
      label: "消耗",
      width: 112,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "revenue",
      label: "成交金额",
      width: 112,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "payRoi",
      label: "支付 ROI",
      width: 98,
      align: "right",
      format: formatRatio,
    },
    {
      key: "impressions",
      label: "展现",
      width: 112,
      align: "right",
      format: formatNumber,
    },
    {
      key: "clicks",
      label: "点击",
      width: 100,
      align: "right",
      format: formatNumber,
    },
    {
      key: "clickRate",
      label: "点击率",
      width: 92,
      align: "right",
      format: formatPercent,
    },
    {
      key: "conversionRate",
      label: "转化率",
      width: 92,
      align: "right",
      format: formatPercent,
    },
    {
      key: "orders",
      label: "成交订单",
      width: 100,
      align: "right",
      format: formatNumber,
    },
    {
      key: "averageOrderValue",
      label: "客单价",
      width: 98,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "costPerOrder",
      label: "成交订单成本",
      width: 124,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "sourceCount",
      label: "抓取点",
      width: 86,
      align: "right",
      format: formatNumber,
    },
  ];
}

function assetToTableRow(asset) {
  const latest = asset.latest || {};
  const historyRows = assetHistoryToTableRows(asset);
  return {
    key: asset.assetKey,
    rowType: "asset",
    asset,
    historyRows,
    missingHalfHourIntervalCount: missingHalfHourIntervalCount(asset.history),
    assetName:
      asset.assetType === "live_room"
        ? "直播间画面"
        : asset.title || assetTypeLabel(asset.assetType),
    materialIdText: asset.materialId || "无素材 ID",
    roomName: asset.roomName || "-",
    accountName: asset.accountName || "-",
    status: asset.status,
    spend: latest.spend,
    spendShare: latest.spendShare,
    revenue: latest.revenue,
    revenueShare: latest.revenueShare,
    payRoi: latest.payRoi,
    impressions: latest.impressions,
    clicks: latest.clicks,
    clickRate: latest.clickRate,
    conversionRate: latest.conversionRate,
    orders: latest.orders,
    averageOrderValue: latest.averageOrderValue,
    costPerOrder: latest.costPerOrder,
    thousandImpressionRevenue: latest.thousandImpressionRevenue,
    thousandImpressionOrders: latest.thousandImpressionOrders,
    oneHourRefundRate: latest.oneHourRefundRate,
    capturedAt: latest.capturedAt,
    detail: "查看",
  };
}

function missingHalfHourIntervalCount(history = []) {
  const halfHourMs = 30 * 60 * 1000;
  const buckets = [...new Set(
    history
      .map((item) => new Date(item.capturedAt).getTime())
      .filter(Number.isFinite)
      .map((timestamp) => Math.floor(timestamp / halfHourMs))
  )].sort((left, right) => left - right);

  return buckets.slice(1).reduce(
    (missing, bucket, index) =>
      missing + Math.max(0, bucket - buckets[index] - 1),
    0
  );
}

function assetHistoryToTableRows(asset) {
  return [...(asset.history || [])]
    .sort((left, right) => new Date(right.capturedAt) - new Date(left.capturedAt))
    .map((item) => {
      const interval = item.interval || item;
      return {
        key: `${asset.assetKey || "asset"}::${item.batchId || "batch"}::${
          item.id || item.capturedAt
        }`,
        rowType: "interval",
        asset,
        assetName: formatDateTime(item.capturedAt),
        materialIdText: "30分钟数据",
        roomName: asset.roomName || "-",
        accountName: asset.accountName || "-",
        status: "interval",
        spend: interval.spend,
        spendShare: interval.spendShare,
        revenue: interval.revenue,
        revenueShare: interval.revenueShare,
        payRoi: interval.payRoi,
        impressions: interval.impressions,
        clicks: interval.clicks,
        clickRate: interval.clickRate,
        conversionRate: interval.conversionRate,
        orders: interval.orders,
        averageOrderValue: interval.averageOrderValue,
        costPerOrder: interval.costPerOrder,
        thousandImpressionRevenue: interval.thousandImpressionRevenue,
        thousandImpressionOrders: interval.thousandImpressionOrders,
        oneHourRefundRate: item.oneHourRefundRate,
        capturedAt: item.capturedAt,
        detail: "",
      };
    });
}

function StatusPill({ status }) {
  const meta = STATUS_META[status] || STATUS_META.watch;
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
