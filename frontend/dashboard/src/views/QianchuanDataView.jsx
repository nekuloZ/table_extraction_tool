import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { useQianchuanSheets } from "@/qianchuan-data/hooks/useSheets";
import { SheetDetail } from "@/qianchuan-data/components/SheetDetail";
import { useSheetReview } from "@/sheets/useSheetReview";
import { useUnresolvedPluginInputs } from "@/sheets/useUnresolvedPluginInputs";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { useSheetWeek } from "@/hooks/useSheetWeek";
import { replaceSheetDomainContext, sheetDeepLink } from "@/hooks/sheetDeepLink";
import { SheetWeekGrid } from "@/components/SheetWeekGrid";
import { SheetWorkbenchView, SheetScopeTabPills } from "@/components/SheetWorkbenchView";
import { AccountSheetTimeline } from "@/sheets/AccountSheetTimeline";
import { useScreenshotBackups, ScreenshotBackupLeaveGuard } from '@/sheets/useScreenshotBackups';
import {
  buildSheetWeekAccountTabs,
  filterSheetWeekByAccount,
} from "@/lib/sheet-week";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { resolveDomainSheetContext } from "@/sheets/sheetDomainContext";
import {
  accountKeyOf,
  buildAccountTimelineRows,
  filterAccountSheets,
} from "@/sheets/accountTimeline";

