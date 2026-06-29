import { useMemo, useState } from "react";
import { Card, Text, Title } from "@tremor/react";
import { activeMetrics, formatMetric, metricValue } from "../metrics";
import DataTable from "../components/DataTable";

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

function metricColumn(key, label, kind, width = 136) {
  return {
    key,
    label,
    align: "right",
    width,
    format: (v) => formatMetric(v, kind),
  };
}

function firstMetricValue(metrics, ...keys) {
  for (const key of keys) {
    const value = metricValue(metrics, key);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function ratio(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  return (numerator / denominator) * 100;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatMinutes(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  if (minutes === 1440) return "24:00";
  const dayOffset = Math.floor(minutes / 1440);
  const minuteOfDay = minutes % 1440;
  const h = Math.floor(minuteOfDay / 60);
  const m = Math.floor(minuteOfDay) % 60;
  const label = `${pad2(h)}:${pad2(m)}`;
  return dayOffset > 0 ? `次日${label}` : label;
}

function resolveDurationHours(sheet) {
  const start = Number(sheet.startMinute ?? sheet.start_minute);
  const end = Number(sheet.endMinute ?? sheet.end_minute);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    return (end - start) / 60;
  }
  const duration = Number(sheet.durationHours ?? sheet.duration_hours);
  return Number.isFinite(duration) ? duration : 0;
}

function resolveTimeRange(sheet) {
  const start = Number(sheet.startMinute ?? sheet.start_minute);
  const end = Number(sheet.endMinute ?? sheet.end_minute);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "—";
  return `${formatMinutes(start)}-${formatMinutes(end)}`;
}

function deriveSessionMetrics(metrics, durationHours) {
  const gmv = firstMetricValue(metrics, "liveRevenue");
  const spend = firstMetricValue(metrics, "qianchuanSpend");
  const netRevenue = firstMetricValue(metrics, "qianchuanNetRevenue", "netRevenue");
  const refundAmount = firstMetricValue(
    metrics,
    "refundAmount",
    "qianchuanLiveRefundAmount",
    "qianchuanRefundAmount1h"
  );
  const viewers = firstMetricValue(metrics, "qianchuanViewers", "cumulativeViewers");
  const exposureCount = firstMetricValue(
    metrics,
    "qianchuanExposureCount",
    "exposureCount"
  );
  const dealPeople = firstMetricValue(metrics, "dealPeople");
  const dealItems = firstMetricValue(metrics, "dealItems", "qianchuanTotalDealOrders");
  const paymentRoi = firstMetricValue(metrics, "qianchuanPaymentRoi", "paymentRoi");
  const netRevenueRoi =
    firstMetricValue(metrics, "qianchuanNetRevenueRoi", "netRevenueRoi") ??
    (Number.isFinite(spend) && spend > 0 && Number.isFinite(netRevenue)
      ? netRevenue / spend
      : null);

  return {
    gmv,
    spend,
    netRevenue,
    paymentRoi,
    netRevenueRoi,
    returnRate: ratio(refundAmount, gmv),
    viewers,
    exposureCount,
    exposureEntryRate: ratio(viewers, exposureCount),
    viewConversionRate: ratio(dealPeople, viewers),
    dealPeople,
    dealItems,
    gmvAverageOrderValue:
      Number.isFinite(gmv) && Number.isFinite(dealPeople) && dealPeople > 0
        ? gmv / dealPeople
        : null,
    hourlyExposure:
      Number.isFinite(exposureCount) && durationHours > 0
        ? exposureCount / durationHours
        : null,
    hourlyViewers:
      Number.isFinite(viewers) && durationHours > 0 ? viewers / durationHours : null,
    hourlyOrders:
      Number.isFinite(dealItems) && durationHours > 0 ? dealItems / durationHours : null,
    hourlyOrderPeople:
      Number.isFinite(dealPeople) && durationHours > 0
        ? dealPeople / durationHours
        : null,
    hourlyGmv: Number.isFinite(gmv) && durationHours > 0 ? gmv / durationHours : null,
    hourlyNetRevenue:
      Number.isFinite(netRevenue) && durationHours > 0
        ? netRevenue / durationHours
        : null,
    hourlySpend:
      Number.isFinite(spend) && durationHours > 0 ? spend / durationHours : null,
  };
}

function buildRows(groups) {
  const rows = [];
  for (const group of groups || []) {
    for (const sheet of group.sheets || []) {
      const durationHours = resolveDurationHours(sheet);
      const metrics = activeMetrics(sheet);
      rows.push({
        key: sheet.id ?? sheet.dataSheetId ?? `${group.key}-${rows.length}`,
        businessDate: sheet.businessDate || sheet.business_date || "—",
        roomName: sheet.roomName || sheet.room_name || group.roomName || "—",
        hostName: sheet.hostName || sheet.host_name || group.hostName || "—",
        accountName: sheet.accountName || sheet.account_name || group.accountName || "—",
        timeRange: resolveTimeRange(sheet),
        startMinute: Number(sheet.startMinute ?? sheet.start_minute ?? 0),
        durationHours,
        status: sheet.status || "—",
        ...deriveSessionMetrics(metrics, durationHours),
      });
    }
  }

  return rows.sort((a, b) => {
    const dateCompare = String(b.businessDate).localeCompare(String(a.businessDate));
    if (dateCompare !== 0) return dateCompare;
    return a.startMinute - b.startMinute;
  });
}

export default function SessionDetailComparisonView({ groups }) {
  const rows = useMemo(() => buildRows(groups), [groups]);
  const [sort, handleSort] = useSort("businessDate");

  const columns = [
    {
      key: "businessDate",
      label: "日期",
      fixed: true,
      hideable: false,
      width: 116,
    },
    {
      key: "hostName",
      label: "主播",
      fixed: true,
      hideable: false,
      mono: false,
      width: 116,
    },
    {
      key: "accountName",
      label: "账号",
      fixed: true,
      mono: false,
      width: 92,
    },
    {
      key: "timeRange",
      label: "时段",
      fixed: true,
      mono: false,
      width: 150,
    },
    {
      key: "roomName",
      label: "直播间",
      mono: false,
      width: 140,
      defaultHidden: true,
    },
    {
      key: "durationHours",
      label: "时长",
      align: "right",
      width: 88,
      format: (v) => `${Number(v || 0).toFixed(1)}h`,
    },
    metricColumn("gmv", "GMV", "currency", 132),
    metricColumn("netRevenue", "净成交", "currency", 132),
    metricColumn("spend", "千川消耗", "currency", 132),
    metricColumn("paymentRoi", "支付 ROI", "multiple", 112),
    metricColumn("netRevenueRoi", "净成交 ROI", "multiple", 124),
    metricColumn("returnRate", "退款率", "ratio", 108),
    metricColumn("viewers", "观看人数", "counter", 112),
    metricColumn("exposureCount", "曝光次数", "counter", 112),
    metricColumn("exposureEntryRate", "曝光进入率", "ratio", 124),
    metricColumn("viewConversionRate", "观看成交率", "ratio", 124),
    metricColumn("dealPeople", "成交人数", "counter", 112),
    metricColumn("dealItems", "成交件数", "counter", 112),
    metricColumn("gmvAverageOrderValue", "客单价", "currency", 112),
    metricColumn("hourlyExposure", "每小时曝光", "counter", 128),
    metricColumn("hourlyViewers", "每小时观看", "counter", 128),
    metricColumn("hourlyOrders", "每小时订单", "counter", 128),
    metricColumn("hourlyOrderPeople", "每小时成交人数", "counter", 144),
    metricColumn("hourlyGmv", "每小时 GMV", "currency", 136),
    metricColumn("hourlyNetRevenue", "每小时净成交", "currency", 144),
    metricColumn("hourlySpend", "每小时消耗", "currency", 136),
  ];

  return (
    <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <Title className="font-serif text-sm md:text-base text-ed-ink">
            场次明细
          </Title>
          <Text className="text-xs text-ed-muted mt-0.5">
            一行对应一个数据单，默认固定日期、主播、账号和时段，方便横向核对指标
          </Text>
        </div>
        <Text className="text-xs text-ed-muted">{rows.length} 场</Text>
      </div>
      <DataTable
        tableId="session-detail-comparison"
        columns={columns}
        rows={rows}
        sortKey={sort.key}
        sortDirection={sort.direction}
        onSort={handleSort}
      />
    </Card>
  );
}
