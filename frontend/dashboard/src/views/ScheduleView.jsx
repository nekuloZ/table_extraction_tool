import { useState } from "react";
import { Layout } from "@/components/Layout";
import { useSchedules } from "@/schedule/hooks/useSchedules";
import { TimelineGrid } from "@/schedule/components/TimelineGrid";
import { ShiftEditor } from "@/schedule/components/ShiftEditor";
import { shanghaiDate, addDays, weekStart } from "@/lib/date";
import { Button } from "@tremor/react";
import { ChevronLeft, ChevronRight, Calendar, Plus, Copy } from "lucide-react";

export function ScheduleView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const {
    rooms,
    streamers,
    activeRoom,
    setActiveRoom,
    entries,
    loading,
    error,
    currentWeekStart,
    weekDays,
    refresh,
  } = useSchedules(selectedDate);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingShift, setEditingShift] = useState(null);
  const [copyingWeek, setCopyingWeek] = useState(false);

  const goPreviousWeek = () => setSelectedDate(addDays(selectedDate, -7));
  const goNextWeek = () => setSelectedDate(addDays(selectedDate, 7));
  const goCurrentWeek = () => setSelectedDate(shanghaiDate());

  const handleOpenNew = () => {
    setEditingShift(null);
    setEditorOpen(true);
  };

  const handleEdit = (segment) => {
    const original = entries.find((e) => e.id === segment.id);
    if (!original) return;
    setEditingShift({
      ...original,
      startMinute: segment.isFirstSegment
        ? original.startMinute
        : segment.startMinute,
      endMinute: segment.isLastSegment
        ? original.endMinute
        : segment.endMinute,
    });
    setEditorOpen(true);
  };

  const handleCopyPreviousWeek = async () => {
    const previousStart = addDays(currentWeekStart, -7);
    setCopyingWeek(true);
    try {
      await api.post("/api/schedules/copy-week", {
        sourceStart: previousStart,
        targetStart: currentWeekStart,
      });
      refresh();
    } catch (err) {
      alert(err.message);
    } finally {
      setCopyingWeek(false);
    }
  };

  return (
    <Layout>
      <div className="h-[calc(100vh-3rem)] flex flex-col">
        <header className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
              直播模块 · 周排班
            </p>
            <h1 className="text-2xl font-bold text-ed-ink mt-1">直播排班</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {activeRoom
                ? `${currentWeekStart} 起 · ${activeRoom} · 共 ${entries.length} 条排班`
                : "正在读取排班信息…"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={goPreviousWeek}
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
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-sm text-ed-ink outline-none"
              />
            </div>
            <button
              onClick={goNextWeek}
              className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
              aria-label="下一周"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <Button variant="secondary" onClick={goCurrentWeek}>
              本周
            </Button>
            <Button
              variant="secondary"
              onClick={handleCopyPreviousWeek}
              icon={Copy}
              loading={copyingWeek}
            >
              复制上周
            </Button>
            <Button onClick={handleOpenNew} icon={Plus}>
              新增
            </Button>
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Room tabs */}
        <div className="mb-4 flex items-center gap-2">
          {rooms.map((room) => (
            <RoomTab
              key={room.slotIndex}
              room={room}
              isActive={activeRoom === room.name}
              onClick={() => setActiveRoom(room.name)}
              onRename={(newName) => {
                setActiveRoom(newName);
                refresh();
              }}
            />
          ))}
        </div>

        {/* Timeline */}
        <div className="flex-1 min-h-0">
          {loading ? (
            <div className="h-full flex items-center justify-center text-ed-muted">
              正在读取排班…
            </div>
          ) : (
            <TimelineGrid
              weekStart={currentWeekStart}
              weekDays={weekDays}
              entries={entries}
              onEdit={handleEdit}
            />
          )}
        </div>
      </div>

      <ShiftEditor
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        shift={editingShift}
        rooms={rooms}
        streamers={streamers}
        activeRoom={activeRoom}
        selectedDate={selectedDate}
        onSaved={refresh}
        onDeleted={refresh}
      />
    </Layout>
  );
}

function RoomTab({ room, isActive, onClick, onRename }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.name);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || name === room.name) {
      setName(room.name);
      setEditing(false);
      return;
    }
    try {
      await api.put(`/api/schedules/rooms/${room.slotIndex}`, { name });
      onRename(name);
      setEditing(false);
    } catch (err) {
      alert(err.message);
      setName(room.name);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <form onSubmit={handleSubmit} className="inline-block">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={handleSubmit}
          autoFocus
          className="px-3 py-2 rounded-md text-sm font-medium border border-ed-primary outline-none w-28"
        />
      </form>
    );
  }

  return (
    <button
      onClick={onClick}
      onDoubleClick={() => setEditing(true)}
      className={`px-4 py-2 rounded-md text-sm font-medium transition-colors border ${
        isActive
          ? "bg-ed-primary text-white border-ed-primary"
          : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
      }`}
      title="双击改名"
    >
      {room.name}
    </button>
  );
}
