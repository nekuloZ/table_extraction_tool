import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCcw } from "lucide-react";
import DataTable from "../../comparison/components/DataTable";
import { formatDateTime, formatNumber, formatPercentRatio } from "@/lib/format";

import {
  DEFAULT_COMPETITOR_SCENE_SORT,
  buildCompetitorAnalysisSummary,
  buildCompetitorDailyTrendRows,
  buildCompetitorLatestDayRows,
  buildCompetitorPeriodAverageRows,
  buildCompetitorTableRows,
  filterCompetitorAnalysisRows,
  filterCompetitorSessionsByTimeRange,
  nextCompetitorSceneSort,
  resolveCompetitorAnalysisTimeRange,
  resolveCompetitorDailyComparisonTimeRange,
} from "../competitorTableModel";
import {
  buildCompetitorAnalysisColumns,
  CompetitorSessionEvidenceTable,
  formatCompetitorCompactNumber,
} from "./competitorAnalysisTable";
import { CompetitorNoteDialog } from "./CompetitorNoteDialog";
import { useCompetitorAnalysisData } from "./useCompetitorAnalysisData";

const ANALYSIS_PERIOD_OPTIONS = [
  { days: 7, label: "近7天" },
  { days: 30, label: "近30天" },
];

function SummaryMetric({ label, value, detail = "" }) {
  return (
    <div className="min-w-0 border-b border-r border-ed-border px-3 py-2 last:border-r-0 sm:border-b-0">
      <span className="text-xs text-ed-muted">{label}</span>
      <strong className="ml-2 font-mono text-base text-ed-ink">{value}</strong>
      {detail ? <span className="mt-1 block text-[11px] text-ed-ink-soft">{detail}</span> : null}
    </div>
  );
}

function CompetitorAnalysisOverview({ summary, periodLabel, continuouslyGrowingCount }) {
  return (
    <div className="space-y-1">
      <section className="grid overflow-hidden rounded-lg border border-ed-border bg-ed-surface sm:grid-cols-3 xl:grid-cols-6" aria-label={`${periodLabel}真实样本摘要`}>
        <SummaryMetric label="有直播达人" value={formatNumber(summary.profileCount)} />
        <SummaryMetric label="直播场次" value={formatNumber(summary.sessionCount)} />
        <SummaryMetric label="曝光" value={formatCompetitorCompactNumber(summary.totalExposedViewers)} />
        <SummaryMetric label="观看" value={formatCompetitorCompactNumber(summary.totalViewers)} />
        <SummaryMetric label="成交人数" value={formatNumber(summary.totalTransactions)} />
        <SummaryMetric label="持续变强" value={formatNumber(continuouslyGrowingCount)} detail="连续 3 个可比日" />
      </section>
      <p className="px-1 text-xs text-ed-muted">{periodLabel}为观察范围；父表展示所选时段内单场均值，走势仍按最近开播日与前一自然日比较。{summary.completeSessionCount} / {summary.sessionCount} 场必填采集字段完整。</p>
    </div>
  );
}

function attentionNames(rows) {
  const names = rows.slice(0, 2).map((row) => row.displayName).filter(Boolean);
  if (rows.length > names.length) names.push(`等 ${formatNumber(rows.length)} 位`);
  return names.join("、");
}

