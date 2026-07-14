import { useMemo, useState } from "react";
import { adaptInterpretGroup } from "../api";
import { formatMetric, metricValue } from "../metrics";
import { resolveComparisonAccountNames } from "../accountScope";
import AccountSummary from "../components/AccountSummary";
import { buildComparisonNavigationContext, getComparisonTableNavigationState, resolveComparisonRoom } from "../comparisonState";
import SummaryBoard from "../components/SummaryBoard";
import HostComparisonView from "./HostComparisonView";
import HourlyComparisonView from "./HourlyComparisonView";

function safeSum(values) {
  return values
    .filter(Number.isFinite)
    .reduce((total, value) => total + value, 0);
}

function latestMetricValue(sheets, metricKey) {
  return [...sheets]
    .sort((a, b) => {
      const dateCompare = String(a.businessDate || "").localeCompare(
        String(b.businessDate || "")
      );
      if (dateCompare !== 0) return dateCompare;
      return Number(a.endMinute || 0) - Number(b.endMinute || 0);
    })
    .map((sheet) => metricValue(sheet.metrics, metricKey))
    .filter(Number.isFinite)
    .at(-1) ?? null;
}

function firstSheetMetricValue(sheet, ...metricKeys) {
  for (const metricKey of metricKeys) {
    const value = metricValue(sheet.metrics, metricKey);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function buildAccountSummary(account, sheets = [], options = {}) {
  const gmv = safeSum(
    sheets.map((sheet) => metricValue(sheet.metrics, "liveRevenue"))
  );
  const spend = safeSum(
    sheets.map((sheet) => metricValue(sheet.metrics, "qianchuanSpend"))
  );
  const netRevenue = safeSum(
    sheets.map((s) => metricValue(s.metrics, "netRevenue"))
  );
  const refundAmount = safeSum(
    sheets.map((sheet) => metricValue(sheet.metrics, "refundAmount"))
  );
  const dealPeople = safeSum(
    sheets.map((sheet) => metricValue(sheet.metrics, "dealPeople"))
  );
  const dealItems = safeSum(
    sheets.map((sheet) => metricValue(sheet.metrics, "dealItems"))
  );
  const viewers = safeSum(
    sheets.map((sheet) => metricValue(sheet.metrics, "cumulativeViewers"))
  );
  const exposureCount = safeSum(
    sheets.map((s) =>
      firstSheetMetricValue(s, "qianchuanExposureCount", "exposureCount")
    )
  );
  const onlineViewers = latestMetricValue(sheets, "onlineViewers");
  const observedAccountCount = new Set(
    sheets.map((sheet) => sheet.accountName?.trim()).filter(Boolean)
  ).size;
  const accountCount = Number.isFinite(options.accountCount)
    ? options.accountCount
    : observedAccountCount;

  return {
    account,
    caption:
      account === "整个直播间"
        ? `${accountCount} 个账号 · ${sheets.length} 场`
        : `${sheets.length} 场`,
    gmv,
    totalPaidAmount: gmv,
    spend,
    netRevenue,
    paymentRoi: spend > 0 ? gmv / spend : null,
    netRevenueRoi: spend > 0 ? netRevenue / spend : null,
    returnRate: gmv > 0 ? (refundAmount / gmv) * 100 : null,
    dealPeople,
    dealItems,
    viewers,
    exposureCount,
    onlineViewers,
    gmvAverageOrderValue: dealPeople > 0 ? gmv / dealPeople : null,
    costPerThousandExposure:
      spend > 0 && exposureCount > 0 ? (spend / exposureCount) * 1000 : null,
  };
}

function buildLiveMetrics(summary) {
  return [
    {
      label: "消耗 / ROI",
      value: (
        <>
          <span>{formatMetric(summary.spend, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.paymentRoi, "multiple")}</span>
        </>
      ),
    },
    {
      label: "退款率 / 净成交ROI",
      value: (
        <>
          <span>{formatMetric(summary.returnRate, "ratio")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.netRevenueRoi, "multiple")}</span>
        </>
      ),
    },
    {
      label: "成交",
      value: (
        <>
          <span>{formatMetric(summary.dealPeople, "counter")}</span>
          <span className="text-ed-muted">人 / </span>
          <span>{formatMetric(summary.dealItems, "counter")}</span>
          <span className="text-ed-muted">件</span>
        </>
      ),
    },
    {
      label: "累计观看 / 下播人数",
      value: (
        <>
          <span>{formatMetric(summary.viewers, "counter")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.onlineViewers, "counter")}</span>
        </>
      ),
    },
    {
      label: "客单价 / 千展消耗",
      className: "col-span-2",
      value: (
        <>
          <span>
            {formatMetric(summary.gmvAverageOrderValue, "currency")}
          </span>
          <span className="text-ed-muted">/</span>
          <span>
            {formatMetric(summary.costPerThousandExposure, "currency")}
          </span>
        </>
      ),
    },
  ];
}