export function QianchuanDataView() {
  const [initialDeepLink] = useState(sheetDeepLink);
  const [selectedDate, setSelectedDate] = useState(() => initialDeepLink.date);
  const [viewMode, setViewMode] = useState("day");
  const [selectedWeekAccountKey, setSelectedWeekAccountKey] = useState("");
  const [selectedAccountKey, setSelectedAccountKey] = useState("");
  const [pendingWeekSelection, setPendingWeekSelection] = useState(null);
  const [unresolvedOpen, setUnresolvedOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mobilePane, setMobilePane] = useState("list");
  const detailFocusRef = useRef(null);
  const selectedTimelineItemRef = useRef(null);
  const deepLinkHandledRef = useRef(false);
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
    selectedRoom,
    setSelectedRoom,
    selectedId,
    setSelectedId,
    selectedSheet,
    refresh,
    refreshDictionaries,
    confirmSheet,
    resetSheet,
    remotePending,
    applyPending,
  } = useQianchuanSheets(selectedDate);
  const screenshotBackups = useScreenshotBackups({ apiBase: '/api/qianchuan-data-sheets', businessDate: selectedDate, refreshDay: refresh });
  const sheetReview = useSheetReview({
    apiBase: "/api/qianchuan-data-sheets",
    selectedSheet,
    refreshDay: refresh,
  });
  const unresolvedPluginInputs = useUnresolvedPluginInputs({
    apiBase: "/api/qianchuan-data-sheets",
  });
  const sheetWeek = useSheetWeek(selectedDate, {
    endpoint: "/api/qianchuan-data-sheets",
    topics: ["qianchuan-data", "schedule", "streamers"],
    enabled: viewMode === "week",
  });
  const currentInitialLoading = initialLoading || (!hasLoadedCurrentDate && !error);
  const isWeekView = viewMode === "week";
  const weekAccountTabs = useMemo(
    () => buildSheetWeekAccountTabs(sheetWeek.week.days),
    [sheetWeek.week.days]
  );
  const visibleWeek = useMemo(
    () => filterSheetWeekByAccount(sheetWeek.week, selectedWeekAccountKey),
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
    await refresh();
    setSelectedId(target.id);
    setMobilePane("detail");
    setFeedback({ message: `插件输入 #${input.id} 已归属为数据单 #${target.id} 的候选，请审核后再采用。` });
  }, [refresh, setSelectedId, unresolvedPluginInputs]);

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
    if (!hasInitialContext || deepLinkHandledRef.current || !hasLoadedCurrentDate || selectedDate !== initialDeepLink.date) return;

    deepLinkHandledRef.current = true;
    const resolved = resolveDomainSheetContext(day.sheets, {
      domain: "qianchuan",
      room: initialDeepLink.room,
      liveSheetId: initialDeepLink.liveSheetId,
      sheetId: initialDeepLink.sheetId,
    });
    const resolvedSheet = day.sheets.find((sheet) => Number(sheet.id) === Number(resolved.sheetId));
    if (resolvedSheet) setSelectedAccountKey(accountKeyOf(resolvedSheet));
    if (resolved.sheetId) handleSheetSelect(resolved.sheetId);
    if (resolved.match === "room_fallback") {
      setFeedback({ message: "本场暂无千川数据，已切换到当前房间第一条。", mode: "info" });
    } else if (resolved.match === "room_empty") {
      setFeedback({ message: "本场/当天暂无千川数据。", mode: "info" });
    } else if (resolved.match === "none" && initialDeepLink.sheetId) {
      setFeedback({ message: "该待处理项已处理，或不在当前数据单范围。", mode: "success" });
    }
    setContextSyncReady(true);
  }, [day.sheets, handleSheetSelect, hasLoadedCurrentDate, initialDeepLink, selectedDate, setSelectedRoom]);

  useEffect(() => {
    if (!hasLoadedCurrentDate || !contextSyncReady) return;
    replaceSheetDomainContext({
      date: selectedDate,
      room: selectedRoom,
      liveSheetId: selectedSheet?.liveDataSheetId ?? selectedSheet?.live_data_sheet_id,
    });
  }, [contextSyncReady, hasLoadedCurrentDate, selectedDate, selectedRoom, selectedSheet?.liveDataSheetId, selectedSheet?.live_data_sheet_id]);

  useEffect(() => {
    if (!isWeekView || !sheetWeek.hasLoadedCurrentWeek || (selectedWeekAccountKey && sheetWeek.week.failedDates.length)) return;
    if (!weekAccountTabs.some((tab) => tab.key === selectedWeekAccountKey)) {
      setSelectedWeekAccountKey(weekAccountTabs[0]?.key || "");
    }
  }, [isWeekView, sheetWeek.hasLoadedCurrentWeek, sheetWeek.week.failedDates, weekAccountTabs, selectedWeekAccountKey]);

  const accountTimelineRows = useMemo(
    () => buildAccountTimelineRows(day.sheets),
    [day.sheets]
  );
  const visibleDaySheets = useMemo(
    () => filterAccountSheets(day.sheets, selectedAccountKey),
    [day.sheets, selectedAccountKey]
  );

  useEffect(() => {
    if (!selectedSheet) {
      setSelectedAccountKey("");
      return;
    }
    setSelectedAccountKey((current) => (
      day.sheets.some((sheet) => accountKeyOf(sheet) === current)
        ? current
        : accountKeyOf(selectedSheet)
    ));
  }, [day.sheets, selectedSheet]);

  const handleDayAccountSheetSelect = useCallback(
    (sheet) => {
      // The timeline spans all rooms; refresh preserves selection within this room.
      setSelectedRoom(sheet.roomName || "");
      setSelectedAccountKey(accountKeyOf(sheet));
      handleSheetSelect(sheet.id);
    },
    [handleSheetSelect, setSelectedRoom]
  );

  const handleMobileBack = () => {
    setMobilePane("timeline");
    window.requestAnimationFrame(() => {
      selectedTimelineItemRef.current?.focus();
    });
  };

  const handleRefresh = useCallback(async () => {
    try {
      const result = isWeekView ? await sheetWeek.refresh() : await refresh();
      if (result?.partial) throw new Error("本周部分数据单读取失败");
      setFeedback({ message: isWeekView ? "已刷新本周千川数据" : "已刷新千川数据", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "刷新失败", mode: "error" });
    }
  }, [isWeekView, refresh, sheetWeek]);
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
  }, [sheetWeek.week.days]);
  const navigationSheets = visibleDaySheets;
  const navigation = useSheetNavigation({
    sheets: navigationSheets,
    selectedId,
    onSelect: handleSheetSelect,
    disabled: currentInitialLoading || refreshing,
  });

  return (
    <Layout>
      <ScreenshotBackupLeaveGuard pending={screenshotBackups.pending} />
      <SheetWorkbenchView
        pageFlow={!isWeekView}
        header={{
          eyebrow: `运营模块 · ${isWeekView ? "每周千川数据单" : "每日千川数据单"}`,
          title: "千川数据",
          viewModeAriaLabel: "千川数据视图",
          isWeekView,
          onViewModeChange: setViewMode,
          selectedDate,
          onDateChange: setSelectedDate,
          onRefresh: handleRefresh,
          refreshLoading: activeInitialLoading || activeRefreshing,
          activeLastSuccessfulAt,
        }}
        notices={{
          activeRemotePending,
          remotePendingText: "有其他人的千川更新待同步，当前输入不会被覆盖。",
          onApplyPending: handleApplyPending,
          dictionaryError,
          onRefreshDictionaries: handleRefreshDictionaries,
          feedback,
          unresolvedTitle: "千川",
          unresolvedPluginInputs,
          unresolvedOpen,
          onToggleUnresolved: () => setUnresolvedOpen((open) => !open),
          unresolvedSheets: day.sheets,
          onAssignUnresolvedInput: handleAssignUnresolvedInput,
          activeError,
          hasLoadedCurrentScope,
          activeRefreshing,
          refreshingScopeText: isWeekView ? "周视图" : "千川数据和输入",
        }}
        roomNavigation={{
          selectedRoom,
          selectedSheet,
          domain: "qianchuan",
        }}
        weekScopeNavigation={
          <SheetScopeTabPills
            tabs={weekAccountTabs}
            selectedKey={selectedWeekAccountKey}
            onSelect={setSelectedWeekAccountKey}
            ariaLabel="千川周视图账号筛选"
          />
        }
        dayScopeNavigation={
          <AccountSheetTimeline
            businessDate={selectedDate}
            rows={accountTimelineRows}
            backupSummaryFor={screenshotBackups.summaryFor}
            selectedId={selectedId}
            onSelectSheet={handleDayAccountSheetSelect}
            statusMeta={QIANCHUAN_STATUS_META}
            initialLoading={currentInitialLoading}
            loadError={!hasLoadedCurrentDate ? error : null}
            onRetry={handleRefresh}
            title="账号千川链"
            showHeader={false}
            scrollableHeightClassName="max-h-[17.5rem]"
            selectedItemRef={selectedTimelineItemRef}
          />
        }
        content={{
          weekGrid: (
            <SheetWeekGrid
              week={visibleWeek}
              title="千川数据"
              statusMeta={QIANCHUAN_STATUS_META}
              initialLoading={sheetWeek.initialLoading}
              onSelectSheet={handleWeekSheetSelect}
            />
          ),
          dayContent: (
            <div className="flex min-h-[40rem] flex-1 flex-col overflow-visible rounded-lg border border-ed-border bg-ed-surface md:min-h-0">
              <SheetDetail
                sheet={sheetReview.reviewSheet}
                backup={selectedSheet ? { apiBase: '/api/qianchuan-data-sheets', sheet: selectedSheet, queue: screenshotBackups } : null}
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
                onRefresh={handleRefresh}
                revisionConflict={sheetReview.revisionConflict}
                onRefreshAfterConflict={sheetReview.refreshAfterConflict}
                onRevisionConflict={sheetReview.reportRevisionConflict}
                mobileActive={mobilePane === "detail"}
                onMobileBack={handleMobileBack}
                mobileBackRef={detailFocusRef}
                contentFlow
                mobileBackLabel="返回千川链"
                emptyDescription="从账号千川链选择实际直播场次，上传对应场次的千川后台截图。"
              />
            </div>
          ),
        }}
      />

    </Layout>
  );
}
