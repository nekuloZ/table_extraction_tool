import { useMemo, useState } from "react";
import { Card, Text, Title } from "@tremor/react";
import { formatMetric } from "../metrics";
import {
  buildHostAccountSummaries,
  buildHostActivitySummary,
  buildHostDetailRows,
  buildHostSummary,
  filterHostDetailRows,
  formatDurationHours,
} from "../hostDetailModel";
import DataTable from "../components/DataTable";
import SessionDetailLink from "../components/SessionDetailLink";
import { ANOMALY_CELL_CLASS_NAME } from "../anomalyThresholds";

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
  const { anomalyKeys = [key], ...restOptions } = options;
  return {
    key,
    label,
    align: "right",
    width: 132,
    format: (value) => formatMetric(value, kind),
    getCellClassName: (_value, row) =>
      anomalyKeys.some((fieldKey) => row?.anomalyFieldKeys?.includes(fieldKey))
        ? ANOMALY_CELL_CLASS_NAME
        : "",
    ...restOptions,
  };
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
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-display text-2xl font-semibold leading-none text-ed-ink md:text-3xl">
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
  const rows = useMemo(() => buildHostDetailRows(data?.sheets || []), [data]);
  const [filter, setFilter] = useState("all");
  const [roomFilter, setRoomFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  const [sort, handleSort] = useSort("businessDate");
  const roomOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.roomName).filter(Boolean))].sort((left, right) =>
        left.localeCompare(right, "zh-CN")
      ),
    [rows]
  );
  const accountOptions = useMemo(
    () =>
      [
        ...new Set(
          rows
            .filter((row) => !roomFilter || row.roomName === roomFilter)
            .map((row) => row.accountName)
            .filter(Boolean)
        ),
      ].sort((left, right) => left.localeCompare(right, "zh-CN")),
    [roomFilter, rows]
  );
  const filteredRows = useMemo(
    () =>
      filterHostDetailRows(rows, {
        roomName: roomFilter,
        accountName: accountFilter,
      }),
    [accountFilter, roomFilter, rows]
  );
  const summary = useMemo(() => buildHostSummary(filteredRows), [filteredRows]);
  const activitySummary = useMemo(
    () => buildHostActivitySummary(filteredRows),
    [filteredRows]
  );
  const accountSummaries = useMemo(
    () => buildHostAccountSummaries(filteredRows),
    [filteredRows]
  );
  const abnormalRows = useMemo(
    () => filteredRows.filter((row) => row.isAnomaly),
    [filteredRows]
  );
  const completedRows = useMemo(
    () => filteredRows.filter((row) => row.status === "completed"),
    [filteredRows]
  );
  const displayRows = useMemo(
    () => (filter === "abnormal" ? abnormalRows : filteredRows),
    [abnormalRows, filter, filteredRows]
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
              ? "bg-ed-danger-soft text-ed-danger"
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
              {roomFilter || accountFilter
                ? "当前筛选条件下的历史直播场次，按最近开播时间排序"
                : "全部历史直播场次，按最近开播时间排序"}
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
                  ? "bg-ed-danger-soft text-ed-danger"
                  : "bg-emerald-50 text-emerald-700",
              ].join(" ")}
            >
              异常 {abnormalRows.length}
            </span>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <label className="grid gap-1 text-xs text-ed-ink-soft">
            <span>直播间</span>
            <select
              value={roomFilter}
              onChange={(event) => {
                setRoomFilter(event.target.value);
                setAccountFilter("");
              }}
              className="h-9 rounded-lg border border-ed-border bg-ed-surface px-2 text-sm text-ed-ink outline-none transition-colors focus:border-ed-ink"
            >
              <option value="">全部直播间</option>
              {roomOptions.map((roomName) => (
                <option key={roomName} value={roomName}>
                  {roomName}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-ed-ink-soft">
            <span>直播账号</span>
            <select
              value={accountFilter}
              onChange={(event) => setAccountFilter(event.target.value)}
              className="h-9 rounded-lg border border-ed-border bg-ed-surface px-2 text-sm text-ed-ink outline-none transition-colors focus:border-ed-ink disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!accountOptions.length}
            >
              <option value="">全部账号</option>
              {accountOptions.map((accountName) => (
                <option key={accountName} value={accountName}>
                  {accountName}
                </option>
              ))}
            </select>
          </label>
          {roomFilter || accountFilter ? (
            <button
              type="button"
              onClick={() => {
                setRoomFilter("");
                setAccountFilter("");
              }}
              className="h-9 rounded-lg border border-ed-border px-3 text-sm font-medium text-ed-ink-soft transition-colors hover:bg-ed-surface-soft hover:text-ed-ink"
            >
              清除筛选
            </button>
          ) : null}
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
            <span className="rounded-md bg-ed-danger-soft px-2 py-1 text-ed-danger">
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
              ? "当前筛选下没有异常场次"
              : roomFilter || accountFilter
                ? "当前筛选下没有直播场次"
                : "这个主播暂时没有直播场次"
          }
          maxHeight="min(68vh, 640px)"
        />
      </section>
    </div>
  );
}
