import { useMemo, useState } from "react";
import { Card, Text, Title } from "@tremor/react";
import { adaptInterpretGroup, adaptSheetToComparisonRow } from "../api";
import AccountSummary from "../components/AccountSummary";
import CoverageText from "../components/CoverageText";
import DataTable from "../components/DataTable";
import SessionDetailLink from "../components/SessionDetailLink";
import { formatMetric } from "../metrics";
import { ANOMALY_CELL_CLASS_NAME } from "../anomalyThresholds";
import {
  buildQianchuanAccountSummaries,
  normalizeQianchuanComparisonRow,
  QIANCHUAN_HOURLY_TABLE_FIELDS,
  QIANCHUAN_COMPARISON_TABLE_FIELDS,
} from "../qianchuanComparisonModel";
import { buildDateCoverage } from "../utils";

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

function metricColumn(field) {
  return {
    key: field.key,
    label: field.label,
    align: "right",
    width: field.width || 136,
    format: (v) => formatMetric(v, field.kind),
    getCellClassName: (_value, row) => {
      const anomalyKeys = field.anomalyKeys || [field.key];
      return anomalyKeys.some((key) => row?.anomalyFieldKeys?.includes(key))
        ? ANOMALY_CELL_CLASS_NAME
        : "";
    },
  };
}

function formatQianchuanCaption(summary) {
  if (summary.anomalyCount > 0) {
    return `${summary.caption} · 异常 ${summary.anomalyCount}`;
  }
  return summary.caption;
}

function buildQianchuanMetrics(summary) {
  const hasAnomaly = summary.anomalyCount > 0;
  return [
    {
      label: "消耗 / 支付ROI",
      value: (
        <>
          <span>{formatMetric(summary.spend, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.paymentRoi, "multiple")}</span>
        </>
      ),
    },
    {
      label: "净成交 / 净成交ROI",
      value: (
        <>
          <span>{formatMetric(summary.netAmount, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.netRevenueRoi, "multiple")}</span>
        </>
      ),
    },
    {
      label: "订单 / 客单价",
      value: (
        <>
          <span>{formatMetric(summary.totalOrders, "counter")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.averageOrderValue, "currency")}</span>
        </>
      ),
    },
    {
      label: "曝光进入 / 观看成交",
      value: (
        <>
          <span>{formatMetric(summary.exposureViewRate, "ratio")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.viewConversionRate, "ratio")}</span>
        </>
      ),
    },
    {
      label: "观看 / 下播人数",
      value: (
        <>
          <span>{formatMetric(summary.viewers, "counter")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.onlineViewers, "counter")}</span>
        </>
      ),
    },
    {
      label: "GPM / 商品点击率",
      value: (
        <>
          <span>{formatMetric(summary.gpm, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.productClickRate, "ratio")}</span>
        </>
      ),
    },
    {
      label: "1小时退款率 / 异常",
      tone: hasAnomaly ? "danger" : undefined,
      value: (
        <>
          <span>{formatMetric(summary.refundRate1h, "ratio")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.anomalyCount, "counter")}</span>
        </>
      ),
    },
  ];
}

function formatMinutes(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  const dayOffset = Math.floor(minutes / 1440);
  const minuteOfDay = minutes % 1440;
  const h = Math.floor(minuteOfDay / 60);
  const m = Math.floor(minuteOfDay) % 60;
  const label = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return dayOffset > 0 ? `次日${label}` : label;
}

function buildTimeCoverage(sheets) {
  const ranges = [
    ...new Map(
      (sheets || [])
        .map((sheet) => ({
          start: Number(sheet.startMinute ?? sheet.start_minute),
          end: Number(sheet.endMinute ?? sheet.end_minute),
        }))
        .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end))
        .map((range) => [`${range.start}-${range.end}`, range])
    ).values(),
  ].sort((a, b) => a.start - b.start);

  if (!ranges.length) return "—";
  if (ranges.length <= 2) {
    return ranges.map((range) => `${formatMinutes(range.start)}-${formatMinutes(range.end)}`).join("、");
  }
  return `${formatMinutes(ranges[0].start)}-${formatMinutes(ranges[ranges.length - 1].end)} · ${ranges.length}段`;
}

