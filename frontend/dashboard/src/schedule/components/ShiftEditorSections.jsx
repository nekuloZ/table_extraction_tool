import {
  Button,
  Textarea,
  Select,
  SelectItem,
} from "@tremor/react";
import { minuteToInput } from "@/lib/date";

function formatDuration(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "0 分钟";
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest} 分钟`;
  if (!rest) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分钟`;
}

export function ShiftEditorHeader({ isNew, durationMinutes, title = "" }) {
  return (
    <div className="flex flex-col gap-3 border-b border-ed-border pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h2 className="text-lg font-semibold text-ed-ink">
          {title || (isNew ? "新增排班" : "编辑排班")}
        </h2>
      </div>
      <div className="rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm sm:text-right">
        <div className="text-xs text-ed-muted">直播时长</div>
        <div className="font-semibold text-ed-ink">
          {formatDuration(durationMinutes)}
        </div>
      </div>
    </div>
  );
}

export function ShiftDateRoomSection({
  form,
  rooms,
  onFieldChange,
  onRoomChange,
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <label className="block text-xs font-medium text-ed-muted mb-1">
          日期
        </label>
        <input
          type="date"
          value={form.scheduleDate}
          onChange={(e) => onFieldChange("scheduleDate", e.target.value)}
          className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-ed-muted mb-1">
          直播间
        </label>
        <Select
          value={form.roomName}
          onValueChange={onRoomChange}
          placeholder="选择直播间"
        >
          {rooms.map((room) => (
            <SelectItem key={room.slotIndex} value={room.name}>
              {room.name}
            </SelectItem>
          ))}
        </Select>
      </div>
    </div>
  );
}

