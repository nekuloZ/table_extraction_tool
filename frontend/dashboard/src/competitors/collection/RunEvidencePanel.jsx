import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileSearch,
  History,
  Loader2,
  Play,
  RefreshCcw,
} from "lucide-react";
import { api } from "@/api";
import { StatusPill } from "../../components/StatusPill";
import {
  COLLECTION_INPUT_CLASS,
  EmptyPanel,
  SectionTitle,
  SecondaryButton,
  formatCollectionTime,
} from "./collectionUi";
import {
  collectionProjectionLabel,
  collectionProjectionTone,
  collectionClassificationLabel,
  collectionRunEventLabel,
  collectionRunEventTone,
  collectionRunLabel,
  collectionRunSlaPresentation,
  collectionRunOutcomeLabel,
  collectionRunOutcomeTone,
  collectionRunTone,
  collectionRunResultPresentation,
} from "./collectionModel";

const EMPTY_TARGETS = [];
const EVENTS_PAGE_SIZE = 20;
const RUNS_PAGE_SIZE = 20;

function dashboardTargets(response) {
  return Array.isArray(response?.data?.targets) ? response.data.targets : [];
}

function runTime(run) {
  return run?.finishedAt || run?.scheduledFor || run?.createdAt || null;
}

export function RunEvidencePanel({ initialTargetId = "" }) {
  const [targets, setTargets] = useState(EMPTY_TARGETS);
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [selectedRunId, setSelectedRunId] = useState(null);
  const [manualRunning, setManualRunning] = useState(false);
  const [projectionRetryingRunId, setProjectionRetryingRunId] = useState(null);
  const [events, setEvents] = useState([]);
  const [eventsCursor, setEventsCursor] = useState(null);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState("");
  const [runsCursor, setRunsCursor] = useState(null);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState("");

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    try {
      const response = await api.get("/api/competitors/collection/dashboard");
      setTargets(dashboardTargets(response));
      setError("");
    } catch (loadError) {
      setError(loadError?.message || "运行证据总览读取失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadTargetRuns = useCallback(async (targetId, { cursor = null, append = false } = {}) => {
    if (!targetId) return;
    setRunsLoading(true);
    setRunsError("");
    try {
      const query = "limit=" + RUNS_PAGE_SIZE + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
      const response = await api.get("/api/competitors/collection/targets/" + encodeURIComponent(targetId) + "/runs?" + query);
      const data = response?.data || {};
      const page = Array.isArray(data.runs) ? data.runs : [];
      setRuns((current) => (append ? [...current, ...page] : page));
      setRunsCursor(data.nextCursor || null);
    } catch (runsLoadError) {
      setRunsError(runsLoadError?.message || "任务列表读取失败");
    } finally {
      setRunsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selectTarget = useCallback((targetId) => {
    if (!targetId) return;
    setSelectedTargetId(String(targetId));
    setRuns([]);
    setRunsCursor(null);
    setRunsError("");
    setSelectedRunId(null);
    setEvents([]);
    setEventsCursor(null);
    loadTargetRuns(targetId);
  }, [loadTargetRuns]);

  useEffect(() => {
    const preferredTargetId = initialTargetId && targets.some((target) => String(target.id) === String(initialTargetId))
      ? String(initialTargetId)
      : (targets.some((target) => String(target.id) === String(selectedTargetId)) ? selectedTargetId : targets[0]?.id);
    if (!preferredTargetId || String(preferredTargetId) === String(selectedTargetId)) return;
    selectTarget(preferredTargetId);
  }, [initialTargetId, loadTargetRuns, selectTarget, selectedTargetId, targets]);

  const selectedTarget = useMemo(
    () => targets.find((target) => String(target.id) === String(selectedTargetId)) || targets[0] || null,
    [targets, selectedTargetId]
  );
  const targetRuns = useMemo(() => {
    if (!selectedTarget) return [];
    return [...runs]
      .sort((left, right) => new Date(runTime(right) || 0) - new Date(runTime(left) || 0));
  }, [runs, selectedTarget]);
  const selectedRun = useMemo(
    () => targetRuns.find((run) => Number(run.id) === Number(selectedRunId)) || null,
    [targetRuns, selectedRunId]
  );

  const loadEvents = useCallback(async (runId, { cursor = null, append = false } = {}) => {
    if (!runId) return;
    setEventsLoading(true);
    setEventsError("");
    try {
      const query = "runId=" + encodeURIComponent(runId) + "&limit=" + EVENTS_PAGE_SIZE + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
      const response = await api.get("/api/competitors/collection/events?" + query);
      const data = response?.data || {};
      const page = Array.isArray(data.events) ? data.events : [];
      setEvents((current) => (append ? [...current, ...page] : page));
      setEventsCursor(data.nextCursor || null);
    } catch (eventsLoadError) {
      setEventsError(eventsLoadError?.message || "事件时间线读取失败");
    } finally {
      setEventsLoading(false);
    }
  }, []);

  const selectRun = (run) => {
    setSelectedRunId(run.id);
    setEvents([]);
    setEventsCursor(null);
    loadEvents(run.id);
  };

  const createManualRun = async () => {
    if (!selectedTarget) return;
    if (!window.confirm("现在为抖音号「" + selectedTarget.douyinAccountId + "」创建一次手动补抓？这不会覆盖每日定时记录。")) return;
    try {
      setManualRunning(true);
      setNotice("");
      await api.post("/api/competitors/collection/targets/" + selectedTarget.id + "/manual-runs", {});
      setNotice("已创建手动补抓任务，终端会在可用时领取。");
      await load({ quiet: true });
      await loadTargetRuns(selectedTarget.id);
    } catch (runError) {
      setError(runError?.message || "创建手动补抓任务失败");
    } finally {
      setManualRunning(false);
    }
  };

  const retryProjection = async () => {
    if (!selectedRun || selectedRun.projectionStatus !== "failed") return;
    try {
      setProjectionRetryingRunId(selectedRun.id);
      setError("");
      setNotice("");
      const response = await api.post("/api/competitors/collection/runs/" + selectedRun.id + "/retry-projection", {});
      const updatedRun = response?.data || null;
      if (updatedRun?.id) {
        setRuns((current) => current.map((run) => Number(run.id) === Number(updatedRun.id) ? updatedRun : run));
      }
      setNotice(updatedRun?.projectionStatus === "succeeded"
        ? "资料库投影已重试并完成。"
        : "资料库投影暂未完成，系统会按冷却时间继续修复。");
      await loadEvents(selectedRun.id);
    } catch (retryError) {
      setError(retryError?.message || "重试资料库投影失败");
    } finally {
      setProjectionRetryingRunId(null);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <SectionTitle
          icon={FileSearch}
          title="运行证据"
          description="选择一个同行目标查看任务列表；选中任务后展开事件时间线，确认 records / no_data / blocked 的业务结果。"
          action={<SecondaryButton onClick={() => load({ quiet: true })} disabled={refreshing}>{refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新</SecondaryButton>}
        />
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <label className="block text-sm font-semibold text-ed-ink" htmlFor="run-evidence-target">同行目标</label>
            <select
              id="run-evidence-target"
              value={selectedTarget ? String(selectedTarget.id) : ""}
              onChange={(event) => selectTarget(event.target.value)}
              className={COLLECTION_INPUT_CLASS}
            >
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.douyinAccountId}（{collectionClassificationLabel(target)}）
                </option>
              ))}
            </select>
            {selectedTarget ? (
              <p className="mt-1 text-xs leading-5 text-ed-muted">
                {collectionClassificationLabel(selectedTarget)} · 会话 {selectedTarget.collectionSessionLabel || "未绑定"}
              </p>
            ) : null}
          </div>
          {selectedTarget ? (
            <SecondaryButton onClick={createManualRun} disabled={manualRunning}>
              {manualRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}手动补抓
            </SecondaryButton>
          ) : null}
        </div>
      </section>

      {notice || error ? (
        <div className={"flex items-start gap-2 rounded-lg border px-3 py-2 text-sm " + (error ? "border-ed-warning bg-ed-warning-soft text-ed-warning" : "border-ed-success bg-ed-success-soft text-ed-success")}>
          {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}<span>{error || notice}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-ed-border bg-ed-surface py-12 text-sm text-ed-muted">
          <Loader2 className="h-4 w-4 animate-spin" />正在加载运行证据…
        </div>
      ) : null}

      {!loading && !targets.length ? (
        <EmptyPanel title="还没有同行目标" description="先在“同行目标配置”面添加同行，之后这里可以查看每个目标的任务与事件证据。" />
      ) : null}

      {!loading && selectedTarget ? (
        <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
          <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5" aria-label="任务列表">
            <SectionTitle
              icon={History}
              title={selectedTarget.douyinAccountId + " 的任务"}
              description="定时与手动任务按时间倒序；点击一行查看该任务的事件时间线。"
              action={<StatusPill tone="neutral">{targetRuns.length} 条</StatusPill>}
            />
            <div className="mt-4 space-y-2">
              {targetRuns.map((run) => {
                const selected = Number(run.id) === Number(selectedRunId);
                const result = collectionRunResultPresentation(run);
                const sla = collectionRunSlaPresentation(run);
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => selectRun(run)}
                    aria-pressed={selected}
                    className={"w-full rounded-lg border p-3 text-left transition " + (selected ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border hover:bg-ed-surface-soft")}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ed-ink">任务 #{run.id}</span>
                      <StatusPill tone={collectionRunTone(run.status)}>{collectionRunLabel(run.status)}</StatusPill>
                      <StatusPill tone={collectionRunOutcomeTone(run.outcome, run.snapshotState)}>{collectionRunOutcomeLabel(run.outcome, run.snapshotState)}</StatusPill>
                      {run.projectionStatus ? <StatusPill tone={collectionProjectionTone(run.projectionStatus)}>{collectionProjectionLabel(run.projectionStatus)}</StatusPill> : null}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-ed-muted">
                      {run.triggerType === "manual" ? "手动补抓" : "每日定时"} · {formatCollectionTime(runTime(run))}
                    </p>
                    {sla ? <p className="mt-1 text-xs leading-5 text-ed-muted"><span className="font-semibold">{sla.title}：</span>{sla.deadlineAt ? formatCollectionTime(sla.deadlineAt) + " 前；" : ""}{sla.detail}</p> : null}
                    {result ? <p className={(result.tone === "danger" ? "text-ed-danger" : result.tone === "warning" ? "text-ed-warning" : "text-ed-muted") + " mt-1 break-words text-xs leading-5"}><span className="font-semibold">{result.title}：</span>{result.detail}</p> : null}
                  </button>
                );
              })}
              {!targetRuns.length ? (
                runsLoading ? null : <EmptyPanel title="该目标尚无任务" description="每日定时窗口会生成任务，也可以先发起一次手动补抓。" />
              ) : null}
            </div>
            {runsLoading ? (
              <div className="mt-3 flex items-center justify-center gap-2 text-sm text-ed-muted"><Loader2 className="h-4 w-4 animate-spin" />正在读取任务…</div>
            ) : null}
            {runsError ? <p role="alert" className="mt-3 rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{runsError}</p> : null}
            {runsCursor ? (
              <div className="mt-4 flex justify-center">
                <SecondaryButton onClick={() => loadTargetRuns(selectedTarget.id, { cursor: runsCursor, append: true })} disabled={runsLoading}>
                  {runsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <History className="h-4 w-4" />}加载更多任务
                </SecondaryButton>
              </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5 xl:sticky xl:top-4" aria-label="事件时间线">
            <SectionTitle
              icon={FileSearch}
              title={selectedRun ? "任务 #" + selectedRun.id + " 事件时间线" : "事件时间线"}
              description="按时间顺序还原领取、打开页面、插件接入、采集、回传与投影全过程。"
              action={selectedRun?.projectionStatus === "failed" ? (
                <SecondaryButton onClick={retryProjection} disabled={projectionRetryingRunId === selectedRun.id}>
                  {projectionRetryingRunId === selectedRun.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}重试入库
                </SecondaryButton>
              ) : (eventsCursor ? <StatusPill tone="info">还有更多</StatusPill> : null)}
            />
            {!selectedRun ? (
              <div className="mt-4"><EmptyPanel title="先选择一个任务" description="点击左侧任务行后，这里会显示该任务的完整事件时间线。" /></div>
            ) : (
              <div className="mt-4">
                <ol className="space-y-2">
                  {events.map((event) => (
                    <li key={event.id} className="rounded-lg border border-ed-border px-3 py-2 text-sm">
                      {(() => {
                        const result = event.errorCode ? collectionRunResultPresentation({ outcome: event.outcome, errorCode: event.errorCode, snapshotState: event.payload?.snapshotState }) : null;
                        return <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-ed-muted">{formatCollectionTime(event.occurredAt)}</span>
                        <StatusPill tone={collectionRunEventTone(event.eventType)}>{collectionRunEventLabel(event.eventType)}</StatusPill>
                        {event.outcome ? <span className="text-xs text-ed-muted">{collectionRunOutcomeLabel(event.outcome, event.payload?.snapshotState)}</span> : null}
                      </div>
                      {result ? <p className="mt-1 text-xs leading-5 text-ed-muted" title={event.errorCode}>{result.title}：{result.detail}</p> : null}
                        </>;
                      })()}
                    </li>
                  ))}
                </ol>
                {eventsLoading ? (
                  <div className="mt-3 flex items-center justify-center gap-2 text-sm text-ed-muted"><Loader2 className="h-4 w-4 animate-spin" />正在读取事件…</div>
                ) : null}
                {eventsError ? <p role="alert" className="mt-3 rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{eventsError}</p> : null}
                {!eventsLoading && !events.length && !eventsError ? (
                  <div className="mt-2"><EmptyPanel title="该任务暂无事件" description="任务事件会在领取、执行与回传时追加。" /></div>
                ) : null}
                {eventsCursor ? (
                  <div className="mt-4 flex justify-center">
                    <SecondaryButton onClick={() => loadEvents(selectedRun.id, { cursor: eventsCursor, append: true })} disabled={eventsLoading}>
                      {eventsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <History className="h-4 w-4" />}加载更多
                    </SecondaryButton>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
