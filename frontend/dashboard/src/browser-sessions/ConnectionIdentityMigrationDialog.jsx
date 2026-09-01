import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";
import { api } from "@/api";

function sourceLabel(sourceType) {
  return ({ compass: "罗盘", qianchuan: "千川", buyin: "buyin" }[sourceType] || sourceType || "未知平台");
}

function createOperationId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (token) => {
    const value = Math.floor(Math.random() * 16);
    return (token === "x" ? value : (value & 0x3) | 0x8).toString(16);
  });
}

function migrationStatusMessage(item) {
  switch (item?.status) {
    case "active_lease":
      return "该连接正在采集，等待当前租约结束后再迁移。";
    case "pending_capture":
      return `该连接有 ${item.pendingCaptureCount || 0} 条待处理采集，处理完成后再迁移。`;
    case "target_rebind_required":
      return "账号已迁移，等待目标电脑在插件中重新绑定。";
    case "already_migrated":
      return "该旧连接已被收口，仅保留迁移审计。";
    case "not_found":
      return "该连接已不存在，请刷新数据连接列表。";
    default:
      return "请选择一个全局账号后确认迁移。";
  }
}

export function ConnectionIdentityMigrationDialog({ connection, onClose, onComplete }) {
  const closeButtonRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!connection?.connectionId) return undefined;
    let active = true;
    closeButtonRef.current?.focus();
    setPreview(null);
    setSelectedAccountId("");
    setError("");
    setLoading(true);
    api
      .post("/api/browser-sessions/connection-identity-migrations/preview", {
        sourceConnectionIds: [connection.connectionId],
      })
      .then((response) => {
        if (!active) return;
        const item = response.data?.items?.[0] || null;
        setPreview(item);
        if (item?.candidateAccounts?.length === 1) {
          setSelectedAccountId(String(item.candidateAccounts[0].accountId));
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || "迁移预览读取失败，请重试。");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    function handleKeyDown(event) {
      if (event.key === "Escape" && !applying) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      active = false;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [connection?.connectionId]);

  if (!connection) return null;

  const candidates = Array.isArray(preview?.candidateAccounts)
    ? preview.candidateAccounts
    : [];
  const requiresManualAccountConfirmation = candidates.some(
    (candidate) => candidate?.matchType === "manual"
  );
  const selectable = preview?.status === "ready" && candidates.length > 0;
  const selectedCandidate = candidates.find(
    (candidate) => String(candidate.accountId) === selectedAccountId
  );
  const accountLabel = connection.accountName || "未命名旧账号";
  const roomLabel = connection.roomName || "历史直播间范围";

  async function handleApply(event) {
    event.preventDefault();
    if (!selectable || !selectedCandidate || applying) return;
    setApplying(true);
    setError("");
    try {
      const response = await api.post(
        "/api/browser-sessions/connection-identity-migrations/apply",
        {
          sourceConnectionId: connection.connectionId,
          targetAccountId: selectedCandidate.accountId,
          operationId: createOperationId(),
          previewRevision: preview.previewRevision,
        }
      );
      await onComplete?.(response.data || {});
    } catch (requestError) {
      setError(requestError.message || "迁移失败，请重新预览后重试。");
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-6">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-identity-migration-title"
        onSubmit={handleApply}
        className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-ed-border px-5 py-4">
          <div>
            <h2 id="connection-identity-migration-title" className="text-lg font-bold text-ed-ink">
              迁移数据连接身份
            </h2>
            <p className="mt-1 text-sm text-ed-ink-soft">
              确认旧连接对应的全局账号。此操作不会移动、退出或删除浏览器会话。
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            disabled={applying}
            onClick={onClose}
            aria-label="关闭数据连接迁移"
            className="rounded-md p-2 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-60"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <section className="grid gap-3 rounded-lg border border-ed-border bg-ed-surface-soft p-3 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-ed-muted">来源连接</p>
              <p className="mt-1 font-semibold text-ed-ink">
                {sourceLabel(connection.sourceType)} · {accountLabel}
              </p>
              <p className="mt-1 text-xs text-ed-muted">历史范围：{roomLabel}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-ed-muted">原绑定电脑</p>
              <p className="mt-1 font-semibold text-ed-ink">
                {connection.container?.label || "未绑定浏览器容器"}
              </p>
              <p className="mt-1 text-xs text-ed-muted">
                迁移后会释放旧工作台关联和上传资格。
              </p>
            </div>
          </section>

          {loading ? (
            <div className="flex items-center gap-2 rounded-lg border border-ed-border px-3 py-3 text-sm text-ed-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在核验候选账号、采集任务与租约…
            </div>
          ) : null}

          {error ? (
            <div className="flex items-start gap-2 rounded-lg border border-ed-danger/40 bg-ed-danger-soft px-3 py-3 text-sm text-ed-danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{error}</p>
            </div>
          ) : null}

          {!loading && preview ? (
            <>
              <div className="rounded-lg border border-ed-border p-3">
                <p className="text-sm font-semibold text-ed-ink">迁移前检查</p>
                <p className="mt-1 text-sm text-ed-ink-soft">{migrationStatusMessage(preview)}</p>
              </div>

              {selectable ? (
                <>
                  {requiresManualAccountConfirmation ? (
                    <div className="rounded-lg border border-ed-warning/40 bg-ed-warning-soft px-3 py-3 text-sm text-ed-warning">
                      未找到与旧直播间和账号名称完全一致的自动匹配。请根据来源连接手动确认目标全局账号；系统不会自动合并。
                    </div>
                  ) : null}
                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-ed-ink">目标全局账号</span>
                    <select
                      value={selectedAccountId}
                      onChange={(event) => setSelectedAccountId(event.target.value)}
                      className="h-11 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                    >
                      <option value="">请选择全局账号</option>
                      {candidates.map((candidate) => (
                        <option key={candidate.accountId} value={candidate.accountId}>
                          {candidate.displayName} · ID {candidate.accountId}
                        </option>
                      ))}
                    </select>
                    <span className="mt-1.5 block text-xs text-ed-muted">
                      候选仅供确认，系统不会按同名自动合并。
                    </span>
                  </label>
                </>
              ) : null}

              {preview.status === "ready" && !candidates.length ? (
                <div className="rounded-lg border border-ed-warning/40 bg-ed-warning-soft px-3 py-3 text-sm text-ed-warning">
                  账号管理中暂无已确认的全局账号。请先确认账号，再重新预览。
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t border-ed-border px-5 py-4">
          <button
            type="button"
            disabled={applying}
            onClick={onClose}
            className="rounded-lg border border-ed-border px-4 py-2 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft disabled:opacity-60"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!selectable || !selectedCandidate || applying}
            className="inline-flex items-center gap-2 rounded-lg bg-ed-primary px-4 py-2 text-sm font-semibold text-ed-background hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {applying ? "迁移中…" : "确认迁移"}
          </button>
        </footer>
      </form>
    </div>
  );
}
