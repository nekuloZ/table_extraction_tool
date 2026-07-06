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

export function LiveDataView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const [notStartedOpen, setNotStartedOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);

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
    refresh,
    uploadFile,
    confirmSheet,
    markNotStarted,
    resetSheet,
    updateContext,
    setContinuation,
  } = useSheets(selectedDate);

  const dayProgress = buildDayProgress(day.sheets);
  const roomTabs = buildRoomTabs(day.sheets);
  const continuationCandidates = buildContinuationCandidates(
    day.sheets,
    selectedSheet
  );

  const handleContextSave = async ({ context, continuation }) => {
    await updateContext(context);
    await setContinuation(continuation);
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
              onClick={refresh}
              loading={loading}
            >
              刷新
            </Button>
          </div>
        </header>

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
                onClick={() => {
                  setSelectedRoom(roomName);
                  setHostFilter("");
                }}
                className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
                  selectedRoom === roomName
                    ? "bg-ed-primary text-white border-ed-primary"
                    : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                }`}
              >
                <span>{roomName}</span>
                <span
                  className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                    selectedRoom === roomName
                      ? "bg-white/20 text-white"
                      : "bg-ed-border text-ed-muted"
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
            setStatusFilter={setStatusFilter}
            loading={loading}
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
            onRefresh={refresh}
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
    </Layout>
  );
}
