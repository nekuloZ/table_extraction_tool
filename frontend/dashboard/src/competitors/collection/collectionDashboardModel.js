import {
  collectionRunLabel,
  collectionRunProgressLabel,
  collectionRunResultPresentation,
  collectionRunSlaPresentation,
  collectionRunTone,
  collectionSessionLabel,
  collectionTargetKindLabel,
} from "./collectionPresentation.js";
import {
  collectionClassificationLabel,
  filterCollectionSessions,
  isCollectionSessionReady,
} from "./collectionTargetDraft.js";

export function shanghaiBusinessDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return value.year + "-" + value.month + "-" + value.day;
}

export function buildCollectionSummary({ targets = [], runs = [], sessions = [], health = null, now = new Date() } = {}) {
  const businessDate = shanghaiBusinessDate(now);
  const dashboardHealthAvailable = Array.isArray(health?.targets);
  const todayRuns = dashboardHealthAvailable
    ? health.targets
    : runs.filter((run) => run.triggerType === "scheduled" && run.businessDate === businessDate);
  const fallbackScheduledDone = todayRuns.filter((run) => run.status === "succeeded" || run.state === "succeeded").length;
  const fallbackNeedsAttention = todayRuns.filter((run) => {
    if (run.projectionStatus === "failed") return true;
    const status = run.status || run.state;
    if (!["failed", "login_required", "paused_for_login", "missed", "missing", "needs_login", "needs_upgrade"].includes(status)) return false;
    const currentSession = sessions.find((session) => Number(session?.id) === Number(run?.collectionSessionId));
    return !(["login_required", "paused_for_login", "needs_login"].includes(status) && currentSession?.status === "ready");
  }).length;
  const scheduledDone = dashboardHealthAvailable ? Number(health?.counts?.succeeded || 0) : fallbackScheduledDone;
  const needsAttention = Number.isFinite(Number(health?.attentionTargetCount))
    ? Number(health.attentionTargetCount)
    : fallbackNeedsAttention;
  const latestRun = [...runs].sort((left, right) => timeValue(right?.finishedAt || right?.scheduledFor || right?.createdAt) - timeValue(left?.finishedAt || left?.scheduledFor || left?.createdAt))[0] || null;
  return { targetCount: targets.length, todayRuns, scheduledDone, needsAttention, latestRun, healthCounts: health?.counts || {} };
}

export function buildCollectionReadiness({ sessions = [], targets = [], runs = [], health = null, now = new Date() } = {}) {
  const collectionSessions = filterCollectionSessions(sessions);
  const summary = buildCollectionSummary({ targets, runs, sessions, health, now });
  if (!collectionSessions.length) return { key: "needs_session", tone: "warning", title: "还差已登录抖店会话", detail: "请在采集电脑的采集终端创建独立会话并手动登录抖店；终端会自动确认。", primaryAction: "show_sessions", primaryLabel: "查看会话指引", summary, collectionSessions };
  if (!targets.length) return { key: "ready_to_add", tone: "info", title: "可以开始添加同行", detail: "输入抖音号后选择目标类型、已确认会话及其可用的平台类目。", primaryAction: "focus_add", primaryLabel: "添加同行", summary, collectionSessions };
  if (summary.needsAttention) return { key: "needs_attention", tone: "warning", title: summary.needsAttention + " 个目标需要处理", detail: "请优先处理需要登录、采集失败、超时或资料库投影失败的每日任务。", primaryAction: "show_attention", primaryLabel: "查看待处理", summary, collectionSessions };
  if (!summary.todayRuns.length) return { key: "waiting_schedule", tone: "info", title: "等待今日 12:00 计划生成", detail: "已有同行目标和抖店会话，系统会在上海时间 12:00 保存最新历史列表。", primaryAction: "focus_add", primaryLabel: "继续添加同行", summary, collectionSessions };
  return { key: "completed", tone: "success", title: "今日定时采集已完成", detail: "页面证据已回传；资料库是否已完成投影请查看每条任务的入库状态。", primaryAction: "focus_add", primaryLabel: "添加同行", summary, collectionSessions };
}

