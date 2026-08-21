import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { useQianchuanSheets } from "@/qianchuan-data/hooks/useSheets";
import { SheetList } from "@/qianchuan-data/components/SheetList";
import { SheetDetail } from "@/qianchuan-data/components/SheetDetail";
import { ContextDialog } from "@/qianchuan-data/components/ContextDialog";
import { LiveDataSheetLinkDialog } from "@/qianchuan-data/components/LiveDataSheetLinkDialog";
import { useSheetReview } from "@/sheets/useSheetReview";
import { useUnresolvedPluginInputs } from "@/sheets/useUnresolvedPluginInputs";
import { UnresolvedPluginInputsPanel } from "@/sheets/UnresolvedPluginInputsPanel";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { useSheetWeek } from "@/hooks/useSheetWeek";
import { sheetDeepLink } from "@/hooks/sheetDeepLink";
import { SheetWeekGrid } from "@/components/SheetWeekGrid";
import { SheetWorkbenchFrame } from "@/components/SheetWorkbenchFrame";
import { DataSheetDomainTabs } from "@/sheets/DataSheetDomainTabs";
import { addDays, shanghaiDate } from "@/lib/date";
import {
  buildSheetWeekRoomTabs,
  filterSheetWeekByRoom,
  summarizeSheetWeek,
} from "@/lib/sheet-week";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { Button } from "@tremor/react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  RotateCw,
  Table2,
} from "lucide-react";

function formatTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function QianchuanDataView() {
  const [initialDeepLink] = useState(sheetDeepLink);
  const [selectedDate, setSelectedDate] = useState(() => initialDeepLink.date);
  const [viewMode, setViewMode] = useState("day");
  const [pendingWeekSelection, setPendingWeekSelection] = useState(null);
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [unresolvedOpen, setUnresolvedOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [liveDataSheetLinkOpen, setLiveDataSheetLinkOpen] = useState(false);
  const [liveDataSheetLinkCandidates, setLiveDataSheetLinkCandidates] = useState([]);
  const [liveDataSheetLinkLoading, setLiveDataSheetLinkLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mobilePane, setMobilePane] = useState("list");
  const detailFocusRef = useRef(null);
  const selectedItemRef = useRef(null);
  const deepLinkHandledRef = useRef(false);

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
    selectedRoom,
    setSelectedRoom,
    selectedId,
    setSelectedId,
    selectedSheet,
    refresh,
    refreshWithFeedback,
    refreshDictionaries,
    confirmSheet,
    resetSheet,
    updateContext,
    loadLiveDataSheetLinkCandidates,
    linkLiveDataSheet,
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
  const weekProgress = useMemo(
    () => summarizeSheetWeek(filterSheetWeekByRoom(sheetWeek.week.days, selectedRoom)),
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
    const url = new URL(window.location.href);
    if (url.searchParams.get("date") === selectedDate) return;
    url.searchParams.set("date", selectedDate);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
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
    if (
      !initialDeepLink.sheetId ||
      deepLinkHandledRef.current ||
      !hasLoadedCurrentDate ||
      selectedDate !== initialDeepLink.date
    ) {
      return;
    }
    deepLinkHandledRef.current = true;
    if (!day.sheets.some((sheet) => Number(sheet.id) === initialDeepLink.sheetId)) {
      setFeedback({ message: "该待处理项已处理，或不在当前数据单范围。", mode: "success" });
      return;
    }
    handleSheetSelect(initialDeepLink.sheetId);
  }, [day.sheets, handleSheetSelect, hasLoadedCurrentDate, initialDeepLink, selectedDate]);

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
      setHostFilter("");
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
    if (isWeekView) await sheetWeek.refresh();
    else await refresh();
  }, [isWeekView, refresh, sheetWeek]);
  const handleOpenLiveDataSheetLink = useCallback(async () => {
    if (!selectedSheet) return;
    setLiveDataSheetLinkOpen(true);
    setLiveDataSheetLinkLoading(true);
    setLiveDataSheetLinkCandidates([]);
    try {
      const candidates = await loadLiveDataSheetLinkCandidates(selectedSheet);
      setLiveDataSheetLinkCandidates(candidates);
    } catch (error) {
      setFeedback({ message: error?.message || "实际直播数据单候选加载失败", mode: "error" });
      setLiveDataSheetLinkOpen(false);
    } finally {
      setLiveDataSheetLinkLoading(false);
    }
  }, [loadLiveDataSheetLinkCandidates, selectedSheet]);
  const handleLinkLiveDataSheet = useCallback(async (input) => {
    try {
      await linkLiveDataSheet(input);
      await sheetReview.refreshReview();
      setFeedback({ message: "已关联实际直播数据单；千川指标保持独立。", mode: "success" });
    } catch (error) {
      setFeedback({ message: error?.message || "关联实际直播数据单失败", mode: "error" });
      throw error;
    }
  }, [linkLiveDataSheet, sheetReview.refreshReview]);

  const handleWeekSheetSelect = useCallback((businessDate, sheetId) => {
    setPendingWeekSelection({ businessDate, sheetId });
    setSelectedDate(businessDate);
    setViewMode("day");
  }, []);
  const navigationSheets = useMemo(
    () =>
      visibleDaySheets.filter(
        (sheet) =>
          (!hostFilter || sheet.hostName === hostFilter) &&
          (!statusFilter || sheet.status === statusFilter)
      ),
    [hostFilter, statusFilter, visibleDaySheets]
  );
  const navigation = useSheetNavigation({
    sheets: navigationSheets,
    selectedId,
    onSelect: handleSheetSelect,
    disabled: currentInitialLoading || refreshing,
  });

  return (
    <Layout>
      <SheetWorkbenchFrame>
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              运营模块 · {isWeekView ? "每周千川数据单" : "每日千川数据单"}
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">
              千川数据
            </h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {isWeekView
                ? `${sheetWeek.week.startDate || selectedDate} 起 · ${weekProgress.total} 场排班 · ${weekProgress.completed} 场已处理`
                : day.sheets.filter((sheet) => !sheet.isScheduleOrphaned).length > 0
                ? `${day.sheets.filter((sheet) => !sheet.isScheduleOrphaned).length} 场排班 · ${
                    day.sheets.filter((sheet) => !sheet.isScheduleOrphaned && sheet.status === "completed")
                      .length
                  } 场已处理`
                : "按排班顺序补齐每一场千川后台数据。"}
              {activeLastSuccessfulAt ? (
                <span className="ml-2 text-xs text-ed-muted">
                  更新于 {formatTime(activeLastSuccessfulAt)}
                </span>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex rounded-md border border-ed-border bg-ed-surface p-1"
              role="group"
              aria-label="千川数据视图"
            >
              <button
                type="button"
                onClick={() => setViewMode("day")}
                aria-pressed={!isWeekView}
                className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${
                  !isWeekView ? "bg-ed-primary text-ed-surface" : "text-ed-ink hover:bg-ed-surface-soft"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                日视图
              </button>
              <button
                type="button"
                onClick={() => setViewMode("week")}
                aria-pressed={isWeekView}
                className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${
                  isWeekView ? "bg-ed-primary text-ed-surface" : "text-ed-ink hover:bg-ed-surface-soft"
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                周视图
              </button>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-md border border-ed-border bg-ed-surface">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => addDays(d, isWeekView ? -7 : -1))}
                className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
                aria-label={isWeekView ? "上一周" : "前一天"}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 px-2">
                <Calendar className="w-4 h-4 text-ed-muted" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-transparent text-sm text-ed-ink outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate((d) => addDays(d, isWeekView ? 7 : 1))}
                className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
                aria-label={isWeekView ? "下一周" : "后一天"}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <Button
              variant="secondary"
              onClick={() => setSelectedDate(shanghaiDate())}
            >
              {isWeekView ? "本周" : "今天"}
            </Button>
            <Button
              variant="secondary"
              icon={RotateCw}
              onClick={handleRefresh}
              loading={activeInitialLoading || activeRefreshing}
            >
              刷新
            </Button>
          </div>
        </header>

        {activeRemotePending ? (
          <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-2.5 text-sm text-ed-warning">
            <span>有其他人的千川更新待同步，当前输入不会被覆盖。</span>
            <button
              type="button"
              onClick={isWeekView ? sheetWeek.applyPending : applyPending}
              className="font-medium underline"
            >
              立即同步
            </button>
          </div>
        ) : null}
        {dictionaryError ? (
          <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-2.5 text-sm text-ed-warning">
            <span>
              {dictionaryError}，当前数据单仍可继续处理，已保留上一次成功读取的选项。
            </span>
            <button type="button" onClick={refreshDictionaries} className="shrink-0 font-medium underline">
              重试字典
            </button>
          </div>
        ) : null}
        {feedback ? (
          <div role="status" className="mb-3 rounded-lg border border-ed-info/30 bg-ed-info-soft px-4 py-2.5 text-sm text-ed-info">
            {feedback.message}
          </div>
        ) : null}
        {!isWeekView && unresolvedPluginInputs.inputs.length ? (
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={() => setUnresolvedOpen((open) => !open)}
              className="rounded-md border border-ed-warning/35 bg-ed-warning-soft px-3 py-1.5 text-xs font-semibold text-ed-warning"
            >
              待归属插件数据 {unresolvedPluginInputs.inputs.length}
            </button>
          </div>
        ) : null}
        {!isWeekView && unresolvedOpen ? (
          <UnresolvedPluginInputsPanel
            title="千川"
            inputs={unresolvedPluginInputs.inputs}
            loading={unresolvedPluginInputs.loading}
            error={unresolvedPluginInputs.error}
            sheets={day.sheets}
            onRetry={unresolvedPluginInputs.refresh}
            onAssign={handleAssignUnresolvedInput}
          />
        ) : null}
        {activeError && hasLoadedCurrentScope ? (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-4 py-2.5 text-sm text-ed-danger">
            <span>{activeError}</span>
            <button type="button" onClick={handleRefresh} className="rounded-md border border-ed-danger/35 bg-ed-surface px-2.5 py-1.5 font-semibold">
              重试
            </button>
          </div>
        ) : null}
        {activeRefreshing ? (
          <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-ed-info/30 bg-ed-info-soft px-4 py-2.5 text-sm text-ed-info">
            <RotateCw className="h-4 w-4 animate-spin" />
            正在后台刷新，当前{isWeekView ? "周视图" : "千川数据和输入"}保持可用
            {activeLastSuccessfulAt ? ` · 上次成功 ${formatTime(activeLastSuccessfulAt)}` : ""}
          </div>
        ) : null}

        <DataSheetDomainTabs businessDate={selectedDate} />

        {isWeekView ? (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {weekRoomTabs.map(({ roomName, count }) => (
                <button
                  key={roomName}
                  type="button"
                  aria-pressed={selectedRoom === roomName}
                  onClick={() => setSelectedRoom(roomName)}
                  className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
                    selectedRoom === roomName
                      ? "bg-ed-primary text-ed-surface border-ed-primary"
                      : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                  }`}
                >
                  <span>{roomName}</span>
                  <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                    selectedRoom === roomName
                      ? "bg-ed-surface/20 text-ed-surface"
                      : "bg-ed-border text-ed-muted"
                  }`}>
                    {count}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-hidden">
              <SheetWeekGrid
                week={sheetWeek.week}
                title="千川数据"
                statusMeta={QIANCHUAN_STATUS_META}
                initialLoading={sheetWeek.initialLoading}
                selectedRoom={selectedRoom}
                onSelectSheet={handleWeekSheetSelect}
              />
            </div>
          </>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {dayRoomTabs.length > 0 &&
                dayRoomTabs.map(
                  ({ roomName: room, count }) => (
                    <button
                      key={room}
                      type="button"
                      aria-pressed={selectedRoom === room}
                      onClick={() => handleDayRoomChange(room)}
                      className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
                        selectedRoom === room
                          ? "bg-ed-primary text-ed-surface border-ed-primary"
                          : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                      }`}
                    >
                      <span>{room}</span>
                      <span
                        className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                          selectedRoom === room
                            ? "bg-ed-surface/20 text-ed-surface"
                            : "bg-ed-border text-ed-muted"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  )
              )}
            </div>

            <div className="flex min-h-[40rem] flex-1 flex-col overflow-hidden rounded-lg border border-ed-border bg-ed-surface md:min-h-0 lg:flex-row">
              <SheetList
                sheets={day.sheets}
                issues={day.issues}
                selectedRoom={selectedRoom}
                setSelectedRoom={setSelectedRoom}
                selectedId={selectedId}
                setSelectedId={handleSheetSelect}
                hostFilter={hostFilter}
                setHostFilter={setHostFilter}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                initialLoading={currentInitialLoading}
                refreshing={refreshing}
                loadError={!hasLoadedCurrentDate ? error : null}
                onRetry={handleRefresh}
                mobileActive={mobilePane === "list"}
                selectedItemRef={selectedItemRef}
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
                onContextOpen={() => setContextOpen(true)}
                onLiveDataSheetLinkOpen={handleOpenLiveDataSheetLink}
                onRefresh={handleRefresh}
                revisionConflict={sheetReview.revisionConflict}
                onRefreshAfterConflict={sheetReview.refreshAfterConflict}
                onRevisionConflict={sheetReview.reportRevisionConflict}
                mobileActive={mobilePane === "detail"}
                onMobileBack={handleMobileBack}
                mobileBackRef={detailFocusRef}
              />
            </div>
          </>
        )}
      </SheetWorkbenchFrame>

      <ContextDialog
        isOpen={contextOpen}
        onClose={() => setContextOpen(false)}
        sheet={selectedSheet}
        rooms={rooms}
        streamers={streamers}
        onSave={updateContext}
      />
      <LiveDataSheetLinkDialog
        isOpen={liveDataSheetLinkOpen}
        onClose={() => setLiveDataSheetLinkOpen(false)}
        sheet={selectedSheet}
        candidates={liveDataSheetLinkCandidates}
        loading={liveDataSheetLinkLoading}
        onSave={handleLinkLiveDataSheet}
      />
    </Layout>
  );
}