function renderSummary(summary, variant = "segment") {
  return (
    <AccountSummary
      account={summary.account}
      caption={summary.caption}
      variant={variant}
      primaryLabel="整体支付金额 / 净成交金额"
      primaryValue={
        <>
          <span className="whitespace-nowrap">
            {formatMetric(summary.totalPaidAmount, "currency")}
          </span>
          <span className="text-ed-muted">/</span>
          <span className="whitespace-nowrap">
            {formatMetric(summary.netRevenue, "currency")}
          </span>
        </>
      }
      metrics={buildLiveMetrics(summary)}
    />
  );
}

export default function CombinedComparisonView({
  data,
  onOpenSession,
  onNavigationStateChange,
  source = "live",
  navigationState,
}) {
  const [activeRoom, setActiveRoom] = useState(() =>
    navigationState?.room || ""
  );

  const hostGroups = useMemo(
    () => (data?.groups || []).map(adaptInterpretGroup),
    [data]
  );
  const rooms = useMemo(
    () =>
      [...new Set(hostGroups.map((group) => group.roomName).filter(Boolean))]
        .sort(),
    [hostGroups]
  );
  const safeActiveRoom = resolveComparisonRoom(activeRoom, rooms);
  const hostNavigationState = getComparisonTableNavigationState(navigationState, "host-comparison");
  const hourlyNavigationState = getComparisonTableNavigationState(navigationState, "hourly-comparison");
  const handleRoomChange = (nextRoom) => {
    setActiveRoom(nextRoom);
    onNavigationStateChange?.(buildComparisonNavigationContext({ source, room: nextRoom }));
  };
  const filteredHostGroups = useMemo(
    () =>
      safeActiveRoom
        ? hostGroups.filter((group) => group.roomName === safeActiveRoom)
        : hostGroups,
    [hostGroups, safeActiveRoom]
  );

  const summaryCards = useMemo(() => {
    const sheets = filteredHostGroups.flatMap((group) => group.sheets || []);
    if (sheets.length === 0) return [];
    const accountNames = resolveComparisonAccountNames(
      data?.metadata,
      safeActiveRoom,
      sheets
    );

    return [
      buildAccountSummary("整个直播间", sheets, {
        accountCount: accountNames.length,
      }),
      ...accountNames.map((account) =>
        buildAccountSummary(
          account,
          sheets.filter((sheet) => sheet.accountName?.trim() === account)
        )
      ),
    ];
  }, [data?.metadata, filteredHostGroups, safeActiveRoom]);

  const totalSessions = filteredHostGroups.reduce(
    (sum, group) => sum + (group.sheets || []).length,
    0
  );
  const overallSummary = summaryCards[0] || null;
  const accountSummaryLabel = summaryCards
    .slice(1)
    .map((summary) => summary.account)
    .join(" / ");

  return (
    <div className="space-y-4 md:space-y-5">
      {rooms.length > 0 ? (
        <section
          className="rounded-lg border border-ed-border bg-ed-surface p-2"
          aria-label="直播间范围"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="text-xs font-medium text-ed-muted">
              直播间范围
            </div>
            <div className="text-xs text-ed-muted">
              {safeActiveRoom || "全部直播间"} · {totalSessions} 场
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={!safeActiveRoom}
              onClick={() => handleRoomChange("")}
              className={[
                "inline-flex items-center rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                !safeActiveRoom
                  ? "bg-ed-ink text-ed-background shadow-sm"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft",
              ].join(" ")}
            >
              全部直播间
            </button>
            {rooms.map((room) => {
              const roomSessionCount = hostGroups
                .filter((group) => group.roomName === room)
                .reduce((sum, group) => sum + (group.sheets || []).length, 0);
              const isActive = safeActiveRoom === room;

              return (
                <button
                  key={room}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleRoomChange(room)}
                  className={[
                    "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-ed-ink text-ed-background shadow-sm"
                      : "text-ed-ink-soft hover:bg-ed-surface-soft",
                  ].join(" ")}
                >
                  <span>{room}</span>
                  <span className={isActive ? "text-ed-background/80" : "text-ed-muted"}>
                    {roomSessionCount}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <SummaryBoard
        title="整体汇总"
        description="当前时间范围与直播间范围下，先看整个直播间，再按当前范围内的排班账号拆分。"
        context={`${safeActiveRoom || "全部直播间"} · ${totalSessions} 场 · 整体${accountSummaryLabel ? ` / ${accountSummaryLabel}` : ""}`}
        overall={
          overallSummary ? (
            renderSummary(overallSummary, "overall")
          ) : (
            <div className="text-sm text-ed-muted">暂无汇总数据</div>
          )
        }
        segments={summaryCards
          .slice(1)
          .map((summary) => renderSummary(summary))}
      />

      <HostComparisonView
        data={data}
        roomFilter={safeActiveRoom || "全部"}
        source={source}
        navigationState={hostNavigationState}
        onNavigationStateChange={onNavigationStateChange}
        onOpenSession={onOpenSession}
      />
      <HourlyComparisonView
        data={data}
        roomFilter={safeActiveRoom || "全部"}
        source={source}
        navigationState={hourlyNavigationState}
        onNavigationStateChange={onNavigationStateChange}
        onOpenSession={onOpenSession}
      />
    </div>
  );
}
