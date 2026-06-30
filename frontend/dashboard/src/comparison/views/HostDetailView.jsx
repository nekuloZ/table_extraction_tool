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

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function isMissing(value) {
  return value === null || value === undefined || value === "";
}

function buildAnomalyReasons(row) {
  const reasons = [];
  const gmv = finiteNumber(row.gmv);
  const netRevenue = finiteNumber(row.netRevenue);
  const refundAmount = finiteNumber(row.refundAmount);
  const spend = finiteNumber(row.qianchuanSpend);
  const paymentRoi = finiteNumber(row.paymentRoi);
  const returnRate = finiteNumber(row.returnRate);

  if (row.status !== "completed") reasons.push("状态未确认");
  if (isMissing(row.gmv)) reasons.push("缺整体支付金额");
  if (isMissing(row.netRevenue)) reasons.push("缺净成交金额");
  if (gmv !== null && gmv < 0) reasons.push("整体支付金额为负");
  if (netRevenue !== null && netRevenue < 0) reasons.push("净成交金额为负");
  if (refundAmount !== null && refundAmount < 0) reasons.push("退款金额为负");
  if (spend !== null && spend < 0) reasons.push("千川消耗为负");
  if (gmv !== null && netRevenue !== null && netRevenue > gmv) {
    reasons.push("净成交高于支付");
  }
  if (gmv !== null && refundAmount !== null && refundAmount > gmv) {
    reasons.push("退款高于支付");
  }
  if (returnRate !== null && returnRate >= 30) reasons.push("退款率偏高");
  if (spend !== null && spend > 0 && paymentRoi !== null && paymentRoi < 1) {
    reasons.push("支付 ROI < 1");
  }
  if (spend !== null && spend > 0 && gmv !== null && gmv === 0) {
    reasons.push("有消耗无成交");
  }

  return reasons;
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
      const enrichedRow = {
        ...row,
        key: `host-session-${sheet.id}`,
        operatorName: sheet.operatorName || sheet.operator_name || "—",
        productName: sheet.productName || sheet.product_name || "—",
        status: sheet.status || "pending",
        statusLabel: statusLabel(sheet.status),
        notStartedReason: sheet.notStartedReason || sheet.not_started_reason || "",
      };
      const anomalyReasons = buildAnomalyReasons(enrichedRow);
      return {
        ...enrichedRow,
        anomalyReasons,
        anomalyReasonsText: anomalyReasons.length ? anomalyReasons.join("、") : "—",
        isAnomaly: anomalyReasons.length > 0,
      };
    })
    .sort(compareRows);
}

export default function HostDetailView({ data, onOpenSession }) {
  const rows = useMemo(() => buildRows(data?.sheets || []), [data]);
  const [filter, setFilter] = useState("all");
  const [sort, handleSort] = useSort("businessDate");
  const abnormalRows = useMemo(() => rows.filter((row) => row.isAnomaly), [rows]);
  const completedRows = useMemo(
    () => rows.filter((row) => row.status === "completed"),
    [rows]
  );
  const displayRows = useMemo(
    () => (filter === "abnormal" ? abnormalRows : rows),
    [abnormalRows, filter, rows]
  );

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
    {
      key: "anomalyReasonsText",
      label: "异常原因",
      mono: false,
      width: 220,
      sortable: false,
      format: (value, row) => (
        <span
          className={[
            "inline-flex max-w-full items-center truncate rounded-md px-2 py-0.5 text-xs",
            row.isAnomaly
              ? "bg-red-50 text-red-700"
              : "bg-emerald-50 text-emerald-700",
          ].join(" ")}
          title={value}
        >
          {value}
        </span>
      ),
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
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md bg-ed-surface-soft px-2 py-1 text-ed-ink-soft">
              {rows.length} 场
            </span>
            <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-700">
              已确认 {completedRows.length}
            </span>
            <span
              className={[
                "rounded-md px-2 py-1",
                abnormalRows.length
                  ? "bg-red-50 text-red-700"
                  : "bg-emerald-50 text-emerald-700",
              ].join(" ")}
            >
              异常 {abnormalRows.length}
            </span>
          </div>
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
          <div className="inline-flex rounded-lg border border-ed-border bg-ed-surface p-1 text-xs">
            {[
              { id: "all", label: "全部" },
              { id: "abnormal", label: `仅异常 ${abnormalRows.length}` },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setFilter(option.id)}
                className={[
                  "rounded-md px-2.5 py-1 font-medium transition-colors",
                  filter === option.id
                    ? "bg-ed-ink text-white"
                    : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink",
                ].join(" ")}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <DataTable
          tableId="host-detail-sessions"
          columns={columns}
          rows={displayRows}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          emptyText={
            filter === "abnormal"
              ? "这个主播暂时没有异常场次"
              : "这个主播暂时没有直播场次"
          }
          getRowClassName={(row) =>
            row.isAnomaly ? "bg-red-50/35 hover:bg-red-50/60" : ""
          }
          maxHeight="min(68vh, 640px)"
        />
      </section>
    </div>
  );
}
