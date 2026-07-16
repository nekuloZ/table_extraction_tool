import { Button } from "@tremor/react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  HelpCircle,
  Send,
  Settings,
} from "lucide-react";

export function ScheduleToolbar({
  selectedDate,
  onSelectedDateChange,
  onPreviousWeek,
  onNextWeek,
  onCurrentWeek,
  onOpenHelp,
  onOpenRoomSettings,
  onOpenExport,
  onOpenShare,
  exportingSchedule,
  sharingSchedule,
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={onPreviousWeek}
        className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
        aria-label="上一周"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-ed-border bg-ed-surface">
        <Calendar className="w-4 h-4 text-ed-muted" />
        <input
          type="date"
          value={selectedDate}
          onChange={(event) => onSelectedDateChange(event.target.value)}
          className="bg-transparent text-sm text-ed-ink outline-none"
        />
      </div>
      <button
        onClick={onNextWeek}
        className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
        aria-label="下一周"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
      <Button variant="secondary" onClick={onCurrentWeek}>
        本周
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
        {sharingSchedule ? "发送中…" : "发送当前直播间"}
      </Button>
    </div>
  );
}