function buildAccountStructure(sheets) {
  const counts = new Map();
  for (const sheet of sheets || []) {
    const account = sheet.accountName || sheet.account_name || "未填写";
    counts.set(account, (counts.get(account) || 0) + 1);
  }
  const preferred = ["大号", "小号"];
  return [...counts.entries()]
    .sort((a, b) => {
      const ai = preferred.indexOf(a[0]);
      const bi = preferred.indexOf(b[0]);
      if (ai !== -1 || bi !== -1) {
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      }
      return a[0].localeCompare(b[0], "zh-CN");
    })
    .map(([account, count]) => `${account} ${count}场`)
    .join(" · ") || "—";
}

function buildSimpleCoverage(values) {
  const items = [...new Set(values.filter(Boolean))];
  if (!items.length) return "—";
  if (items.length <= 2) return items.join("、");
  return `${items[0]}等 ${items.length}项`;
}

function compareDetailRows(a, b) {
  const dateCompare = String(b.businessDate || "").localeCompare(String(a.businessDate || ""));
  if (dateCompare !== 0) return dateCompare;
  return Number(a.startMinute || 0) - Number(b.startMinute || 0);
}

function buildDetailRows(group) {
  return (group.sheets || [])
    .map((sheet) => normalizeQianchuanComparisonRow(adaptSheetToComparisonRow(sheet, group.key)))
    .sort(compareDetailRows);
}

