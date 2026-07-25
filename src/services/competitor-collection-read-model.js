const { toShanghaiDate } = require("../db/time");
const {
  collectionScheduleWindow,
  normalizeText,
} = require("../domain/competitor-collection");

function rowText(row, snakeCase, camelCase = "") {
  const value = row?.[snakeCase] ?? (camelCase ? row?.[camelCase] : undefined);
  return value === undefined || value === null ? "" : String(value);
}

function rowNumber(row, snakeCase, camelCase = "") {
  const value = Number(row?.[snakeCase] ?? (camelCase ? row?.[camelCase] : undefined));
  return Number.isFinite(value) ? value : 0;
}

function targetAttentionState(target) {
  const state = normalizeText(target.state);
  if (["failed", "missed", "login_required"].includes(state)) return state;
  if (normalizeText(target.projectionStatus) === "failed") return "projection_failed";
  return "";
}

// 会话恢复动作直接用 serializeCollectionSession 的 recovery（设计与实现同源）
function sessionRecovery(session) {
  const recovery = session?.recovery || {};
  if (!recovery.state || recovery.state === "READY") return null;
  return {
    state: recovery.state,
    action: recovery.action || "none",
    diagnosticCode: recovery.diagnosticCode || null,
  };
}

// Dashboard 聚合读模型（目标架构 §5.2）：
// 目标、会话卡、健康摘要与时间线读同一 revision，禁止浏览器端拼装出互相矛盾的状态。
function createCompetitorCollectionReadModel({ service, repository, now = () => new Date() } = {}) {
  if (!service) throw new Error("competitor collection read model requires service");
  if (!repository) throw new Error("competitor collection read model requires repository");

  return {
    async dashboard({ businessDate = toShanghaiDate(now()) } = {}) {
      const [health, sessions, queuedRuns, revisionAt, recentEventsResult] = await Promise.all([
        service.listDailyHealth({ businessDate }),
        service.listSessions(),
        typeof repository.listQueuedCollectionRuns === "function"
          ? repository.listQueuedCollectionRuns({})
          : Promise.resolve([]),
        typeof repository.collectionRevision === "function"
          ? repository.collectionRevision()
          : Promise.resolve(null),
        service.listRunEvents({ limit: 20 }),
      ]);

      // 每会话队列：队位 + 预计完成（SLA 与预计完成同源，设计 §7）
      const queueBySession = sessions.map((session) => {
        const queued = queuedRuns
          .filter((run) => rowNumber(run, "collection_session_id") === Number(session.id))
          .map((run, index) => ({
            runId: rowNumber(run, "id"),
            watchTargetId: rowNumber(run, "watch_target_id"),
            douyinAccountId: rowText(run.target_snapshot || {}, "douyinAccountId"),
            position: index + 1,
            queueEnteredAt: run.queue_entered_at || null,
            executionSlaAt: run.execution_sla_at || null,
            estimatedFinishAt: run.execution_sla_at || null,
          }));
        return {
          sessionId: Number(session.id),
          label: session.label || session.containerLabel || session.accessAccountName || `会话 ${session.id}`,
          status: session.status,
          deviceLabel: session.deviceLabel || "",
          queuedCount: queued.length,
          queued,
          eta: queued.length ? queued[queued.length - 1].estimatedFinishAt : null,
          recovery: sessionRecovery(session),
        };
      });

      // 需处理：失败/错过/需登录/投影失败的目标 + 不健康的会话
      const attentionTargets = health.targets
        .map((target) => ({ ...target, attention: targetAttentionState(target) }))
        .filter((target) => target.attention);
      const attentionSessions = queueBySession.filter((session) => session.recovery);
      const attention = [
        ...attentionSessions.map((session) => ({
          kind: "session",
          sessionId: session.sessionId,
          label: session.label,
          reason: session.status,
          action: session.recovery,
        })),
        ...attentionTargets.map((target) => ({
          kind: "target",
          watchTargetId: target.watchTargetId,
          douyinAccountId: target.douyinAccountId,
          reason: target.attention,
          runId: target.runId || null,
        })),
      ];

      return {
        revision: revisionAt ? new Date(revisionAt).toISOString() : null,
        computedAt: now().toISOString(),
        businessDate,
        schedule: health.scheduleWindow || collectionScheduleWindow(),
        today: {
          counts: health.counts || {},
          manualCounts: health.manual?.counts || {},
        },
        queueBySession,
        targets: health.targets,
        attention,
        sessions: queueBySession.map(({ queued, ...card }) => card),
        recentEvents: recentEventsResult?.events || [],
      };
    },
  };
}

module.exports = {
  createCompetitorCollectionReadModel,
};
