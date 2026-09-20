import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { useSheets } from "@/live-data/hooks/useSheets";
import { SheetDetail } from "@/live-data/components/SheetDetail";
import { ContextDialog } from "@/live-data/components/ContextDialog";
import { ActualSegmentDialog } from "@/live-data/components/ActualSegmentDialog";
import { NotStartedDialog } from "@/live-data/components/NotStartedDialog";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import { useSheetReview } from "@/sheets/useSheetReview";
import { useUnresolvedPluginInputs } from "@/sheets/useUnresolvedPluginInputs";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { useSheetWeek } from "@/hooks/useSheetWeek";
import { replaceSheetDomainContext, sheetDeepLink } from "@/hooks/sheetDeepLink";
import { SheetWeekGrid } from "@/components/SheetWeekGrid";
import { SheetWorkbenchView, SheetScopeTabPills } from "@/components/SheetWorkbenchView";
import { AccountSheetTimeline } from "@/sheets/AccountSheetTimeline";
import { useScreenshotBackups, ScreenshotBackupLeaveGuard } from '@/sheets/useScreenshotBackups';
import { STATUS_META } from "@/lib/metrics";
import {
  accountKeyOf,
  buildLiveDataAccountTimelineRows,
  filterSheetsForAccount,
  buildLiveDataWeekAccountTabs,
  filterLiveDataWeekByAccount,
} from "@/live-data/lib/sheets";
import { resolveDomainSheetContext } from "@/sheets/sheetDomainContext";
import { Download } from "lucide-react";

function identityResolvedReturnTo(returnTo, sheetId) {
  const url = new URL(returnTo, window.location.origin);
  url.searchParams.set("identityResolvedSheetId", String(sheetId));
  return `${url.pathname}${url.search}${url.hash}`;
}