function HostCell({ row, value, onOpenSession }) {
  if (row?.isDetailRow) {
    return (
      <span className="inline-flex min-w-0 items-center gap-2">
        <SessionDetailLink
          row={row}
          value={value}
          onOpenSession={onOpenSession}
        />
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="font-semibold text-ed-ink">{row?.hostName || value || "—"}</span>
    </span>
  );
}

export default function QianchuanComparisonView({ data, onOpenSession }) {
  const [activeRoom, setActiveRoom] = useState("");
  const [sort, handleSort] = useSort("qianchuanPaymentRoi");

  const groups = useMemo(
    () => (data?.groups || []).map((group) => normalizeQianchuanComparisonRow(adaptInterpretGroup(group))),
    [data]
  );

  const rooms = useMemo(() => {
    const names = new Set(groups.map((group) => group.roomName).filter(Boolean));
    return [...names].sort();
  }, [groups]);

  const safeActiveRoom = rooms.includes(activeRoom) ? activeRoom : rooms[0] || "";
  const filteredGroups = useMemo(() => {
    if (!safeActiveRoom) return groups;
    return groups.filter((group) => group.roomName === safeActiveRoom);
  }, [groups, safeActiveRoom]);

  const rows = useMemo(() => {
    return filteredGroups.map((group) => ({
      ...group,
      accountStructure: buildAccountStructure(group.sheets || []),
      businessDate: buildDateCoverage(group.sheets || []),
      roomName: buildSimpleCoverage(
        (group.sheets || []).map((sheet) => sheet.roomName || sheet.room_name)
      ),
      timeRange: buildTimeCoverage(group.sheets || []),
      detailRows: buildDetailRows(group),
    }));
  }, [filteredGroups]);

  const detailRows = useMemo(
    () => rows.flatMap((row) => row.detailRows || []),
    [rows]
  );
  const accountSummaries = useMemo(
    () => buildQianchuanAccountSummaries(detailRows),
    [detailRows]
  );
  const overallSummary = accountSummaries[0] || null;
  const accountSummaryCards = accountSummaries.slice(1);
  const totalSessions = filteredGroups.reduce(
    (sum, group) => sum + (group.sheets || []).length,
    0
  );

  const columns = [
    {
      key: "hostName",
      label: "主播汇总 / 单场详情",
      fixed: true,
      hideable: false,
      mono: false,
      width: 144,
      format: (v, row) => (
        <HostCell row={row} value={v} onOpenSession={onOpenSession} />
      ),
    },
    {
      key: "accountStructure",
      label: "账号结构 / 直播账号",
      fixed: true,
      mono: false,
      sortable: false,
      width: 152,
    },
    {
      key: "businessDate",
      label: "日期范围 / 开播日期",
      mono: false,
      sortable: false,
      width: 148,
      format: (v) => <CoverageText coverage={v} maxWidth="12rem" />,
    },
    {
      key: "roomName",
      label: "直播间范围 / 直播间",
      mono: false,
      sortable: false,
      width: 144,
    },
    {
      key: "timeRange",
      label: "覆盖时段 / 开播时段",
      mono: false,
      sortable: false,
      width: 164,
    },
    {
      key: "sheetCount",
      label: "场次",
      align: "right",
      width: 84,
      format: (v) => formatMetric(v, "counter"),
    },
    ...QIANCHUAN_COMPARISON_TABLE_FIELDS.map(metricColumn),
  ];

  const hourlyColumns = [
    ...columns.slice(0, 6),
    ...QIANCHUAN_HOURLY_TABLE_FIELDS.map(metricColumn),
  ];

  const rowClassName = (row) =>
    row.isDetailRow ? "text-ed-ink-soft" : "";

  return (
    <div className="space-y-4 md:space-y-5">
      <section className="rounded-xl border border-blue-100 bg-blue-50/45 p-3 md:p-4">
        <div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              千川数据对比（实验）
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              只显示已匹配千川数据单的场次；原直播数据对比页不变，成交与 ROI 采用后端千川聚合口径。
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">
            {safeActiveRoom || "暂无直播间"} · {totalSessions} 场
          </Text>
        </div>
      </section>

      {rooms.length > 0 && (
        <div className="rounded-xl border border-ed-border bg-ed-surface p-2 shadow-sm">
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="text-xs font-medium text-ed-muted">直播间</div>
            <div className="text-xs text-ed-muted">
              当前 {filteredGroups.length} 位主播 · {totalSessions} 场
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {rooms.map((room) => {
              const roomSessionCount = groups
                .filter((group) => group.roomName === room)
                .reduce((sum, group) => sum + (group.sheets || []).length, 0);
              return (
                <button
                  key={room}
                  type="button"
                  aria-pressed={safeActiveRoom === room}
                  onClick={() => setActiveRoom(room)}
                  className={[
                    "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                    safeActiveRoom === room
                      ? "bg-ed-ink text-white shadow-sm"
                      : "text-ed-ink-soft hover:bg-ed-surface-soft",
                  ].join(" ")}
                >
                  <span>{room}</span>
                  <span
                    className={[
                      "rounded-full px-1.5 py-0.5 text-[10px]",
                      safeActiveRoom === room
                        ? "bg-white/15 text-white"
                        : "bg-ed-surface-soft text-ed-muted",
                    ].join(" ")}
                  >
                    {roomSessionCount}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <section className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              整体汇总
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              当前时间范围 + 直播间筛选下，先看整个直播间，再看大号/小号账号拆分
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">
            {safeActiveRoom || "暂无直播间"} · {totalSessions} 场 · 异常 {formatMetric(
              detailRows.filter((row) => row.isAnomaly).length,
              "counter"
            )} 场
          </Text>
        </div>
        {overallSummary ? (
          <div className="space-y-3">
            <AccountSummary
              account={overallSummary.accountName}
              caption={formatQianchuanCaption(overallSummary)}
              variant="overall"
              primaryLabel="整体成交金额 / 净成交金额"
              primaryValue={
                <>
                  <span className="whitespace-nowrap">
                    {formatMetric(overallSummary.grossAmount, "currency")}
                  </span>
                  <span className="text-ed-muted">/</span>
                  <span className="whitespace-nowrap">
                    {formatMetric(overallSummary.netAmount, "currency")}
                  </span>
                </>
              }
              metrics={buildQianchuanMetrics(overallSummary)}
            />
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {accountSummaryCards.map((item) => (
                <AccountSummary
                  key={item.accountName}
                  account={item.accountName}
                  caption={formatQianchuanCaption(item)}
                  primaryLabel="整体成交金额 / 净成交金额"
                  primaryValue={
                    <>
                      <span className="whitespace-nowrap">
                        {formatMetric(item.grossAmount, "currency")}
                      </span>
                      <span className="text-ed-muted">/</span>
                      <span className="whitespace-nowrap">
                        {formatMetric(item.netAmount, "currency")}
                      </span>
                    </>
                  }
                  metrics={buildQianchuanMetrics(item)}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="text-sm text-ed-muted">暂无汇总数据</div>
        )}
      </section>

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              千川主播表现 / 单场详情
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              父行是主播在当前直播间与时间范围内的累计结果，展开后看每场千川数据单。
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 位主播</Text>
        </div>
        <DataTable
          tableId="qianchuan-comparison"
          columns={columns}
          rows={rows}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          getSubRows={(row) => row.detailRows || []}
          getRowClassName={rowClassName}
          maxHeight="min(58vh, 520px)"
        />
      </Card>

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              千川每小时效率
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              父行看主播单位时间投放产出，展开查看每场直播的每小时效率
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 位主播</Text>
        </div>
        <DataTable
          tableId="qianchuan-hourly-comparison"
          columns={hourlyColumns}
          rows={rows}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          getSubRows={(row) => row.detailRows || []}
          getRowClassName={rowClassName}
          maxHeight="min(52vh, 420px)"
        />
      </Card>
    </div>
  );
}
