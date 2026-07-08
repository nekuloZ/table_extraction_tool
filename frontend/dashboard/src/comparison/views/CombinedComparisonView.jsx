import { useMemo, useState } from "react";
import { Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric, metricValue } from "../metrics";
import AccountSummary from "../components/AccountSummary";
import HostComparisonView from "./HostComparisonView";
import HourlyComparisonView from "./HourlyComparisonView";

function safeSum(values) {
  return values.filter(Number.isFinite).reduce((a, b) => a + b, 0);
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

const ACCOUNT_SUMMARY_ORDER = ["大号", "小号"];

function buildAccountSummary(account, sheets = []) {
  const gmv = safeSum(sheets.map((s) => metricValue(s.metrics, "liveRevenue")));
  const spend = safeSum(
    sheets.map((s) => metricValue(s.metrics, "qianchuanSpend"))
  );
  const netRevenue = safeSum(
    sheets.map((s) => metricValue(s.metrics, "netRevenue"))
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
  const exposureCount = safeSum(
    sheets.map((s) =>
      firstSheetMetricValue(s, "qianchuanExposureCount", "exposureCount")
    )
  );
  const onlineViewers = latestMetricValue(sheets, "onlineViewers");
  const accountCount = new Set(
    sheets.map((sheet) => sheet.accountName?.trim()).filter(Boolean)
  ).size;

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
          <span className="text-ed-muted">人</span>
          <span className="text-ed-muted">/</span>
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
          <span>{formatMetric(summary.gmvAverageOrderValue, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.costPerThousandExposure, "currency")}</span>
        </>
      ),
    },
  ];
}

export default function CombinedComparisonView({
  data,
  onOpenSession,
}) {
  const [activeRoom, setActiveRoom] = useState("");

  const hostGroups = useMemo(
    () => (data?.groups || []).map(adaptInterpretGroup),
    [data]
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

  const summaryCards = useMemo(() => {
    const sheets = filteredHostGroups.flatMap((group) => group.sheets || []);
    if (sheets.length === 0) return [];
    return [
      buildAccountSummary("整个直播间", sheets),
      ...ACCOUNT_SUMMARY_ORDER.map((account) =>
        buildAccountSummary(
          account,
          sheets.filter((sheet) => sheet.accountName?.trim() === account)
        )
      ),
    ];
  }, [filteredHostGroups]);

  const totalSessions = filteredHostGroups.reduce(
    (sum, group) => sum + (group.sheets || []).length,
    0
  );
  const overallSummary = summaryCards[0] || null;
  const accountSummaryCards = summaryCards.slice(1);

  return (
    <div className="space-y-4 md:space-y-5">
      <section className="rounded-xl border border-emerald-100 bg-emerald-50/45 p-3 md:p-4">
        <div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              直播数据对比
            </Title>
            <Text className="mt-0.5 text-xs text-ed-muted">
              只读取已完成直播数据单；千川数据缺失不会影响本页场次展示。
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
              当前时间范围 + 直播间筛选下，先看整个直播间，再看大号/小号账号拆分
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">
            {safeActiveRoom || "全部直播间"} · {totalSessions} 场 · 整体 / 大号 / 小号
          </Text>
        </div>
        {overallSummary ? (
          <div className="space-y-3">
            <AccountSummary
              account={overallSummary.account}
              caption={overallSummary.caption}
              variant="overall"
              primaryLabel="整体支付金额 / 净成交金额"
              primaryValue={
                <>
                  <span className="whitespace-nowrap">
                    {formatMetric(overallSummary.totalPaidAmount, "currency")}
                  </span>
                  <span className="text-ed-muted">/</span>
                  <span className="whitespace-nowrap">
                    {formatMetric(overallSummary.netRevenue, "currency")}
                  </span>
                </>
              }
              metrics={buildLiveMetrics(overallSummary)}
            />
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {accountSummaryCards.map((summary) => (
                <AccountSummary
                  key={summary.account}
                  account={summary.account}
                  caption={summary.caption}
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
              ))}
            </div>
          </div>
        ) : (
          <div className="text-sm text-ed-muted">暂无汇总数据</div>
        )}
      </section>

      <section className="space-y-3">
        <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
          <Title className="font-serif text-sm md:text-base text-ed-ink">
            分析表
          </Title>
          <Text className="text-xs text-ed-muted mt-0.5">
            主播表看综合人效并展开单场证据；每小时表看单位时间产出。账号、时段和直播间影响在单场明细中保留。
          </Text>
        </div>

        <HostComparisonView
          data={data}
          roomFilter={safeActiveRoom}
          onOpenSession={onOpenSession}
        />
        <HourlyComparisonView
          data={data}
          roomFilter={safeActiveRoom}
          onOpenSession={onOpenSession}
        />
      </section>
    </div>
  );
}
