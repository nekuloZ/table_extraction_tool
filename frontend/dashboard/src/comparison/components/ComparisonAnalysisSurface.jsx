import { useEffect, useMemo, useRef, useState } from "react";
import { formatMetric } from "../comparisonMetricSchema";
import { createComparisonPresentation } from "../comparisonPresentationState";
import AccountComparisonTable from "./AccountComparisonTable";
import AccountFullMetricTable from "./AccountFullMetricTable";
import AccountSummary from "./AccountSummary";
import { LiveComparisonWorkspace } from "./LiveComparisonWorkspace";
import SummaryBoard from "./SummaryBoard";

function formatDateRange(startDate, endDate) {
  const start = String(startDate || "").replace(/-/g, "/");
  const end = String(endDate || "").replace(/-/g, "/");
  if (!start || !end) return "周期待确认";
  if (start === end) return start;
  return `${start} — ${end}`;
}

function daysInRange(startDate, endDate) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.floor((end - start) / 86_400_000) + 1;
}

function formatDuration(minutes) {
  if (!Number.isFinite(Number(minutes)) || Number(minutes) <= 0) return "实际直播时长待补录";
  return `实际直播 ${(Number(minutes) / 60).toFixed(1)} 小时`;
}

function changeLabel(entry) {
  const comparison = entry?.comparison;
  if (!comparison || !Number.isFinite(comparison.delta)) return "基准不可用";
  const direction = comparison.delta >= 0 ? "↑" : "↓";
  const kind = entry.metric?.kind;
  if (kind === "percent") return `${direction} ${Math.abs(comparison.delta).toFixed(2)}pp`;
  if (kind === "ratio" || kind === "multiple") return `${direction} ${Math.abs(comparison.delta).toFixed(2)}`;
  if (Number.isFinite(comparison.changeRate)) return `${direction} ${Math.abs(comparison.changeRate).toFixed(1)}%`;
  return `${direction} ${formatMetric({ ...entry.metric, value: Math.abs(comparison.delta) }, entry.key)}`;
}

function PairValue({ pair, showChange = false }) {
  return (
    <span className="comparison-metric-pair-value">
      {[pair.left, pair.right].map((entry) => (
        <span key={entry.key}>
          <b>{formatMetric(entry.metric, entry.key)}</b>
          {showChange ? <small className={!Number.isFinite(entry.comparison?.delta) ? "is-unavailable" : entry.comparison.delta >= 0 ? "is-positive" : "is-negative"}>{changeLabel(entry)}</small> : null}
        </span>
      ))}
    </span>
  );
}

function metricFor(pair, showChange, className = "") {
  return {
    key: pair.key,
    label: `${pair.left.label} / ${pair.right.label}`,
    value: <PairValue pair={pair} showChange={showChange} />,
    className,
  };
}

function metricsFor(pairs, showChange) {
  return pairs.map((pair) => metricFor(pair, showChange));
}

function SummaryCard({ account, headingId, period, scope, showChange, variant = "overall" }) {
  const primary = period.primary;
  const primaryInMetrics = variant === "account";
  const metrics = primaryInMetrics
    ? [
      metricFor(primary, showChange, "comparison-summary-primary-metric"),
      ...metricsFor(period.pairs, showChange),
    ]
    : metricsFor(period.pairs, showChange);
  return (
    <AccountSummary
      variant={variant}
      account={account}
      headingId={headingId}
      scope={scope}
      primaryLabel={`${primary.left.label} / ${primary.right.label}`}
      primaryValue={<PairValue pair={primary} showChange={showChange} />}
      primaryInMetrics={primaryInMetrics}
      metrics={metrics}
    />
  );
}

/**
 * 对比页面的组合边界：它只把已派生的展示数据交给现有领域组件。
 * URL、数据请求与链选择仍分别留在 ComparisonApp 和 LiveComparisonWorkspace。
 */