export function ShiftTimeSection({
  form,
  validationError,
  endDayValue,
  selectedDurationTemplate,
  durationTemplates,
  timeInputStepSeconds,
  onStartChange,
  onEndChange,
  onEndDayChange,
  onApplyDurationTemplate,
}) {
  return (
    <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="block text-xs font-medium text-ed-muted mb-1">
            开始时间
          </label>
          <input
            type="time"
            step={timeInputStepSeconds}
            value={Number.isInteger(form.startMinute) ? minuteToInput(form.startMinute) : ""}
            onChange={(e) => onStartChange(e.target.value)}
            className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
              validationError ? "border-ed-danger" : "border-ed-border"
            }`}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ed-muted mb-1">
            结束时间
          </label>
          <input
            type="time"
            step={timeInputStepSeconds}
            value={Number.isInteger(form.endMinute) ? minuteToInput(form.endMinute) : ""}
            onChange={(e) => onEndChange(e.target.value)}
            className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
              validationError ? "border-ed-danger" : "border-ed-border"
            }`}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ed-muted mb-1">
            结束归属
          </label>
          <select
            value={endDayValue}
            onChange={(e) => onEndDayChange(e.target.value)}
            className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
          >
            <option value="same">当天</option>
            <option value="next">次日</option>
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-ed-muted">快速时长</span>
        {durationTemplates.map((template) => (
          <button
            key={template.minutes}
            type="button"
            onClick={() => onApplyDurationTemplate(template.minutes)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              selectedDurationTemplate?.minutes === template.minutes
                ? "border-ed-primary bg-ed-primary text-ed-surface"
                : "border-ed-border bg-ed-surface text-ed-ink-soft hover:border-ed-primary hover:text-ed-primary"
            }`}
          >
            {template.label}
          </button>
        ))}
        {Number(form.endMinute) >= 1440 && (
          <span className="ml-auto text-xs font-medium text-ed-accent">
            跨日班次
          </span>
        )}
      </div>
      {validationError && (
        <p className="mt-2 text-xs text-ed-danger">{validationError}</p>
      )}
    </div>
  );
}

export function ShiftStreamerSection({
  activeStreamers,
  selectedStreamerId,
  retainedLabel = "",
  unchangedPlacement = false,
  roomHasProduct = true,
  validationError,
  onSelectHost,
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-ed-muted mb-1">
        主播（与直播间同品）
      </label>
      <div className="flex flex-wrap gap-2">
        {activeStreamers.length === 0 && (
          <span className="text-sm text-ed-muted">
            {roomHasProduct ? "暂无同品在用主播，请先核对主播归属品。" : "当前直播间未配置品，暂不可新排班。"}
          </span>
        )}
        {activeStreamers.map((streamer) => (
          <button
            key={streamer.id}
            type="button"
            aria-pressed={Number(selectedStreamerId) === Number(streamer.id)}
            onClick={() => onSelectHost(streamer)}
            className={`min-h-11 px-3 py-1.5 rounded-full text-sm border transition-colors ${
              Number(selectedStreamerId) === Number(streamer.id)
                ? "border-ed-primary bg-ed-primary text-ed-surface"
                : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
            }`}
          >
            {streamer.name}
          </button>
        ))}
      </div>
      {retainedLabel && (
        <p className="mt-2 text-xs text-ed-muted">
          原排班主播：{retainedLabel}。{unchangedPlacement
            ? "保留原引用；变更时段、直播间或主播须重新核对资格。"
            : "当前不可新排班，请重新选择符合资格的主播。"}
        </p>
      )}
      {validationError && (
        <p className="mt-2 text-xs text-ed-danger">{validationError}</p>
      )}
    </div>
  );
}

export function ShiftAccountSection({
  form,
  accountOptions,
  validationErrors,
  onFieldChange,
}) {
  const matchedAccountId = accountOptions.find(
    (account) => account.id && account.displayName === form.accountName
  )?.id;
  return (
    <div>
      <label className="block text-xs font-medium text-ed-muted mb-1">
        账号（可稍后指定）
      </label>
      <select
        value={
          form.accountId || matchedAccountId
            ? String(form.accountId || matchedAccountId)
            : form.accountName
              ? `legacy:${form.accountName}`
              : ""
        }
        onChange={(e) => {
          const account = accountOptions.find(
            (candidate) =>
              (candidate.id
                ? String(candidate.id)
                : `legacy:${candidate.displayName}`) === e.target.value
          );
          onFieldChange("accountId", account?.id || null);
          onFieldChange("accountName", account?.displayName || "");
        }}
        className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
      >
        <option value="">
          {accountOptions.length ? "账号待指定" : "账号待指定（当前未配置账号）"}
        </option>
        {accountOptions.map((account) => (
          <option
            key={account.id || `legacy:${account.displayName}`}
            value={account.id ? String(account.id) : `legacy:${account.displayName}`}
          >
            {account.displayName}{account.legacy ? "（待确认）" : ""}
          </option>
        ))}
      </select>
      {validationErrors.accountName && (
        <p className="mt-2 text-xs text-ed-danger">
          {validationErrors.accountName}
        </p>
      )}
    </div>
  );
}

export function ShiftNotesSection({ notes, onNotesChange }) {
  return (
    <div>
      <label className="block text-xs font-medium text-ed-muted mb-1">
        备注
      </label>
      <Textarea
        value={notes}
        onChange={(e) => onNotesChange(e.target.value)}
        placeholder="备注信息"
        rows={3}
      />
    </div>
  );
}

export function ShiftEditorActions({
  isNew,
  loading,
  hasValidationError,
  locked = false,
  correction = false,
  onDelete,
  onClose,
  onSave,
}) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      {!isNew && !correction && (
        <Button variant="secondary" color="rose" onClick={onDelete} disabled={locked}>
          删除
        </Button>
      )}
      <Button variant="secondary" onClick={onClose}>
        取消
      </Button>
      <Button onClick={onSave} loading={loading} disabled={hasValidationError || locked}>
        {correction ? "提交修正" : "保存"}
      </Button>
    </div>
  );
}
