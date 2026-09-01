import { useEffect, useState } from "react";
import { api } from "@/api";
import { addDays, shanghaiDate } from "@/lib/date";
import { scheduleRecovery } from "@/lib/api-recovery";

function createRequestId(action, recordId) {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid || `${action}-${recordId}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function statusLabel(status) {
  const labels = {
    pending: "待投递",
    sending: "投递中",
    sent: "已发送",
    partial: "部分完成",
    failed: "发送失败",
    unknown: "状态待确认",
  };
  return labels[status] || "待确认";
}

function statusClass(status) {
  if (status === "sent") return "text-ed-success";
  if (status === "failed" || status === "unknown") return "text-ed-danger";
  if (status === "partial") return "text-ed-warning";
  return "text-ed-info";
}

function deliveryLabel(delivery) {
  const send = statusLabel(delivery.sendStatus || delivery.status);
  const revoke = delivery.revokeStatus === "revoked" ? " · 已撤回" : "";
  return `${send}${revoke}`;
}

export function ScheduleShareRecordsDrawer({
  isOpen,
  activeRoom,
  activeRoomRecord,
  focusRecord,
  onClose,
}) {
  const [records, setRecords] = useState([]);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState("");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [revokeCandidate, setRevokeCandidate] = useState(null);
  const [confirmedMessagePresent, setConfirmedMessagePresent] = useState(false);

  const loadRecords = async () => {
    if (!activeRoomRecord?.slotIndex) return [];
    setLoading(true);
    setError("");
    try {
      const today = shanghaiDate();
      const result = await api.get(
        `/api/schedule-shares?roomId=${encodeURIComponent(activeRoomRecord.slotIndex)}&from=${encodeURIComponent(addDays(today, -29))}&to=${encodeURIComponent(addDays(today, 1))}`
      );
      const next = Array.isArray(result.data?.records) ? result.data.records : [];
      setRecords(next);
      return next;
    } catch (err) {
      setError(scheduleRecovery(err).message);
      return [];
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (recordId) => {
    if (!recordId) return;
    setActionLoading(`detail:${recordId}`);
    setError("");
    try {
      const result = await api.get(`/api/schedule-shares/${encodeURIComponent(recordId)}`);
      setDetail(result.data);
    } catch (err) {
      setError(scheduleRecovery(err).message);
    } finally {
      setActionLoading("");
    }
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    setDetail(null);
    setFeedback("");
    void loadRecords();
    return undefined;
  }, [isOpen, activeRoomRecord?.slotIndex]);

  useEffect(() => {
    if (!isOpen || !focusRecord?.id) return;
    setDetail(focusRecord);
    setRecords((current) => {
      const withoutFocused = current.filter((record) => record.id !== focusRecord.id);
      return [focusRecord, ...withoutFocused];
    });
  }, [isOpen, focusRecord]);

  const replaceDetail = async (result, message) => {
    setDetail(result);
    setRecords((current) => {
      const summary = current.find((record) => record.id === result.id);
      return [
        { ...summary, ...result },
        ...current.filter((record) => record.id !== result.id),
      ];
    });
    setFeedback(message);
    await loadRecords();
  };

  const retryFailed = async () => {
    if (!detail?.id || actionLoading) return;
    setActionLoading("retry");
    setError("");
    try {
      const result = await api.post(`/api/schedule-shares/${detail.id}/retry`, {
        requestId: createRequestId("retry", detail.id),
      });
      await replaceDetail(result.data, "已提交原快照的失败目标重试，请在此记录继续确认投递结果。");
    } catch (err) {
      setError(scheduleRecovery(err).message);
    } finally {
      setActionLoading("");
    }
  };

  const requestRevoke = (record) => {
    setRevokeCandidate(record);
    setConfirmedMessagePresent(false);
  };

  const confirmRevoke = async () => {
    if (!revokeCandidate?.id || actionLoading) return;
    setActionLoading("revoke");
    setError("");
    try {
      const result = await api.post(`/api/schedule-shares/${revokeCandidate.id}/revoke`, {
        requestId: createRequestId("revoke", revokeCandidate.id),
        confirmedMessagePresent,
      });
      await replaceDetail(result.data, "已提交撤回请求，请在此记录确认最终状态。");
      setRevokeCandidate(null);
    } catch (err) {
      setError(scheduleRecovery(err).message);
    } finally {
      setActionLoading("");
    }
  };

  if (!isOpen) return null;

  const canRetry = ["failed", "partial"].includes(detail?.status);
  const canRevoke = Boolean(
    detail?.deliveries?.some(
      (delivery) => delivery.messageId && delivery.revokeStatus !== "revoked"
    )
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25">
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-records-title"
        className="flex h-full w-full max-w-xl flex-col border-l border-ed-border bg-ed-surface shadow-xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-ed-border p-5">
          <div>
            <h2 id="share-records-title" className="text-base font-semibold text-ed-ink">
              发送记录
            </h2>
            <p className="mt-1 text-sm text-ed-muted">
              {activeRoom || "当前直播间"} · 近 30 天 · 发送群已脱敏
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            关闭
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[11rem_minmax(0,1fr)]">
          <section className="min-h-0 overflow-y-auto border-b border-ed-border p-3 md:border-b-0 md:border-r">
            <button
              type="button"
              onClick={() => void loadRecords()}
              disabled={loading}
              className="mb-2 w-full rounded-md border border-ed-border px-3 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft disabled:opacity-50"
            >
              {loading ? "刷新中…" : "刷新记录"}
            </button>
            {records.length === 0 && !loading ? (
              <p className="px-2 py-3 text-sm text-ed-muted">近 30 天暂无发送记录。</p>
            ) : (
              <div className="space-y-1">
                {records.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    onClick={() => void loadDetail(record.id)}
                    className={`w-full rounded-md px-3 py-2 text-left text-sm hover:bg-ed-surface-soft ${
                      detail?.id === record.id ? "bg-ed-surface-soft" : ""
                    }`}
                  >
                    <span className="block font-medium text-ed-ink">{record.scheduleDate}</span>
                    <span className={`mt-0.5 block text-xs ${statusClass(record.status)}`}>
                      {statusLabel(record.status)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="min-h-0 overflow-y-auto p-5">
            {error && <div role="alert" className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{error}</div>}
            {feedback && <div role="status" className="rounded-lg border border-ed-success/35 bg-ed-success-soft px-3 py-2 text-sm text-ed-success">{feedback}</div>}

            {!detail ? (
              <p className="text-sm text-ed-muted">选择一条记录查看快照、投递与撤回状态。</p>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-ed-muted">排班日期</span>
                    <span className="font-medium text-ed-ink">{detail.scheduleDate}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="text-ed-muted">状态</span>
                    <span className={`font-medium ${statusClass(detail.status)}`}>{statusLabel(detail.status)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="text-ed-muted">冻结版本</span>
                    <span className="text-right font-medium text-ed-ink">
                      {detail.sendConfigNameSnapshot
                        ? `配置「${detail.sendConfigNameSnapshot}」v${detail.sendConfigRevision}`
                        : `排班 v${detail.scopeGeneration} · 房间 v${detail.roomRevision}`}
                    </span>
                  </div>
                  {detail.sendConfigNameSnapshot && (
                    <div className="mt-2 flex items-start justify-between gap-3">
                      <span className="text-ed-muted">汇总直播间</span>
                      <span className="text-right font-medium text-ed-ink">
                        {(detail.scheduleSnapshot?.rooms || []).map((room) => room.roomName).join("、") || "-"}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-ed-ink">投递状态</h3>
                  <div className="mt-2 divide-y divide-ed-border rounded-lg border border-ed-border">
                    {(detail.deliveries || []).map((delivery) => (
                      <div key={delivery.id} className="px-3 py-2 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-ed-muted">目标 {delivery.attemptNo}</span>
                          <span className={statusClass(delivery.sendStatus || delivery.status)}>{deliveryLabel(delivery)}</span>
                        </div>
                        {delivery.error && <p className="mt-1 text-xs text-ed-danger">{delivery.error}</p>}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-ed-border pt-4">
                  {canRetry && (
                    <button type="button" onClick={() => void retryFailed()} disabled={Boolean(actionLoading)} className="rounded-md border border-ed-border px-3 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft disabled:opacity-50">
                      {actionLoading === "retry" ? "重试提交中…" : "重试失败目标"}
                    </button>
                  )}
                  {canRevoke && (
                    <button type="button" onClick={() => requestRevoke(detail)} disabled={Boolean(actionLoading)} className="rounded-md border border-ed-danger/45 px-3 py-2 text-sm text-ed-danger hover:bg-ed-danger-soft disabled:opacity-50">
                      发起撤回
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        {revokeCandidate && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/25 px-4">
            <div role="alertdialog" aria-modal="true" aria-labelledby="revoke-share-title" className="w-full max-w-sm rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl">
              <h3 id="revoke-share-title" className="text-base font-semibold text-ed-ink">确认发起撤回</h3>
              <p className="mt-2 text-sm text-ed-muted">撤回会以发送记录 #{revokeCandidate.id} 为边界，不会影响其他发送记录。</p>
              {revokeCandidate.status === "unknown" && (
                <label className="mt-3 flex items-start gap-2 text-sm text-ed-ink-soft">
                  <input type="checkbox" checked={confirmedMessagePresent} onChange={(event) => setConfirmedMessagePresent(event.target.checked)} className="mt-1" />
                  我已在飞书确认该消息仍存在，继续人工撤回。
                </label>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setRevokeCandidate(null)} disabled={actionLoading === "revoke"} className="rounded-md border border-ed-border px-3 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft">取消</button>
                <button type="button" onClick={() => void confirmRevoke()} disabled={actionLoading === "revoke" || (revokeCandidate.status === "unknown" && !confirmedMessagePresent)} className="rounded-md bg-ed-danger px-3 py-2 text-sm font-medium text-ed-surface disabled:opacity-50">{actionLoading === "revoke" ? "撤回提交中…" : "确认撤回"}</button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
