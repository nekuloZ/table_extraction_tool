import { useState } from "react";
import { Button } from "@tremor/react";
import {
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Table2,
} from "lucide-react";
import { SheetWorkbenchFrame } from "@/components/SheetWorkbenchFrame";
import { TransientToast } from "@/components/TransientToast";
import { DataSheetDomainTabs } from "@/sheets/DataSheetDomainTabs";
import { UnresolvedPluginInputsPanel } from "@/sheets/UnresolvedPluginInputsPanel";
import { buildWorkbenchNotices } from "@/sheets/workbenchNotices";
import { addDays, shanghaiDate } from "@/lib/date";

function formatTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function SheetScopeTabPills({ tabs, selectedKey, onSelect, ariaLabel }) {
  return (
    <div role="group" aria-label={ariaLabel} className="mb-2 flex flex-wrap items-center gap-2">
      {tabs.map(({ key, label, count }) => (
        <button
          key={key}
          type="button"
          aria-pressed={selectedKey === key}
          onClick={() => onSelect(key)}
          className={`flex items-center gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-md text-sm font-medium border transition-colors ${
            selectedKey === key
              ? "bg-ed-primary text-ed-surface border-ed-primary"
              : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
          }`}
        >
          <span>{label}</span>
          <span
            className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs ${
              selectedKey === key
                ? "bg-ed-surface/20 text-ed-surface"
                : "bg-ed-border text-ed-muted"
            }`}
          >
            {count}
          </span>
        </button>
      ))}
    </div>
  );
}

function RoomTabPills({ tabs, selectedRoom, onSelect }) {
  return <SheetScopeTabPills
    tabs={tabs.map(({ roomName, count }) => ({ key: roomName, label: roomName, count }))}
    selectedKey={selectedRoom}
    onSelect={onSelect}
    ariaLabel="直播间筛选"
  />;
}

const noticeToneClass = {
  error: "border-ed-danger/35 bg-ed-danger-soft text-ed-danger",
  warning: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
};

function WorkbenchNotificationMenu({ noticeModel }) {
  const [open, setOpen] = useState(false);
  const { actionItems, notificationCount } = noticeModel;

  if (!actionItems.length) return null;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={`${notificationCount} 条需要处理的通知`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`${notificationCount} 条需要处理的通知`}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink transition-colors hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-ed-warning px-1 text-[10px] font-bold leading-none text-ed-surface">
          {notificationCount > 99 ? "99+" : notificationCount}
        </span>
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="需要处理的通知"
          className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-ed-border bg-ed-surface p-2 shadow-lg shadow-ed-ink/10"
        >
          <p className="px-2 py-1 text-xs font-semibold text-ed-muted">需要处理</p>
          <div className="space-y-1">
            {actionItems.map((entry) => (
              <div key={entry.key} className={`rounded-lg border px-3 py-2.5 ${noticeToneClass[entry.tone] || "border-ed-border bg-ed-surface-soft text-ed-ink"}`}>
                <p className="text-sm font-semibold">{entry.title}</p>
                <p className="mt-1 text-xs leading-5 text-ed-ink-soft">{entry.detail}</p>
                <button
                  type="button"
                  onClick={() => {
                    entry.onAction?.();
                    setOpen(false);
                  }}
                  className="mt-2 text-xs font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
                >
                  {entry.actionLabel}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SheetWorkbenchView({
  header,
  notices = {},
  roomNavigation,
  dayScopeNavigation = null,
  weekScopeNavigation = null,
  pageFlow = false,
  content,
}) {
  const {
    eyebrow,
    title,
    viewModeAriaLabel,
    isWeekView,
    onViewModeChange,
    selectedDate,
    onDateChange,
    onRefresh,
    refreshLoading,
    headerActions = null,
    activeLastSuccessfulAt,
  } = header;
  const {
    activeRemotePending,
    remotePendingText,
    onApplyPending,
    dictionaryError,
    onRefreshDictionaries,
    feedback,
    unresolvedTitle,
    unresolvedPluginInputs = null,
    unresolvedOpen,
    onToggleUnresolved,
    unresolvedSheets = [],
    onAssignUnresolvedInput,
    activeError,
    hasLoadedCurrentScope,
    activeRefreshing,
    dayIssues,
    onOpenScheduleIssues,
  } = notices;
  const {
    weekRoomTabs = [],
    selectedRoom,
    selectedSheet = null,
    domain,
    domainRoom = selectedRoom,
    onWeekRoomChange,
    dayRoomTabs = [],
    onDayRoomChange,
  } = roomNavigation;
  const { weekGrid, dayContent } = content;
  const unresolvedInputs = unresolvedPluginInputs?.inputs || [];
  const noticeModel = buildWorkbenchNotices({
    activeRemotePending,
    remotePendingText,
    onApplyPending,
    dictionaryError,
    onRefreshDictionaries,
    unresolvedPluginInputs,
    unresolvedTitle,
    onToggleUnresolved,
    activeError,
    hasLoadedCurrentScope,
    onRefresh,
    feedback,
    isWeekView,
    dayIssues,
    onOpenScheduleIssues,
  });
  return (
    <SheetWorkbenchFrame pageFlow={pageFlow}>
      <header className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <div>
            <p className="text-xs font-semibold text-ed-muted">{eyebrow}</p>
            <h1 className="mt-0.5 text-xl font-bold text-ed-ink md:text-2xl">{title}</h1>
          </div>
          {activeLastSuccessfulAt ? (
            <span className="font-mono text-xs tabular-nums text-ed-muted">
              更新于 {formatTime(activeLastSuccessfulAt)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex rounded-md border border-ed-border bg-ed-surface p-1"
            role="group"
            aria-label={viewModeAriaLabel}
          >
            <button
              type="button"
              onClick={() => onViewModeChange("day")}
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
              onClick={() => onViewModeChange("week")}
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
              onClick={() => onDateChange((d) => addDays(d, isWeekView ? -7 : -1))}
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
                onChange={(e) => onDateChange(e.target.value)}
                className="bg-transparent text-sm text-ed-ink outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => onDateChange((d) => addDays(d, isWeekView ? 7 : 1))}
              className="p-2 rounded hover:bg-ed-surface-soft text-ed-ink-soft"
              aria-label={isWeekView ? "下一周" : "后一天"}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <Button
            variant="secondary"
            onClick={() => onDateChange(shanghaiDate())}
          >
            {isWeekView ? "本周" : "今天"}
          </Button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshLoading}
            title={refreshLoading ? "正在刷新" : "刷新"}
            aria-label={refreshLoading ? "正在刷新" : "刷新"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink transition-colors hover:bg-ed-surface-soft disabled:cursor-wait disabled:text-ed-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
          >
            <RotateCw className={`h-4 w-4 ${refreshLoading || activeRefreshing ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
          <WorkbenchNotificationMenu noticeModel={noticeModel} />
          {headerActions}
        </div>
      </header>

      {!isWeekView && unresolvedOpen ? (
        <UnresolvedPluginInputsPanel
          title={unresolvedTitle}
          inputs={unresolvedInputs}
          loading={unresolvedPluginInputs?.loading}
          error={unresolvedPluginInputs?.error}
          sheets={unresolvedSheets}
          onRetry={unresolvedPluginInputs?.refresh}
          onAssign={onAssignUnresolvedInput}
        />
      ) : null}

      <DataSheetDomainTabs
        businessDate={selectedDate}
        selectedRoom={domainRoom}
        selectedSheet={selectedSheet}
        domain={domain}
      />
      <TransientToast
        toast={noticeModel.toast}
        toastKey={noticeModel.toast ? `${noticeModel.toast.tone}:${noticeModel.toast.message}:${noticeModel.toast.timeoutMs}` : null}
      />

      {isWeekView ? (
        <>
          {weekScopeNavigation ?? <RoomTabPills
            tabs={weekRoomTabs}
            selectedRoom={selectedRoom}
            onSelect={onWeekRoomChange}
          />}
          <div className="flex-1 overflow-hidden">{weekGrid}</div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {dayScopeNavigation || (
            <RoomTabPills
              tabs={dayRoomTabs}
              selectedRoom={selectedRoom}
              onSelect={onDayRoomChange}
            />
          )}
          <div className={`flex min-h-[40rem] flex-col ${pageFlow ? "" : "flex-1 lg:min-h-0"}`}>
            {dayContent}
          </div>
        </div>
      )}
    </SheetWorkbenchFrame>
  );
}
