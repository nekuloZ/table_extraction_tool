import { Button } from "@tremor/react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  HelpCircle,
  History,
  Send,
  Settings,
  UsersRound,
  SlidersHorizontal,
  Table2,
} from "lucide-react";

export function ScheduleToolbar({
  selectedDate,
  onSelectedDateChange,
  viewMode,
  onViewModeChange,
  onPreviousWeek,
  onNextWeek,
  onCurrentWeek,
  onOpenHelp,
  onOpenRoomSettings,
  onOpenExport,
  onOpenSheetSync,
  sheetSyncDisabled,
  onOpenShare,
  onOpenShareRecords,
  onOpenAccounts,
  onOpenSendConfigs,
  exportingSchedule,
  sharingSchedule,
}) {
  const isMonthView = viewMode === "month";
  return (
    <div className="flex max-w-full flex-col gap-2 lg:items-end">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="排班范围">
        <div
          className="flex rounded-md border border-ed-border bg-ed-surface p-1"
          role="group"
          aria-label="排班视图"
        >
        <button
          type="button"
          onClick={() => onViewModeChange("week")}
          aria-pressed={!isMonthView}
          className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ed-primary/30 ${
            !isMonthView
              ? "bg-ed-primary text-ed-surface"
              : "text-ed-ink hover:bg-ed-surface-soft"
          }`}
        >
          <Table2 className="h-3.5 w-3.5" />
          周视图
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange("month")}
          aria-pressed={isMonthView}
          className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ed-primary/30 ${
            isMonthView
              ? "bg-ed-primary text-ed-surface"
              : "text-ed-ink hover:bg-ed-surface-soft"
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          月视图
        </button>
        </div>
        <button
          onClick={onPreviousWeek}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ed-ink-soft hover:bg-ed-surface-soft"
          aria-label={isMonthView ? "上一月" : "上一周"}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <label className="flex h-10 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3">
          <Calendar className="w-4 h-4 text-ed-muted" />
          <span className="hidden text-xs text-ed-muted sm:inline">
            {isMonthView ? "定位月份" : "定位日期"}
          </span>
          <input
            type={isMonthView ? "month" : "date"}
            value={isMonthView ? selectedDate.slice(0, 7) : selectedDate}
            onChange={(event) =>
              onSelectedDateChange(
                isMonthView ? `${event.target.value}-01` : event.target.value
              )
            }
            aria-label={isMonthView ? "定位到所在月份" : "定位到所在周的日期"}
            className="min-w-0 bg-transparent text-sm text-ed-ink outline-none"
          />
        </label>
        <button
          onClick={onNextWeek}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ed-ink-soft hover:bg-ed-surface-soft"
          aria-label={isMonthView ? "下一月" : "下一周"}
        >
          <ChevronRight className="w-5 h-5" />
        </button>
        <Button variant="secondary" onClick={onCurrentWeek}>
          {isMonthView ? "本月" : "本周"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="排班工具">
        <Button variant="secondary" onClick={onOpenHelp} icon={HelpCircle}>
          操作说明
        </Button>
        <Button variant="secondary" onClick={onOpenRoomSettings} icon={Settings}>
          直播间设置
        </Button>
        <Button variant="secondary" onClick={onOpenAccounts} icon={UsersRound}>
          账号管理
        </Button>
        <Button variant="secondary" onClick={onOpenSendConfigs} icon={SlidersHorizontal}>
          发送配置
        </Button>
        <Button
          variant="secondary"
          onClick={onOpenExport}
          disabled={exportingSchedule}
          icon={Download}
        >
          {exportingSchedule ? "导出中…" : "导出 Excel"}
        </Button>
        <Button
          variant="secondary"
          onClick={onOpenShare}
          disabled={sharingSchedule}
          icon={Send}
        >
          {sharingSchedule ? "创建记录中…" : "发送排班"}
        </Button>
        <Button variant="secondary" onClick={onOpenSheetSync} disabled={sheetSyncDisabled} icon={Table2}>
          同步飞书 · 预览
        </Button>
        <Button variant="secondary" onClick={onOpenShareRecords} icon={History}>
          发送记录
        </Button>
      </div>
    </div>
  );
}
