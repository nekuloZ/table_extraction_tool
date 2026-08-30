import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCcw } from "lucide-react";
import DataTable from "../../comparison/components/DataTable";
import { formatDateTime, formatNumber, formatPercentRatio } from "@/lib/format";

import {
  buildCompetitorAnalysisSummary,
  buildCompetitorTableRows,
  filterCompetitorAnalysisRows,
} from "../competitorTableModel";
import {
  buildCompetitorAnalysisColumns,
  CompetitorSessionEvidenceTable,
  formatCompetitorCompactNumber,
} from "./competitorAnalysisTable";
import { CompetitorNoteDialog } from "./CompetitorNoteDialog";
import { useCompetitorAnalysisData } from "./useCompetitorAnalysisData";

function SummaryMetric({ label, value }) {
  return (
    <div className="min-w-0 border-b border-r border-ed-border px-3 py-2.5 last:border-r-0 sm:border-b-0">
      <span className="text-xs text-ed-muted">{label}</span>
      <strong className="ml-2 font-mono text-base text-ed-ink">{value}</strong>
    </div>
  );
}

function CompetitorAnalysisOverview({ summary, classificationState }) {
  const classificationValue = classificationState === "initial_unavailable"
    ? "暂不可读"
    : classificationState === "stale"
      ? "最近快照"
      : `待分类 ${formatNumber(summary.unclassifiedProfileCount)}`;
  return (
    <section className="grid overflow-hidden rounded-lg border border-ed-border bg-ed-surface sm:grid-cols-3 xl:grid-cols-6" aria-label="真实样本摘要">
      <SummaryMetric label="达人" value={formatNumber(summary.profileCount)} />
      <SummaryMetric label="直播场次" value={formatNumber(summary.sessionCount)} />
      <SummaryMetric label="累计观看" value={formatCompetitorCompactNumber(summary.totalViewers)} />
      <SummaryMetric label="累计成交人数" value={formatNumber(summary.totalTransactions)} />
      <SummaryMetric label="场次完整率" value={formatPercentRatio(summary.completeRate)} />
      <SummaryMetric label="分类状态" value={classificationValue} />
    </section>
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
  const [sceneSort, setSceneSort] = useState({ key: "latestLiveStartedAt", direction: "desc" });

  const competitorRows = useMemo(() => buildCompetitorTableRows({
    profiles,
    sessions,
    classificationsByDouyinId: Object.fromEntries(
      collectionTargets
        .filter((target) => target?.douyinAccountId)
        .map((target) => [String(target.douyinAccountId).trim().toLowerCase(), target])
    ),
    sortKey: sceneSort.key,
    sortDirection: sceneSort.direction,
  }), [collectionTargets, profiles, sceneSort.direction, sceneSort.key, sessions]);
  const summary = useMemo(() => buildCompetitorAnalysisSummary(competitorRows), [competitorRows]);
  const visibleRows = useMemo(() => (
    filterCompetitorAnalysisRows(competitorRows, {
      analysisSegment: canFilterClassification ? actualCategoryFilter : "",
      query: searchQuery,
    })
  ), [actualCategoryFilter, canFilterClassification, competitorRows, searchQuery]);
  const actualCategoryOptions = useMemo(() => (
    canFilterClassification
      ? [...new Set(competitorRows.map((row) => row.analysisSegment).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right, "zh-CN"))
      : []
  ), [canFilterClassification, competitorRows]);

  useEffect(() => {
    if (!canFilterClassification && actualCategoryFilter) setActualCategoryFilter("");
  }, [actualCategoryFilter, canFilterClassification]);

  useEffect(() => {
    if (expandedProfileKey && !visibleRows.some((row) => row.key === expandedProfileKey)) {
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
    onEditNote: setNoteProfile,
    onToggleEvidence: handleToggleEvidence,
    isEvidenceExpanded: (rowKey) => expandedProfileKey === rowKey,
  }), [classificationState, expandedProfileKey, handleToggleEvidence]);
  const renderExpandedContent = useCallback(
    (row) => <CompetitorSessionEvidenceTable row={row} />,
    []
  );

  function handleSceneSort(key) {
    setSceneSort((current) => current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
      : { key, direction: "desc" });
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
  const classificationDescription = classificationState === "initial_unavailable"
    ? `${summary.profileCount} 位达人已纳入分析；分类读取失败时不会把达人计为待分类。`
    : `${summary.profileCount} 位达人已纳入分析，${summary.classifiedProfileCount} 位有实际品类。${summary.completeSessionCount} / ${summary.sessionCount} 场必填采集字段完整；待分类不等于数据缺失。`;

  return (
    <div className="flex flex-col gap-3 md:gap-4" data-view-state={viewState} data-classification-state={classificationState}>
      <section className="rounded-lg border border-ed-border bg-ed-surface px-3 py-3" aria-label="同行分析筛选">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ed-ink">同行分析</h1>
            <p className="mt-1 text-sm text-ed-ink-soft">父行是达人累计表现；展开后逐场核对完整历史证据。</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            <button type="button" onClick={() => setActualCategoryFilter("__unclassified__")} aria-pressed={actualCategoryFilter === "__unclassified__"} disabled={!canFilterClassification || !summary.unclassifiedProfileCount} className="h-11 rounded-md border border-ed-warning/50 bg-ed-surface px-3 text-xs font-semibold text-ed-warning hover:bg-ed-warning-soft disabled:cursor-not-allowed disabled:opacity-50 sm:h-10">
              只看待分类 {canFilterClassification ? formatNumber(summary.unclassifiedProfileCount) : "-"}
            </button>
            <button type="button" onClick={refresh} disabled={isRefreshing} className="inline-flex h-11 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60 sm:h-10">
              <RefreshCcw className={isRefreshing ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />刷新快照
            </button>
          </div>
        </div>
        {lastSuccessfulAt ? <p className="mt-2 text-xs text-ed-muted">本次读取于 {formatDateTime(lastSuccessfulAt)}</p> : null}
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
          <CompetitorAnalysisOverview summary={summary} classificationState={classificationState} />
          <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2.5" aria-label="分类状态">
            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${classificationState === "fresh" ? "bg-ed-success-soft text-ed-success" : "bg-ed-warning-soft text-ed-warning"}`}>{classificationStatus}</span>
            <span className="text-xs text-ed-ink-soft">{classificationDescription}</span>
            {actualCategoryFilter || searchQuery ? <button type="button" onClick={() => { setActualCategoryFilter(""); setSearchQuery(""); }} className="ml-auto h-11 text-xs font-semibold text-ed-primary hover:underline sm:h-8">重置筛选</button> : null}
          </section>
          <AnalysisStateMessage viewState={viewState} message={message} onRefresh={refresh} />
          <section className="overflow-hidden rounded-lg border border-ed-border bg-ed-surface" aria-busy={isRefreshing || undefined}>
            <div className="flex flex-col gap-2 border-b border-ed-border px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <strong className="text-sm text-ed-ink">达人累计表现与全量场次证据</strong>
              <span className="text-xs text-ed-muted">显示 {visibleRows.length} / {summary.profileCount} 位达人 · 默认按最近开播排序</span>
            </div>
            {visibleRows.length ? (
              <DataTable
                tableId="competitor-analysis-wave4"
                enableColumnSettings={false}
                columns={columns}
                rows={visibleRows}
                sortKey={sceneSort.key}
                sortDirection={sceneSort.direction}
                onSort={handleSceneSort}
                getSubRows={(row) => row.detailRows || []}
                renderExpandedContent={renderExpandedContent}
                showExpandToggle={false}
                getRowKey={(row) => row.key}
                expandedRowKeys={expandedProfileKey ? [expandedProfileKey] : []}
                onExpandedRowKeysChange={handleExpandedRowsChange}
                maxHeight="min(62vh, 620px)"
              />
            ) : isEmpty || !summary.profileCount ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm text-ed-muted">暂无同行达人，先在采集管理中按抖音号导入达人。</p>
                <button type="button" onClick={onOpenCollection} className="mt-3 h-11 rounded-md bg-ed-primary px-3 text-xs font-semibold text-ed-background hover:opacity-90 sm:h-10">前往采集管理</button>
              </div>
            ) : (
              <div className="px-4 py-10 text-center">
                <p className="text-sm text-ed-muted">{searchQuery ? "未找到匹配的达人名称或抖音号。" : "当前实际品类范围没有直播证据。"}</p>
                <button type="button" onClick={() => { setActualCategoryFilter(""); setSearchQuery(""); }} className="mt-3 h-11 rounded-md border border-ed-border bg-ed-surface px-3 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft sm:h-10">清除筛选</button>
              </div>
            )}
          </section>
          <CompetitorNoteDialog profile={noteProfile?.profile || null} displayName={noteProfile?.displayName || ""} onClose={() => setNoteProfile(null)} onSave={handleSaveNote} />
        </>
      )}
    </div>
  );
}