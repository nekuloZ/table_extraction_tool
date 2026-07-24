import { useCallback, useEffect, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { useSheets } from "@/live-data/hooks/useSheets";
import { SheetList } from "@/live-data/components/SheetList";
import { SheetDetail } from "@/live-data/components/SheetDetail";
import { ContextDialog } from "@/live-data/components/ContextDialog";
import { NotStartedDialog } from "@/live-data/components/NotStartedDialog";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import { SheetFormDialog } from "@/live-data/components/SheetFormDialog";
import { LiveMonitorBand } from "@/live-data/components/LiveMonitorBand";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { addDays, shanghaiDate, timeRange } from "@/lib/date";
import {
  buildContinuationCandidates,
  buildDayProgress,
  buildRoomTabs,
} from "@/live-data/lib/sheets";
import { Button } from "@tremor/react";
import { ChevronLeft, ChevronRight, Calendar, RotateCw } from "lucide-react";
import { ACCOUNTS } from "@/demo/fixtures/common";

function formatTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function LiveDataView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const [notStartedOpen, setNotStartedOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mobilePane, setMobilePane] = useState("list");
  const [formOpen, setFormOpen] = useState(false);
  const [editingSheet, setEditingSheet] = useState(null);
  const detailFocusRef = useRef(null);
  const selectedItemRef = useRef(null);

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
    uploading,
    refreshWithFeedback,
    refreshDictionaries,
    createSheet,
    updateSheet,
    deleteSheet,
    uploadFile,
    confirmSheet,
    markNotStarted,
    resetSheet,
    saveActualInfo,
    remotePending,
    applyPending,
  } = useSheets(selectedDate);
  const currentInitialLoading = initialLoading || (!hasLoadedCurrentDate && !error);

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

  const navigation = useSheetNavigation({
    sheets: day.sheets,
    selectedId,
    onSelect: handleSheetSelect,
    disabled: currentInitialLoading || refreshing,
  });

  const handleMobileBack = () => {
    setMobilePane("list");
    window.requestAnimationFrame(() => {
      selectedItemRef.current?.focus();
    });
  };

  const dayProgress = buildDayProgress(day.sheets);
  const roomTabs = buildRoomTabs(day.sheets);
  const continuationCandidates = buildContinuationCandidates(
    day.sheets,
    selectedSheet
  );

  const handleContextSave = async ({ context, continuation }) => {
    await saveActualInfo({ context, continuation });
  };
  const handleRefresh = async () => {
    try {
      await refreshWithFeedback();
      setFeedback({ message: "已刷新直播数据", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "刷新失败", mode: "error" });
    }
  };

  const handleCreate = () => {
    setEditingSheet(null);
    setFormOpen(true);
  };

  const handleEdit = (sheet) => {
    setEditingSheet(sheet);
    setFormOpen(true);
  };

  const handleDelete = async (sheet) => {
    if (!window.confirm(`确定删除 ${sheet.hostName} ${timeRange(sheet)} 的数据单吗？`)) return;
    try {
      await deleteSheet(sheet.id);
      setFeedback({ message: "已删除数据单", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "删除失败", mode: "error" });
    }
  };

  const handleFormSubmit = async (data) => {
    try {
      if (editingSheet) {
        await updateSheet(editingSheet.id, data);
        setFeedback({ message: "已更新数据单", mode: "success" });
      } else {
        await createSheet(data);
        setFeedback({ message: "已创建数据单", mode: "success" });
      }
    } catch (err) {
      setFeedback({ message: err.message || "保存失败", mode: "error" });
      throw err;
    }
  };

  return (
    <Layout>
      <div className="flex min-h-[calc(100dvh-7rem)] flex-col md:h-[calc(100vh-3.5rem)] md:min-h-0">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · 每日数据单
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">直播数据</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {dayProgress.headerText}
              {lastSuccessfulAt ? (
                <span className="ml-2 text-xs text-ed-muted">
                  更新于 {formatTime(lastSuccessfulAt)}
                </span>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-md border border-ed-border bg-ed-surface">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => addDays(d, -1))}
                className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
                aria-label="前一天"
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
                onClick={() => setSelectedDate((d) => addDays(d, 1))}
                className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
                aria-label="后一天"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <Button
              variant="secondary"
              onClick={() => setSelectedDate(shanghaiDate())}
            >
              今天
            </Button>
            <Button
              variant="secondary"
              icon={RotateCw}
              onClick={handleRefresh}
              loading={initialLoading || refreshing}
            >
              刷新
            </Button>
          </div>
        </header>

        {remotePending ? (
          <div
            role="status"
            className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-2.5 text-sm text-ed-warning"
          >
            <span>有其他人的更新待同步，当前输入不会被覆盖。</span>
            <button type="button" onClick={applyPending} className="font-medium underline">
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

        {error && hasLoadedCurrentDate ? (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-4 py-2.5 text-sm text-ed-danger">
            <span>{error}</span>
            <button type="button" onClick={handleRefresh} className="rounded-md border border-ed-danger/35 bg-ed-surface px-2.5 py-1.5 font-semibold">
              重试
            </button>
          </div>
        ) : null}
        {refreshing ? (
          <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-ed-info/30 bg-ed-info-soft px-4 py-2.5 text-sm text-ed-info">
            <RotateCw className="h-4 w-4 animate-spin" />
            正在后台刷新，当前数据和输入保持可用
            {lastSuccessfulAt ? ` · 上次成功 ${formatTime(lastSuccessfulAt)}` : ""}
          </div>
        ) : null}

        <LiveMonitorBand sheet={selectedSheet} enabled={selectedDate === shanghaiDate()} />

        {/* Room tabs */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {roomTabs.length > 0 &&
            roomTabs.map(({ roomName, count }) => (
              <button
                key={roomName}
                type="button"
                aria-pressed={selectedRoom === roomName}
                onClick={() => {
                  setSelectedRoom(roomName);
                  setHostFilter("");
                }}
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
            onCreate={handleCreate}
            onEdit={handleEdit}
            onDelete={handleDelete}
          />
          <SheetDetail
            sheet={selectedSheet}
            sheets={day.sheets}
            navigation={navigation}
            uploading={uploading}
            onUpload={uploadFile}
            onConfirm={confirmSheet}
            onReset={resetSheet}
            onNotStartedOpen={() => setNotStartedOpen(true)}
            onContextOpen={() => setContextOpen(true)}
            onImageOpen={() => setImageOpen(true)}
            onRefresh={handleRefresh}
            mobileActive={mobilePane === "detail"}
            onMobileBack={handleMobileBack}
            mobileBackRef={detailFocusRef}
          />
        </div>
      </div>

      <ContextDialog
        isOpen={contextOpen}
        onClose={() => setContextOpen(false)}
        sheet={selectedSheet}
        rooms={rooms}
        streamers={streamers}
        candidates={continuationCandidates}
        onSave={handleContextSave}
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
      <SheetFormDialog
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        sheet={editingSheet}
        rooms={rooms}
        streamers={streamers}
        accounts={ACCOUNTS}
        onSubmit={handleFormSubmit}
        title={editingSheet ? "编辑数据单" : "新建数据单"}
      />
    </Layout>
  );
}
