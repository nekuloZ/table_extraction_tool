const { toShanghaiDate } = require("../db/time");
const {
  collectionScheduleWindow,
  normalizeText,
} = require("../domain/competitor-collection");
const {
  serializeCollectionRun,
  serializeCollectionSession,
  serializeDailyCollectionHealth,
  serializeWatchTarget,
} = require("./competitor-collection-service");

function rowText(row, snakeCase, camelCase = "") {
  const value = row?.[snakeCase] ?? (camelCase ? row?.[camelCase] : undefined);
  return value === undefined || value === null ? "" : String(value);
}

function rowNumber(row, snakeCase, camelCase = "") {
  const value = Number(row?.[snakeCase] ?? (camelCase ? row?.[camelCase] : undefined));
  return Number.isFinite(value) ? value : 0;
}

function timestamp(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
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

function buildDashboard({
  businessDate,
  health,
  targetRows = null,
  sessionRows,
  latestRunRows = [],
  queuedRunRows,
  revisionAt,
  computedAt,
  recentEvents = [],
}) {
  const targets = targetRows ? targetRows.map(serializeWatchTarget) : health.targets;
  // 正式 snapshot 返回 repository row；兼容分支则已经是 service DTO，避免
  // 二次 serialize 丢掉既有 recovery 语义并把 ready 会话误标为需处理。
  const sessions = sessionRows.map((row) => row?.recovery ? row : serializeCollectionSession(row));
  const latestRuns = latestRunRows.map(serializeCollectionRun);
  const queuedRuns = queuedRunRows.map(serializeCollectionRun);
  const latestRunByTarget = new Map(latestRuns.map((run) => [Number(run.watchTargetId), run]));
  const healthTargets = health.targets.map((target) => ({
    ...target,
    projectionStatus: latestRunByTarget.get(Number(target.watchTargetId))?.projectionStatus || target.projectionStatus || "",
  }));

  // 每会话队列：队位 + 预计完成（SLA 与预计完成同源，设计 §7）
  const queueBySession = sessions.map((session) => {
    const queued = queuedRuns
      .filter((run) => Number(run.collectionSessionId) === Number(session.id))
      .map((run, index) => ({
        runId: Number(run.id),
        watchTargetId: Number(run.watchTargetId),
        douyinAccountId: rowText(run.targetSnapshot, "douyinAccountId"),
        position: index + 1,
        queueEnteredAt: run.queueEnteredAt || null,
        executionSlaAt: run.executionSlaAt || null,
        estimatedFinishAt: run.executionSlaAt || null,
      }));
    return {
      // dashboard 同时供目标账本与会话选择器消费，必须保留完整的会话身份字段。
      // 仅返回 sessionId 会让前端把已就绪会话误判为“需重新绑定”。
      id: Number(session.id),
      sessionId: Number(session.id),
      label: session.label || session.containerLabel || `会话 ${session.id}`,
      status: session.status,
      deviceLabel: session.deviceLabel || "",
      containerId: session.containerId || "",
      readiness: session.readiness || null,
      canRequestCollection: session.canRequestCollection,
      connection: session.connection || null,
      queuedCount: queued.length,
      queued,
      eta: queued.length ? queued[queued.length - 1].estimatedFinishAt : null,
      recovery: sessionRecovery(session),
    };
  });

  const attentionTargets = healthTargets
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
    revision: timestamp(revisionAt),
    computedAt: timestamp(computedAt),
    businessDate,
    schedule: health.scheduleWindow || collectionScheduleWindow(),
    today: {
      counts: health.counts || {},
      manualCounts: health.manual?.counts || {},
      targets: healthTargets,
      attentionTargetCount: attentionTargets.length,
    },
    queueBySession,
    targets,
    latestRuns,
    attention,
    sessions: queueBySession.map(({ queued, ...card }) => card),
    recentEvents,
  };
}

// Dashboard 聚合读模型（目标架构 §5.2）：当前账本走同一 PostgreSQL snapshot；
// 历史 run/event 不进入该响应，必须按 targetId + cursor 单独读取。
function createCompetitorCollectionReadModel({ service, repository, now = () => new Date() } = {}) {
  if (!service) throw new Error("competitor collection read model requires service");
  if (!repository) throw new Error("competitor collection read model requires repository");

  return {
    async dashboard({ businessDate = toShanghaiDate(now()) } = {}) {
      if (typeof repository.readCollectionDashboard === "function") {
        const snapshot = await repository.readCollectionDashboard({ businessDate });
        const health = serializeDailyCollectionHealth({
          businessDate,
          rows: snapshot.health,
          manualRows: snapshot.manualCounts,
          computedAt: snapshot.computedAt,
        });
        return buildDashboard({
          businessDate,
          health,
          targetRows: snapshot.targets,
          sessionRows: snapshot.sessions,
          latestRunRows: snapshot.latestRuns,
          queuedRunRows: snapshot.queuedRuns,
          revisionAt: snapshot.revision,
          computedAt: snapshot.computedAt,
        });
      }

      // 兼容测试替身与滚动升级的旧 repository；正式 facade 必须实现上面的
      // 单快照读取，不能把此分支当成生产 dashboard 路径。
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
      return buildDashboard({
        businessDate,
        health,
        sessionRows: sessions,
        queuedRunRows: queuedRuns,
        revisionAt,
        computedAt: now(),
        recentEvents: recentEventsResult?.events || [],
      });
    },
  };
}

module.exports = {
  createCompetitorCollectionReadModel,
};
