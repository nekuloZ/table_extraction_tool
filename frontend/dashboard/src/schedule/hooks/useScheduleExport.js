import { useState } from "react";
import { api } from "@/api";
import { addDays } from "@/lib/date";
import { scheduleRecovery } from "@/lib/api-recovery";

function saveBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

export function useScheduleExport({
  selectedDate,
  currentWeekStart,
  activeRoom,
  onExported,
}) {
  const [exportMode, setExportMode] = useState("month");
  const [exportMonth, setExportMonth] = useState(selectedDate.slice(0, 7));
  const [exportStartDate, setExportStartDate] = useState(selectedDate);
  const [exportEndDate, setExportEndDate] = useState(selectedDate);
  const [exportRoomScope, setExportRoomScope] = useState("active");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingSchedule, setExportingSchedule] = useState(false);
  const [exportError, setExportError] = useState(null);

  const openExportDialog = () => {
    setExportMode("month");
    setExportMonth(selectedDate.slice(0, 7));
    setExportStartDate(currentWeekStart);
    setExportEndDate(addDays(currentWeekStart, 6));
    setExportRoomScope(activeRoom ? "active" : "all");
    setExportError(null);
    setExportOpen(true);
  };

  const handleExportSchedule = async (event) => {
    event.preventDefault();
    if (exportingSchedule) return;
    if (exportMode === "range" && exportEndDate < exportStartDate) {
      setExportError("结束日期不能早于开始日期。");
      return;
    }
    const params = new URLSearchParams();
    params.set("mode", exportMode);
    if (exportMode === "month") {
      params.set("month", exportMonth);
    } else {
      params.set("startDate", exportStartDate);
      params.set("endDate", exportEndDate);
    }
    if (exportRoomScope === "active" && activeRoom) {
      params.set("roomName", activeRoom);
    }
    setExportingSchedule(true);
    setExportError(null);
    try {
      const result = await api.download(
        `/api/schedules/export?${params.toString()}`,
        "直播排班表.xlsx"
      );
      saveBlob(result.blob, result.filename);
      setExportOpen(false);
      onExported?.(`已导出 ${result.filename}`);
    } catch (err) {
      setExportError(scheduleRecovery(err).message);
    } finally {
      setExportingSchedule(false);
    }
  };

  return {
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
  };
}
