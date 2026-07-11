import { useState } from "react";
import { Layout } from "@/components/Layout";
import { useSheets } from "@/live-data/hooks/useSheets";
import { SheetList } from "@/live-data/components/SheetList";
import { SheetDetail } from "@/live-data/components/SheetDetail";
import { ContextDialog } from "@/live-data/components/ContextDialog";
import { NotStartedDialog } from "@/live-data/components/NotStartedDialog";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import { addDays, shanghaiDate } from "@/lib/date";
import {
  buildContinuationCandidates,
  buildDayProgress,
  buildRoomTabs,
} from "@/live-data/lib/sheets";
import { Button } from "@tremor/react";
import { ChevronLeft, ChevronRight, Calendar, RotateCw } from "lucide-react";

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
  const [lastUpdated, setLastUpdated] = useState(null);

  const {
    day,
    loading,
    error,
    rooms,
    streamers,
    selectedRoom,
    setSelectedRoom,
    selectedId,
    setSelectedId,
    selectedSheet,
    uploading,
    refreshWithFeedback,
    uploadFile,
    confirmSheet,
    markNotStarted,
    resetSheet,
    saveActualInfo,
    remotePending,
    applyPending,
  } = useSheets(selectedDate);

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
      setLastUpdated(new Date());
      setFeedback({ message: "已刷新直播数据", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "刷新失败", mode: "error" });
    }
  };

  return (
    <Layout>
      <div className="h-[calc(100vh-7rem)] md:h-[calc(100vh-3.5rem)] flex flex-col">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
              直播模块 · 每日数据单
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">直播数据</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {dayProgress.headerText}
              {lastUpdated ? (
                <span className="ml-2 text-xs text-ed-muted">
                  更新于 {formatTime(lastUpdated)}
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
              loading={loading}
            >
              刷新
            </Button>
          </div>
        </header>

        {remotePending ? (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
            <span>有其他人的更新待同步，当前输入不会被覆盖。</span>
            <button type="button" onClick={applyPending} className="font-medium underline">
              立即同步
            </button>
          </div>
        ) : null}
        {feedback && (
          <div
            className={`mb-3 md:mb-4 rounded-lg border px-4 py-2.5 text-sm ${
              feedback.mode === "error"
                ? "border-red-100 bg-red-50 text-red-700"
                : "border-emerald-100 bg-emerald-50 text-emerald-700"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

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
                    ? "bg-ed-primary text-white border-ed-primary"
                    : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"                }`}
              >
                <span>{roomName}</span>
                <span
                  className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                    selectedRoom === roomName
                      ? "bg-white/20 text-white"                      : "bg-ed-border text-ed-muted"
                  }`}
                >
                  {count}
                </span>
              </button>
            ))}
        </div>

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row border border-ed-border rounded-xl overflow-hidden bg-ed-surface">
          <SheetList
            sheets={day.sheets}
            issues={day.issues}
            selectedRoom={selectedRoom}
            setSelectedRoom={setSelectedRoom}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            hostFilter={hostFilter}
            setHostFilter={setHostFilter}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}            loading={loading}
          />
          <SheetDetail
            sheet={selectedSheet}
            sheets={day.sheets}
            uploading={uploading}
            onUpload={uploadFile}
            onConfirm={confirmSheet}
            onReset={resetSheet}
            onNotStartedOpen={() => setNotStartedOpen(true)}
            onContextOpen={() => setContextOpen(true)}
            onImageOpen={() => setImageOpen(true)}
            onRefresh={handleRefresh}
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
      />      <NotStartedDialog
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
