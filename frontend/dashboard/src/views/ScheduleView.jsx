import { useState } from "react";
import { Layout } from "@/components/Layout";
import { useSchedules } from "@/schedule/hooks/useSchedules";
import { useScheduleActions } from "@/schedule/hooks/useScheduleActions";
import { useScheduleExport } from "@/schedule/hooks/useScheduleExport";
import { useScheduleShare } from "@/schedule/hooks/useScheduleShare";
import { useScheduleRoomSettings } from "@/schedule/hooks/useScheduleRoomSettings";
import { ScheduleExportDialog } from "@/schedule/components/ScheduleExportDialog";
import { ScheduleHelpDialog } from "@/schedule/components/ScheduleHelpDialog";
import { ScheduleLarkSettingsDialog } from "@/schedule/components/ScheduleLarkSettingsDialog";
import { ScheduleShareDialog } from "@/schedule/components/ScheduleShareDialog";
import { ScheduleToolbar } from "@/schedule/components/ScheduleToolbar";
import { TimelineGrid } from "@/schedule/components/TimelineGrid";
import { ShiftEditor } from "@/schedule/components/ShiftEditor";
import {
  shanghaiDate,
  addDays,
  minuteLabel,
} from "@/lib/date";
import { api } from "@/api";
import { AlertTriangle, ClipboardPaste, Copy, Pencil, RefreshCw, Trash2 } from "lucide-react";

function formatRefreshTime(value) {
  return value
    ? value.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
    : "";
}