function timeValue(value) {
  const timestamp = new Date(value || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function latestRunForTarget(targetId, runs = []) {
  return runs
    .filter((run) => Number(run?.watchTargetId) === Number(targetId))
    .sort((left, right) => timeValue(right?.finishedAt || right?.scheduledFor || right?.createdAt) - timeValue(left?.finishedAt || left?.scheduledFor || left?.createdAt))[0] || null;
}

function sessionForTarget(target, sessions) {
  return sessions.find((session) => Number(session?.id) === Number(target?.collectionSessionId)) || null;
}

function sessionHealth(session) {
  if (!session) return { key: "session_missing", label: "会话需重新绑定", ready: false };
  if (typeof session.canRequestCollection === "boolean") {
    if (!session.canRequestCollection) return { key: session.status, label: collectionSessionLabel(session.status), ready: false, session };
    const online = session.connection?.online === true;
    return { key: online ? "ready" : "offline", label: online ? "终端在线" : "终端离线", ready: true, session };
  }
  if (!isCollectionSessionReady(session)) return { key: session.status || "session_missing", label: collectionSessionLabel(session.status), ready: false, session };
  return { key: "ready", label: "可执行", ready: true, session };
}

function resultRecordCount(run) {
  const snapshot = run?.resultSnapshot || {};
  const candidates = [snapshot.recordCount, snapshot.records?.length, snapshot.items?.length, snapshot.rows?.length, snapshot.history?.rowCount];
  const value = candidates.find((item) => Number.isFinite(Number(item)));
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function targetAction(latestRun, session, target) {
  if (!session.ready) return { key: "session", label: "处理会话", reason: session.label, priority: 0 };
  if (!target?.platformCategoryPath?.leafId) return { key: "edit", label: "补齐品类", reason: "待补平台类目", priority: 1 };
  if (latestRun?.status === "succeeded" && latestRun?.projectionStatus === "failed") return { key: "evidence", label: "处理入库失败", reason: "资料库投影失败", priority: 2 };
  if (["login_required", "paused_for_login"].includes(latestRun?.status)) return { key: "manual", label: "立即采集", reason: "上次检测到登录页；可补抓，登录是否恢复由本次执行确认", priority: 2 };
  if (["failed", "missed"].includes(latestRun?.status)) return { key: "manual", label: "立即采集", reason: collectionRunLabel(latestRun.status), priority: 2 };
  return { key: "manual", label: "发布补抓", reason: latestRun ? "可发布补抓" : "尚无采集记录", priority: 3 };
}

export function buildCollectionTargetRows({ targets = [], runs = [], sessions = [] } = {}) {
  const collectionSessions = filterCollectionSessions(sessions);
  return targets.map((target) => {
    const latestRun = latestRunForTarget(target.id, runs);
    const session = sessionHealth(sessionForTarget(target, collectionSessions));
    const action = targetAction(latestRun, session, target);
    const recordCount = resultRecordCount(latestRun);
    const lastRunAt = latestRun?.finishedAt || latestRun?.capturedAt || latestRun?.scheduledFor || latestRun?.createdAt || null;
    const activeProgress = latestRun && ["claimed", "running"].includes(latestRun.status)
      ? collectionRunProgressLabel(latestRun.progress)
      : "";
    return {
      rowKey: "target-" + target.id,
      target,
      targetLabel: target.douyinAccountId,
      targetKindLabel: collectionTargetKindLabel(target.targetKind),
      ruleLabel: collectionClassificationLabel(target),
      classificationLabel: collectionClassificationLabel(target),
      sessionLabel: session.session?.label || target.collectionSessionLabel || "未绑定会话",
      sessionHealthLabel: session.label,
      sessionHealthKey: session.key,
      sessionLastReceivedAt: session.session?.connection?.lastReceivedAt || null,
      latestRun,
      latestRunLabel: latestRun ? collectionRunLabel(latestRun.status) : "尚无任务记录",
      latestRunTone: latestRun ? collectionRunTone(latestRun.status) : "muted",
      latestRunSla: collectionRunSlaPresentation(latestRun),
      lastRunAt,
      recordCount,
      nextLabel: activeProgress || action.reason,
      action,
      attentionRank: action.priority,
      detailRows: latestRun ? [{
        rowKey: "target-" + target.id + "-run-" + latestRun.id,
        isEvidence: true,
        targetLabel: "任务 #" + latestRun.id,
        sessionLabel: target.collectionSessionLabel || "同行采集会话",
        latestLabel: [latestRun.claimedAt ? "领取 " + latestRun.claimedAt : "未领取", latestRun.finishedAt ? "完成 " + latestRun.finishedAt : "未完成", recordCount === null ? "未返回条数" : "入库 " + recordCount + " 条"].join(" · "),
        nextLabel: collectionRunResultPresentation(latestRun)?.detail || "本次任务没有额外诊断信息",
      }] : [],
    };
  });
}

export function sortCollectionTargetRows(rows = [], sortKey = "attentionRank", sortDirection = "asc") {
  const direction = sortDirection === "desc" ? -1 : 1;
  return [...rows].sort((left, right) => {
    const leftValue = left?.[sortKey];
    const rightValue = right?.[sortKey];
    if (typeof leftValue === "number" || typeof rightValue === "number") return (Number(leftValue || 0) - Number(rightValue || 0)) * direction;
    return String(leftValue || "").localeCompare(String(rightValue || ""), "zh-CN") * direction;
  });
}
