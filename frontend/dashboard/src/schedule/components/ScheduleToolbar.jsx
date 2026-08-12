import { Button } from "@tremor/react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  HelpCircle,
  History,
  Plus,
  Send,
  Settings,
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
  onOpenShare,
  onOpenShareRecords,
  onOpenNew,
  exportingSchedule,
  sharingSchedule,
}) {
  const isMonthView = viewMode === "month";
  return (
    <div className="flex flex-wrap items-center gap-2">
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
        className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
        aria-label={isMonthView ? "上一月" : "上一周"}
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-ed-border bg-ed-surface">
        <Calendar className="w-4 h-4 text-ed-muted" />
        <input
          type={isMonthView ? "month" : "date"}
          value={isMonthView ? selectedDate.slice(0, 7) : selectedDate}
          onChange={(event) =>
            onSelectedDateChange(
              isMonthView ? `${event.target.value}-01` : event.target.value
            )
          }
          className="bg-transparent text-sm text-ed-ink outline-none"
        />
      </div>
      <button
        onClick={onNextWeek}
        className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
        aria-label={isMonthView ? "下一月" : "下一周"}
      >
        <ChevronRight className="w-5 h-5" />
      </button>
      <Button variant="secondary" onClick={onCurrentWeek}>
        {isMonthView ? "本月" : "本周"}
      </Button>
      <Button onClick={onOpenNew} icon={Plus}>
        新增班次
      </Button>
      <Button variant="secondary" onClick={onOpenHelp} icon={HelpCircle}>
        快捷操作
      </Button>
      <Button variant="secondary" onClick={onOpenRoomSettings} icon={Settings}>
        直播间设置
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
        {sharingSchedule ? "创建记录中…" : "外发排班"}
      </Button>
      <Button variant="secondary" onClick={onOpenShareRecords} icon={History}>
        外发记录
      </Button>
    </div>
  );
}
