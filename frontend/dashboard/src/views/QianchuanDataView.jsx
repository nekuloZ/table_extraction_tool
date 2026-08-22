import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { useQianchuanSheets } from "@/qianchuan-data/hooks/useSheets";
import { SheetList } from "@/qianchuan-data/components/SheetList";
import { SheetDetail } from "@/qianchuan-data/components/SheetDetail";
import { useSheetReview } from "@/sheets/useSheetReview";
import { useUnresolvedPluginInputs } from "@/sheets/useUnresolvedPluginInputs";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { useSheetWeek } from "@/hooks/useSheetWeek";
import { replaceSheetDomainContext, sheetDeepLink } from "@/hooks/sheetDeepLink";
import { SheetWeekGrid } from "@/components/SheetWeekGrid";
import { SheetWorkbenchView } from "@/components/SheetWorkbenchView";
import {
  buildSheetWeekRoomTabs,
} from "@/lib/sheet-week";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { resolveDomainSheetContext } from "@/sheets/sheetDomainContext";

export function QianchuanDataView() {
  const [initialDeepLink] = useState(sheetDeepLink);
  const [selectedDate, setSelectedDate] = useState(() => initialDeepLink.date);
  const [viewMode, setViewMode] = useState("day");
  const [pendingWeekSelection, setPendingWeekSelection] = useState(null);
  const [unresolvedOpen, setUnresolvedOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mobilePane, setMobilePane] = useState("list");
  const [contextEmpty, setContextEmpty] = useState(false);
  const detailFocusRef = useRef(null);
  const selectedItemRef = useRef(null);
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
  const weekRoomTabs = useMemo(
    () => buildSheetWeekRoomTabs(sheetWeek.week.days, selectedRoom),
    [selectedRoom, sheetWeek.week.days]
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
    setMobilePane("list");
  }, [selectedDate]);

  const handleSheetSelect = useCallback((sheetId) => {
    setSelectedId(sheetId);
    setContextEmpty(false);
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
    if (resolved.room) setSelectedRoom(resolved.room);
    if (resolved.sheetId) handleSheetSelect(resolved.sheetId);
    setContextEmpty(resolved.match === "room_empty");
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
    if (!isWeekView || !weekRoomTabs.length) return;
    setSelectedRoom((current) =>
      current || weekRoomTabs[0].roomName
    );
  }, [isWeekView, setSelectedRoom, weekRoomTabs]);

  const visibleDaySheets = useMemo(
    () =>
      selectedRoom
        ? day.sheets.filter((sheet) => sheet.roomName === selectedRoom)
        : day.sheets,
    [day.sheets, selectedRoom]
  );
  const dayRoomTabs = useMemo(
    () => buildSheetWeekRoomTabs([{ sheets: day.sheets }], selectedRoom),
    [day.sheets, selectedRoom]
  );

  const handleDayRoomChange = useCallback(
    (roomName) => {
      setSelectedRoom(roomName);
      setContextEmpty(false);
      setSelectedId(day.sheets.find((sheet) => sheet.roomName === roomName)?.id ?? null);
    },
    [day.sheets, setSelectedId, setSelectedRoom]
  );

  const handleMobileBack = () => {
    setMobilePane("list");
    window.requestAnimationFrame(() => {
      selectedItemRef.current?.focus();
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
    setPendingWeekSelection({ businessDate, sheetId });
    setSelectedDate(businessDate);
    setViewMode("day");
  }, []);
  const navigationSheets = visibleDaySheets;
  const navigation = useSheetNavigation({
    sheets: navigationSheets,
    selectedId,
    onSelect: handleSheetSelect,
    disabled: currentInitialLoading || refreshing,
  });

  return (
    <Layout>
      <SheetWorkbenchView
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
          weekRoomTabs,
          selectedRoom,
          selectedSheet,
          domain: "qianchuan",
          onWeekRoomChange: setSelectedRoom,
          dayRoomTabs,
          onDayRoomChange: handleDayRoomChange,
        }}
        content={{
          weekGrid: (
            <SheetWeekGrid
              week={sheetWeek.week}
              title="千川数据"
              statusMeta={QIANCHUAN_STATUS_META}
              initialLoading={sheetWeek.initialLoading}
              selectedRoom={selectedRoom}
              onSelectSheet={handleWeekSheetSelect}
            />
          ),
          dayContent: (
            <div className="flex min-h-[40rem] flex-1 flex-col overflow-hidden rounded-lg border border-ed-border bg-ed-surface md:min-h-0 lg:flex-row">
              <SheetList
                sheets={visibleDaySheets}
                selectedId={selectedId}
                setSelectedId={handleSheetSelect}
                initialLoading={currentInitialLoading}
                refreshing={refreshing}
                loadError={!hasLoadedCurrentDate ? error : null}
                onRetry={handleRefresh}
                mobileActive={mobilePane === "list"}
                selectedItemRef={selectedItemRef}
                emptyTitle={contextEmpty ? "本场/当天暂无千川数据" : undefined}
                emptyDescription={contextEmpty ? "该房间当天没有可继续核对的千川数据单。" : undefined}
              />
              <SheetDetail
                sheet={sheetReview.reviewSheet}
                navigation={navigation}
                review={sheetReview.review}
                targetCandidateId={Number(selectedId) === initialDeepLink.sheetId ? initialDeepLink.candidateId : null}
                reviewLoading={sheetReview.reviewLoading}
                onPrepareOcr={sheetReview.prepareOcr}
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
              />
            </div>
          ),
        }}
      />

    </Layout>
  );
}
