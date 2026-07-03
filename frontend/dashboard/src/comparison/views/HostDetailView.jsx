import { useMemo, useState } from "react";
import { Card, Text, Title } from "@tremor/react";
import { adaptSheetToComparisonRow } from "../api";
import { formatMetric } from "../metrics";
import { enrichAnomalyFields, finiteNumber } from "../anomalyRules";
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
      const enrichedRow = {
        ...row,
        key: `host-session-${sheet.id}`,
        operatorName: sheet.operatorName || sheet.operator_name || "—",
        productName: sheet.productName || sheet.product_name || "—",
        status: sheet.status || "pending",
        statusLabel: statusLabel(sheet.status),
        notStartedReason: sheet.notStartedReason || sheet.not_started_reason || "",
      };
      return enrichAnomalyFields(enrichedRow);
    })
    .sort(compareRows);
}

function sumRows(rows, key) {
  let total = 0;
  let hasValue = false;
  for (const row of rows) {
    const value = finiteNumber(row[key]);
    if (value === null) continue;
    total += value;
    hasValue = true;
  }
  return hasValue ? total : null;
}

function divide(numerator, denominator, multiplier = 1) {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return (numerator / denominator) * multiplier;
}

function buildSummary(rows) {
  const includedRows = rows.filter((row) => !row.isAnomaly);
  const gmv = sumRows(includedRows, "gmv");
  const netRevenue = sumRows(includedRows, "netRevenue");
  const spend = sumRows(includedRows, "qianchuanSpend");
  const refundAmount = sumRows(includedRows, "refundAmount");
  const dealPeople = sumRows(includedRows, "dealPeople");
  const dealItems = sumRows(includedRows, "dealItems");
  const cumulativeViewers = sumRows(includedRows, "cumulativeViewers");
  const exposureCount = sumRows(includedRows, "exposureCount");

  return {
    includedCount: includedRows.length,
    excludedCount: rows.length - includedRows.length,
    gmv,
    netRevenue,
    spend,
    paymentRoi: divide(gmv, spend),
    returnRate: divide(refundAmount, gmv, 100),
    netRevenueRoi: divide(netRevenue, spend),
    dealPeople,
    dealItems,
    cumulativeViewers,
    exposureCount,
    exposureEntryRate: divide(cumulativeViewers, exposureCount, 100),
    viewConversionRate: divide(dealPeople, cumulativeViewers, 100),
    averageOrderValue: divide(gmv, dealPeople),
  };
}

function buildActivitySummary(rows) {
  const liveRows = rows.filter((row) => row.status !== "not_started");
  const liveDays = new Set(
    liveRows
      .map((row) => row.businessDate)
      .filter((date) => date && date !== "—")
  );
  return {
    liveDayCount: liveDays.size,
    liveSessionCount: liveRows.length,
    durationHours: sumRows(liveRows, "durationHours") || 0,
  };
}

function formatDurationHours(hours) {
  if (!Number.isFinite(Number(hours)) || Number(hours) <= 0) return "0小时";
  const totalMinutes = Math.round(Number(hours) * 60);
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (wholeHours && minutes) return `${wholeHours}小时${minutes}分钟`;
  if (wholeHours) return `${wholeHours}小时`;
  return `${minutes}分钟`;
}

const ACCOUNT_ORDER = ["大号", "小号"];

function accountSortValue(accountName) {
  const index = ACCOUNT_ORDER.indexOf(accountName);
  return index === -1 ? ACCOUNT_ORDER.length : index;
}

function buildAccountSummaries(rows) {
  const groups = new Map();
  for (const row of rows) {
    const accountName = row.accountName || "未填写";
    if (!groups.has(accountName)) {
      groups.set(accountName, []);
    }
    groups.get(accountName).push(row);
  }

  return [...groups.entries()]
    .sort(
      ([leftName], [rightName]) =>
        accountSortValue(leftName) - accountSortValue(rightName) ||
        leftName.localeCompare(rightName, "zh-CN")
    )
    .map(([accountName, accountRows]) => ({
      accountName,
      ...buildSummary(accountRows),
    }));
}

function AccountMetricTile({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col justify-between rounded-lg bg-ed-surface-soft p-2 transition-transform duration-200 hover:-translate-y-0.5">
      <span className="text-[10px] leading-tight text-ed-muted" title={label}>
        {label}
      </span>
      <div className="mt-1 min-w-0 font-mono text-sm font-medium text-ed-ink">
        {children}
      </div>
    </div>
  );
}

