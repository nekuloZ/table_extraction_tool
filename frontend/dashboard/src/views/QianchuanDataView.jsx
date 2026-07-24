import { useCallback, useEffect, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { useQianchuanSheets } from "@/qianchuan-data/hooks/useSheets";
import { SheetList } from "@/qianchuan-data/components/SheetList";
import { SheetDetail } from "@/qianchuan-data/components/SheetDetail";
import { ContextDialog } from "@/qianchuan-data/components/ContextDialog";
import { SheetFormDialog } from "@/live-data/components/SheetFormDialog";
import { useSheetNavigation } from "@/hooks/useSheetNavigation";
import { shanghaiDate, timeRange } from "@/lib/date";
import { ACCOUNTS } from "@/demo/fixtures/common";
import { Button } from "@tremor/react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  RotateCw,
} from "lucide-react";

function formatTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function QianchuanDataView() {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [hostFilter, setHostFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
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
    dashboardEvidence,
    dashboardEvidenceLoading,
    dashboardEvidenceError,
    refresh,
    refreshDictionaries,
    refreshDashboardEvidence,
    createSheet,
    updateSheet,
    deleteSheet,
    uploadFile,
    confirmSheet,
    resetSheet,
    updateContext,
    remotePending,
    applyPending,
  } = useQianchuanSheets(selectedDate);
  const currentInitialLoading = initialLoading || (!hasLoadedCurrentDate && !error);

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

  const handleCreate = () => {
    setEditingSheet(null);
    setFormOpen(true);
  };

  const handleEdit = (sheet) => {
    setEditingSheet(sheet);
    setFormOpen(true);
  };

  const handleDelete = async (sheet) => {
    if (!window.confirm(`确定删除 ${sheet.hostName} ${timeRange(sheet)} 的千川单吗？`)) return;
    try {
      await deleteSheet(sheet.id);
    } catch (err) {
      // feedback handled by api error boundary / toast in real app
    }
  };

  const handleFormSubmit = async (data) => {
    if (editingSheet) {
      await updateSheet(editingSheet.id, data);
    } else {
      await createSheet(data);
    }
  };

  return (
    <Layout>
      <div className="flex min-h-[calc(100dvh-7rem)] flex-col md:h-[calc(100vh-3.5rem)] md:min-h-0">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              运营模块 · 每日千川数据单
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">
              千川数据
            </h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {day.sheets.filter((sheet) => !sheet.isScheduleOrphaned).length > 0
                ? `${day.sheets.filter((sheet) => !sheet.isScheduleOrphaned).length} 场排班 · ${
                    day.sheets.filter((sheet) => !sheet.isScheduleOrphaned && sheet.status === "completed")
                      .length
                  } 场已处理`
                : "按排班顺序补齐每一场千川后台数据。"}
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
              onClick={refresh}
              loading={initialLoading || refreshing}
            >
              刷新
            </Button>
          </div>
        </header>

        {remotePending ? (
          <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-2.5 text-sm text-ed-warning">
            <span>有其他人的千川更新待同步，当前输入不会被覆盖。</span>
            <button type="button" onClick={applyPending} className="font-medium underline">立即同步</button>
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
        {error && hasLoadedCurrentDate ? (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-4 py-2.5 text-sm text-ed-danger">
            <span>{error}</span>
            <button type="button" onClick={refresh} className="rounded-md border border-ed-danger/35 bg-ed-surface px-2.5 py-1.5 font-semibold">
              重试
            </button>
          </div>
        ) : null}
        {refreshing ? (
          <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-ed-info/30 bg-ed-info-soft px-4 py-2.5 text-sm text-ed-info">
            <RotateCw className="h-4 w-4 animate-spin" />
            正在后台刷新，当前千川数据和输入保持可用
            {lastSuccessfulAt ? ` · 上次成功 ${formatTime(lastSuccessfulAt)}` : ""}
          </div>
        ) : null}

        {/* Room tabs */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {day.sheets.length > 0 &&
            [...new Set(day.sheets.map((s) => s.roomName).filter(Boolean))].map(
              (room) => (
                <button
                  key={room}
                  type="button"
                  aria-pressed={selectedRoom === room}
                  onClick={() => {
                    setSelectedRoom(room);
                    setHostFilter("");
                  }}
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
                    {day.sheets.filter((s) => s.roomName === room).length}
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
            onRetry={refresh}
            mobileActive={mobilePane === "list"}
            selectedItemRef={selectedItemRef}
            onCreate={handleCreate}
            onEdit={handleEdit}
            onDelete={handleDelete}
          />
          <SheetDetail
            sheet={selectedSheet}
            navigation={navigation}
            uploading={uploading}
            onUpload={uploadFile}
            onConfirm={confirmSheet}
            onReset={resetSheet}
            onContextOpen={() => setContextOpen(true)}
            dashboardEvidence={dashboardEvidence}
            dashboardEvidenceLoading={dashboardEvidenceLoading}
            dashboardEvidenceError={dashboardEvidenceError}
            onEvidenceRefresh={refreshDashboardEvidence}
            onRefresh={refresh}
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
        onSave={updateContext}
      />
      <SheetFormDialog
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        sheet={editingSheet}
        rooms={rooms}
        streamers={streamers}
        accounts={ACCOUNTS}
        onSubmit={handleFormSubmit}
        title={editingSheet ? "编辑千川单" : "新建千川单"}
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
