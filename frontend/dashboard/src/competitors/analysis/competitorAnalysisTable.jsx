import { useState } from "react";
import { ChevronDown, ChevronUp, PencilLine } from "lucide-react";
import { formatDateTime, formatNumber, formatPercentRatio } from "@/lib/format";

import { competitorClassificationLabel } from "../competitorTableModel";


function numericValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function compactDecimal(value, digits) {
  return Number(value.toFixed(digits)).toLocaleString("zh-CN");
}

export function formatCompetitorCompactNumber(value) {
  const number = numericValue(value);
  if (number === null) return "-";
  const absolute = Math.abs(number);
  if (absolute >= 100000000) return `${compactDecimal(number / 100000000, 2)} 亿`;
  if (absolute >= 10000) return `${compactDecimal(number / 10000, 1)} 万`;
  return formatNumber(number);
}

function formatDuration(seconds) {
  const value = numericValue(seconds);
  if (value === null || value < 0) return "-";
  const minutes = Math.round(value / 60);
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours && restMinutes) return `${hours} 小时 ${restMinutes} 分`;
  if (hours) return `${hours} 小时`;
  return `${restMinutes} 分`;
}

function formatTransactionsPerHour(value) {
  const number = numericValue(value);
  return number === null ? "-" : number.toFixed(1);
}

function formatComparisonRate(metric) {
  if (!metric) return "指标缺失";
  if (metric.deltaRate === null) return "前期为 0";
  const sign = metric.deltaRate > 0 ? "+" : "";
  return `${sign}${(metric.deltaRate * 100).toFixed(1)}%`;
}

function formatAnalysisDay(dayKey) {
  return /^\d{4}-\d{2}-\d{2}$/.test(dayKey || "") ? dayKey.slice(5).replace("-", "/") : "日期缺失";
}

function comparisonMetricClass(metric) {
  const delta = metric?.deltaValue;
  if (!Number.isFinite(delta)) return "text-ed-muted";
  if (delta > 0) return "text-ed-success";
  if (delta < 0) return "text-ed-danger";
  return "text-ed-ink-soft";
}

function ComparisonMetrics({ comparison, baselineLabel = "前一自然日", compact = false }) {
  if (comparison?.state === "no_baseline") {
    return <span className="text-[11px] text-ed-muted">{baselineLabel}基线不足</span>;
  }
  if (comparison?.state === "no_activity") {
    return <span className="text-[11px] text-ed-muted">{baselineLabel}未开播</span>;
  }
  return (
    <span className={`${compact ? "mt-0.5" : "mt-1"} grid max-w-full grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] leading-4`}>
      <span className={comparisonMetricClass(comparison?.metrics?.totalTransactions)}>成交 {formatComparisonRate(comparison?.metrics?.totalTransactions)}</span>
      <span className={comparisonMetricClass(comparison?.metrics?.transactionsPerHour)}>时产 {formatComparisonRate(comparison?.metrics?.transactionsPerHour)}</span>
    </span>
  );
}

function growthStatusPresentation(row) {
  const streak = Number(row.growthStreak) || 0;
  switch (row.latestDayGrowthState) {
    case "growing":
      return row.isContinuouslyGrowing
        ? { label: `双升 · 连续 ${streak} 日`, className: "bg-ed-success-soft text-ed-success" }
        : { label: `双升 · 第 ${streak} 日`, className: "bg-ed-success-soft text-ed-success" };
    case "frequency_driven":
      return { label: "频次驱动", className: "bg-ed-warning-soft text-ed-warning" };
    case "declining":
      return { label: "较前日回落", className: "bg-ed-danger-soft text-ed-danger" };
    case "mixed":
      return { label: "表现分化", className: "bg-ed-surface-soft text-ed-ink-soft" };
    case "metrics_missing":
      return { label: "效率待补", className: "bg-ed-warning-soft text-ed-warning" };
    case "no_activity":
      return { label: "前一自然日未开播", className: "bg-ed-surface-soft text-ed-muted" };
    default:
      return { label: "前一自然日基线不足", className: "bg-ed-surface-soft text-ed-muted" };
  }
}

