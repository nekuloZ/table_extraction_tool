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

function normalizeBusinessDate(value) {
  const parts = String(value || "").trim().replaceAll("-", "/").split("/");
  if (parts.length !== 3) return String(value || "").trim();
  const [year, month, day] = parts.map((part) => Number(part));
  if (!year || !month || !day) return String(value || "").trim();
  return `${year}/${month}/${day}`;
}

const NORMAL_MISSING_NET_REVENUE_SESSIONS = new Set([
  "186",
  "188",
  "2026/6/1|小号|余友子|12:17 - 13:30",
  "2026/6/1|大号|杨永泰|17:00 - 19:00",
]);

function isNormalMissingNetRevenue(row) {
  const id = String(row.sheetId || "");
  if (NORMAL_MISSING_NET_REVENUE_SESSIONS.has(id)) return true;

  const sessionKey = [
    normalizeBusinessDate(row.businessDate),
    row.accountName || "",
    row.hostName || "",
    row.timeRange || "",
  ].join("|");
  return NORMAL_MISSING_NET_REVENUE_SESSIONS.has(sessionKey);
}

function buildAnomalyReasons(row) {
  const reasons = [];
  const gmv = finiteNumber(row.gmv);
  const netRevenue = finiteNumber(row.netRevenue);
  const refundAmount = finiteNumber(row.refundAmount);
  const spend = finiteNumber(row.qianchuanSpend);
  const paymentRoi = finiteNumber(row.paymentRoi);
  const returnRate = finiteNumber(row.returnRate);

  if (isMissing(row.gmv)) reasons.push("缺整体支付金额");
  if (isMissing(row.netRevenue) && !isNormalMissingNetRevenue(row)) {
    reasons.push("缺净成交金额");
  }
  if (gmv !== null && gmv < 0) reasons.push("整体支付金额为负");
  if (netRevenue !== null && netRevenue < 0) reasons.push("净成交金额为负");
  if (refundAmount !== null && refundAmount < 0) reasons.push("退款金额为负");
  if (spend !== null && spend < 0) reasons.push("千川消耗为负");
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

function SummaryItem({ label, value, emphasis = false }) {
  return (
    <div className="min-w-0 rounded-lg bg-ed-surface-soft px-3 py-2">
      <Text className="truncate text-[11px] text-ed-muted" title={label}>
        {label}
      </Text>
      <div
        className={[
          "mt-1 truncate font-mono text-ed-ink",
          emphasis ? "text-xl md:text-2xl" : "text-sm",
        ].join(" ")}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

export default function HostDetailView({ data, onOpenSession }) {
  const rows = useMemo(() => buildRows(data?.sheets || []), [data]);
  const summary = useMemo(() => buildSummary(rows), [rows]);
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
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <SummaryItem
            label="整体支付金额 / 净成交金额"
            value={`${formatMetric(summary.gmv, "currency")} / ${formatMetric(
              summary.netRevenue,
              "currency"
            )}`}
            emphasis
          />
          <SummaryItem
            label="消耗 / 支付 ROI"
            value={`${formatMetric(summary.spend, "currency")} / ${formatMetric(
              summary.paymentRoi,
              "multiple"
            )}`}
          />
          <SummaryItem
            label="退款率 / 净成交 ROI"
            value={`${formatMetric(summary.returnRate, "ratio")} / ${formatMetric(
              summary.netRevenueRoi,
              "multiple"
            )}`}
          />
          <SummaryItem
            label="成交"
            value={`${formatMetric(summary.dealPeople, "counter")} 人 / ${formatMetric(
              summary.dealItems,
              "counter"
            )} 件`}
          />
          <SummaryItem
            label="曝光次数 / 观看人数"
            value={`${formatMetric(summary.exposureCount, "counter")} / ${formatMetric(
              summary.cumulativeViewers,
              "counter"
            )}`}
          />
          <SummaryItem
            label="曝光进入率（观看/曝光）"
            value={formatMetric(summary.exposureEntryRate, "ratio")}
          />
          <SummaryItem
            label="观看成交率（成交人数/观看）"
            value={formatMetric(summary.viewConversionRate, "ratio")}
          />
          <SummaryItem
            label="客单价"
            value={formatMetric(summary.averageOrderValue, "currency")}
          />
        </div>

        {accountSummaries.length ? (
          <div className="mt-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <Title className="font-serif text-sm text-ed-ink">
                  按账号汇总
                </Title>
                <Text className="mt-0.5 text-xs text-ed-muted">
                  大号、小号分别按同一异常规则排除后汇总
                </Text>
              </div>
              <Text className="text-xs text-ed-muted">
                {accountSummaries.length} 个账号
              </Text>
            </div>
            <div className="mt-2 overflow-x-auto rounded-lg border border-ed-border">
              <table className="w-full min-w-[980px] border-collapse text-xs">
                <thead className="bg-ed-surface-soft text-ed-muted">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">账号</th>
                    <th className="px-3 py-2 text-right font-medium">场次</th>
                    <th className="px-3 py-2 text-right font-medium">
                      整体支付 / 净成交
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      消耗 / 支付 ROI
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      成交人数 / 件数
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      曝光次数 / 观看人数
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      曝光进入率
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      观看成交率
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ed-border bg-ed-surface">
                  {accountSummaries.map((item) => (
                    <tr key={item.accountName}>
                      <td className="px-3 py-2 font-semibold text-ed-ink">
                        {item.accountName}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.includedCount, "counter")} / 排除{" "}
                        {formatMetric(item.excludedCount, "counter")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.gmv, "currency")} /{" "}
                        {formatMetric(item.netRevenue, "currency")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.spend, "currency")} /{" "}
                        {formatMetric(item.paymentRoi, "multiple")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.dealPeople, "counter")} /{" "}
                        {formatMetric(item.dealItems, "counter")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.exposureCount, "counter")} /{" "}
                        {formatMetric(item.cumulativeViewers, "counter")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.exposureEntryRate, "ratio")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ed-ink">
                        {formatMetric(item.viewConversionRate, "ratio")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
