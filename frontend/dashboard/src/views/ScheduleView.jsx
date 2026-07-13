import { useState } from "react";
import { Layout } from "@/components/Layout";
import { useSchedules } from "@/schedule/hooks/useSchedules";
import { useScheduleActions } from "@/schedule/hooks/useScheduleActions";
import { useScheduleExport } from "@/schedule/hooks/useScheduleExport";
import { useScheduleShare } from "@/schedule/hooks/useScheduleShare";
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
import { ClipboardPaste, Copy, Pencil, Trash2 } from "lucide-react";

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
    error,
    currentWeekStart,
    weekDays,
    refresh,
    refreshDictionaries,
  } = useSchedules(selectedDate);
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
    larkSettingsOpen,
    setLarkSettingsOpen,
    savingLarkSettings,
    larkScheduleChatIdDraft,
    setLarkScheduleChatIdDraft,
    openShareConfirm,
    handleShareDaySchedule,
    openLarkSettings,
    handleSaveLarkSettings,
  } = useScheduleShare({
    selectedDate,
    activeRoom,
    activeRoomRecord,
    activeRoomChatId,
    refreshDictionaries,
  });

  return (
    <Layout>
      <div className="flex min-h-[calc(100vh-7rem)] flex-col md:min-h-[calc(100vh-3.5rem)]">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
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
            onOpenLarkSettings={openLarkSettings}
            onOpenExport={openExportDialog}
            onOpenShare={openShareConfirm}
            exportingSchedule={exportingSchedule}
            sharingSchedule={sharingSchedule}
          />
        </header>

        {shareFeedback && (
          <div
            className={`mb-3 md:mb-4 rounded-lg border px-4 py-3 text-sm ${
              shareFeedback.mode === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {shareFeedback.message}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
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
        <div className="min-h-[420px] overflow-x-auto overflow-y-clip lg:min-h-[1080px]">
          {loading ? (
            <div className="flex min-h-[420px] items-center justify-center text-ed-muted">
              正在读取排班…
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
          className={`fixed right-5 bottom-5 z-40 rounded-lg border px-4 py-2 text-sm shadow-lg ${
            operationFeedback.mode === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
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
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-ed-danger hover:bg-red-50"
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
        isOpen={larkSettingsOpen}
        activeRoom={activeRoom}
        chatIdDraft={larkScheduleChatIdDraft}
        onChatIdDraftChange={setLarkScheduleChatIdDraft}
        saving={savingLarkSettings}
        onClose={() => setLarkSettingsOpen(false)}
        onSubmit={handleSaveLarkSettings}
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
      onClick={onClick}
      onDoubleClick={() => setEditing(true)}
      className={`px-4 py-2 rounded-md text-sm font-medium transition-colors border ${
        isActive
          ? "bg-ed-primary text-white border-ed-primary"
          : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
      }`}
      title="双击改名"
    >
      {room.name}
    </button>
  );
}
