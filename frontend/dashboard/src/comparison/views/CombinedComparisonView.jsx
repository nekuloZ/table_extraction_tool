import { useMemo, useState } from "react";
import { Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { metricValue } from "../metrics";
import AccountSummary from "../components/AccountSummary";
import HostComparisonView from "./HostComparisonView";
import SlotComparisonView from "./SlotComparisonView";
import HourlyComparisonView from "./HourlyComparisonView";

function safeSum(values) {
  return values.filter(Number.isFinite).reduce((a, b) => a + b, 0);
}

function firstMetricValue(metrics, ...keys) {
  for (const key of keys) {
    const value = metricValue(metrics, key);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

export default function CombinedComparisonView({ hostData, slotData, onSelectHost }) {
  const [activeRoom, setActiveRoom] = useState("吹风机直播间");

  const hostGroups = useMemo(
    () => (hostData?.groups || []).map(adaptInterpretGroup),
    [hostData]
  );

  const rooms = useMemo(() => {
    const names = new Set(hostGroups.map((g) => g.roomName).filter(Boolean));
    return [...names].sort();
  }, [hostGroups]);

  const safeActiveRoom = rooms.includes(activeRoom)
    ? activeRoom
    : rooms[0] || "";

  const filteredHostGroups = useMemo(() => {
    if (!safeActiveRoom) return hostGroups;
    return hostGroups.filter((g) => g.roomName === safeActiveRoom);
  }, [hostGroups, safeActiveRoom]);

  const accountSummaries = useMemo(() => {
    const accountMap = new Map();
    for (const group of filteredHostGroups) {
      for (const sheet of group.sheets || []) {
        const account = sheet.accountName?.trim() || "其他";
        if (!accountMap.has(account)) accountMap.set(account, []);
        accountMap.get(account).push(sheet);
      }
    }

    const result = [];
    for (const [account, sheets] of accountMap.entries()) {
      const gmv = safeSum(sheets.map((s) => metricValue(s.metrics, "liveRevenue")));
      const spend = safeSum(
        sheets.map((s) => metricValue(s.metrics, "qianchuanSpend"))
      );
      const netRevenue = safeSum(
        sheets.map((s) =>
          firstMetricValue(s.metrics, "qianchuanNetRevenue", "netRevenue")
        )
      );
      const refundAmount = safeSum(
        sheets.map((s) => metricValue(s.metrics, "refundAmount"))
      );
      const dealPeople = safeSum(
        sheets.map((s) => metricValue(s.metrics, "dealPeople"))
      );
      const dealItems = safeSum(
        sheets.map((s) => metricValue(s.metrics, "dealItems"))
      );
      const viewers = safeSum(
        sheets.map((s) => metricValue(s.metrics, "cumulativeViewers"))
      );

      result.push({
        account,
        gmv,
        spend,
        netRevenue,
        paymentRoi: spend > 0 ? gmv / spend : null,
        netRevenueRoi: spend > 0 ? netRevenue / spend : null,
        returnRate: gmv > 0 ? (refundAmount / gmv) * 100 : null,
        dealPeople,
        dealItems,
        viewers,
        gmvAverageOrderValue: dealPeople > 0 ? gmv / dealPeople : null,
      });
    }

    const order = { 大号: 0, 小号: 1 };
    result.sort((a, b) => (order[a.account] ?? 2) - (order[b.account] ?? 2));
    return result;
  }, [filteredHostGroups]);

  return (
    <div className="space-y-5">
      {rooms.length > 0 && (
        <div className="rounded-xl border border-ed-border bg-ed-surface p-1.5 shadow-sm">
          <div className="flex flex-wrap gap-1">
            {rooms.map((room) => (
              <button
                key={room}
                type="button"
                onClick={() => setActiveRoom(room)}
                className={[
                  "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors",
                  safeActiveRoom === room
                    ? "bg-ed-ink text-white"
                    : "text-ed-ink-soft hover:bg-ed-surface-soft",
                ].join(" ")}
              >
                {room}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-3">
          <Title className="font-serif text-sm md:text-base text-ed-ink">
            整体汇总
          </Title>
          <Text className="text-xs text-ed-muted mt-0.5">
            当前时间范围 + 直播间筛选下，按账号拆分的汇总数据
          </Text>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {accountSummaries.map((summary) => (
            <AccountSummary
              key={summary.account}
              account={summary.account}
              summary={summary}
            />
          ))}
          {accountSummaries.length === 0 && (
            <div className="text-sm text-ed-muted">暂无汇总数据</div>
          )}
        </div>
      </div>

      <HostComparisonView
        data={hostData}
        roomFilter={safeActiveRoom}
        onSelectHost={onSelectHost}
      />
      <HourlyComparisonView data={hostData} roomFilter={safeActiveRoom} />
      <SlotComparisonView data={slotData} roomFilter={safeActiveRoom} />
    </div>
  );
}
