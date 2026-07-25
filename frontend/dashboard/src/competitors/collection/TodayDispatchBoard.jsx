import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  History,
  Loader2,
  Monitor,
  Play,
  RefreshCcw,
} from "lucide-react";
import { api } from "@/api";
import { StatusPill } from "../../components/StatusPill";
import {
  EmptyPanel,
  SectionTitle,
  SecondaryButton,
  formatCollectionTime,
} from "./collectionUi";
import {
  collectionAttentionReasonLabel,
  collectionRecoveryActionLabel,
  collectionRunEventLabel,
  collectionRunEventTone,
  collectionSessionLabel,
} from "./collectionModel";

// 有活动队列时 10 秒一轮询；静默时 60 秒。revision 未变则跳过重渲染。
const DISPATCH_POLL_ACTIVE_MS = 10_000;
const DISPATCH_POLL_IDLE_MS = 60_000;

function OverviewStat({ label, value, hint }) {
  return (
    <div className="px-0 py-3 sm:px-3">
      <p className="text-xs font-semibold text-ed-muted">{label}</p>
      <p className="mt-1 text-lg font-bold text-ed-ink">{value}</p>
      <p className="mt-1 text-xs text-ed-muted">{hint}</p>
    </div>
  );
}

export function TodayDispatchBoard() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [manualTargetId, setManualTargetId] = useState(null);
  const revisionRef = useRef("");
  const mountedRef = useRef(true);

  const load = useCallback(async ({ force = false, quiet = false } = {}) => {
    if (!quiet) setRefreshing(true);
    try {
      const response = await api.get("/api/competitors/collection/dashboard");
      if (!mountedRef.current) return;
      const next = response?.data || null;
      // revision 是读模型唯一一致性标识：未变化时不触发重渲染（设计 §5.2）。
      if (!force && next?.revision && next.revision === revisionRef.current) return;
      if (next?.revision) revisionRef.current = next.revision;
      setDashboard(next);
      setError("");
    } catch (loadError) {
      if (mountedRef.current) setError(loadError?.message || "今日调度台暂时不可用");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load();
    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  const hasActiveQueue = Boolean(
    dashboard?.queueBySession?.some((session) => Number(session?.queuedCount) > 0)
  );

  useEffect(() => {
    const delay = hasActiveQueue ? DISPATCH_POLL_ACTIVE_MS : DISPATCH_POLL_IDLE_MS;
    const timer = window.setTimeout(() => load({ quiet: true }), delay);
    return () => window.clearTimeout(timer);
  }, [dashboard, hasActiveQueue, load]);

  const createManualRun = async (item) => {
    if (!window.confirm("现在为抖音号「" + item.douyinAccountId + "」创建一次手动补抓？这不会覆盖每日定时记录。")) return;
    try {
      setManualTargetId(item.watchTargetId);
      setNotice("");
      await api.post("/api/competitors/collection/targets/" + item.watchTargetId + "/manual-runs", {});
      setNotice("已创建手动补抓任务，终端会在可用时领取。");
      await load({ force: true, quiet: true });
    } catch (runError) {
      setError(runError?.message || "创建手动补抓任务失败");
    } finally {
      setManualTargetId(null);
    }
  };

  const counts = dashboard?.today?.counts || {};
  const schedule = dashboard?.schedule || { start: "12:00", end: "12:15", label: "12:00–12:15", timeZone: "Asia/Shanghai" };
  const blockedCount = ["failed", "missed", "needs_login", "login_required", "blocked", "projection_failed"]
    .reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const overviewStats = [
    { key: "succeeded", label: "已完成", value: Number(counts.succeeded) || 0, hint: "今日定时已取得证据" },
    { key: "no_data", label: "no_data", value: Number(counts.no_data) || 0, hint: "平台正常响应暂无数据" },
    { key: "blocked", label: "阻塞", value: blockedCount, hint: "失败、超时或需登录" },
    { key: "pending", label: "队列中", value: Number(counts.pending) || 0, hint: "等待终端领取执行" },
  ];
  const attention = dashboard?.attention || [];
  const queueBySession = dashboard?.queueBySession || [];
  const recentEvents = dashboard?.recentEvents || [];

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-ed-ink">今日调度台</h2>
              {attention.length ? <StatusPill tone="warning">{attention.length} 项需处理</StatusPill> : <StatusPill tone="success">无待处理</StatusPill>}
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ed-muted">
              每日采集窗口 {schedule.label}（{schedule.timeZone || "Asia/Shanghai"}）· 业务日期 {dashboard?.businessDate || "—"} · 数据更新于 {formatCollectionTime(dashboard?.computedAt)}
            </p>
          </div>
          <SecondaryButton onClick={() => load({ force: true })} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新
          </SecondaryButton>
        </div>
        <div className="mt-5 grid divide-y divide-ed-border border-y border-ed-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {overviewStats.map((stat) => <OverviewStat key={stat.key} label={stat.label} value={stat.value} hint={stat.hint} />)}
        </div>
      </section>

      {notice || error ? (
        <div className={"flex items-start gap-2 rounded-lg border px-3 py-2 text-sm " + (error ? "border-ed-warning bg-ed-warning-soft text-ed-warning" : "border-ed-success bg-ed-success-soft text-ed-success")}>
          {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}<span>{error || notice}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-ed-border bg-ed-surface py-12 text-sm text-ed-muted">
          <Loader2 className="h-4 w-4 animate-spin" />正在加载今日调度…
        </div>
      ) : null}

      {!loading && dashboard ? (
        <>
          <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5" aria-label="需处理">
            <SectionTitle
              icon={AlertCircle}
              title="需处理"
              description="登录、失败、超时与投影问题置顶；目标类可直接手动补抓，会话类按恢复动作在采集电脑处理。"
              action={<StatusPill tone={attention.length ? "warning" : "success"}>{attention.length ? attention.length + " 项" : "全部正常"}</StatusPill>}
            />
            <div className="mt-4 space-y-3">
              {attention.length ? attention.map((item) => (
                <div key={item.kind + "-" + (item.sessionId || item.watchTargetId)} className="flex flex-col gap-3 rounded-lg border border-ed-border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-semibold text-ed-ink">{item.kind === "session" ? item.label : item.douyinAccountId}</p>
                      <StatusPill tone="neutral">{item.kind === "session" ? "会话" : "目标"}</StatusPill>
                      {item.kind === "session" ? (
                        <StatusPill tone="warning">{collectionRecoveryActionLabel(item.action?.action) || collectionAttentionReasonLabel(item.reason)}</StatusPill>
                      ) : (
                        <StatusPill tone={item.reason === "projection_failed" ? "danger" : "warning"}>{collectionAttentionReasonLabel(item.reason)}</StatusPill>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-ed-muted">
                      {item.kind === "session"
                        ? "会话 " + item.sessionId + " · " + collectionAttentionReasonLabel(item.reason) + (item.action?.diagnosticCode ? " · 诊断码：" + item.action.diagnosticCode : "")
                        : "目标 #" + item.watchTargetId + (item.runId ? " · 任务 #" + item.runId : " · 今日尚无任务")}
                    </p>
                  </div>
                  {item.kind === "target" ? (
                    <SecondaryButton onClick={() => createManualRun(item)} disabled={manualTargetId === item.watchTargetId}>
                      {manualTargetId === item.watchTargetId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}手动补抓
                    </SecondaryButton>
                  ) : null}
                </div>
              )) : (
                <EmptyPanel title="今日没有需处理项" description="所有会话可执行、所有目标均在窗口内完成或正常排队。" />
              )}
            </div>
          </section>

          <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5" aria-label="会话队列">
            <SectionTitle
              icon={Monitor}
              title="会话队列"
              description="每台采集电脑按队列顺序领取任务；预计完成时间与执行 SLA 同源。"
              action={<StatusPill tone="neutral">{queueBySession.length} 个会话</StatusPill>}
            />
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              {queueBySession.map((session) => (
                <div key={session.sessionId} className="rounded-lg border border-ed-border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ed-ink">{session.label}</p>
                      <p className="mt-1 text-xs text-ed-muted">{session.deviceLabel || "采集电脑"} · 队列 {session.queuedCount} 个{session.eta ? " · 预计全部完成 " + formatCollectionTime(session.eta) : ""}</p>
                    </div>
                    <StatusPill tone={session.status === "ready" ? "success" : "warning"}>{collectionSessionLabel(session.status)}</StatusPill>
                  </div>
                  {session.recovery ? (
                    <p className="mt-2 text-xs leading-5 text-ed-warning">恢复动作：{collectionRecoveryActionLabel(session.recovery.action) || "按会话指引处理"}{session.recovery.diagnosticCode ? " · 诊断码：" + session.recovery.diagnosticCode : ""}</p>
                  ) : null}
                  <div className="mt-3 space-y-2">
                    {session.queued?.length ? session.queued.map((queued) => (
                      <div key={queued.runId} className="flex items-center justify-between gap-3 rounded-lg bg-ed-surface-soft px-3 py-2 text-sm">
                        <span className="min-w-0 truncate text-ed-ink"><span className="font-semibold">第 {queued.position} 位</span> · {queued.douyinAccountId || "目标 #" + queued.watchTargetId}</span>
                        <span className="shrink-0 text-xs text-ed-muted">预计完成 {formatCollectionTime(queued.estimatedFinishAt)}</span>
                      </div>
                    )) : (
                      <p className="rounded-lg bg-ed-surface-soft px-3 py-2 text-center text-xs text-ed-muted">今日队列已清空</p>
                    )}
                  </div>
                </div>
              ))}
              {!queueBySession.length ? (
                <EmptyPanel title="暂时没有采集会话" description="在“同行目标配置”面绑定抖店同行采集会话后，这里会显示每个会话的队列。" />
              ) : null}
            </div>
          </section>

          <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5" aria-label="最近事件">
            <SectionTitle
              icon={History}
              title="最近事件流"
              description="与今日概览读同一 revision 的事件时间线，还原领取、采集、回传与投影过程。"
              action={<StatusPill tone="neutral">最近 {recentEvents.length} 条</StatusPill>}
            />
            <ol className="mt-4 space-y-2">
              {recentEvents.map((event) => (
                <li key={event.id} className="flex items-center gap-3 rounded-lg border border-ed-border px-3 py-2 text-sm">
                  <span className="shrink-0 text-xs text-ed-muted">{formatCollectionTime(event.occurredAt)}</span>
                  <StatusPill tone={collectionRunEventTone(event.eventType)}>{collectionRunEventLabel(event.eventType)}</StatusPill>
                  <span className="min-w-0 truncate text-xs text-ed-muted">
                    {event.runId ? "任务 #" + event.runId : ""}{event.targetId ? " · 目标 #" + event.targetId : ""}{event.collectionSessionId ? " · 会话 " + event.collectionSessionId : ""}{event.errorCode ? " · " + event.errorCode : ""}
                  </span>
                </li>
              ))}
              {!recentEvents.length ? (
                <EmptyPanel title="暂无事件" description="任务入队、领取、完成与投影事件会出现在这里。" />
              ) : null}
            </ol>
          </section>
        </>
      ) : null}
    </div>
  );
}