export function LiveDataView() {
  const [initialDeepLink] = useState(sheetDeepLink);
  const navigate = useNavigate();
  const [selectedDate, setSelectedDate] = useState(() => initialDeepLink.date);
  const [viewMode, setViewMode] = useState("day");
  const [selectedWeekAccountKey, setSelectedWeekAccountKey] = useState("");
  const [pendingWeekSelection, setPendingWeekSelection] = useState(null);
  const [unresolvedOpen, setUnresolvedOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [notStartedOpen, setNotStartedOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mobilePane, setMobilePane] = useState("timeline");
  const [actualSegmentOpen, setActualSegmentOpen] = useState(false);
  const [exportingActual, setExportingActual] = useState(false);
  const detailFocusRef = useRef(null);
  const selectedTimelineItemRef = useRef(null);
  const deepLinkHandledRef = useRef(false);
  const contextAutoOpenedRef = useRef(false);
  const [contextSyncReady, setContextSyncReady] = useState(
    () => !initialDeepLink.liveSheetId && !initialDeepLink.sheetId && !initialDeepLink.room
  );

  const {
    day,
    initialLoading,
    refreshing,
    hasLoadedCurrentDate,
    lastSuccessfulAt,
    error,
    dictionaryError,
    rooms,
    streamers,
    selectedAccountKey,
    setSelectedAccountKey,
    selectedId,
    setSelectedId,
    selectedSheet,
    refreshWithFeedback,
    refreshDictionaries,
    deleteActualSegment,
    confirmSheet,
    markNotStarted,
    resetSheet,
    saveActualInfo,
    createActualSegment,
    remotePending,
    applyPending,
  } = useSheets(selectedDate);
  const screenshotBackups = useScreenshotBackups({ apiBase: '/api/live-data-sheets', businessDate: selectedDate, refreshDay: refreshWithFeedback });
  const sheetReview = useSheetReview({
    apiBase: "/api/live-data-sheets",
    selectedSheet,
    refreshDay: refreshWithFeedback,
  });
  const unresolvedPluginInputs = useUnresolvedPluginInputs({
    apiBase: "/api/live-data-sheets",
  });
  const sheetWeek = useSheetWeek(selectedDate, {
    endpoint: "/api/live-data-sheets",
    topics: ["live-data", "schedule", "streamers"],
    enabled: viewMode === "week",
  });
  const currentInitialLoading = initialLoading || (!hasLoadedCurrentDate && !error);
  const isWeekView = viewMode === "week";
  const weekAccountTabs = useMemo(
    () => buildLiveDataWeekAccountTabs(sheetWeek.week.days),
    [sheetWeek.week.days]
  );
  const visibleWeek = useMemo(
    () => filterLiveDataWeekByAccount(sheetWeek.week, selectedWeekAccountKey),
    [sheetWeek.week, selectedWeekAccountKey]
  );
  const activeInitialLoading = isWeekView ? sheetWeek.initialLoading : currentInitialLoading;
  const activeRefreshing = isWeekView ? sheetWeek.refreshing : refreshing;
  const activeError = isWeekView ? sheetWeek.error : error;
  const hasLoadedCurrentScope = isWeekView
    ? sheetWeek.hasLoadedCurrentWeek
    : hasLoadedCurrentDate;
  const activeLastSuccessfulAt = isWeekView
    ? sheetWeek.lastSuccessfulAt
    : lastSuccessfulAt;
  const activeRemotePending = isWeekView
    ? sheetWeek.remotePending
    : remotePending;

  useEffect(() => {
    setMobilePane("timeline");
  }, [selectedDate]);

  const handleSheetSelect = useCallback((sheetId) => {
    setSelectedId(sheetId);
    setMobilePane("detail");
    window.requestAnimationFrame(() => {
      detailFocusRef.current?.focus();
    });
  }, [setSelectedId]);

  const handleAssignUnresolvedInput = useCallback(async (input, target) => {
    await unresolvedPluginInputs.assignInput({ inputVersionId: input.id, sheet: target });
    await refreshWithFeedback();
    setSelectedId(target.id);
    setMobilePane("detail");
    setFeedback({
      message: `插件输入 #${input.id} 已归属为数据单 #${target.id} 的候选，请审核后再采用。`,
      mode: "success",
    });
  }, [refreshWithFeedback, setSelectedId, unresolvedPluginInputs]);

  useEffect(() => {
    if (
      !pendingWeekSelection ||
      pendingWeekSelection.businessDate !== selectedDate ||
      !hasLoadedCurrentDate
    ) {
      return;
    }
    handleSheetSelect(pendingWeekSelection.sheetId);
    setPendingWeekSelection(null);
  }, [handleSheetSelect, hasLoadedCurrentDate, pendingWeekSelection, selectedDate]);

  useEffect(() => {
    const hasInitialContext = initialDeepLink.liveSheetId || initialDeepLink.sheetId || initialDeepLink.room;
    if (
      !hasInitialContext ||
      deepLinkHandledRef.current ||
      !hasLoadedCurrentDate ||
      selectedDate !== initialDeepLink.date
    ) return;

    deepLinkHandledRef.current = true;
    const resolved = resolveDomainSheetContext(day.sheets, {
      domain: "live",
      room: initialDeepLink.room,
      liveSheetId: initialDeepLink.liveSheetId,
      sheetId: initialDeepLink.sheetId,
    });
    const resolvedSheet = day.sheets.find((sheet) => Number(sheet.id) === Number(resolved.sheetId));
    if (resolvedSheet) setSelectedAccountKey(accountKeyOf(resolvedSheet));
    if (resolved.sheetId) handleSheetSelect(resolved.sheetId);
    if (resolved.match === "room_fallback") {
      setFeedback({ message: "本场暂无直播数据，已切换到当前房间第一条。", mode: "info" });
    } else if (resolved.match === "room_empty") {
      setFeedback({ message: "本场/当天暂无直播数据。", mode: "info" });
    } else if (resolved.match === "none" && initialDeepLink.sheetId) {
      setFeedback({ message: "该待处理项已处理，或不在当前数据单范围。", mode: "success" });
    }
    setContextSyncReady(true);
  }, [day.sheets, handleSheetSelect, hasLoadedCurrentDate, initialDeepLink, selectedDate, setSelectedAccountKey]);

  useEffect(() => {
    if (
      initialDeepLink.openContext !== "actual-streamer" ||
      contextAutoOpenedRef.current ||
      !contextSyncReady ||
      !selectedSheet
    ) return;
    contextAutoOpenedRef.current = true;
    setContextOpen(true);
  }, [contextSyncReady, initialDeepLink.openContext, selectedSheet]);

  useEffect(() => {
    if (!hasLoadedCurrentDate || !contextSyncReady) return;
    replaceSheetDomainContext({
      date: selectedDate,
      room: selectedSheet?.roomName || initialDeepLink.room || "",
      liveSheetId: selectedSheet?.id,
    });
  }, [contextSyncReady, hasLoadedCurrentDate, initialDeepLink.room, selectedDate, selectedSheet?.id, selectedSheet?.roomName]);

  useEffect(() => {
    if (!isWeekView || !sheetWeek.hasLoadedCurrentWeek || (selectedWeekAccountKey && sheetWeek.week.failedDates.length)) return;
    if (!weekAccountTabs.some((tab) => tab.key === selectedWeekAccountKey)) {
      setSelectedWeekAccountKey(weekAccountTabs[0]?.key || "");
    }
  }, [isWeekView, sheetWeek.hasLoadedCurrentWeek, sheetWeek.week.failedDates, weekAccountTabs, selectedWeekAccountKey]);

  const accountTimelineRows = useMemo(
    () => buildLiveDataAccountTimelineRows(day.sheets),
    [day.sheets]
  );

  const visibleDaySheets = useMemo(
    () => filterSheetsForAccount(day.sheets, selectedAccountKey),
    [day.sheets, selectedAccountKey]
  );

  const handleDayAccountSheetSelect = useCallback(
    (sheet) => {
      setSelectedAccountKey(accountKeyOf(sheet));
      handleSheetSelect(sheet.id);
    },
    [handleSheetSelect, setSelectedAccountKey]
  );

  const handleMobileBack = () => {
    setMobilePane("timeline");
    window.requestAnimationFrame(() => {
      selectedTimelineItemRef.current?.focus();
    });
  };

  const navigationSheets = visibleDaySheets;
  const navigation = useSheetNavigation({
    sheets: navigationSheets,
    selectedId,
    onSelect: handleSheetSelect,
    disabled: currentInitialLoading || refreshing,
  });

  const handleContextSave = async ({ context }) => {
    await saveActualInfo({ context });
    if (initialDeepLink.openContext === "actual-streamer" && initialDeepLink.returnTo && selectedSheet?.id) {
      navigate(identityResolvedReturnTo(initialDeepLink.returnTo, selectedSheet.id), { replace: true });
    }
  };
  const handleCreateActualSegment = async (range) => {
    const created = await createActualSegment(range);
    setMobilePane("detail");
    setFeedback({ message: `已新增第 ${created.segmentNo} 段续播数据单`, mode: "success" });
  };
  const handleExportActual = async () => {
    if (exportingActual) return;
    setExportingActual(true);
    try {
      const result = await api.download(
        `/api/live-data-sheets/export?month=${encodeURIComponent(selectedDate.slice(0, 7))}`,
        "直播实际数据单.xlsx"
      );
      const url = window.URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
      setFeedback({ message: `已导出 ${result.filename}`, mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "导出失败", mode: "error" });
    } finally {
      setExportingActual(false);
    }
  };
  const handleRefresh = async () => {
    try {
      const result = isWeekView
        ? await sheetWeek.refresh()
        : await refreshWithFeedback();
      if (result?.partial) throw new Error("本周部分数据单读取失败");
      setFeedback({ message: isWeekView ? "已刷新本周直播数据" : "已刷新直播数据", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "刷新失败", mode: "error" });
    }
  };

  const handleApplyPending = useCallback(async () => {
    try {
      if (isWeekView) await sheetWeek.applyPending();
      else await applyPending();
      setFeedback({ message: "已同步最新数据", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "同步失败", mode: "error" });
    }
  }, [applyPending, isWeekView, sheetWeek]);

  const handleRefreshDictionaries = useCallback(async () => {
    try {
      await refreshDictionaries();
      setFeedback({ message: "已重新读取字典", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "字典读取失败", mode: "error" });
    }
  }, [refreshDictionaries]);

  const handleWeekSheetSelect = useCallback((businessDate, sheetId) => {
    const weekSheet = sheetWeek.week.days
      .flatMap((dayItem) => dayItem.sheets || [])
      .find((sheet) => Number(sheet.id) === Number(sheetId));
    if (weekSheet) setSelectedAccountKey(accountKeyOf(weekSheet));
    setPendingWeekSelection({ businessDate, sheetId });
    setSelectedDate(businessDate);
    setViewMode("day");
  }, [setSelectedAccountKey, sheetWeek.week.days]);

  const handleDeleteActualSegment = async (sheet) => {
    if (!window.confirm(`确定删除第 ${sheet.segmentNo} 段续播数据单吗？关联的千川续播数据也会删除。`)) return;
    try {
      await deleteActualSegment(sheet);
      setFeedback({ message: "已删除续播数据单", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "删除续播数据单失败", mode: "error" });
    }
  };

  return (
    <Layout>
      <ScreenshotBackupLeaveGuard pending={screenshotBackups.pending} />
      <SheetWorkbenchView
        pageFlow={!isWeekView}
        header={{
          eyebrow: `直播模块 · ${isWeekView ? "每周数据单" : "每日数据单"}`,
          title: "直播数据",
          viewModeAriaLabel: "直播数据视图",
          isWeekView,
          onViewModeChange: setViewMode,
          selectedDate,
          onDateChange: setSelectedDate,
          onRefresh: handleRefresh,
          refreshLoading: activeInitialLoading || activeRefreshing,
          headerActions: (
            <button
              type="button"
              onClick={handleExportActual}
              disabled={exportingActual}
              title={exportingActual ? "正在导出实际数据" : "导出实际数据"}
              aria-label={exportingActual ? "正在导出实际数据" : "导出实际数据"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink transition-colors hover:bg-ed-surface-soft disabled:cursor-wait disabled:text-ed-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
            >
              <Download className={`h-4 w-4 ${exportingActual ? "animate-pulse" : ""}`} aria-hidden="true" />
            </button>
          ),
          activeLastSuccessfulAt,
        }}
        notices={{
          activeRemotePending,
          remotePendingText: "有其他人的更新待同步，当前输入不会被覆盖。",
          onApplyPending: handleApplyPending,
          dictionaryError,
          onRefreshDictionaries: handleRefreshDictionaries,
          feedback,
          unresolvedTitle: "直播",
          unresolvedPluginInputs,
          unresolvedOpen,
          onToggleUnresolved: () => setUnresolvedOpen((open) => !open),
          unresolvedSheets: day.sheets,
          onAssignUnresolvedInput: handleAssignUnresolvedInput,
          activeError,
          hasLoadedCurrentScope,
          activeRefreshing,
          refreshingScopeText: isWeekView ? "周视图" : "数据和输入",
          dayIssues: day.issues,
          onOpenScheduleIssues: () => navigate(`/schedule?date=${encodeURIComponent(selectedDate)}`),
        }}
        roomNavigation={{
          selectedSheet,
          domain: "live",
          domainRoom: selectedSheet?.roomName || initialDeepLink.room || "",
        }}
        weekScopeNavigation={
          <SheetScopeTabPills
            tabs={weekAccountTabs}
            selectedKey={selectedWeekAccountKey}
            onSelect={setSelectedWeekAccountKey}
            ariaLabel="直播周视图账号筛选"
          />
        }
        dayScopeNavigation={
          <AccountSheetTimeline
            businessDate={selectedDate}
            rows={accountTimelineRows}
            backupSummaryFor={screenshotBackups.summaryFor}
            selectedId={selectedId}
            onSelectSheet={handleDayAccountSheetSelect}
            statusMeta={STATUS_META}
            initialLoading={currentInitialLoading}
            loadError={!hasLoadedCurrentDate ? error : null}
            onRetry={handleRefresh}
            showHeader={false}
            scrollableHeightClassName="max-h-[17.5rem]"
            selectedItemRef={selectedTimelineItemRef}
          />
        }
        content={{
          weekGrid: (
            <SheetWeekGrid
              week={visibleWeek}
              title="直播数据"
              statusMeta={STATUS_META}
              initialLoading={sheetWeek.initialLoading}
              onSelectSheet={handleWeekSheetSelect}
            />
          ),
          dayContent: (
            <div className="flex min-h-[40rem] flex-1 flex-col overflow-visible rounded-lg border border-ed-border bg-ed-surface md:min-h-0">
              <SheetDetail
                sheet={sheetReview.reviewSheet}
                backup={selectedSheet ? { apiBase: '/api/live-data-sheets', sheet: selectedSheet, queue: screenshotBackups } : null}
                navigation={navigation}
                review={sheetReview.review}
                targetCandidateId={Number(selectedId) === initialDeepLink.sheetId ? initialDeepLink.candidateId : null}
                reviewLoading={sheetReview.reviewLoading}
                reviewError={sheetReview.reviewError}
                onReviewRetry={sheetReview.refreshReview}
                onPrepareOcr={sheetReview.prepareOcr}
                onPrepareSavedOcr={sheetReview.prepareSavedOcr}
                onSubmitOcr={sheetReview.submitOcr}
                onSubmitManual={sheetReview.submitManual}
                onAdoptCandidate={sheetReview.adoptCandidate}
                onIgnoreCandidate={sheetReview.ignoreCandidate}
                onReopenAndAdoptCandidate={sheetReview.reopenAndAdoptCandidate}
                onRestoreMetricVersion={sheetReview.restoreMetricVersion}
                onConfirm={confirmSheet}
                onReset={resetSheet}
                onNotStartedOpen={() => setNotStartedOpen(true)}
                onContextOpen={() => setContextOpen(true)}
                onActualSegmentOpen={() => setActualSegmentOpen(true)}
                onDeleteActualSegment={handleDeleteActualSegment}
                onImageOpen={() => setImageOpen(true)}
                onRefresh={handleRefresh}
                revisionConflict={sheetReview.revisionConflict}
                onRefreshAfterConflict={sheetReview.refreshAfterConflict}
                onRevisionConflict={sheetReview.reportRevisionConflict}
                mobileActive={mobilePane === "detail"}
                contentFlow
                onMobileBack={handleMobileBack}
                mobileBackRef={detailFocusRef}
                mobileBackLabel="返回直播链"
                emptyDescription="从账号直播链选择一个场次，上传对应场次的中控截图。"
              />
            </div>
          ),
        }}
      />

      <ContextDialog
        isOpen={contextOpen}
        onClose={() => setContextOpen(false)}
        sheet={selectedSheet}
        rooms={rooms}
        streamers={streamers}
        onSave={handleContextSave}
        focusActualStreamer={initialDeepLink.openContext === "actual-streamer"}
      />
      <ActualSegmentDialog
        isOpen={actualSegmentOpen}
        onClose={() => setActualSegmentOpen(false)}
        sheet={selectedSheet}
        onCreate={handleCreateActualSegment}
      />
      <NotStartedDialog
        isOpen={notStartedOpen}
        onClose={() => setNotStartedOpen(false)}
        onSave={markNotStarted}
      />
      <ImageDialog
        isOpen={imageOpen}
        onClose={() => setImageOpen(false)}
        snapshotId={selectedSheet?.currentSnapshotId}
      />
    </Layout>
  );
}
