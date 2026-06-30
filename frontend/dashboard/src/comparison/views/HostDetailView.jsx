import { useMemo, useState } from "react";
import { Card, Text, Title } from "@tremor/react";
import { adaptSheetToComparisonRow } from "../api";
import { formatMetric } from "../metrics";
import DataTable from "../components/DataTable";
import SessionDetailLink from "../components/SessionDetailLink";

function useSort(initialKey) {
  const [sort, setSort] = useState({ key: initialKey, direction: "desc" });
  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };
  return [sort, handleSort];
}

function metricColumn(key, label, kind, options = {}) {
  return {
    key,
    label,
    align: "right",
    width: 132,
    format: (value) => formatMetric(value, kind),
    ...options,
  };
}

function statusLabel(status) {
  return {
    pending: "待上传",
    processing: "识别中",
    needs_review: "待确认",
    waiting_predecessor: "等待前序",
    completed: "已确认",
    not_started: "未开播",
    failed: "识别失败",
  }[status] || status || "—";
}

function compareRows(left, right) {
  const dateCompare = String(right.businessDate || "").localeCompare(
    String(left.businessDate || "")
  );
  if (dateCompare !== 0) return dateCompare;
  return Number(right.startMinute || 0) - Number(left.startMinute || 0);
}

function buildRows(sheets) {
  return (sheets || [])
    .map((sheet) => {
      const row = adaptSheetToComparisonRow(sheet, `host-${sheet.hostName}`);
      return {
        ...row,
        key: `host-session-${sheet.id}`,
        operatorName: sheet.operatorName || sheet.operator_name || "—",
        productName: sheet.productName || sheet.product_name || "—",
        status: sheet.status || "pending",
        statusLabel: statusLabel(sheet.status),
        notStartedReason: sheet.notStartedReason || sheet.not_started_reason || "",
      };
    })
    .sort(compareRows);
}

export default function HostDetailView({ data, onOpenSession }) {
  const rows = useMemo(() => buildRows(data?.sheets || []), [data]);
  const [sort, handleSort] = useSort("businessDate");

  const columns = [
    {
      key: "businessDate",
      label: "开播日期",
      fixed: true,
      hideable: false,
      width: 112,
    },
    {
      key: "timeRange",
      label: "直播时段",
      fixed: true,
      hideable: false,
      width: 132,
    },
    {
      key: "roomName",
      label: "直播间",
      mono: false,
      width: 136,
    },
    {
      key: "accountName",
      label: "直播账号",
      mono: false,
      width: 104,
    },
    {
      key: "statusLabel",
      label: "状态",
      mono: false,
      width: 100,
    },
    metricColumn("gmv", "整体支付金额", "currency", { width: 140 }),
    metricColumn("netRevenue", "净成交金额", "currency", { width: 132 }),
    metricColumn("dealPeople", "成交人数", "counter", { width: 104 }),
    metricColumn("dealItems", "成交件数", "counter", { width: 104 }),
    metricColumn("cumulativeViewers", "累计观看人数", "counter", { width: 132 }),
    metricColumn("exposureCount", "曝光次数", "counter", { width: 116 }),
    metricColumn("qianchuanSpend", "千川消耗金额", "currency", { width: 140 }),
    metricColumn("paymentRoi", "支付 ROI", "multiple", { width: 104 }),
    metricColumn("netRevenueRoi", "净成交 ROI", "multiple", { width: 116 }),
    metricColumn("returnRate", "退款率", "ratio", { width: 96 }),
    metricColumn("gmvAverageOrderValue", "客单价", "currency", { width: 112 }),
    {
      key: "operatorName",
      label: "直播运营",
      mono: false,
      width: 112,
    },
    {
      key: "productName",
      label: "产品",
      mono: false,
      width: 144,
    },
    {
      key: "detail",
      label: "单场详情",
      sortable: false,
      mono: false,
      width: 112,
      format: (_value, row) => (
        <SessionDetailLink
          row={row}
          value="查看单场详情"
          onOpenSession={onOpenSession}
        />
      ),
    },
  ];

  return (
    <div className="space-y-4 md:space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Title className="font-serif text-base md:text-lg text-ed-ink">
              {data?.hostName || "未命名主播"}
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              全部历史直播场次，按最近开播时间排序
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 场</Text>
        </div>
      </Card>

      <section className="space-y-3">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              详细场次
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              先以直播数据单为主；千川字段只展示已关联并已计算出的值
            </Text>
          </div>
        </div>
        <DataTable
          tableId="host-detail-sessions"
          columns={columns}
          rows={rows}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          emptyText="这个主播暂时没有直播场次"
          maxHeight="min(68vh, 640px)"
        />
      </section>
    </div>
  );
}