function AccountPairValue({ left, separator = "/", right, leftUnit = "", rightUnit = "" }) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
      <span>{left}</span>
      {leftUnit ? <span className="text-ed-muted">{leftUnit}</span> : null}
      <span className="text-ed-muted">{separator}</span>
      <span>{right}</span>
      {rightUnit ? <span className="text-ed-muted">{rightUnit}</span> : null}
    </span>
  );
}

function AccountSummaryCard({ item }) {
  return (
    <div className="overflow-hidden rounded-xl border border-ed-border bg-ed-surface p-1 shadow-sm">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <div className="truncate text-xs font-semibold uppercase tracking-wider text-ed-ink-soft">
          {item.accountName}
        </div>
        <div className="shrink-0 text-[11px] text-ed-muted">
          纳入 {formatMetric(item.includedCount, "counter")} 场
          {item.excludedCount ? ` · 排除 ${formatMetric(item.excludedCount, "counter")}` : ""}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1 p-1 pt-0">
        <div className="col-span-2 row-span-2 flex min-h-[7.25rem] flex-col justify-between rounded-lg bg-ed-surface-soft p-3 transition-transform duration-200 hover:-translate-y-0.5">
          <span className="text-xs text-ed-muted">
            整体支付金额 / 净成交金额
          </span>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-serif text-2xl font-semibold leading-none text-ed-ink md:text-3xl">
            <span>{formatMetric(item.gmv, "currency")}</span>
            <span className="text-ed-muted">/</span>
            <span>{formatMetric(item.netRevenue, "currency")}</span>
          </div>
        </div>

        <AccountMetricTile label="消耗 / ROI">
          <AccountPairValue
            left={formatMetric(item.spend, "currency")}
            right={formatMetric(item.paymentRoi, "multiple")}
          />
        </AccountMetricTile>

        <AccountMetricTile label="退款率 / 净成交ROI">
          <AccountPairValue
            left={formatMetric(item.returnRate, "ratio")}
            right={formatMetric(item.netRevenueRoi, "multiple")}
          />
        </AccountMetricTile>

        <AccountMetricTile label="成交">
          <AccountPairValue
            left={formatMetric(item.dealPeople, "counter")}
            leftUnit="人"
            right={formatMetric(item.dealItems, "counter")}
            rightUnit="件"
          />
        </AccountMetricTile>

        <AccountMetricTile label="曝光次数 / 观看人数">
          <AccountPairValue
            left={formatMetric(item.exposureCount, "counter")}
            right={formatMetric(item.cumulativeViewers, "counter")}
          />
        </AccountMetricTile>

        <AccountMetricTile label="客单价">
          {formatMetric(item.averageOrderValue, "currency")}
        </AccountMetricTile>

        <AccountMetricTile label="曝光进入率">
          {formatMetric(item.exposureEntryRate, "ratio")}
        </AccountMetricTile>

        <AccountMetricTile label="观看成交率">
          {formatMetric(item.viewConversionRate, "ratio")}
        </AccountMetricTile>

        <AccountMetricTile label="场次">
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-ed-muted">纳入</span>
            <span>{formatMetric(item.includedCount, "counter")}</span>
            <span className="text-ed-muted">/</span>
            <span className="text-ed-muted">排除</span>
            <span>{formatMetric(item.excludedCount, "counter")}</span>
          </span>
        </AccountMetricTile>
      </div>
    </div>
  );
}

export default function HostDetailView({ data, onOpenSession }) {
  const rows = useMemo(() => buildRows(data?.sheets || []), [data]);
  const summary = useMemo(() => buildSummary(rows), [rows]);
  const activitySummary = useMemo(() => buildActivitySummary(rows), [rows]);
  const accountSummaries = useMemo(() => buildAccountSummaries(rows), [rows]);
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
            <span
              className="rounded-md bg-ed-surface-soft px-2 py-1 text-ed-ink-soft"
              title="直播天数 / 场数（不含未开播）"
            >
              直播 {formatMetric(activitySummary.liveDayCount, "counter")} 天 /{" "}
              {formatMetric(activitySummary.liveSessionCount, "counter")} 场
            </span>
            <span
              className="rounded-md bg-ed-surface-soft px-2 py-1 text-ed-ink-soft"
              title="直播时长（不含未开播）"
            >
              时长 {formatDurationHours(activitySummary.durationHours)}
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

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              有效汇总
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              按当前异常规则排除后汇总
            </Text>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-700">
              纳入 {summary.includedCount} 场
            </span>
            <span className="rounded-md bg-red-50 px-2 py-1 text-red-700">
              排除 {summary.excludedCount} 场
            </span>
          </div>
        </div>
        {accountSummaries.length ? (
          <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {accountSummaries.map((item) => (
              <AccountSummaryCard key={item.accountName} item={item} />
            ))}
          </div>
        ) : null}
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
