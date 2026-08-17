import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { useSheets } from "@/live-data/hooks/useSheets";
import { SheetList } from "@/live-data/components/SheetList";
import { SheetDetail } from "@/live-data/components/SheetDetail";
import { ContextDialog } from "@/live-data/components/ContextDialog";
import { ActualSegmentDialog } from "@/live-data/components/ActualSegmentDialog";
import { NotStartedDialog } from "@/live-data/components/NotStartedDialog";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import { useSheetReview } from "@/sheets/useSheetReview";
import { useUnresolvedPluginInputs } from "@/sheets/useUnresolvedPluginInputs";
import { UnresolvedPluginInputsPanel } from "@/sheets/UnresolvedPluginInputsPanel";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { useSheetWeek } from "@/hooks/useSheetWeek";
import { sheetDeepLink } from "@/hooks/sheetDeepLink";
import { SheetWeekGrid } from "@/components/SheetWeekGrid";
import { SheetWorkbenchFrame } from "@/components/SheetWorkbenchFrame";
import { DataCompletenessIndex } from "@/components/DataCompletenessIndex";
import {
  buildDataCompletenessModel,
  sheetIdsForCompletenessFilter,
} from "@/sheets/dataCompleteness";
import { useDataCompletenessClock } from "@/sheets/useDataCompletenessClock";
import { addDays, shanghaiDate } from "@/lib/date";
import {
  buildSheetWeekRoomTabs,
  filterSheetWeekByRoom,
  summarizeSheetWeek,
} from "@/lib/sheet-week";
import { STATUS_META } from "@/lib/metrics";
import {
  buildContinuationCandidates,
  buildDayProgress,
  buildRoomTabs,
} from "@/live-data/lib/sheets";
import { Button } from "@tremor/react";
import { ChevronLeft, ChevronRight, Calendar, Download, RotateCw, Table2 } from "lucide-react";

function formatTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function LiveDataView() {
  const [initialDeepLink] = useState(sheetDeepLink);
  const [selectedDate, setSelectedDate] = useState(() => initialDeepLink.date);
  const [viewMode, setViewMode] = useState("day");
  const [pendingWeekSelection, setPendingWeekSelection] = useState(null);
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [attentionFilter, setAttentionFilter] = useState("");
  const [unresolvedOpen, setUnresolvedOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [notStartedOpen, setNotStartedOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mobilePane, setMobilePane] = useState("list");
  const [actualSegmentOpen, setActualSegmentOpen] = useState(false);
  const [exportingActual, setExportingActual] = useState(false);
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

  const dayProgress = buildDayProgress(visibleDaySheets);
  const roomTabs = buildRoomTabs(day.sheets, selectedRoom);
  const continuationCandidates = buildContinuationCandidates(
    day.sheets,
    selectedSheet
  );
  const integrityTick = useDataCompletenessClock({
    enabled: !isWeekView && hasLoadedCurrentDate,
    integrity: day.integrity,
    sheets: visibleDaySheets,
    businessDate: day.businessDate,
    onDeadline: () => refreshWithFeedback().catch(() => {}),
  });
  const dataCompleteness = useMemo(
    () =>
      buildDataCompletenessModel({
        integrity: day.integrity,
        sheets: visibleDaySheets,
        businessDate: day.businessDate,
        unresolvedInputCount: unresolvedPluginInputs.inputs.length,
      }),
    [
      day.businessDate,
      day.integrity,
      integrityTick,
      unresolvedPluginInputs.inputs.length,
      visibleDaySheets,
    ]
  );
  const attentionSheetIds = useMemo(
    () => sheetIdsForCompletenessFilter(dataCompleteness, attentionFilter),
    [attentionFilter, dataCompleteness]
  );
  const attentionLabel =
    dataCompleteness.items.find((item) => item.id === attentionFilter)?.label || "";
  const handleCompletenessSelect = useCallback((item) => {
    if (item.action === "unresolved_plugin") {
      setUnresolvedOpen((open) => !open);
      return;
    }
    setAttentionFilter((current) => (current === item.id ? "" : item.id));
    setStatusFilter("");
  }, []);
  const navigationSheets = useMemo(
    () =>
      visibleDaySheets.filter(
        (sheet) =>
          (!hostFilter || sheet.hostName === hostFilter) &&
          (!statusFilter || sheet.status === statusFilter) &&
          (!attentionSheetIds || attentionSheetIds.includes(Number(sheet.id)))
      ),
    [attentionSheetIds, hostFilter, statusFilter, visibleDaySheets]
  );
  const navigation = useSheetNavigation({
    sheets: navigationSheets,
    selectedId,
    onSelect: handleSheetSelect,
    disabled: currentInitialLoading || refreshing,
  });

  const handleContextSave = async ({ context, continuation }) => {
    await saveActualInfo({ context, continuation });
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

  const handleWeekSheetSelect = useCallback((businessDate, sheetId) => {
    setPendingWeekSelection({ businessDate, sheetId });
    setSelectedDate(businessDate);
    setViewMode("day");
  }, []);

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
      <SheetWorkbenchFrame>
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · {isWeekView ? "每周数据单" : "每日数据单"}
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">直播数据</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {isWeekView
                ? `${sheetWeek.week.startDate || selectedDate} 起 · ${weekProgress.total} 场排班 · ${weekProgress.completed} 场已处理`
                : dayProgress.headerText}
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
              aria-label="直播数据视图"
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
            <Button variant="secondary" icon={Download} onClick={handleExportActual} loading={exportingActual}>
              导出实际数据
            </Button>
          </div>
        </header>

        {activeRemotePending ? (
          <div
            role="status"
            className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-2.5 text-sm text-ed-warning"
          >
            <span>有其他人的更新待同步，当前输入不会被覆盖。</span>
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
        {feedback && (
          <div
            role={feedback.mode === "error" ? "alert" : "status"}
            className={`mb-3 rounded-lg border px-4 py-2.5 text-sm ${
              feedback.mode === "error"
                ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
                : "border-ed-success/35 bg-ed-success-soft text-ed-success"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {!isWeekView && (hasLoadedCurrentDate || error) ? (
          <DataCompletenessIndex
            model={dataCompleteness}
            activeFilter={attentionFilter}
            onSelect={handleCompletenessSelect}
          />
        ) : null}
        {!isWeekView && unresolvedOpen ? (
          <UnresolvedPluginInputsPanel
            title="直播"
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
            正在后台刷新，当前{isWeekView ? "周视图" : "数据和输入"}保持可用
            {activeLastSuccessfulAt ? ` · 上次成功 ${formatTime(activeLastSuccessfulAt)}` : ""}
          </div>
        ) : null}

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
                title="直播数据"
                statusMeta={STATUS_META}
                initialLoading={sheetWeek.initialLoading}
                selectedRoom={selectedRoom}
                onSelectSheet={handleWeekSheetSelect}
              />
            </div>
          </>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {roomTabs.length > 0 &&
                roomTabs.map(({ roomName, count }) => (
                  <button
                    key={roomName}
                    type="button"
                    aria-pressed={selectedRoom === roomName}
                    onClick={() => handleDayRoomChange(roomName)}
                    className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
                      selectedRoom === roomName
                        ? "bg-ed-primary text-ed-surface border-ed-primary"
                        : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                    }`}
                  >
                    <span>{roomName}</span>
                    <span
                      className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                        selectedRoom === roomName
                          ? "bg-ed-surface/20 text-ed-surface"
                          : "bg-ed-border text-ed-muted"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                ))}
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
                onDelete={handleDeleteActualSegment}
                attentionSheetIds={attentionSheetIds}
                attentionLabel={attentionLabel}
              />
              <SheetDetail
                sheet={sheetReview.reviewSheet}
                sheets={day.sheets}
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
                onConfirm={confirmSheet}
                onReset={resetSheet}
                onNotStartedOpen={() => setNotStartedOpen(true)}
                onContextOpen={() => setContextOpen(true)}
                onActualSegmentOpen={() => setActualSegmentOpen(true)}
                onImageOpen={() => setImageOpen(true)}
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
        candidates={continuationCandidates}
        onSave={handleContextSave}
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