function LedgerAttentionStrip({ attention, activeFilter, onFilter }) {
  const items = [
    { key: "growing", label: "持续走强", rows: attention.growing, className: "border-ed-success/40 text-ed-success hover:bg-ed-success-soft" },
    { key: "declining", label: "回落", rows: attention.declining, className: "border-ed-danger/35 text-ed-danger hover:bg-ed-danger-soft" },
  ].filter((item) => item.rows.length);
  if (!items.length) return null;
  return (
    <section aria-label="运营关注" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-ed-border bg-ed-surface px-3 py-1.5">
      <strong className="mr-1 text-xs text-ed-ink">先看</strong>
      {items.map((item) => (
        <button key={item.key} type="button" onClick={() => onFilter(activeFilter === item.key ? "" : item.key)} aria-pressed={activeFilter === item.key} className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors ${item.className} ${activeFilter === item.key ? "bg-ed-surface-soft ring-1 ring-current/20" : "bg-ed-surface"}`}>
          <span>{item.label} {formatNumber(item.rows.length)}</span>
          <span className="max-w-56 truncate font-normal text-ed-ink-soft">· {attentionNames(item.rows)}</span>
        </button>
      ))}
      <span className="text-[11px] text-ed-muted">点击筛选账本行</span>
    </section>
  );
}

function AnalysisPeriodControl({ periodDays, onChange }) {
  return (
    <div role="group" aria-label="分析时间范围" className="inline-flex h-11 items-center rounded-md border border-ed-border bg-ed-surface p-1 sm:h-10">
      {ANALYSIS_PERIOD_OPTIONS.map((option) => {
        const isActive = periodDays === option.days;
        return (
          <button
            key={option.days}
            type="button"
            onClick={() => onChange(option.days)}
            aria-pressed={isActive}
            className={`h-full rounded px-3 text-xs font-semibold transition-colors ${isActive ? "bg-ed-primary text-ed-background" : "text-ed-ink hover:bg-ed-surface-soft"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function AnalysisStateMessage({ viewState, message, onRefresh }) {
  if (viewState !== "partial" && viewState !== "stale") return null;
  const stale = viewState === "stale";
  return (
    <section role={stale ? "alert" : "status"} aria-live="polite" className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm ${stale ? "border-ed-danger/40 bg-ed-danger-soft text-ed-danger" : "border-ed-warning/40 bg-ed-warning-soft text-ed-ink"}`}>
      <span className="inline-flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{message}</span>
      <button type="button" onClick={onRefresh} className="h-11 shrink-0 rounded-md border border-current/30 bg-ed-surface px-2 text-xs font-semibold hover:bg-ed-surface-soft sm:h-9">重试读取</button>
    </section>
  );
}

export function CompetitorAnalysisWorkspace({ onOpenCollection }) {
  const {
    profiles,
    sessions,
    collectionTargets,
    viewState,
    classificationState,
    canFilterClassification,
    message,
    isRefreshing,
    lastSuccessfulAt,
    refresh,
    saveProfileNote,
  } = useCompetitorAnalysisData();
  const [actualCategoryFilter, setActualCategoryFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [noteProfile, setNoteProfile] = useState(null);
  const [expandedProfileKey, setExpandedProfileKey] = useState("");
  const [sceneSort, setSceneSort] = useState(() => ({ ...DEFAULT_COMPETITOR_SCENE_SORT }));
  const [periodDays, setPeriodDays] = useState(7);
  const [attentionFilter, setAttentionFilter] = useState("");

  const classificationsByDouyinId = useMemo(() => Object.fromEntries(
    collectionTargets
      .filter((target) => target?.douyinAccountId)
      .map((target) => [String(target.douyinAccountId).trim().toLowerCase(), target])
  ), [collectionTargets]);
  const timeRange = useMemo(
    () => resolveCompetitorAnalysisTimeRange(sessions, { days: periodDays }),
    [periodDays, sessions]
  );
  const periodSessions = useMemo(
    () => filterCompetitorSessionsByTimeRange(sessions, timeRange),
    [sessions, timeRange]
  );
  const dailyComparisonTimeRange = useMemo(
    () => resolveCompetitorDailyComparisonTimeRange(timeRange),
    [timeRange]
  );
  const comparisonSessions = useMemo(
    () => filterCompetitorSessionsByTimeRange(sessions, dailyComparisonTimeRange),
    [dailyComparisonTimeRange, sessions]
  );
  const competitorRows = useMemo(() => buildCompetitorTableRows({
    profiles,
    sessions: periodSessions,
    classificationsByDouyinId,
    sortKey: sceneSort.key,
    sortDirection: sceneSort.direction,
  }), [classificationsByDouyinId, periodSessions, profiles, sceneSort.direction, sceneSort.key]);
  const comparisonSourceRows = useMemo(() => buildCompetitorTableRows({
    profiles,
    sessions: comparisonSessions,
    classificationsByDouyinId,
  }), [classificationsByDouyinId, comparisonSessions, profiles]);
  const periodCompetitorRows = useMemo(
    () => competitorRows.filter((row) => row.sessionCount > 0),
    [competitorRows]
  );
  const periodAverageRows = useMemo(
    () => buildCompetitorPeriodAverageRows(periodCompetitorRows),
    [periodCompetitorRows]
  );
  const periodRowsWithDailyTrend = useMemo(
    () => buildCompetitorDailyTrendRows(periodAverageRows, comparisonSourceRows),
    [comparisonSourceRows, periodAverageRows]
  );
  const latestDayCompetitorRows = useMemo(
    () => buildCompetitorLatestDayRows(periodRowsWithDailyTrend),
    [periodRowsWithDailyTrend]
  );
  const categoryPeriodCompetitorRows = useMemo(() => filterCompetitorAnalysisRows(periodCompetitorRows, {
    analysisSegment: canFilterClassification ? actualCategoryFilter : "",
  }), [actualCategoryFilter, canFilterClassification, periodCompetitorRows]);
  const categoryLatestDayCompetitorRows = useMemo(() => filterCompetitorAnalysisRows(latestDayCompetitorRows, {
    analysisSegment: canFilterClassification ? actualCategoryFilter : "",
  }), [actualCategoryFilter, canFilterClassification, latestDayCompetitorRows]);
  const summary = useMemo(
    () => buildCompetitorAnalysisSummary(categoryPeriodCompetitorRows),
    [categoryPeriodCompetitorRows]
  );
  const continuouslyGrowingCount = useMemo(
    () => categoryLatestDayCompetitorRows.filter((row) => row.isContinuouslyGrowing).length,
    [categoryLatestDayCompetitorRows]
  );
  const filteredRows = useMemo(() => filterCompetitorAnalysisRows(latestDayCompetitorRows, {
    analysisSegment: canFilterClassification ? actualCategoryFilter : "",
    query: searchQuery,
  }), [actualCategoryFilter, canFilterClassification, latestDayCompetitorRows, searchQuery]);
  const attention = useMemo(() => ({
    growing: filteredRows.filter((row) => row.isContinuouslyGrowing),
    declining: filteredRows.filter((row) => row.latestDayGrowthState === "declining"),
  }), [filteredRows]);
  const visibleRows = useMemo(() => {
    if (attentionFilter === "growing") return attention.growing;
    if (attentionFilter === "declining") return attention.declining;
    return filteredRows;
  }, [attention, attentionFilter, filteredRows]);
  const actualCategoryOptions = useMemo(() => (
    canFilterClassification
      ? [...new Set(latestDayCompetitorRows.map((row) => row.analysisSegment).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right, "zh-CN"))
      : []
  ), [canFilterClassification, latestDayCompetitorRows]);

  useEffect(() => {
    if (!canFilterClassification && actualCategoryFilter) setActualCategoryFilter("");
  }, [actualCategoryFilter, canFilterClassification]);

  useEffect(() => {
    if (expandedProfileKey && !visibleRows.some((row) => row.key === expandedProfileKey && row.detailRows?.length)) {
      setExpandedProfileKey("");
    }
  }, [expandedProfileKey, visibleRows]);

  const handleToggleEvidence = useCallback((rowKey) => {
    setExpandedProfileKey((current) => current === rowKey ? "" : rowKey);
  }, []);
  const handleExpandedRowsChange = useCallback((rowKeys) => {
    const nextKey = Array.from(rowKeys || [])[0] || "";
    setExpandedProfileKey(nextKey);
  }, []);

  const columns = useMemo(() => buildCompetitorAnalysisColumns({
    classificationState,
    observationDays: periodDays,
    onEditNote: setNoteProfile,
    onToggleEvidence: handleToggleEvidence,
    isEvidenceExpanded: (rowKey) => expandedProfileKey === rowKey,
  }), [classificationState, expandedProfileKey, handleToggleEvidence, periodDays]);
  const renderExpandedContent = useCallback(
    (row) => <CompetitorSessionEvidenceTable row={row} periodLabel={`近${periodDays}天`} />,
    [periodDays]
  );

  function handleSceneSort(key) {
    setSceneSort((current) => nextCompetitorSceneSort(current, key));
  }

  async function handleSaveNote(note) {
    if (!noteProfile?.uid) return;
    await saveProfileNote(noteProfile.uid, note);
    setNoteProfile(null);
  }

  const isInitialLoading = viewState === "loading";
  const hasInitialLoadError = viewState === "initial_error";
  const isEmpty = viewState === "empty";
  const classificationStatus = classificationState === "initial_unavailable"
    ? "分类暂不可读"
    : classificationState === "stale"
      ? "分类为最近快照"
      : "分类已确认";
  const periodLabel = `近${periodDays}天`;
  const classificationDescription = classificationState === "initial_unavailable"
    ? `${periodLabel}内 ${summary.profileCount} 位达人已纳入分析；分类读取失败时不会把达人计为待分类。`
    : `${periodLabel}内 ${summary.profileCount} 位达人已纳入分析，${summary.classifiedProfileCount} 位有实际品类。${summary.completeSessionCount} / ${summary.sessionCount} 场必填采集字段完整；待分类不等于数据缺失。`;
  const classificationInlineDetail = classificationState === "fresh"
    ? `${summary.classifiedProfileCount} / ${summary.profileCount} 已确认实际品类`
    : "";
  const showClassificationDetail = classificationState === "initial_unavailable" || classificationState === "stale";

  return (
    <div className="flex flex-col gap-2.5 md:gap-3" data-view-state={viewState} data-classification-state={classificationState}>
      <section className="rounded-lg border border-ed-border bg-ed-surface px-3 py-2.5" aria-label="同行分析筛选">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-ed-ink sm:text-2xl">同行分析</h1>
            {lastSuccessfulAt ? <p className="mt-0.5 text-[11px] text-ed-muted">截至 {timeRange.endAt ? formatDateTime(timeRange.endAt) : "暂无开播记录"} · 更新 {formatDateTime(lastSuccessfulAt)}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 min-[1800px]:flex-nowrap">
            <AnalysisPeriodControl periodDays={periodDays} onChange={setPeriodDays} />
            <label className="inline-flex h-11 items-center rounded-md border border-ed-border bg-ed-surface px-2 sm:h-10">
              <span className="sr-only">搜索达人名称或抖音号</span>
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="搜索达人名称或抖音号"
                placeholder="搜索达人名称或抖音号"
                className="h-7 w-44 bg-transparent text-xs font-semibold text-ed-ink outline-none placeholder:text-ed-muted sm:w-52"
              />
            </label>
            <label className="inline-flex h-11 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-2 text-xs text-ed-muted sm:h-10">
              <span>实际品类</span>
              <select value={actualCategoryFilter} onChange={(event) => setActualCategoryFilter(event.target.value)} disabled={!canFilterClassification} aria-label="按实际品类筛选" className="h-7 max-w-48 bg-transparent text-xs font-semibold text-ed-ink outline-none disabled:cursor-not-allowed disabled:opacity-60">
                <option value="">{canFilterClassification ? "全部实际品类" : "分类暂不可读"}</option>
                {actualCategoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            {canFilterClassification && summary.unclassifiedProfileCount ? <button type="button" onClick={() => setActualCategoryFilter("__unclassified__")} aria-pressed={actualCategoryFilter === "__unclassified__"} className="h-11 rounded-md border border-ed-warning/50 bg-ed-surface px-3 text-xs font-semibold text-ed-warning hover:bg-ed-warning-soft sm:h-10">
              只看待分类 {formatNumber(summary.unclassifiedProfileCount)}
            </button> : null}

            <button type="button" onClick={refresh} disabled={isRefreshing} className="inline-flex h-11 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60 sm:h-10">
              <RefreshCcw className={isRefreshing ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />刷新快照
            </button>
          </div>
        </div>

      </section>

      {isInitialLoading ? (
        <section className="space-y-3" aria-busy="true" aria-label="正在读取同行分析">
          <div className="h-24 animate-pulse rounded-lg border border-ed-border bg-ed-surface-soft" />
          <div className="h-11 animate-pulse rounded-lg border border-ed-border bg-ed-surface-soft" />
          <div className="h-72 animate-pulse rounded-lg border border-ed-border bg-ed-surface-soft" />
        </section>
      ) : hasInitialLoadError ? (
        <section role="alert" className="rounded-lg border border-ed-danger/40 bg-ed-danger-soft px-4 py-8 text-center" aria-label="同行数据读取失败">
          <p className="text-sm font-semibold text-ed-danger">同行数据暂时无法读取</p>
          <p className="mt-1 text-xs text-ed-ink-soft">尚未获得可展示的数据，重试后再查看概览和证据。</p>
          <button type="button" onClick={refresh} className="mt-3 h-11 rounded-lg border border-ed-danger/40 bg-ed-surface px-3 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft sm:h-10">重试读取</button>
        </section>
      ) : (
        <>
          <CompetitorAnalysisOverview summary={summary} periodLabel={periodLabel} continuouslyGrowingCount={continuouslyGrowingCount} />
          <LedgerAttentionStrip attention={attention} activeFilter={attentionFilter} onFilter={setAttentionFilter} />

          <AnalysisStateMessage viewState={viewState} message={message} onRefresh={refresh} />
          <section data-competitor-ledger="true" className="bg-ed-surface" aria-busy={isRefreshing || undefined}>
            <div className="rounded-t-lg border border-b-0 border-ed-border px-3 py-2">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <strong className="text-sm text-ed-ink">全量运营账本</strong>
                    <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${classificationState === "fresh" ? "bg-ed-success-soft text-ed-success" : "bg-ed-warning-soft text-ed-warning"}`}>{classificationStatus}</span>
                    {classificationInlineDetail ? <span className="text-[11px] text-ed-muted">{classificationInlineDetail}</span> : null}
                  </div>
                  <p className="mt-0.5 text-xs text-ed-muted">每行 = 所选时间内单场均值；走势 = 最近开播日较前一自然日。展开可查看原始单场证据。</p>
                  {showClassificationDetail ? <p className="mt-1 text-xs text-ed-ink-soft">{classificationDescription}</p> : null}
                </div>
                <span className="text-xs text-ed-muted">显示 {visibleRows.length} / {summary.profileCount} 位达人 · 默认按最近开播排序</span>
              </div>
            </div>
            {visibleRows.length ? (
              <DataTable
                key="competitor-analysis-wave4-daily-trend-v4"
                tableId="competitor-analysis-wave4-daily-trend-v4"
                enableColumnSettings={false}
                columns={columns}
                rows={visibleRows}
                presentation="operating-ledger"
                sortKey={sceneSort.key}
                sortDirection={sceneSort.direction}
                onSort={handleSceneSort}
                getSubRows={(row) => row.detailRows || []}
                renderExpandedContent={renderExpandedContent}
                showExpandToggle={false}
                getRowKey={(row) => row.key}
                expandedRowKeys={expandedProfileKey ? [expandedProfileKey] : []}
                onExpandedRowKeysChange={handleExpandedRowsChange}

              />
            ) : isEmpty || !profiles.length ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm text-ed-muted">暂无同行达人，先在采集管理中按抖音号导入达人。</p>
                <button type="button" onClick={onOpenCollection} className="mt-3 h-11 rounded-md bg-ed-primary px-3 text-xs font-semibold text-ed-background hover:opacity-90 sm:h-10">前往采集管理</button>
              </div>
            ) : !summary.profileCount ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm text-ed-muted">{periodLabel}暂无已采集直播场次，可切换到近30天查看。</p>
              </div>
            ) : (
              <div className="px-4 py-10 text-center">
                <p className="text-sm text-ed-muted">{attentionFilter === "growing" ? "当前范围没有连续 3 个可比日增长的达人。" : attentionFilter === "declining" ? "当前范围没有较前一自然日回落的达人。" : searchQuery ? "未找到匹配的达人名称或抖音号。" : "当前实际品类范围没有直播证据。"}</p>
                <button type="button" onClick={() => { setActualCategoryFilter(""); setSearchQuery(""); setAttentionFilter(""); }} className="mt-3 h-11 rounded-md border border-ed-border bg-ed-surface px-3 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft sm:h-10">清除筛选</button>
              </div>
            )}
          </section>
          <CompetitorNoteDialog profile={noteProfile?.profile || null} displayName={noteProfile?.displayName || ""} onClose={() => setNoteProfile(null)} onSave={handleSaveNote} />
        </>
      )}
    </div>
  );
}