function DailyTrendCell({ row }) {
  const comparison = row.latestDayComparison;
  const status = growthStatusPresentation(row);
  const baselineLabel = row.latestDayBaselineDayKey ? formatAnalysisDay(row.latestDayBaselineDayKey) : "前一自然日";
  return (
    <span className="inline-flex min-w-0 flex-col items-start leading-tight">
      <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
      {comparison?.state === "comparable" ? <span className="mt-1 font-mono text-[11px] text-ed-muted">较 {baselineLabel} · {formatNumber(comparison.baselineSessionCount)} 场</span> : null}
      <ComparisonMetrics comparison={comparison} baselineLabel={baselineLabel} />
    </span>
  );
}

function DailyComparisonCell({ dayGroup }) {
  const comparison = dayGroup.comparison;
  const hasMultipleSessions = Number(dayGroup.sessionCount) > 1;
  if (!comparison || comparison.state !== "comparable") {
    return (
      <span className="inline-flex min-w-0 flex-col items-start leading-tight">
        {hasMultipleSessions ? <span className="mb-0.5 text-[11px] text-ed-muted">当日 {formatNumber(dayGroup.sessionCount)} 场已汇总</span> : null}
        <ComparisonMetrics comparison={comparison} compact />
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-0 flex-col items-start leading-tight">
      <strong className="text-[11px] font-semibold text-ed-ink">较 {formatAnalysisDay(dayGroup.baselineDayKey)} · {formatNumber(comparison.baselineSessionCount)} 场</strong>
      {hasMultipleSessions ? <span className="mt-0.5 text-[11px] text-ed-muted">当日 {formatNumber(dayGroup.sessionCount)} 场已汇总</span> : null}
      <ComparisonMetrics comparison={comparison} compact />
    </span>
  );
}


function hasAnyIssue(row, keys = []) {
  return Array.isArray(row?.issueFieldKeys) && keys.some((key) => row.issueFieldKeys.includes(key));
}

function ProfileAvatar({ src, name }) {
  const [failed, setFailed] = useState(false);
  const initial = String(name || "?").trim().slice(0, 1) || "?";
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-ed-border"
      />
    );
  }
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ed-primary-soft text-xs font-semibold text-ed-primary ring-1 ring-ed-border">
      {initial}
    </span>
  );
}

function classificationLabel(row, classificationState) {
  if (classificationState === "initial_unavailable") return "分类暂不可读";
  if (classificationState === "stale") return `最近一次：${competitorClassificationLabel(row)}`;
  return competitorClassificationLabel(row);
}

