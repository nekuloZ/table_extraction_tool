import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { useSchedules } from "@/schedule/hooks/useSchedules";
import { useScheduleActions } from "@/schedule/hooks/useScheduleActions";
import { useScheduleExport } from "@/schedule/hooks/useScheduleExport";
import { useScheduleShare } from "@/schedule/hooks/useScheduleShare";
import { useScheduleRoomSettings } from "@/schedule/hooks/useScheduleRoomSettings";
import { useScheduleConfiguration } from "@/schedule/hooks/useScheduleConfiguration";
import { useScheduleReadiness } from "@/schedule/hooks/useScheduleReadiness";
import { ScheduleExportDialog } from "@/schedule/components/ScheduleExportDialog";
import { ScheduleHelpDialog } from "@/schedule/components/ScheduleHelpDialog";
import { ScheduleLarkSettingsDialog } from "@/schedule/components/ScheduleLarkSettingsDialog";
import { ScheduleAccountsDrawer } from "@/schedule/components/ScheduleAccountsDrawer";
import { ScheduleSendConfigsDrawer } from "@/schedule/components/ScheduleSendConfigsDrawer";
import { ScheduleShareDialog } from "@/schedule/components/ScheduleShareDialog";
import { ScheduleShareRecordsDrawer } from "@/schedule/components/ScheduleShareRecordsDrawer";
import { ScheduleToolbar } from "@/schedule/components/ScheduleToolbar";
import { TimelineGrid } from "@/schedule/components/TimelineGrid";
import { ScheduleMonthGrid } from "@/schedule/components/ScheduleMonthGrid";
import { ShiftEditor } from "@/schedule/components/ShiftEditor";
import { ControlShiftEditor } from "@/schedule/components/ControlShiftEditor";
import { reorderRoomsBySlot } from "@/schedule/lib/room-order";
import {
  shanghaiDate,
  addDays,
  addMonths,
  minuteLabel,
} from "@/lib/date";
import { projectionRecovery } from "@/lib/api-recovery";
import { AlertTriangle, Ban, ClipboardPaste, Copy, GripVertical, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

function accountKey(value) {
  return String(value || "").trim().toLocaleLowerCase("zh-CN");
}

function formatScheduleRange(startDate, viewMode) {
  const [year, month, day] = startDate.split("-").map(Number);
  if (viewMode === "month") return `${year}年${month}月`;

  const [, endMonth, endDay] = addDays(startDate, 6).split("-").map(Number);
  return month === endMonth
    ? `${month}月${day}日–${endDay}日`
    : `${month}月${day}日–${endMonth}月${endDay}日`;
}

function useNarrowTimeline() {
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const update = () => setIsNarrow(window.innerWidth < 768);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return isNarrow;
}

export function ScheduleView() {
  const location = useLocation();
  const navigate = useNavigate();
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const [viewMode, setViewMode] = useState("week");
  const isNarrowTimeline = useNarrowTimeline();
  const {
    rooms,
    streamers,
    activeRoom,
    setActiveRoom,
    entries,
    controlShifts,
    projectionTasks,
    loading,
    refreshing,
    error,
    controlShiftError,
    projectionError,
    retryingProjectionKey,
    dictionaryLoading,
    dictionaryError,
    lastSuccessfulAt,
    hasLoadedCurrentScope,
    currentWeekStart,
    currentMonthStart,
    weekDays,
    monthDays,
    refresh,
    refreshDictionaries,
    reorderRooms,
    saveControlShift,
    resetControlShift,
    previewLatestControlShift,
    retryProjection,
  } = useSchedules(selectedDate, { viewMode });
  const dictionaryInitialLoading = dictionaryLoading && rooms.length === 0;
  const dictionaryUnavailable = !dictionaryLoading && rooms.length === 0;
  const timelineWeekStart = isNarrowTimeline ? selectedDate : currentWeekStart;
  const timelineWeekDays = isNarrowTimeline ? [selectedDate] : weekDays;

  const activeRoomRecord =
    rooms.find((room) => room.name === activeRoom) || null;
  const activeRoomHasAccounts = (activeRoomRecord?.accountNames || []).length > 0;

  const [helpOpen, setHelpOpen] = useState(false);
  const [editingControlShift, setEditingControlShift] = useState(null);
  const [shareRecordsOpen, setShareRecordsOpen] = useState(false);
  const [focusedShareRecord, setFocusedShareRecord] = useState(null);
  const [conflictEntryIds, setConflictEntryIds] = useState(() => new Set());
  const [monthShareRecords, setMonthShareRecords] = useState([]);
  const [monthShareRecordsLoading, setMonthShareRecordsLoading] = useState(false);
  const [monthShareRecordsError, setMonthShareRecordsError] = useState(false);
  const [accountReferenceFocus, setAccountReferenceFocus] = useState(null);
  const [readinessEntryFocus, setReadinessEntryFocus] = useState(null);
  const [draggingRoomSlot, setDraggingRoomSlot] = useState(null);
  const [dropTargetRoomSlot, setDropTargetRoomSlot] = useState(null);
  const [savingRoomOrder, setSavingRoomOrder] = useState(false);
  const monthRangeStart = monthDays[0] || "";
  const monthRangeEnd = monthDays.length
    ? addDays(monthDays.at(-1), 1)
    : "";
  const readinessRangeStart =
    viewMode === "month" ? monthRangeStart : currentWeekStart;
  const readinessRangeEnd =
    viewMode === "month" ? monthRangeEnd : addDays(currentWeekStart, 7);
  const {
    readiness: workspaceReadiness,
    loading: workspaceReadinessLoading,
    error: workspaceReadinessError,
    refresh: refreshWorkspaceReadiness,
  } = useScheduleReadiness({
    roomId: activeRoomRecord?.slotIndex,
    from: readinessRangeStart,
    to: readinessRangeEnd,
    enabled: hasLoadedCurrentScope,
    revisionKey: lastSuccessfulAt?.getTime() || "",
  });

  const goPreviousWeek = () =>
    setSelectedDate(
      viewMode === "month" ? addMonths(selectedDate, -1) : addDays(selectedDate, -7)
    );
  const goNextWeek = () =>
    setSelectedDate(
      viewMode === "month" ? addMonths(selectedDate, 1) : addDays(selectedDate, 7)
    );
  const goCurrentWeek = () => setSelectedDate(shanghaiDate());

  const {
    editorOpen,
    setEditorOpen,
    editingShift,
    selectedIds,
    setSelectedIds,
    clipboardTemplate,
    setClipboardTemplate,
    pasteAnchor,
    setPasteAnchor,
    savingPaste,
    operationFeedback,
    showOperationFeedback,
    clearOperationFeedback,
    contextMenu,
    contextMenuEntry,
    contextMenuIds,
    handleOpenNew,
    handleEdit,
    handleMove,
    handleResize,
    handleSegmentContextMenu,
    handleDayContextMenu,
    handleContextEdit,
    handleContextCopy,
    handleContextDelete,
    handleContextCancel,
    handleContextPaste,
  } = useScheduleActions({
    entries,
    activeRoom,
    currentWeekStart,
    refresh,
  });

  const handleRoomDrop = async (targetSlotIndex) => {
    if (savingRoomOrder || draggingRoomSlot === null) return;
    const nextRooms = reorderRoomsBySlot(rooms, draggingRoomSlot, targetSlotIndex);
    const slotIndexes = nextRooms.map((room) => Number(room.slotIndex));
    setDraggingRoomSlot(null);
    setDropTargetRoomSlot(null);
    if (slotIndexes.every((slotIndex, index) => slotIndex === Number(rooms[index]?.slotIndex))) {
      return;
    }
    setSavingRoomOrder(true);
    const result = await reorderRooms(slotIndexes);
    setSavingRoomOrder(false);
    showOperationFeedback(
      result.ok ? "直播间展示顺序已保存。" : result.error?.message || "直播间顺序保存失败。",
      result.ok ? "success" : "error"
    );
  };

  useEffect(() => {
    const context = new URLSearchParams(location.search);
    const roomId = Number(context.get("roomId"));
    const date = String(context.get("date") || "").trim();
    const entryId = String(context.get("entryId") || "").trim();
    if (!roomId || !date || !rooms.length) return;
    const targetRoom = rooms.find(
      (room) => Number(room.slotIndex) === roomId
    );
    if (!targetRoom) {
      navigate(location.pathname, { replace: true });
      return;
    }
    if (activeRoom !== targetRoom.name) {
      setActiveRoom(targetRoom.name);
      return;
    }
    setSelectedDate(date);
    setViewMode("week");
    if (entryId) {
      setAccountReferenceFocus(null);
      setReadinessEntryFocus({ roomName: targetRoom.name, entryId });
    }
    navigate(location.pathname, { replace: true });
  }, [activeRoom, location.pathname, location.search, navigate, rooms, setActiveRoom]);

  useEffect(() => {
    if (viewMode !== "month") return;
    setSelectedIds(new Set());
    setClipboardTemplate(null);
    setPasteAnchor(null);
  }, [viewMode, setClipboardTemplate, setPasteAnchor, setSelectedIds]);

  useEffect(() => {
    let disposed = false;
    if (
      viewMode !== "month" ||
      !activeRoomRecord?.slotIndex ||
      !monthRangeStart ||
      !monthRangeEnd
    ) {
      setMonthShareRecords([]);
      setMonthShareRecordsLoading(false);
      setMonthShareRecordsError(false);
      return undefined;
    }

    const params = new URLSearchParams({
      roomId: String(activeRoomRecord.slotIndex),
      from: monthRangeStart,
      to: monthRangeEnd,
      limit: "100",
    });
    setMonthShareRecordsLoading(true);
    setMonthShareRecordsError(false);
    api
      .get(`/api/schedule-shares?${params.toString()}`)
      .then(({ data }) => {
        if (disposed) return;
        setMonthShareRecords(
          Array.isArray(data?.records) ? data.records : []
        );
      })
      .catch(() => {
        if (disposed) return;
        setMonthShareRecords([]);
        setMonthShareRecordsError(true);
      })
      .finally(() => {
        if (!disposed) setMonthShareRecordsLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [
    activeRoomRecord?.slotIndex,
    monthRangeEnd,
    monthRangeStart,
    viewMode,
  ]);

  const {
    exportMode,
    setExportMode,
    exportMonth,
    setExportMonth,
    exportStartDate,
    setExportStartDate,
    exportEndDate,
    setExportEndDate,
    exportRoomScope,
    setExportRoomScope,
    exportOpen,
    setExportOpen,
    exportingSchedule,
    exportError,
    openExportDialog,
    handleExportSchedule,
  } = useScheduleExport({
    selectedDate,
    currentWeekStart,
    activeRoom,
    onExported: showOperationFeedback,
  });

  const {
    accounts: liveAccounts,
    sendConfigs,
    loading: configurationLoading,
    saving: savingConfiguration,
    error: configurationError,
    refresh: refreshConfiguration,
    accountsOpen,
    sendConfigsOpen,
    openAccounts,
    openSendConfigs,
    closeAccounts,
    closeSendConfigs,
    createAccount,
    confirmAccount,
    renameAccount,
    mergeAccount,
    createSendConfig,
    updateSendConfig,
  } = useScheduleConfiguration({ refreshDictionaries });

  const {
    shareDate,
    sendConfigId,
    setShareDate,
    setSendConfigId,
    sharingSchedule,
    shareConfirmOpen,
    setShareConfirmOpen,
    readiness,
    readinessLoading,
    readinessError,
    openShareConfirm,
    refreshReadiness,
    handleShareDaySchedule,
  } = useScheduleShare({
    activeRoomRecord,
    sendConfigs,
    refreshSendConfigs: refreshConfiguration,
    onCreated: (record) => {
      setMonthShareRecords((current) => [record, ...current]);
      setFocusedShareRecord(record);
      setShareRecordsOpen(true);
    },
  });

  const {
    isOpen: roomSettingsOpen,
    saving: savingRoomSettings,
    roomNameDraft,
    setRoomNameDraft,
    productIdDraft,
    setProductIdDraft,
    products: roomProducts,
    productsLoading: roomProductsLoading,
    productsError: roomProductsError,
    reloadProducts: reloadRoomProducts,
    accountIdsDraft,
    error: roomSettingsError,
    feedback: roomSettingsFeedback,
    dismissFeedback: dismissRoomSettingsFeedback,
    open: openRoomSettingsDialog,
    close: closeRoomSettings,
    toggleAccount,
    save: handleSaveRoomSettings,
  } = useScheduleRoomSettings({
    activeRoom,
    activeRoomRecord,
    refreshDictionaries,
  });

  const openRoomSettings = () => {
    openRoomSettingsDialog();
    void refreshConfiguration();
  };

  const isAccountReferenceFocusActive =
    accountReferenceFocus?.roomName === activeRoom;
  const focusedAccountEntries = isAccountReferenceFocusActive
    ? entries.filter(
        (entry) =>
          accountKey(entry.accountName) ===
          accountKey(accountReferenceFocus.accountName)
      )
    : entries;
  const workspaceIssues = Array.isArray(workspaceReadiness?.issues)
    ? workspaceReadiness.issues
    : [];
  const accountMissingIssues = workspaceIssues.filter(
    (issue) => issue.ruleCode === "ACCOUNT_MISSING"
  );
  const archivedStreamerIssues = workspaceIssues.filter(
    (issue) => issue.ruleCode === "STREAMER_ARCHIVED"
  );
  const productEligibilityIssues = workspaceIssues.filter(
    (issue) => ["ROOM_PRODUCT_MISSING", "STREAMER_NOT_FOUND", "STREAMER_STATE_UNKNOWN",
      "STREAMER_PRODUCT_MISSING", "STREAMER_PRODUCT_INVALID", "STREAMER_PRODUCT_MISMATCH"].includes(issue.ruleCode)
  );
  const staleShareIssues = workspaceIssues.filter(
    (issue) => issue.ruleCode === "SHARE_VERSION_STALE"
  );
  const roomConfigurationIssue = workspaceIssues.find(
    (issue) => issue.action?.type === "configure_room"
  );

  useEffect(() => {
    if (
      accountReferenceFocus &&
      accountReferenceFocus.roomName !== activeRoom
    ) {
      setAccountReferenceFocus(null);
      setSelectedIds(new Set());
    }
  }, [accountReferenceFocus, activeRoom, setSelectedIds]);

  useEffect(() => {
    if (!accountReferenceFocus) return;
    const matchedIds = entries
      .filter((entry) => accountReferenceFocus.entryIds.includes(String(entry.id)))
      .map((entry) => entry.id);
    if (matchedIds.length) setSelectedIds(new Set(matchedIds));
  }, [accountReferenceFocus, entries, setSelectedIds]);

  useEffect(() => {
    if (!readinessEntryFocus) return;
    if (readinessEntryFocus.roomName !== activeRoom) {
      setReadinessEntryFocus(null);
      return;
    }
    if (entries.some((entry) => String(entry.id) === readinessEntryFocus.entryId)) {
      setSelectedIds(new Set([readinessEntryFocus.entryId]));
    }
  }, [activeRoom, entries, readinessEntryFocus, setSelectedIds]);

  const focusReadinessEntry = (issue) => {
    if (!issue?.entryId || !issue?.date) return;
    setAccountReferenceFocus(null);
    setReadinessEntryFocus({
      roomName: activeRoom,
      entryId: String(issue.entryId),
    });
    setSelectedDate(issue.date);
    setViewMode("week");
  };

  const configureActiveRoom = () => {
    setShareConfirmOpen(false);
    openRoomSettings();
  };

  const openLatestShare = (issue) => {
    if (!issue?.date) return;
    setSelectedDate(issue.date);
    setViewMode("week");
    openShareConfirm({ date: issue.date });
  };

  const pendingMessages = [
    error && hasLoadedCurrentScope
      ? {
          id: "schedule-scope",
          title: "排班范围读取失败",
          message: error,
          mode: "error",
          actionLabel: "重试",
          onAction: () => refresh(),
          pending: refreshing,
        }
      : null,
    dictionaryError && rooms.length > 0
      ? {
          id: "schedule-dictionary",
          title: "字典刷新失败",
          message: "直播间与主播信息刷新失败，已保留当前排班。",
          mode: "warning",
          actionLabel: "重试字典",
          onAction: () => refreshDictionaries(),
          pending: dictionaryLoading,
        }
      : null,
    controlShiftError && hasLoadedCurrentScope
      ? {
          id: "control-shifts",
          title: "中控排班读取失败",
          message: "已保留当前直播排班，可重新读取确认。",
          mode: "warning",
          actionLabel: "重新读取",
          onAction: () => refresh(),
          pending: refreshing,
        }
      : null,
    projectionError && hasLoadedCurrentScope
      ? {
          id: "projection-read",
          title: "数据单同步状态未确认",
          message: projectionError.message,
          mode: projectionError.mode,
          actionLabel: "刷新确认",
          onAction: () => refresh(),
          pending: refreshing,
        }
      : null,
    workspaceReadinessError && hasLoadedCurrentScope
      ? {
          id: "schedule-readiness",
          title: "待处理状态未确认",
          message: "已保留当前排班；重新读取后再确认账号、主播和外发前置。",
          mode: workspaceReadinessError.mode,
          actionLabel: "重新读取",
          onAction: refreshWorkspaceReadiness,
          pending: workspaceReadinessLoading,
        }
      : null,
    accountMissingIssues.length
      ? {
          id: "schedule-account-missing",
          title: "账号待指定",
          message: `当前范围有 ${accountMissingIssues.length} 条排班尚未指定直播账号，暂不能外发。`,
          mode: "warning",
          actionLabel: "定位第一条",
          onAction: () => focusReadinessEntry(accountMissingIssues[0]),
        }
      : null,
    archivedStreamerIssues.length
      ? {
          id: "schedule-streamer-archived",
          title: "主播已归档",
          message: `当前范围有 ${archivedStreamerIssues.length} 条未来排班仍引用已归档主播，暂不能外发。`,
          mode: "warning",
          actionLabel: "定位第一条",
          onAction: () => focusReadinessEntry(archivedStreamerIssues[0]),
        }
      : null,
    productEligibilityIssues.length
      ? {
          id: "schedule-product-qualification",
          title: "排班品资格待核对",
          message: `当前范围有 ${productEligibilityIssues.length} 条未来排班需核对品或主播身份：${productEligibilityIssues[0].message}。`,
          mode: "warning",
          actionLabel: "定位第一条",
          onAction: () => focusReadinessEntry(productEligibilityIssues[0]),
        }
      : null,
    staleShareIssues.length
      ? {
          id: "schedule-share-stale",
          title: "外发版本已过期",
          message: `当前范围有 ${staleShareIssues.length} 天的排班已变更；已发送的飞书快照不会自动更新。`,
          mode: "warning",
          actionLabel: "发送最新排班",
          onAction: () => openLatestShare(staleShareIssues[0]),
        }
      : null,
    roomConfigurationIssue
      ? {
          id: "schedule-lark-target-missing",
          title: "发送群待配置",
          message: "本地编排不受影响；发送排班前请为当前直播间配置发送群。",
          mode: "warning",
          actionLabel: "配置发送群",
          onAction: configureActiveRoom,
        }
      : null,
    roomSettingsFeedback
      ? {
          id: "room-settings-saved",
          title: "直播间设置",
          message: roomSettingsFeedback.message,
          mode: roomSettingsFeedback.mode,
          onDismiss: dismissRoomSettingsFeedback,
        }
      : null,
    operationFeedback
      ? {
          id: "schedule-operation",
          title: "排班操作",
          message: operationFeedback.message,
          mode: operationFeedback.mode === "error" ? "error" : "success",
          onDismiss: clearOperationFeedback,
        }
      : null,
    ...projectionTasks.map((task) => {
      const recovery = projectionRecovery(task);
      if (!recovery) return null;
      const key = `${task.businessDate}:${task.projectionType}`;
      return {
        id: `projection:${key}`,
        title: "数据单同步恢复",
        message: `${task.businessDate} · ${recovery.message}${
          task.attemptCount > 0 ? ` 已尝试 ${task.attemptCount} 次。` : ""
        }`,
        mode: recovery.mode,
        actionLabel: recovery.actionLabel || "手动重试",
        pending: retryingProjectionKey === key,
        pendingLabel: recovery.pendingLabel || "重试中…",
        onAction: recovery.retryable ? () => retryProjection(task) : null,
      };
    }),
  ].filter(Boolean);

  return (
    <Layout pendingMessages={pendingMessages}>
      <div className="flex min-h-[calc(100dvh-7rem)] flex-col md:min-h-[calc(100dvh-3.5rem)] lg:h-[calc(100dvh-2.5rem)] lg:min-h-0">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · {viewMode === "month" ? "月排班" : "周排班"}
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">直播排班</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {activeRoom
                ? `${formatScheduleRange(viewMode === "month" ? currentMonthStart : currentWeekStart, viewMode)} · ${activeRoom} · ${entries.length} 个班次`
                : "正在读取排班信息…"}
            </p>
            {activeRoom && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-ed-border bg-ed-surface px-2 py-1 text-ed-ink-soft">
                  直播账号{activeRoomHasAccounts ? "已配置" : "待补齐（仍可编排）"}
                </span>
                <span className="rounded-full border border-ed-border bg-ed-surface px-2 py-1 text-ed-ink-soft">
                  直播间品{activeRoomRecord?.productName ? `：${activeRoomRecord.productName}` : "待补齐"}
                </span>
              </div>
            )}
          </div>

          <ScheduleToolbar
            selectedDate={selectedDate}
            onSelectedDateChange={setSelectedDate}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onPreviousWeek={goPreviousWeek}
            onNextWeek={goNextWeek}
            onCurrentWeek={goCurrentWeek}
            onOpenHelp={() => setHelpOpen(true)}
            onOpenRoomSettings={openRoomSettings}
            onOpenExport={openExportDialog}
            onOpenShare={openShareConfirm}
            exportingSchedule={exportingSchedule}
            sharingSchedule={sharingSchedule}
            onOpenShareRecords={() => setShareRecordsOpen(true)}
            onOpenAccounts={openAccounts}
            onOpenSendConfigs={openSendConfigs}
          />
        </header>

        {/* Room tabs */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {rooms.map((room) => (
            <RoomTab
              key={room.slotIndex}
              room={room}
              isActive={activeRoom === room.name}
              onClick={() => setActiveRoom(room.name)}
              isDragging={draggingRoomSlot === room.slotIndex}
              isDropTarget={dropTargetRoomSlot === room.slotIndex}
              disabled={savingRoomOrder}
              onDragStart={() => setDraggingRoomSlot(room.slotIndex)}
              onDragOver={() => setDropTargetRoomSlot(room.slotIndex)}
              onDrop={() => handleRoomDrop(room.slotIndex)}
              onDragEnd={() => {
                setDraggingRoomSlot(null);
                setDropTargetRoomSlot(null);
              }}
            />
          ))}
          <button
            type="button"
            onClick={() =>
              handleOpenNew({
                scheduleDate: selectedDate,
                roomName: activeRoom,
                startMinute: null,
                endMinute: null,
              })
            }
            disabled={!activeRoom}
            aria-label="新增当前直播间班次"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-ed-primary px-3 text-sm font-semibold text-ed-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-4 w-4" />
            新增班次
          </button>
        </div>

        {/* Timeline */}
        {isAccountReferenceFocusActive && (
          <section className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-3 py-2 text-sm text-ed-ink">
            <p>
              正在处理账号“{accountReferenceFocus.accountName}”的关联排班：共 {accountReferenceFocus.totalCount} 条未来引用，已定位至 {accountReferenceFocus.firstDate}。
            </p>
            <button
              type="button"
              onClick={() => {
                setAccountReferenceFocus(null);
                setSelectedIds(new Set());
              }}
              className="rounded-md border border-ed-border bg-ed-surface px-3 py-1.5 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"
            >
              显示全部排班
            </button>
          </section>
        )}
        <div
          aria-busy={loading || dictionaryLoading}
          className="min-h-[420px] overflow-x-auto overflow-y-clip lg:min-h-0 lg:flex-1"
        >
          {dictionaryInitialLoading ? (
            <div className="flex min-h-[420px] items-center justify-center text-ed-muted">
              正在读取直播间…
            </div>
          ) : dictionaryUnavailable ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 border border-dashed border-ed-danger/35 bg-ed-danger-soft px-6 text-center">
              <AlertTriangle className="h-5 w-5 text-ed-danger" />
              <div>
                <strong className="block text-sm text-ed-danger">
                  直播间信息暂不可用
                </strong>
                <span className="mt-1 block text-xs text-ed-ink-soft">
                  {dictionaryError || "当前没有可用直播间。"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => refreshDictionaries()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 text-sm font-semibold text-ed-danger hover:bg-ed-surface-soft"
              >
                <RefreshCw className="h-4 w-4" />
                重新读取
              </button>
            </div>
          ) : !hasLoadedCurrentScope && !error ? (
            <div className="flex min-h-[420px] items-center justify-center text-ed-muted">
              正在读取排班…
            </div>
          ) : error && !hasLoadedCurrentScope ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 border border-dashed border-ed-danger/35 bg-ed-danger-soft px-6 text-center">
              <AlertTriangle className="h-5 w-5 text-ed-danger" />
              <div>
                <strong className="block text-sm text-ed-danger">
                  排班数据暂不可用
                </strong>
                <span className="mt-1 block text-xs text-ed-ink-soft">
                  未确认当前范围前不会开放创建和编辑。
                </span>
              </div>
              <button
                type="button"
                onClick={() => refresh()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 text-sm font-semibold text-ed-danger hover:bg-ed-surface-soft"
              >
                <RefreshCw className="h-4 w-4" />
                重试
              </button>
            </div>
          ) : (
            viewMode === "month" ? (
              <ScheduleMonthGrid
                month={currentMonthStart}
                entries={focusedAccountEntries}
                shareRecords={monthShareRecords}
                shareRecordsLoading={monthShareRecordsLoading}
                shareRecordsError={monthShareRecordsError}
                activeRoom={activeRoom}
                onSelectDate={(date) => {
                  setSelectedDate(date);
                  setViewMode("week");
                }}
              />
            ) : (
              <TimelineGrid
                weekStart={timelineWeekStart}
                weekDays={timelineWeekDays}
                entries={entries}
                controlShifts={controlShifts}
                activeRoom={activeRoom}
                onEdit={handleEdit}
                onCreate={handleOpenNew}
                onMove={handleMove}
                onResize={handleResize}
                selectedIds={selectedIds}
                onSelect={setSelectedIds}
                clipboardTemplate={clipboardTemplate}
                onPasteAnchorChange={setPasteAnchor}
                onSegmentContextMenu={handleSegmentContextMenu}
                onDayContextMenu={handleDayContextMenu}
                conflictEntryIds={conflictEntryIds}
                onControlShiftEdit={setEditingControlShift}
              />
            )
          )}
        </div>
      </div>

      {contextMenu && (contextMenu.type === "paste" || contextMenuEntry) && (
        <div
          className={`fixed z-50 overflow-hidden rounded-lg border border-ed-border bg-ed-surface py-1 text-sm text-ed-ink shadow-xl ${contextMenuEntry?.isLocked ? "w-52" : "w-44"}`}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.type === "paste" ? (
            <button
              type="button"
              onClick={handleContextPaste}
              disabled={savingPaste}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ed-surface-soft disabled:opacity-50"
            >
              <ClipboardPaste className="h-4 w-4 text-ed-muted" />
              {savingPaste
                ? "粘贴中…"
                : `粘贴${
                    clipboardTemplate?.count > 1
                      ? ` ${clipboardTemplate.count} 条`
                      : ""
                  }`}
            </button>
          ) : (
            contextMenuEntry?.isLocked ? (
              <>
                <button
                  type="button"
                  onClick={handleContextEdit}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ed-surface-soft"
                >
                  <Pencil className="h-4 w-4 text-ed-muted" />
                  修正原排班
                </button>
                <a
                  href="/live-data"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-ed-primary hover:bg-ed-surface-soft"
                >
                  <RefreshCw className="h-4 w-4" />
                  修改实际时间
                </a>
                <button
                  type="button"
                  onClick={handleContextCancel}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-ed-danger hover:bg-ed-danger-soft"
                >
                  <Ban className="h-4 w-4" />
                  取消本场（请假）
                </button>
              </>
            ) : (
            <>
              <button
                type="button"
                onClick={handleContextEdit}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ed-surface-soft"
              >
                <Pencil className="h-4 w-4 text-ed-muted" />
                编辑
              </button>
              <button
                type="button"
                onClick={handleContextCopy}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ed-surface-soft"
              >
                <Copy className="h-4 w-4 text-ed-muted" />
                复制{contextMenuIds.length > 1 ? ` ${contextMenuIds.length} 条` : ""}
              </button>
              <button
                type="button"
                onClick={handleContextDelete}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-ed-danger hover:bg-ed-danger-soft"
              >
                <Trash2 className="h-4 w-4" />
                删除{contextMenuIds.length > 1 ? ` ${contextMenuIds.length} 条` : ""}
              </button>
            </>
            )
          )}
        </div>
      )}

      {clipboardTemplate && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-full border border-ed-border bg-ed-surface px-4 py-2 text-sm text-ed-ink shadow-lg">
          <span>
            已复制 {clipboardTemplate.count} 个时间块
            {pasteAnchor
              ? ` · 当前吸附 ${pasteAnchor.date.slice(5)} ${minuteLabel(
                  pasteAnchor.minute
                )}`
              : " · 移到空白时间点后右键粘贴或按 Ctrl/Cmd + V"}
          </span>
          <button
            type="button"
            onClick={() => {
              setClipboardTemplate(null);
              setPasteAnchor(null);
            }}
            className="text-ed-muted hover:text-ed-ink"
          >
            取消复制
          </button>
        </div>
      )}

      <ShiftEditor
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        shift={editingShift}
        rooms={rooms}
        streamers={streamers}
        activeRoom={activeRoom}
        selectedDate={selectedDate}
        onSaved={refresh}
        onDeleted={refresh}
        onRefresh={async (options) => {
          await Promise.all([refresh(options), refreshDictionaries()]);
        }}
        entries={entries}
        onConflictEntryIdsChange={setConflictEntryIds}
      />

      <ControlShiftEditor
        isOpen={Boolean(editingControlShift)}
        onClose={() => setEditingControlShift(null)}
        report={editingControlShift}
        onSave={saveControlShift}
        onReset={resetControlShift}
        onSync={previewLatestControlShift}
      />

      <ScheduleExportDialog
        isOpen={exportOpen}
        exportMode={exportMode}
        onExportModeChange={setExportMode}
        exportMonth={exportMonth}
        onExportMonthChange={setExportMonth}
        exportStartDate={exportStartDate}
        onExportStartDateChange={setExportStartDate}
        exportEndDate={exportEndDate}
        onExportEndDateChange={setExportEndDate}
        exportRoomScope={exportRoomScope}
        onExportRoomScopeChange={setExportRoomScope}
        activeRoom={activeRoom}
        exportingSchedule={exportingSchedule}
        exportError={exportError}
        onClose={() => setExportOpen(false)}
        onSubmit={handleExportSchedule}
      />

      <ScheduleShareDialog
        isOpen={shareConfirmOpen}
        sendConfigs={sendConfigs}
        sendConfigId={sendConfigId}
        shareDate={shareDate}
        onShareDateChange={setShareDate}
        onSendConfigChange={setSendConfigId}
        readiness={readiness}
        readinessLoading={readinessLoading}
        readinessError={readinessError}
        sharingSchedule={sharingSchedule}
        onClose={() => setShareConfirmOpen(false)}
        onRefreshReadiness={refreshReadiness}
        onConfigureSendConfig={openSendConfigs}
        onSubmit={handleShareDaySchedule}
      />

      <ScheduleShareRecordsDrawer
        isOpen={shareRecordsOpen}
        activeRoom={activeRoom}
        activeRoomRecord={activeRoomRecord}
        focusRecord={focusedShareRecord}
        onClose={() => {
          setShareRecordsOpen(false);
          setFocusedShareRecord(null);
        }}
      />

      <ScheduleLarkSettingsDialog
        isOpen={roomSettingsOpen}
        roomNameDraft={roomNameDraft}
        onRoomNameDraftChange={setRoomNameDraft}
        productIdDraft={productIdDraft}
        onProductIdDraftChange={setProductIdDraft}
        products={roomProducts}
        productsLoading={roomProductsLoading}
        productsError={roomProductsError}
        onRetryProducts={reloadRoomProducts}
        accountIds={accountIdsDraft}
        accounts={liveAccounts}
        onToggleAccount={toggleAccount}
        error={roomSettingsError}
        saving={savingRoomSettings}
        onClose={closeRoomSettings}
        onSubmit={handleSaveRoomSettings}
        onOpenAccounts={openAccounts}
      />

      <ScheduleAccountsDrawer
        open={accountsOpen}
        onRetry={refreshConfiguration}
        accounts={liveAccounts}
        loading={configurationLoading}
        saving={savingConfiguration}
        error={configurationError}
        onClose={closeAccounts}
        onCreate={createAccount}
        onConfirm={confirmAccount}
        onRename={renameAccount}
        onMerge={mergeAccount}
      />

      <ScheduleSendConfigsDrawer
        open={sendConfigsOpen}
        configs={sendConfigs}
        rooms={rooms}
        loading={configurationLoading}
        saving={savingConfiguration}
        error={configurationError}
        onClose={closeSendConfigs}
        onCreate={createSendConfig}
        onUpdate={updateSendConfig}
      />

      <ScheduleHelpDialog
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
      />
    </Layout>
  );
}

function RoomTab({
  room,
  isActive,
  onClick,
  isDragging,
  isDropTarget,
  disabled,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      aria-label={`${room.name}，拖动调整展示顺序`}
      draggable={!disabled}
      onClick={onClick}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      onDragEnd={onDragEnd}
      className={`group inline-flex items-center rounded-md border text-sm font-medium transition-colors ${
        isActive
          ? "border-ed-primary bg-ed-primary text-ed-surface"
          : "border-ed-border bg-ed-surface text-ed-ink-soft hover:text-ed-ink"
      } ${isDragging ? "opacity-45" : ""} ${isDropTarget && !isDragging ? "ring-2 ring-ed-primary/40" : ""}`}
    >
      <GripVertical className="ml-2 h-3.5 w-3.5 opacity-45 group-hover:opacity-100" aria-hidden="true" />
      <span className="px-2 py-2 pr-3">{room.name}</span>
    </button>
  );
}
