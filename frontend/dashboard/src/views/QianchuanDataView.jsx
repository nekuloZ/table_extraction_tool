import { useEffect, useState } from "react";
import { Layout } from "@/components/Layout";
import { useQianchuanSheets } from "@/qianchuan-data/hooks/useSheets";
import { SheetList } from "@/qianchuan-data/components/SheetList";
import { SheetDetail } from "@/qianchuan-data/components/SheetDetail";
import { ContextDialog } from "@/qianchuan-data/components/ContextDialog";
import { shanghaiDate } from "@/lib/date";
import { Button } from "@tremor/react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  RotateCw,
} from "lucide-react";

export function QianchuanDataView() {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [contextOpen, setContextOpen] = useState(false);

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
    resetSheet,
    updateContext,
  } = useQianchuanSheets(selectedDate);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("date") === selectedDate) return;
    url.searchParams.set("date", selectedDate);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [selectedDate]);

  return (
    <Layout>
      <div className="h-[calc(100vh-7rem)] md:h-[calc(100vh-3.5rem)] flex flex-col">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
              运营模块 · 每日千川数据单
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">
              千川数据
            </h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {day.sheets.length > 0
                ? `${day.sheets.length} 场排班 · ${
                    day.sheets.filter((sheet) => sheet.status === "completed")
                      .length
                  } 场已处理`
                : "按排班顺序补齐每一场千川后台数据。"}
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
          {day.sheets.length > 0 &&
            [...new Set(day.sheets.map((s) => s.roomName).filter(Boolean))].map(
              (room) => (
                <button
                  key={room}
                  type="button"
                  onClick={() => {
                    setSelectedRoom(room);
                    setHostFilter("");
                  }}
                  className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
                    selectedRoom === room
                      ? "bg-ed-primary text-white border-ed-primary"
                      : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
                  }`}
                >
                  <span>{room}</span>
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
                      selectedRoom === room
                        ? "bg-white/20 text-white"
                        : "bg-ed-border text-ed-muted"
                    }`}
                  >
                    {day.sheets.filter((s) => s.roomName === room).length}
                  </span>
                </button>
              )
          )}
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
            uploading={uploading}
            onUpload={uploadFile}
            onConfirm={confirmSheet}
            onReset={resetSheet}
            onContextOpen={() => setContextOpen(true)}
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
        onSave={updateContext}
      />
    </Layout>
  );
}

function initialDate() {
  const value = new URLSearchParams(window.location.search).get("date");
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value : shanghaiDate();
}

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