export function competitorEvidenceRegionId(rowKey) {
  return `competitor-evidence-${String(rowKey || "unknown").replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}


function CompetitorIdentityCell({ row, classificationState, onEditNote, onToggleEvidence, isEvidenceExpanded }) {
  const hasEvidence = Array.isArray(row.detailRows) && row.detailRows.length > 0;
  return (
    <span className="flex min-w-0 items-start gap-2">
      <ProfileAvatar src={row.profileAvatar} name={row.displayName} />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="flex min-w-0 items-start gap-1.5">
          <strong className="min-w-0 flex-1 break-words font-semibold leading-5 text-ed-ink">{row.displayName}</strong>
          {hasEvidence ? (
            <button
              type="button"
              onClick={() => onToggleEvidence(row.key)}
              aria-expanded={isEvidenceExpanded}
              aria-controls={competitorEvidenceRegionId(row.key)}
              aria-label={`${isEvidenceExpanded ? "收起" : "展开"} ${row.displayName} 的 ${row.sessionCount} 场单场证据`}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-0.5 rounded border border-ed-primary/40 px-2 text-xs font-semibold text-ed-primary hover:bg-ed-primary-soft sm:h-7 sm:min-h-0 sm:min-w-0 sm:px-1.5 sm:text-[11px]"
            >
              {isEvidenceExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {isEvidenceExpanded ? "收起" : "展开"}
            </button>
          ) : null}
          {row.hasPersistedProfile ? (
            <button
              type="button"
              onClick={() => onEditNote(row)}
              aria-label={`编辑 ${row.displayName} 的账号备注`}
              title="编辑账号备注"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded border border-ed-border text-ed-ink hover:bg-ed-surface-soft sm:h-8 sm:w-8"
            >
              <PencilLine className="h-3.5 w-3.5" />
              <span className="sr-only">编辑备注</span>
            </button>
          ) : null}
        </span>
        <span className="mt-1 block truncate text-xs text-ed-muted">{classificationLabel(row, classificationState)}</span>
      </span>
    </span>
  );
}

function SessionCountCell({ row }) {
  const observationDays = Number(row.observationDays) === 30 ? 30 : 7;
  const activeDayCount = Number.isFinite(Number(row.activeDayCount)) ? Number(row.activeDayCount) : 0;
  return (
    <span className="inline-flex min-w-0 flex-col items-start leading-tight">
      <strong className="font-semibold text-ed-ink">{formatNumber(row.sessionCount)} 场</strong>
      <span className="mt-1 block text-xs text-ed-muted">覆盖 {formatNumber(activeDayCount)} / {observationDays} 天</span>
      <span className="mt-0.5 block max-w-full truncate text-[11px] text-ed-muted" title={`最近 ${formatDateTime(row.latestLiveStartedAt)}`}>最近 {formatDateTime(row.latestLiveStartedAt)}</span>
      {row.latestDaySessionCount > 1 ? <span className="mt-0.5 text-[11px] text-ed-muted">最近日 {formatNumber(row.latestDaySessionCount)} 场</span> : null}
    </span>
  );
}

function StatusCell({ row, classificationState }) {
  const reasons = Array.isArray(row.attentionReasons) ? row.attentionReasons : [];
  const completeness = row.issueSessionCount
    ? `${row.issueSessionCount} 场待补`
    : row.sessionCount
      ? "场次完整"
      : "暂无场次";
  const status = classificationState === "initial_unavailable"
    ? { label: "分类不可读", className: "bg-ed-warning-soft text-ed-warning" }
    : classificationState === "stale"
      ? { label: "分类待复核", className: "bg-ed-warning-soft text-ed-warning" }
      : !row.analysisSegment
        ? { label: "待分类", className: "bg-ed-warning-soft text-ed-warning" }
        : reasons.length
          ? { label: `待处理 ${formatNumber(reasons.length)}`, className: "bg-ed-warning-soft text-ed-warning" }
          : { label: row.sessionCount ? "正常" : "暂无场次", className: row.sessionCount ? "bg-ed-success-soft text-ed-success" : "bg-ed-surface-soft text-ed-muted" };
  return (
    <span className="inline-flex" title={[classificationState === "fresh" && row.analysisSegment ? "已分类" : "", reasons.join("；"), completeness].filter(Boolean).join("；")}>
      <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
    </span>
  );
}

function AccountNoteCell({ row }) {
  if (!row.accountNote) return <span className="text-xs text-ed-muted">-</span>;
  return (
    <span className="block break-words text-xs leading-5 text-ed-ink-soft" title={row.accountNote}>
      {row.accountNote}
    </span>
  );
}


function SessionMetric({ row, issueKeys, value }) {
  return hasAnyIssue(row, issueKeys) ? <span className="font-semibold text-ed-danger">缺</span> : value;
}

export function CompetitorSessionEvidenceTable({ row, periodLabel = "所选时段" }) {
  const sessions = Array.isArray(row.detailRows) ? row.detailRows : [];
  const dayGroups = Array.isArray(row.dailyComparisonGroups) && row.dailyComparisonGroups.length
    ? row.dailyComparisonGroups
    : [{ key: `${row.key}-all-sessions`, dayKey: "", baselineDayKey: "", sessions, sessionCount: sessions.length, comparison: { state: "no_baseline" } }];

  return (
    <section id={competitorEvidenceRegionId(row.key)} className="border-l-2 border-l-ed-primary bg-ed-surface-soft/45 px-3 py-2" aria-label={`${row.displayName} 单场直播证据`}>
      <div className="mb-1.5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
        <strong className="text-sm text-ed-ink">{row.displayName || "同行账号"} · {periodLabel} 单场证据 · {sessions.length} 场</strong>
        <span className="text-[11px] text-ed-muted">同日多场先汇总；明细逐场保留</span>
      </div>
      <p className="mb-1 text-[11px] text-ed-muted sm:hidden">左右滑动账本查看完整单场指标</p>
      <div className="overflow-x-auto rounded-md border border-ed-border bg-ed-surface" tabIndex={0} aria-label="单场证据区域">
        <table className="w-full min-w-[1285px] table-fixed text-xs">
          <thead className="bg-ed-surface-soft">
            <tr>
              {[
                ["开播时间 / 时长", "text-left", 190],
                ["较前日", "text-left", 210],
                ["曝光", "text-right", 100],
                ["观看", "text-right", 100],
                ["观看 / 曝光", "text-right", 110],
                ["成交人数", "text-right", 100],
                ["成交 / 观看", "text-right", 110],
                ["成交 / 小时", "text-right", 105],
                ["峰值", "text-right", 85],
                ["均在线", "text-right", 90],
                ["商品数", "text-right", 85],
              ].map(([label, align, width]) => <th key={label} className={`border-b border-r border-ed-border px-3 py-1.5 font-semibold text-ed-ink-soft last:border-r-0 ${align}`} style={{ width }}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {dayGroups.flatMap((dayGroup) => dayGroup.sessions.map((session, index) => (
              <tr key={session.key} className="border-b border-ed-border last:border-b-0 hover:bg-ed-surface-soft/60">
                <td className="border-r border-ed-border/70 px-3 py-2 text-left last:border-r-0">
                  <strong className="block font-mono font-semibold text-ed-ink">{hasAnyIssue(session, ["liveStartedAt"]) ? "缺开播时间" : formatDateTime(session.liveStartedAt)}</strong>
                  <span className="mt-0.5 block text-ed-muted">{hasAnyIssue(session, ["durationSeconds"]) ? "时长缺失" : formatDuration(session.durationSeconds)}{dayGroup.sessionCount > 1 ? ` · 当日第 ${index + 1}/${dayGroup.sessionCount} 场` : ""}</span>
                </td>
                {index === 0 ? <td rowSpan={dayGroup.sessions.length} className="border-r border-ed-border/70 px-3 py-2 align-top"><DailyComparisonCell dayGroup={dayGroup} /></td> : null}
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["exposedViewers"]} value={formatCompetitorCompactNumber(session.totalExposedViewers)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["viewers"]} value={formatNumber(session.totalViewers)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["exposedViewers", "viewers"]} value={formatPercentRatio(session.clickRate)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["transactionUsers"]} value={formatNumber(session.totalTransactions)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["transactionUsers", "viewers"]} value={formatPercentRatio(session.conversionRate)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["transactionUsers", "durationSeconds"]} value={formatTransactionsPerHour(session.transactionsPerHour)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["viewerPeak"]} value={formatNumber(session.maxViewerPeak)} /></td>
                <td className="border-r border-ed-border/70 px-3 py-2 text-right font-mono"><SessionMetric row={session} issueKeys={["averageOnlineUsers"]} value={formatNumber(session.averageOnlineUsers)} /></td>
                <td className="px-3 py-2 text-right font-mono">{session.productsText || "-"}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function buildCompetitorAnalysisColumns({ classificationState, observationDays = 7, onEditNote, onToggleEvidence, isEvidenceExpanded }) {
  return [
    {
      key: "profileLabel",
      label: "账号 / 实际品类",
      fixed: true,
      fixedLocked: true,
      hideable: false,
      mono: false,
      truncate: false,
      width: 240,
      sortValue: (row) => row.latestLiveStartedAt,
      format: (_value, row) => <CompetitorIdentityCell row={row} classificationState={classificationState} onEditNote={onEditNote} onToggleEvidence={onToggleEvidence} isEvidenceExpanded={Boolean(isEvidenceExpanded(row.key))} />,
    },
    {
      key: "accountNote",
      label: "备注",
      mono: false,
      sortable: false,
      truncate: false,
      width: 160,
      format: (_value, row) => <AccountNoteCell row={row} />,
    },
    {
      key: "sessionCount",
      label: "观察范围",
      mono: false,
      width: 125,
      sortValue: (row) => row.latestLiveStartedAt,
      format: (_value, row) => <SessionCountCell row={{ ...row, observationDays }} />,
    },
    {
      key: "dailyTrend",
      label: "较前日 / 走势",
      mono: false,
      sortable: false,
      truncate: false,
      width: 185,
      title: "最近开播日汇总与前一自然日汇总比较；成交指成交人数，时产指每小时成交人数。连续 3 个可比日双升才标记持续变强。",
      format: (_value, row) => <DailyTrendCell row={row} />,
    },
    {
      key: "totalExposedViewers",
      label: "曝光",
      align: "right",
      width: 100,
      cellClassName: "align-top text-ed-ink-soft",
      title: "所选时间内每场直播的平均曝光人数",
      format: (value) => formatCompetitorCompactNumber(value),
    },
    {
      key: "totalViewers",
      label: "观看",
      align: "right",
      width: 100,
      cellClassName: "align-top text-ed-ink-soft",
      title: "所选时间内每场直播的平均观看人数",
      format: (value) => formatCompetitorCompactNumber(value),
    },
    {
      key: "clickRate",
      label: "观看 / 曝光",
      align: "right",
      width: 105,
      cellClassName: "align-top text-ed-ink-soft",
      title: "所选时间内场均观看人数 / 场均曝光人数",
      format: (value) => formatPercentRatio(value),
    },
    {
      key: "totalTransactions",
      label: "成交人数",
      align: "right",
      width: 100,
      cellClassName: "align-top",
      title: "所选时间内每场直播的平均成交人数",
      format: (value) => <strong className="font-semibold text-ed-ink">{formatNumber(value)}</strong>,
    },
    {
      key: "conversionRate",
      label: "成交 / 观看",
      align: "right",
      width: 105,
      cellClassName: "align-top",
      title: "所选时间内场均成交人数 / 场均观看人数",
      format: (value) => <strong className="font-semibold text-ed-ink">{formatPercentRatio(value)}</strong>,
    },
    {
      key: "transactionsPerHour",
      label: "成交 / 小时",
      align: "right",
      width: 100,
      cellClassName: "align-top",
      title: "所选时间内场均成交人数 / 场均直播时长",
      format: (value) => <strong className="font-semibold text-ed-ink">{formatTransactionsPerHour(value)}</strong>,
    },
    {
      key: "maxViewerPeak",
      label: "峰值",
      align: "right",
      width: 80,
      cellClassName: "align-top text-ed-ink-soft",
      title: "所选时间内每场直播峰值的均值",
      format: (value) => formatNumber(value),
    },
    {
      key: "averageOnlineUsers",
      label: "均在线",
      align: "right",
      width: 80,
      cellClassName: "align-top text-ed-ink-soft",
      title: "所选时间内每场直播平均在线人数的均值",
      format: (value) => formatNumber(value),
    },
    {
      key: "productsText",
      label: "商品数",
      align: "right",
      width: 80,
      cellClassName: "align-top text-ed-ink-soft",
      title: "窗口内最近一场直播的商品数",
      sortable: false,
      format: (value) => value || "-",
    },
    {
      key: "status",
      label: "状态",
      mono: false,
      sortable: false,
      width: 96,
      format: (_value, row) => <StatusCell row={row} classificationState={classificationState} />,
    },

  ];
}
