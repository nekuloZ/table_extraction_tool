import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric, activeMetrics, metricValue } from "../metrics";
import { CHART_COLORS } from "../constants";
import { addDays, dateRange } from "../utils";
import KpiCards from "../components/KpiCards";
import DataTable from "../components/DataTable";
import BarChart from "../components/charts/BarChart";
import ComboChart from "../components/charts/ComboChart";
import FunnelChart from "../components/charts/FunnelChart";

function resolveBossDateRange(params) {
  const type = params.dateRangeType || "single";
  const endDate = params.date;
  if (type === "last7") {
    return { startDate: addDays(endDate, -6), endDate };
  }
  if (type === "last30") {
    return { startDate: addDays(endDate, -29), endDate };
  }
  if (type === "custom") {
    return {
      startDate: params.startDate || endDate,
      endDate: params.endDate || endDate,
    };
  }
  return { startDate: endDate, endDate };
}

function aggregateByDateAndRoom(rawSheets, startDate, endDate) {
  const dates = dateRange(startDate, endDate);
  const rooms = new Set();
  const dateMap = new Map();

  for (const d of dates) {
    dateMap.set(d, {});
  }

  for (const sheet of rawSheets || []) {
    const date = sheet.businessDate;
    if (!dateMap.has(date)) continue;
    const roomName = sheet.roomName || "未填写";
    rooms.add(roomName);
    const metrics = activeMetrics(sheet);
    const liveRevenue = metricValue(metrics, "liveRevenue");
    const qianchuanSpend = metricValue(metrics, "qianchuanSpend");
    const day = dateMap.get(date);
    day[`liveRevenue_${roomName}`] = (day[`liveRevenue_${roomName}`] || 0) + (Number.isFinite(liveRevenue) ? liveRevenue : 0);
    day[`qianchuanSpend_${roomName}`] = (day[`qianchuanSpend_${roomName}`] || 0) + (Number.isFinite(qianchuanSpend) ? qianchuanSpend : 0);
  }

  const sortedRooms = Array.from(rooms).sort();
  const data = dates.map((date) => {
    const row = { date };
    const day = dateMap.get(date);
    for (const room of sortedRooms) {
      row[`liveRevenue_${room}`] = day[`liveRevenue_${room}`] || 0;
      row[`qianchuanSpend_${room}`] = day[`qianchuanSpend_${room}`] || 0;
    }
    return row;
  });

  return { data, rooms: sortedRooms };
}

export default function BossView({ data, params }) {
  const [sort, setSort] = useState({ key: "liveRevenue", direction: "desc" });

  const groups = (data.groups || []).map(adaptInterpretGroup);
  const summary = data.summary || {};
  const { startDate, endDate } = resolveBossDateRange(params);
  const isSingleDay = startDate === endDate;
  const dateText = isSingleDay
    ? startDate
    : `${startDate} 至 ${endDate}`;
  const roomText = params.roomName || "全部直播间";

  const { data: roomTrendData, rooms: roomNames } = aggregateByDateAndRoom(
    data.rawSheets || [],
    startDate,
    endDate
  );
  const roomBars = roomNames.map((room, index) => ({
    dataKey: `liveRevenue_${room}`,
    name: room,
    color: CHART_COLORS[index % CHART_COLORS.length],
  }));
  const roomLines = roomNames.map((room, index) => ({
    dataKey: `qianchuanSpend_${room}`,
    name: `${room} 消耗`,
    color: CHART_COLORS[index % CHART_COLORS.length],
  }));
  const hostData = [...groups]
    .sort((a, b) => b.liveRevenue - a.liveRevenue)
    .map((g) => ({ label: g.label, value: g.liveRevenue }));

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };

  const columns = [
    { key: "label", label: "主播" },
    { key: "liveRevenue", label: "GMV", format: (v) => formatMetric(v, "currency") },
    { key: "paymentRoi", label: "支付 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "returnRate", label: "退款率", format: (v) => formatMetric(v, "ratio") },
    { key: "dealPeople", label: "成交人数", format: (v) => formatMetric(v, "counter") },
    { key: "gmvAverageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-4 md:p-5 shadow-sm">
        <Title className="font-serif text-base md:text-lg text-ed-ink">
          {`${dateText} ${roomText} ${isSingleDay ? "当日合计" : "区间合计"}`}
        </Title>
        <div className="mt-3 md:mt-4 space-y-3 md:space-y-4">
          <KpiCards
            items={[
              { label: isSingleDay ? "当日总 GMV" : "区间总 GMV", value: formatMetric(summary.liveRevenue, "currency") },
              { label: isSingleDay ? "当日消耗" : "区间消耗", value: formatMetric(summary.qianchuanSpend, "currency") },
              { label: "整体支付 ROI（GMV/消耗）", value: formatMetric(summary.paymentRoi, "multiple") },
              { label: "GMV 客单价（GMV/人数）", value: formatMetric(summary.gmvAverageOrderValue, "currency") },
            ]}
          />
          <KpiCards
            items={[
              { label: "退款率", value: formatMetric(summary.returnRate, "ratio") },
              { label: "总成交人数", value: formatMetric(summary.dealPeople, "counter") },
              { label: "千次观看成交", value: formatMetric(summary.revenuePerThousandViews, "currency") },
              { label: "观看成交率", value: formatMetric(summary.viewConversionRate, "ratio") },
            ]}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ComboChart
          data={roomTrendData}
          title="直播间 GMV"
          bars={roomBars}
          lines={roomLines}
          valueFormatter={(v) => formatMetric(v, "currency")}
          barFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          lineFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          emptyText="暂无直播间数据"
        />
        <BarChart
          data={hostData}
          title="主播 GMV"
          color={CHART_COLORS[1]}
          valueFormatter={(v) => formatMetric(v, "currency")}
          yFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          emptyText="暂无主播数据"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <Title className="font-serif text-sm md:text-base text-ed-ink">主播明细</Title>
              <Text className="text-xs text-ed-muted">{groups.length} 组</Text>
            </div>
            <DataTable
              columns={columns}
              rows={groups}
              sortKey={sort.key}
              sortDirection={sort.direction}
              onSort={handleSort}
            />
          </Card>
        </div>
        <div>
          <FunnelChart groups={groups} />
        </div>
      </div>
    </div>
  );
}
