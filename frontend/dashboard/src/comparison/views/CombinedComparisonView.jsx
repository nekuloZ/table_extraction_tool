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

  const totalSessions = filteredHostGroups.reduce(
    (sum, group) => sum + (group.sheets || []).length,
    0
  );

  return (
    <div className="space-y-4 md:space-y-5">
      {rooms.length > 0 && (
        <div className="rounded-xl border border-ed-border bg-ed-surface p-2 shadow-sm">
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="text-xs font-medium text-ed-muted">直播间</div>
            <div className="text-xs text-ed-muted">
              当前 {filteredHostGroups.length} 位主播 · {totalSessions} 场
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {rooms.map((room) => {
              const roomSessionCount = hostGroups
                .filter((group) => group.roomName === room)
                .reduce((sum, group) => sum + (group.sheets || []).length, 0);
              return (
                <button
                  key={room}
                  type="button"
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
              当前时间范围 + 直播间筛选下，按账号拆分的汇总数据
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">
            {safeActiveRoom || "全部直播间"} · {accountSummaries.length} 个账号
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
      </section>

      <section className="space-y-3">
        <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
          <Title className="font-serif text-sm md:text-base text-ed-ink">
            分析表
          </Title>
          <Text className="text-xs text-ed-muted mt-0.5">
            主播对比判断人效，时段对比判断排班，每小时效率判断单位时间产出。数据核对请在直播数据单完成。
          </Text>
        </div>

        <HostComparisonView
          data={hostData}
          roomFilter={safeActiveRoom}
          onSelectHost={onSelectHost}
        />
        <SlotComparisonView data={slotData} roomFilter={safeActiveRoom} />
        <HourlyComparisonView data={hostData} roomFilter={safeActiveRoom} />
      </section>
    </div>
  );
}
