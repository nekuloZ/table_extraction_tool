import { useMemo, useState } from "react";

const REASON_LABELS = {
  SHEET_INPUT_TARGET_UNRESOLVED: "插件未能定位目标数据单",
  SHEET_INPUT_TOKEN_SCOPE_MISMATCH: "插件目标范围不匹配",
  SHEET_INPUT_TOKEN_INVALID: "插件归属凭证无效",
};

function formatCapturedAt(value) {
  if (!value) return "采集时间未提供";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "采集时间未提供";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function targetLabel(sheet) {
  const parts = [
    `#${sheet.id}`,
    sheet.hostName || "主播未标记",
    sheet.roomName || "直播间未标记",
  ];
  if (sheet.startMinute !== undefined && sheet.endMinute !== undefined) {
    const toTime = (minute) => String(Math.floor(Number(minute) / 60)).padStart(2, "0")
      + ":" + String(Number(minute) % 60).padStart(2, "0");
    parts.push(`${toTime(sheet.startMinute)}-${toTime(sheet.endMinute)}`);
  }
  return parts.join(" · ");
}

export function UnresolvedPluginInputsPanel({
  inputs,
  loading,
  error,
  sheets,
  onRetry,
  onAssign,
  title,
}) {
  const [expanded, setExpanded] = useState(false);
  const [targets, setTargets] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [success, setSuccess] = useState(null);
  const assignableSheets = useMemo(
    () => (sheets || []).filter((sheet) => sheet.status !== "completed" && !sheet.readOnlyReason),
    [sheets]
  );

  if (!loading && !error && inputs.length === 0) return null;

  async function assign(input) {
    const target = assignableSheets.find(
      (sheet) => Number(sheet.id) === Number(targets[input.id])
    );
    if (!target) {
      setActionError("请选择同领域且可写入的数据单；系统不会按名称自动归属。");
      return;
    }
    setSubmittingId(input.id);
    setActionError(null);
    setSuccess(null);
    try {
      await onAssign(input, target);
      setSuccess(`插件输入 #${input.id} 已归属为数据单 #${target.id} 的候选，仍需在该数据单中审核采用。`);
    } catch (nextError) {
      setActionError(nextError?.message || "归属失败，原始插件输入仍已保留，可重试或选择其他目标。");
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <section className="mb-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-ed-warning">
            待归属插件输入{inputs.length ? ` · ${inputs.length} 条` : ""}
          </h2>
          <p className="mt-0.5 text-xs text-ed-muted">
            {title} 插件上传未定位目标时，输入会被保留；请选择稳定 ID 归属，系统不会按名称自动匹配。
          </p>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="rounded-md border border-ed-warning/40 bg-ed-surface px-3 py-1.5 text-sm font-semibold text-ed-warning hover:bg-ed-surface-soft"
        >
          {expanded ? "收起" : "处理输入"}
        </button>
      </div>

      {expanded ? (
        <div className="border-t border-ed-warning/25 px-4 py-3">
          {loading ? (
            <p role="status" className="text-sm text-ed-muted">正在读取待归属插件输入…</p>
          ) : error ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-ed-danger">
              <span>待归属插件输入读取失败：{error.message || "请稍后重试"}</span>
              <button type="button" onClick={onRetry} className="font-semibold underline">重新读取</button>
            </div>
          ) : (
            <div className="space-y-3">
              {success ? <p role="status" className="text-sm text-ed-success">{success}</p> : null}
              {actionError ? <p role="alert" className="text-sm text-ed-danger">{actionError}</p> : null}
              {inputs.map((input) => (
                <article key={input.id} className="rounded-md border border-ed-border bg-ed-surface p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <strong className="text-sm text-ed-ink">插件输入 #{input.id}</strong>
                    <span className="text-xs text-ed-muted">{formatCapturedAt(input.capturedAt || input.createdAt)}</span>
                  </div>
                  <p className="mt-1 break-all text-xs text-ed-muted">提交标识：{input.submissionKey || "未提供"}</p>
                  <p className="mt-1 text-xs text-ed-warning">
                    {REASON_LABELS[input.reviewReasonCode] || "需要人工确认目标数据单"}
                    {input.evidenceCount ? ` · 已保留 ${input.evidenceCount} 份证据` : ""}
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <label className="min-w-0 flex-1 text-sm">
                      <span className="mb-1 block text-xs text-ed-muted">归属到数据单</span>
                      <select
                        value={targets[input.id] || ""}
                        onChange={(event) => setTargets((current) => ({ ...current, [input.id]: event.target.value }))}
                        className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                      >
                        <option value="">请选择数据单</option>
                        {assignableSheets.map((sheet) => (
                          <option key={sheet.id} value={sheet.id}>{targetLabel(sheet)}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={submittingId === input.id || assignableSheets.length === 0}
                      onClick={() => assign(input)}
                      className="shrink-0 rounded-md bg-ed-primary px-3 py-2 text-sm font-semibold text-ed-surface disabled:cursor-not-allowed disabled:opacity-50 sm:mt-5"
                    >
                      {submittingId === input.id ? "正在归属…" : "归属为候选"}
                    </button>
                  </div>
                  {assignableSheets.length === 0 ? (
                    <p className="mt-2 text-xs text-ed-muted">当前日期没有可写入的数据单；输入会继续保留，切换到对应日期后再处理。</p>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