export function ScheduleView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const {
    rooms,
    streamers,
    operators,
    activeRoom,
    setActiveRoom,
    entries,
    loading,
    refreshing,
    error,
    dictionaryLoading,
    dictionaryError,
    lastSuccessfulAt,
    hasLoadedCurrentScope,
    currentWeekStart,
    weekDays,
    refresh,
    refreshDictionaries,
  } = useSchedules(selectedDate);
  const dictionaryInitialLoading = dictionaryLoading && rooms.length === 0;
  const dictionaryUnavailable = !dictionaryLoading && rooms.length === 0;

  const activeRoomRecord =
    rooms.find((room) => room.name === activeRoom) || null;
  const activeRoomChatId = activeRoomRecord?.larkChatId || "";

  const [helpOpen, setHelpOpen] = useState(false);

  const goPreviousWeek = () => setSelectedDate(addDays(selectedDate, -7));
  const goNextWeek = () => setSelectedDate(addDays(selectedDate, 7));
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
    handleContextPaste,
  } = useScheduleActions({
    entries,
    activeRoom,
    currentWeekStart,
    refresh,
  });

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
    shareDate,
    setShareDate,
    sharingSchedule,
    shareConfirmOpen,
    setShareConfirmOpen,
    shareFeedback,
    openShareConfirm,
    handleShareDaySchedule,
  } = useScheduleShare({
    activeRoom,
    activeRoomRecord,
    activeRoomChatId,
  });

  const {
    isOpen: roomSettingsOpen,
    saving: savingRoomSettings,
    chatIdDraft: roomChatIdDraft,
    setChatIdDraft: setRoomChatIdDraft,
    accountNamesDraft,
    newAccountName,
    setNewAccountName,
    error: roomSettingsError,
    feedback: roomSettingsFeedback,
    open: openRoomSettings,
    close: closeRoomSettings,
    addAccount,
    removeAccount,
    moveAccount,
    save: handleSaveRoomSettings,
  } = useScheduleRoomSettings({
    activeRoom,
    activeRoomRecord,
    refreshDictionaries,
  });

  return (
    <Layout>
      <div className="flex min-h-[calc(100vh-7rem)] flex-col md:min-h-[calc(100vh-3.5rem)]">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · 周排班
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">直播排班</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {activeRoom
                ? `${currentWeekStart} 起 · ${activeRoom} · 共 ${entries.length} 条排班 · 飞书群${
                    activeRoomChatId ? "已配置" : "未配置"
                  }`
                : "正在读取排班信息…"}
            </p>
          </div>

          <ScheduleToolbar
            selectedDate={selectedDate}
            onSelectedDateChange={setSelectedDate}
            onPreviousWeek={goPreviousWeek}
            onNextWeek={goNextWeek}
            onCurrentWeek={goCurrentWeek}
            onOpenHelp={() => setHelpOpen(true)}
            onOpenRoomSettings={openRoomSettings}
            onOpenExport={openExportDialog}
            onOpenShare={openShareConfirm}
            exportingSchedule={exportingSchedule}
            sharingSchedule={sharingSchedule}
          />
        </header>

        {shareFeedback && (
          <div
            role={shareFeedback.mode === "success" ? "status" : "alert"}
            className={`mb-3 md:mb-4 rounded-lg border px-4 py-3 text-sm ${
              shareFeedback.mode === "success"
                ? "border-ed-success/35 bg-ed-success-soft text-ed-success"
                : "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
            }`}
          >
            {shareFeedback.message}
          </div>
        )}

        {roomSettingsFeedback && (
          <div
            role="status"
            className="mb-3 md:mb-4 rounded-lg border border-ed-success/35 bg-ed-success-soft px-4 py-3 text-sm text-ed-success"
          >
            {roomSettingsFeedback.message}
          </div>
        )}

        {error && hasLoadedCurrentScope && (
          <div
            role="alert"
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-4 py-3 text-sm text-ed-danger"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => refresh()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-danger/35 bg-ed-surface px-2.5 font-semibold hover:bg-ed-surface-soft"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </button>
          </div>
        )}

        {refreshing && (
          <div
            role="status"
            className="mb-3 flex items-center gap-2 rounded-lg border border-ed-info/30 bg-ed-info-soft px-4 py-2.5 text-sm text-ed-info"
          >
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span>
              正在刷新当前范围
              {lastSuccessfulAt ? ` · 上次成功 ${formatRefreshTime(lastSuccessfulAt)}` : ""}
            </span>
          </div>
        )}

        {dictionaryError && rooms.length > 0 && (
          <div
            role="alert"
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm text-ed-warning"
          >
            <span>直播间与主播信息刷新失败，已保留当前排班。</span>
            <button
              type="button"
              onClick={() => refreshDictionaries()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-warning/35 bg-ed-surface px-2.5 font-semibold hover:bg-ed-surface-soft"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试字典
            </button>
          </div>
        )}

        {/* Room tabs */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {rooms.map((room) => (
            <RoomTab
              key={room.slotIndex}
              room={room}
              isActive={activeRoom === room.name}
              onClick={() => setActiveRoom(room.name)}
              onRename={(newName) => {
                setActiveRoom(newName);
                refresh();
              }}
            />
          ))}
        </div>

        {/* Timeline */}
        <div
          aria-busy={loading || dictionaryLoading}
          className="min-h-[420px] overflow-x-auto overflow-y-clip lg:min-h-[1080px]"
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
            <TimelineGrid
              weekStart={currentWeekStart}
              weekDays={weekDays}
              entries={entries}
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
            />
          )}
        </div>
      </div>

      {operationFeedback && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-5 bottom-5 z-40 rounded-lg border px-4 py-2 text-sm shadow-lg ${
            operationFeedback.mode === "error"
              ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
              : "border-ed-success/35 bg-ed-success-soft text-ed-success"
          }`}
        >
          {operationFeedback.message}
        </div>
      )}

      {contextMenu && (contextMenu.type === "paste" || contextMenuEntry) && (
        <div
          className="fixed z-50 w-44 overflow-hidden rounded-lg border border-ed-border bg-ed-surface py-1 text-sm text-ed-ink shadow-xl"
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
        operators={operators}
        activeRoom={activeRoom}
        selectedDate={selectedDate}
        onSaved={refresh}
        onDeleted={refresh}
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
        activeRoom={activeRoom}
        activeRoomChatId={activeRoomChatId}
        shareDate={shareDate}
        onShareDateChange={setShareDate}
        sharingSchedule={sharingSchedule}
        onClose={() => setShareConfirmOpen(false)}
        onSubmit={handleShareDaySchedule}
      />

      <ScheduleLarkSettingsDialog
        isOpen={roomSettingsOpen}
        activeRoom={activeRoom}
        chatIdDraft={roomChatIdDraft}
        onChatIdDraftChange={setRoomChatIdDraft}
        accountNames={accountNamesDraft}
        newAccountName={newAccountName}
        onNewAccountNameChange={setNewAccountName}
        onAddAccount={addAccount}
        onRemoveAccount={removeAccount}
        onMoveAccount={moveAccount}
        error={roomSettingsError}
        saving={savingRoomSettings}
        onClose={closeRoomSettings}
        onSubmit={handleSaveRoomSettings}
      />

      <ScheduleHelpDialog
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
      />
    </Layout>
  );
}

function RoomTab({ room, isActive, onClick, onRename }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.name);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || name === room.name) {
      setName(room.name);
      setEditing(false);
      return;
    }
    try {
      await api.put(`/api/schedules/rooms/${room.slotIndex}`, { name });
      onRename(name);
      setEditing(false);
    } catch (err) {
      alert(err.message);
      setName(room.name);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <form onSubmit={handleSubmit} className="inline-block">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={handleSubmit}
          autoFocus
          className="px-3 py-2 rounded-md text-sm font-medium border border-ed-primary outline-none w-28"
        />
      </form>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
      onDoubleClick={() => setEditing(true)}
      className={`px-4 py-2 rounded-md text-sm font-medium transition-colors border ${
        isActive
          ? "border-ed-primary bg-ed-primary text-ed-surface"
          : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
      }`}
      title="双击改名"
    >
      {room.name}
    </button>
  );
}
