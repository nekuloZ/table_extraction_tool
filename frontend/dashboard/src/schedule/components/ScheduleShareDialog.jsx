function readinessTone(issue) {
  return issue?.severity === "warning"
    ? "border-ed-warning/35 bg-ed-warning-soft text-ed-warning"
    : "border-ed-danger/35 bg-ed-danger-soft text-ed-danger";
}

export function ScheduleShareDialog({
  isOpen,
  sendConfigs,
  sendConfigId,
  shareDate,
  onShareDateChange,
  onSendConfigChange,
  readiness,
  readinessLoading,
  readinessError,
  sharingSchedule,
  onClose,
  onRefreshReadiness,
  onConfigureSendConfig,
  onSubmit,
}) {
  if (!isOpen) return null;

  const issues = Array.isArray(readiness?.issues) ? readiness.issues : [];
  const isBlocked = readiness && !readiness.isReady;
  const selectedConfig = (sendConfigs || []).find(
    (config) => Number(config.id) === Number(sendConfigId)
  );
  const needsSendConfig = !selectedConfig || issues.some(
    (issue) => issue.action?.type === "configure_send_config"
  );
  const canSubmit = Boolean(
    selectedConfig && readiness && !readinessLoading && !readinessError && !isBlocked && !sharingSchedule
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-schedule-title"
        onSubmit={onSubmit}
        className="w-full max-w-lg rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="share-schedule-title" className="text-base font-semibold text-ed-ink">
              发送排班到飞书
            </h2>
            <p className="mt-1 text-sm text-ed-muted">
              发送会先固化不可变排班快照；后续状态只在发送记录中查看。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sharingSchedule}
            className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            关闭
          </button>
        </div>

        <label htmlFor="share-schedule-date" className="mt-4 block text-sm font-medium text-ed-ink">
          发送日期
        </label>
        <input
          id="share-schedule-date"
          type="date"
          value={shareDate}
          onChange={(event) => onShareDateChange(event.target.value)}
          className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          aria-label="选择发送排班日期"
        />

        <label htmlFor="share-send-config" className="mt-4 block text-sm font-medium text-ed-ink">
          发送配置
        </label>
        <select
          id="share-send-config"
          value={sendConfigId || ""}
          onChange={(event) => onSendConfigChange(event.target.value)}
          className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          disabled={sharingSchedule}
        >
          <option value="">请选择发送配置</option>
          {(sendConfigs || []).map((config) => (
            <option key={config.id} value={config.id}>
              {config.name} · {config.rooms?.length || 0} 个直播间{config.enabled ? "" : "（已停用）"}
            </option>
          ))}
        </select>

        <div className="mt-4 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-ed-muted">发送群</span>
            <span className="font-medium text-ed-ink">
              {selectedConfig?.chatIdMasked ? "已配置（已脱敏）" : "未配置"}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-ed-muted">汇总直播间</span>
            <span className="text-right font-medium text-ed-ink">
              {selectedConfig?.rooms?.length
                ? selectedConfig.rooms.map((room) => room.name).join("、")
                : "待选择"}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-ed-muted">排班条目</span>
            <span className="font-medium text-ed-ink">
              {readinessLoading ? "核验中…" : readiness ? `${readiness.entryCount} 条` : "待核验"}
            </span>
          </div>
          {readiness && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-ed-muted">当前版本</span>
              <span className="font-medium text-ed-ink">
                配置 v{readiness.sendConfig?.revision || 0} · {readiness.rooms?.length || 0} 个直播间
              </span>
            </div>
          )}
        </div>

        {readinessError && (
          <div role="alert" className="mt-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
            {readinessError.message}
          </div>
        )}

        {issues.length > 0 && (
          <div className="mt-3 space-y-2">
            {issues.map((issue) => (
              <div key={issue.issueKey} className={`rounded-lg border px-3 py-2 text-sm ${readinessTone(issue)}`}>
                {issue.message || issue.ruleCode}
              </div>
            ))}
          </div>
        )}

        {isBlocked && (
          <p className="mt-3 text-sm text-ed-danger">
            处理完阻断项后才能创建发送记录。
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onRefreshReadiness}
            disabled={readinessLoading || sharingSchedule}
            className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            {readinessLoading ? "核验中…" : "重新核验"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={sharingSchedule}
            className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            取消
          </button>
          {needsSendConfig ? (
            <button
              type="button"
              onClick={onConfigureSendConfig}
              disabled={sharingSchedule}
              className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-ed-surface hover:opacity-90 disabled:opacity-60"
            >
              配置发送群
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-ed-surface hover:opacity-90 disabled:opacity-60"
            >
              {sharingSchedule ? "创建发送记录…" : "确认发送"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