export default function ComparisonAnalysisSurface({
  data,
  range,
  baselineRange,
  viewState,
  onViewStateChange,
  mode = "full",
  showWorkspace = true,
}) {
  const periodSummaryRef = useRef(null);
  const [selectionAnnouncement, setSelectionAnnouncement] = useState("");
  const presentation = useMemo(
    () => createComparisonPresentation(data, viewState, baselineRange),
    [baselineRange, data, viewState]
  );
  const displayRange = range || data;
  const rangeDays = daysInRange(displayRange?.startDate, displayRange?.endDate);
  const roomName = presentation.overall.summary?.roomName || "直播间未确认";
  const account = presentation.account.account;
  const accountPeriodHeadingId = "comparison-period-summary-title";
  const accountPeriodSummaryId = "comparison-period-summary";
  const scopeKey = [data?.source, data?.roomId, data?.startDate, data?.endDate].join(":");

  useEffect(() => {
    setSelectionAnnouncement("");
  }, [scopeKey]);

  function updateViewState(patch) {
    onViewStateChange?.({ ...viewState, ...patch });
  }

  function selectAccount(accountId) {
    const selectedAccount = presentation.accountTotals.find(
      (item) => Number(item.accountId) === Number(accountId)
    );
    updateViewState({ accountId });
    if (selectedAccount?.accountName) {
      setSelectionAnnouncement(`已选择 ${selectedAccount.accountName}，周期表现已更新`);
    }
  }

  function viewAccountPeriod() {
    const target = periodSummaryRef.current;
    if (!target) return;
    const reducedMotion = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    target.focus({ preventScroll: true });
  }

  return (
    <div className="comparison-analysis-surface">
      <section className="comparison-summary-zone" aria-label="汇总与变化">
        {mode !== "detail" ? <SummaryBoard
          title="整体汇总"
          description={`${roomName} · ${formatDateRange(displayRange?.startDate, displayRange?.endDate)}${rangeDays ? ` · ${rangeDays} 天` : ""} · 已确认场次聚合`}
          context={formatDuration(presentation.overall.summary?.durationMinutes)}
          overall={(
            <SummaryCard
              account="当前范围 · 整体汇总"
              period={presentation.overall.view}
              scope={presentation.overall.scope}
              showChange={presentation.overall.scope.showChange}
            />
          )}
        /> : null}
        {mode !== "overview" ? <section
          ref={periodSummaryRef}
          id={accountPeriodSummaryId}
          className="comparison-period-summary"
          aria-labelledby={accountPeriodHeadingId}
          tabIndex={-1}
        >
          <SummaryCard
            account={account ? `${account.accountName || "账号未确认"} · 周期表现` : "账号周期表现"}
            headingId={accountPeriodHeadingId}
            period={presentation.accountPeriod}
            scope={presentation.account.scope}
            showChange={presentation.account.scope.showChange}
            variant="account"
          />
        </section> : null}
      </section>

      {mode !== "overview" ? <section className="comparison-selection-zone" aria-labelledby="comparison-selection-title">
        <header className="comparison-zone-heading">
          <div>
            <p className="comparison-zone-label">选择与对比</p>
            <h2 id="comparison-selection-title">账号、完整指标与连续直播链</h2>
            <span>先横向比较账号，再按需展开完整字段、场次链和来源证据。</span>
          </div>
        </header>
        {mode !== "detail" ? <AccountComparisonTable
          summary={data.summary}
          source={data.source}
          comparison={data.comparison}
          selectedAccountId={presentation.account.accountId}
          selectionAnnouncement={selectionAnnouncement}
          periodSummaryId={accountPeriodSummaryId}
          onSelectAccount={selectAccount}
          onViewPeriod={viewAccountPeriod}
        /> : null}
        <AccountFullMetricTable
          account={account}
          groups={presentation.accountMetricGroups}
          groupId={presentation.accountMetricGroupId}
          rows={presentation.accountMetricRows}
          onGroupChange={(accountMetricGroupId) => updateViewState({ accountMetricGroupId })}
        />
        {showWorkspace ? <LiveComparisonWorkspace data={data} viewState={viewState} onViewStateChange={onViewStateChange} /> : null}
      </section> : null}
    </div>
  );
}
