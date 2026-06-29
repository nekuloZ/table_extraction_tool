import { useMemo, useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric } from "../metrics";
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

function metricColumn(key, label, kind, options = {}) {
  return {
    key,
    label,
    align: "right",
    width: 146,
    format: (v) => formatMetric(v, kind),
    ...options,
  };
}

function buildAccountCoverage(sheets) {
  const accounts = [
    ...new Set(
      sheets
        .map((sheet) => sheet.accountName || sheet.account_name)
        .filter(Boolean)
    ),
  ];
  return accounts.length ? accounts.join("、") : "—";
}

export default function HourlyComparisonView({ data, roomFilter }) {
  const groups = useMemo(() => {
    let all = (data.groups || [])
      .map(adaptInterpretGroup)
      .sort((a, b) => (a.hostName || "").localeCompare(b.hostName || ""));
    if (roomFilter && roomFilter !== "全部") {
      all = all.filter((g) => g.roomName === roomFilter);
    }
    return all.map((group) => ({
      ...group,
      accountCoverage: buildAccountCoverage(group.sheets || []),
    }));
  }, [data, roomFilter]);

  const [sort, handleSort] = useSort("hourlyGmv");

  const columns = [
    {
      key: "hostName",
      label: "主播",
      fixed: true,
      hideable: false,
      mono: false,
      width: 120,
    },
    {
      key: "accountCoverage",
      label: "账号",
      fixed: true,
      mono: false,
      sortable: false,
      width: 108,
    },
    {
      key: "sheetCount",
      label: "场次",
      align: "right",
      width: 80,
      format: (v) => formatMetric(v, "counter"),
    },
    {
      key: "durationHours",
      label: "总时长",
      align: "right",
      width: 96,
      format: (v) => `${Number(v || 0).toFixed(1)}h`,
    },
    metricColumn("hourlyExposure", "每小时曝光", "counter"),
    metricColumn("hourlyViewers", "每小时观看", "counter"),
    metricColumn("exposureEntryRate", "曝光进入率", "ratio"),
    metricColumn("hourlyOrderPeople", "每小时成交人数", "counter"),
    metricColumn("hourlyOrders", "每小时成交件数", "counter"),
    metricColumn("hourlyGmv", "每小时 GMV", "currency"),
    metricColumn("hourlyNetRevenue", "每小时净成交", "currency"),
    metricColumn("hourlySpend", "每小时消耗", "currency"),
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              每小时效率 · 单位时间产出判断
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              按总时长平均后的每小时指标，排除直播时长差异后比较单位时间产出
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">{groups.length} 位主播</Text>
        </div>
        <DataTable
          tableId="hourly-comparison"
          columns={columns}
          rows={groups}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
        />
      </Card>
    </div>
  );
}
