import {
  Button,
  TextInput,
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

function optionalMinuteToInput(value) {
  if (value === undefined || value === null || value === "") return "";
  return minuteToInput(value);
}

export function ShiftEditorHeader({ isNew, durationMinutes }) {
  return (
    <div className="flex flex-col gap-3 border-b border-ed-border pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h2 className="text-lg font-semibold text-ed-ink">
          {isNew ? "新增排班" : "编辑排班"}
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
            value={minuteToInput(form.startMinute)}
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
            value={minuteToInput(form.endMinute)}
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
        {form.endMinute >= 1440 && (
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
  selectedHostNames,
  validationError,
  onSelectHost,
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-ed-muted mb-1">
        主播（当前直播间）
      </label>
      <div className="flex flex-wrap gap-2">
        {activeStreamers.length === 0 && (
          <span className="text-sm text-ed-muted">
            当前直播间暂无可用主播，请先到主播管理分配。
          </span>
        )}
        {activeStreamers.map((streamer) => (
          <button
            key={streamer.id}
            type="button"
            onClick={() => onSelectHost(streamer.name)}
            className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
              selectedHostNames.includes(streamer.name)
                ? "border-ed-primary bg-ed-primary text-ed-surface"
                : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
            }`}
          >
            {streamer.name}
          </button>
        ))}
      </div>
      {validationError && (
        <p className="mt-2 text-xs text-ed-danger">{validationError}</p>
      )}
    </div>
  );
}

export function ShiftAccountOperatorSection({
  form,
  accountMode,
  accountSelectValue,
  defaultAccountOptions,
  operatorOptions,
  validationErrors,
  handoffPreview,
  timeInputStepSeconds,
  onAccountModeChange,
  onFieldChange,
  onToggleOperatorHandoff,
  onHandoffTimeChange,
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <label className="block text-xs font-medium text-ed-muted mb-1">
          账号
        </label>
        <select
          value={accountSelectValue}
          onChange={(e) => onAccountModeChange(e.target.value)}
          className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
        >
          <option value="">选择账号</option>
          {defaultAccountOptions.map((account) => (
            <option key={account} value={account}>
              {account}
            </option>
          ))}
          <option value="__custom__">自定义</option>
        </select>
        {accountMode === "custom" && (
          <div className="mt-2">
            <TextInput
              value={form.accountName}
              onChange={(e) => onFieldChange("accountName", e.target.value)}
              placeholder="输入自定义账号"
            />
          </div>
        )}
        {validationErrors.accountName && (
          <p className="mt-2 text-xs text-ed-danger">
            {validationErrors.accountName}
          </p>
        )}
      </div>
      <div>
        <label className="block text-xs font-medium text-ed-muted mb-1">
          中控
        </label>
        <select
          value={form.operatorName}
          onChange={(e) => onFieldChange("operatorName", e.target.value)}
          className="w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary"
        >
          <option value="">选择中控</option>
          {operatorOptions.map((operator) => (
            <option key={operator} value={operator}>
              {operator}
            </option>
          ))}
        </select>
        <label className="mt-2 flex items-center gap-2 text-xs font-medium text-ed-ink-soft">
          <input
            type="checkbox"
            checked={form.operatorHandoffEnabled}
            onChange={(e) => onToggleOperatorHandoff(e.target.checked)}
            className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
          />
          分段接班
        </label>
        {form.operatorHandoffEnabled && (
          <div className="mt-2 rounded-lg border border-ed-border bg-ed-surface-soft p-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-ed-muted mb-1">
                  接班时间
                </label>
                <input
                  type="time"
                  step={timeInputStepSeconds}
                  value={optionalMinuteToInput(form.operatorHandoffMinute)}
                  onChange={(e) => onHandoffTimeChange(e.target.value)}
                  className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                    validationErrors.handoff
                      ? "border-ed-danger"
                      : "border-ed-border"
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ed-muted mb-1">
                  接班中控
                </label>
                <select
                  value={form.handoffOperatorName}
                  onChange={(e) =>
                    onFieldChange("handoffOperatorName", e.target.value)
                  }
                  className={`w-full rounded-md border bg-ed-surface px-3 py-2 text-sm outline-none focus:border-ed-primary ${
                    validationErrors.handoff
                      ? "border-ed-danger"
                      : "border-ed-border"
                  }`}
                >
                  <option value="">选择接班中控</option>
                  {operatorOptions.map((operator) => (
                    <option key={operator} value={operator}>
                      {operator}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {handoffPreview && (
              <p className="mt-2 text-xs text-ed-ink-soft">
                保存后显示：{handoffPreview}
              </p>
            )}
            {validationErrors.handoff && (
              <p className="mt-2 text-xs text-ed-danger">
                {validationErrors.handoff}
              </p>
            )}
          </div>
        )}
      </div>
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
  onDelete,
  onClose,
  onSave,
}) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-2 border-t border-ed-border pt-4 sm:flex-row sm:justify-end">
      {!isNew && (
        <Button variant="secondary" color="rose" onClick={onDelete}>
          删除
        </Button>
      )}
      <Button variant="secondary" onClick={onClose}>
        取消
      </Button>
      <Button onClick={onSave} loading={loading} disabled={hasValidationError}>
        保存
      </Button>
    </div>
  );
}
