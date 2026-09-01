import { useEffect, useState } from "react";
import { CompetitorTaskDrawer } from "@/competitors/CompetitorTaskDrawer";

function emptyDraft() {
  return {
    id: null,
    name: "",
    chatId: "",
    roomIds: [],
    enabled: true,
  };
}

export function ScheduleSendConfigsDrawer({
  open,
  configs = [],
  rooms = [],
  loading,
  saving,
  error,
  onClose,
  onCreate,
  onUpdate,
}) {
  const [draft, setDraft] = useState(emptyDraft);

  useEffect(() => {
    if (open) setDraft(emptyDraft());
  }, [open]);

  const edit = (config) => {
    setDraft({
      id: config.id,
      name: config.name,
      chatId: "",
      roomIds: config.roomIds || [],
      enabled: config.enabled,
    });
  };

  const toggleRoom = (roomId) => {
    setDraft((current) => ({
      ...current,
      roomIds: current.roomIds.includes(roomId)
        ? current.roomIds.filter((id) => id !== roomId)
        : [...current.roomIds, roomId],
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const payload = {
      name: draft.name.trim(),
      roomIds: draft.roomIds,
      enabled: draft.enabled,
      ...(draft.chatId.trim() ? { chatId: draft.chatId.trim() } : {}),
    };
    const saved = draft.id
      ? await onUpdate(draft.id, payload)
      : await onCreate(payload);
    if (saved) setDraft(emptyDraft());
  };

  return (
    <CompetitorTaskDrawer
      open={open}
      onClose={onClose}
      title="发送配置"
      description="一个飞书群可以选择多个直播间。群 ID 仅在输入时显示，列表始终脱敏。"
      panelId="schedule-send-configs-drawer"
    >
      <div className="divide-y divide-ed-border rounded-md border border-ed-border">
        {loading ? (
          <p className="px-3 py-4 text-sm text-ed-muted">正在读取发送配置…</p>
        ) : configs.length === 0 ? (
          <p className="px-3 py-4 text-sm text-ed-muted">暂无发送配置。可在下方新增。</p>
        ) : configs.map((config) => (
          <div key={config.id} className="flex items-center justify-between gap-3 px-3 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ed-ink">{config.name}</p>
              <p className="mt-1 text-xs text-ed-muted">
                {config.chatIdMasked} · {config.rooms?.length || 0} 个直播间 · {config.enabled ? "已启用" : "已停用"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => edit(config)}
              className="shrink-0 rounded-md border border-ed-border px-3 py-1.5 text-xs font-semibold text-ed-ink hover:border-ed-primary hover:text-ed-primary"
            >
              编辑
            </button>
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="mt-6 space-y-4 border-t border-ed-border pt-5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-ed-ink">{draft.id ? "编辑发送配置" : "新增发送配置"}</h3>
          {draft.id && (
            <button type="button" onClick={() => setDraft(emptyDraft())} className="text-xs font-semibold text-ed-muted hover:text-ed-ink">
              新增一组
            </button>
          )}
        </div>
        <label className="block text-sm font-medium text-ed-ink">
          配置名称
          <input
            value={draft.name}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            placeholder="例如：日常排班群"
            className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>
        <label className="block text-sm font-medium text-ed-ink">
          飞书群 chat_id
          <input
            value={draft.chatId}
            onChange={(event) => setDraft((current) => ({ ...current, chatId: event.target.value }))}
            placeholder={draft.id ? "留空则不修改现有群 ID" : "例如：oc_xxx"}
            required={!draft.id}
            className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-ed-ink">关联直播间</legend>
          <div className="mt-2 divide-y divide-ed-border rounded-md border border-ed-border">
            {rooms.map((room) => (
              <label key={room.slotIndex} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-ed-surface-soft">
                <input
                  type="checkbox"
                  checked={draft.roomIds.includes(room.slotIndex)}
                  onChange={() => toggleRoom(room.slotIndex)}
                  className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
                />
                <span className="min-w-0 flex-1 text-sm font-medium text-ed-ink">{room.name}</span>
                <span className="text-xs text-ed-muted">{room.productName || "未填写品"} · {room.accountNames?.length || 0} 个账号</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-ed-ink">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) => setDraft((current) => ({ ...current, enabled: event.target.checked }))}
            className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
          />
          启用此配置
        </label>
        {error && <p role="alert" className="rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-ed-primary px-4 py-2 text-sm font-semibold text-ed-surface disabled:opacity-50"
        >
          {saving ? "保存中…" : draft.id ? "保存发送配置" : "新增发送配置"}
        </button>
      </form>
    </CompetitorTaskDrawer>
  );
}
