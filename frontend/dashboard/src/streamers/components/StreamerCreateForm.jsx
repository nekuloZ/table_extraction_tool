import { Plus, X } from "lucide-react";
import { CooperationStatusSelect } from "@/streamers/components/StreamerStatusBadges";

export function StreamerCreateForm({
  rooms,
  name,
  roomName,
  status,
  creating,
  onNameChange,
  onRoomNameChange,
  onStatusChange,
  onSubmit,
  onClose,
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="rounded-lg border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-ed-ink">新增主播</h2>
          <p className="text-xs text-ed-muted">
            先记录状态和直播间，后续可在列表里补充备注。
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-2 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="关闭新增表单"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(180px,1fr)_200px_minmax(320px,1.1fr)_auto] xl:items-end">
        <label className="text-sm">
          <span className="mb-1 block text-xs text-ed-muted">主播姓名</span>
          <input
            type="text"
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={40}
            autoComplete="off"
            placeholder="输入主播姓名"
            required
            className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs text-ed-muted">所属直播间</span>
          <select
            value={roomName}
            onChange={(event) => onRoomNameChange(event.target.value)}
            required
            className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          >
            {rooms.map((room) => (
              <option key={room.slotIndex} value={room.name}>
                {room.name}
              </option>
            ))}
          </select>
        </label>
        <CooperationStatusSelect
          value={status}
          onChange={onStatusChange}
          label="合作阶段"
        />
        <button
          type="submit"
          disabled={creating}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
        >
          <Plus className="h-4 w-4" />
          {creating ? "新增中" : "新增主播"}
        </button>
      </div>
    </form>
  );
}
