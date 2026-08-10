const RUN_LABELS = {
  queued: "等待采集",
  claimed: "采集中",
  retrying: "正在重试",
  succeeded: "采集完成",
  failed: "采集失败",
  login_required: "需要登录",
  paused_for_login: "等待重新登录",
  missed: "超时未执行",
};

const SESSION_LABELS = {
  ready: "可执行",
  offline: "终端离线",
  needs_login: "需要登录",
  unbound: "未绑定",
  disabled: "已停用",
};

const RECOVERY_PRESENTATION = {
  READY: { label: "可执行", detail: "会话已验证，可等待下一次定时采集。", actionLabel: "", tone: "success" },
  AUTH_REQUIRED: { label: "需要重新登录", detail: "请在指定采集电脑的采集终端登录抖店，终端会自动确认。", actionLabel: "查看登录恢复步骤", tone: "warning" },
  IDENTITY_MISMATCH: { label: "登录账号不匹配", detail: "请切换到绑定的抖店账号后重新验证，避免错账号采集。", actionLabel: "查看账号切换步骤", tone: "danger" },
  ACCESS_RESTRICTED: { label: "当前账号访问受限", detail: "登录不会解除限制，请查看受限原因或更换可用账号。", actionLabel: "查看受限原因", tone: "warning" },
  ROUTE_UNAVAILABLE: { label: "当前路径未开放", detail: "该会话仍保留；请检查目标类型、平台类目或平台能力。", actionLabel: "查看路径说明", tone: "warning" },
  OFFLINE: { label: "采集电脑离线", detail: "请确认指定采集电脑与终端在线后再刷新验证。", actionLabel: "查看终端检查步骤", tone: "warning" },
  VERSION_UNSUPPORTED: { label: "采集器需升级", detail: "请在指定采集电脑检查更新，完成后重新验证会话。", actionLabel: "查看终端更新步骤", tone: "warning" },
};

export const COLLECTION_TARGET_DRAFT_STORAGE_KEY =
  "table-extraction.competitor-collection-draft.v2";
const COLLECTION_TARGET_DRAFT_VERSION = 5;

function platformCategoryNodes(value = {}) {
  return Array.isArray(value?.nodes) ? value.nodes : [];
}

function legacyClassification(target = {}) {
  const industry = String(target.industry || "").trim();
  const primaryCategory = String(target.primaryCategory || "").trim();
  const subCategory = String(target.subCategory || "").trim();
  const values = [industry, primaryCategory, subCategory]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  if (!values.length) return "待归类";
  return industry ? values.join(" / ") : ["待归类", ...values].join(" / ");
}

export function collectionClassificationLabel(target = {}) {
  const names = platformCategoryNodes(target.platformCategoryPath)
    .map((node) => String(node?.name || "").trim())
    .filter(Boolean);
  return names.length ? names.join(" / ") : legacyClassification(target);
}

export function collectionCategoryOptions(catalog = {}) {
  const nodes = platformCategoryNodes(catalog);
  const byId = new Map(nodes.map((node) => [String(node?.id || ""), node]));
  const parentIds = new Set(nodes.map((node) => String(node?.parentId || "")).filter(Boolean));
  return nodes
    .filter((node) => node?.id && !parentIds.has(String(node.id)))
    .map((leaf) => {
      const path = [];
      const seen = new Set();
      let node = leaf;
      while (node?.id && !seen.has(String(node.id))) {
        path.unshift(node);
        seen.add(String(node.id));
        node = node.parentId ? byId.get(String(node.parentId)) : null;
      }
      return { leafId: String(leaf.id), label: path.map((item) => item.name).join(" / "), nodes: path };
    })
    .sort((left, right) => left.label.localeCompare(right.label, "zh-CN"));
}

export function platformCategoryPathFromLeaf(catalog = {}, leafId = "") {
  const option = collectionCategoryOptions(catalog).find((item) => item.leafId === String(leafId));
  if (!option) return null;
  return {
    catalogVersion: String(catalog.catalogVersion || ""),
    nodes: option.nodes.map((node) => ({ id: String(node.id), parentId: node.parentId ? String(node.parentId) : null, name: String(node.name), level: Number(node.level) })),
    leafId: option.leafId,
    // 会话目录接口的确认事实字段是 checkedAt；兼容旧草稿的 confirmedAt。
    confirmedAt: catalog.checkedAt || catalog.confirmedAt || "",
  };
}

// 编辑既有目标时，草稿可能来自早期接口，缺少确认时间。保存前按当前会话目录
// 重建路径，避免用户必须重新手动切换一次同一个类目。
export function refreshPlatformCategoryPath(path = null, catalog = {}) {
  const leafId = String(path?.leafId || "").trim();
  if (!leafId) return path;
  return platformCategoryPathFromLeaf(catalog, leafId) || path;
}

export function collectionTargetKindLabel(targetKind) {
  return targetKind === "enterprise" ? "企业号" : "达人号";
}

export function collectionRunLabel(status) {
  return RUN_LABELS[status] || status || "未知";
}

export function collectionRunTone(status) {
  if (status === "succeeded") return "success";
  if (["queued", "claimed", "retrying"].includes(status)) return "info";
  if (["login_required", "paused_for_login", "missed"].includes(status)) return "warning";
  if (status === "failed") return "danger";
  return "muted";
}

// executionSlaAt 是同一采集会话内按队位计算的执行截止，不是所有目标共用的 12:15 截止。
// 它只解释仍在执行链路中的 run；终态任务仍以实际 finishedAt 为准。
export function collectionRunSlaPresentation(run = {}) {
  if (!["queued", "claimed", "running", "retrying"].includes(String(run?.status || ""))) return null;
  const deadlineAt = run?.executionSlaAt || run?.execution_sla_at || null;
  if (!deadlineAt) {
    return {
      title: "会话队列",
      detail: "任务已入队，正在计算该会话的预计完成时间。",
      deadlineAt: null,
      tone: "info",
    };
  }
  return {
    title: "会话执行时限",
    detail: "按同一会话的排队顺序执行；超过时限仍未完成的每日任务会标记为“超时未执行”。",
    deadlineAt,
    tone: "info",
  };
}

export function collectionSessionLabel(status) {
  return SESSION_LABELS[status] || status || "未知";
}

export function collectionSessionRecovery(session = {}) {
  // `ready` 是终端最近一次验证的当前事实；不能被接口中的历史诊断覆盖。
  const status = String(session?.status || "").trim();
  const state = status === "ready"
    ? "READY"
    : String(session?.recovery?.state || "").trim().toUpperCase()
      || (status === "offline" ? "OFFLINE" : status === "needs_login" ? "AUTH_REQUIRED" : "READY");
  return { state, ...(RECOVERY_PRESENTATION[state] || RECOVERY_PRESENTATION.READY) };
}

// Web 只提供无密钥的恢复清单；登录、账号验证与更新校验都必须在绑定终端完成。
export function collectionSessionRecoverySteps(session = {}) {
  const recovery = collectionSessionRecovery(session);
  const device = String(session?.deviceLabel || session?.recovery?.terminal?.deviceLabel || "指定采集电脑").trim();
  const actionSteps = {
    AUTH_REQUIRED: ["在独立浏览器容器中重新登录抖店。", "保持终端运行，等待它自动确认会话。"],
    IDENTITY_MISMATCH: ["在独立浏览器容器中切换到正确的抖店账号。", "保持终端运行，等待它自动确认会话。"],
    ACCESS_RESTRICTED: ["核对平台给出的访问限制或账号权限提示。", "限制解除前不要反复登录；需要时在终端创建新的独立会话。"],
    ROUTE_UNAVAILABLE: ["核对目标类型、平台类目与平台当前可用路径。", "路径恢复后由终端下次校验确认。"],
    OFFLINE: ["启动采集终端，并确认网络与浏览器容器仍在运行。", "终端恢复心跳后刷新本页。"],
    VERSION_UNSUPPORTED: ["在采集电脑的终端执行检查更新。", "更新完成后重启终端，等待自动确认会话。"],
    READY: ["会话已可执行，无需额外恢复操作。"],
  };
  return [
    "确认正在操作「" + device + "」，不要在其他电脑或共享浏览器中登录。",
    ...(actionSteps[recovery.state] || actionSteps.READY),
    "返回本页点击“刷新状态”，确认状态变为“可执行”。",
  ];
}

// 管理器模型的执行进度阶段文案：与服务端 COLLECTION_RUN_PROGRESS_STAGES 词表一致。
const RUN_PROGRESS_LABELS = {
  claimed: "终端已领取，准备执行环境",
  environment_ready: "等待采集插件接入",
  dispatched: "采集插件执行中",
  capturing: "页面数据抓取中",
  reported: "结果已回传",
};

export function collectionRunProgressLabel(progress) {
  return RUN_PROGRESS_LABELS[progress] || "";
}

export function normalizeCategories(value) {
  const seen = new Set();
  return String(value || "")
    .split(/[\n,，]/)
    .map((item) => item.trim())
    .filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function filterCollectionSessions(sessions = []) {
  return sessions.filter((session) =>
    Number(session?.id) > 0 &&
    String(session?.containerId || "").trim()
  );
}

export function isCollectionSessionReady(session = {}) {
  return session?.status === "ready" && session?.readiness?.isReady !== false;
}

export function createCollectionTargetDraft(
  target = null,
  {
    douyinAccountId = "",
    name = "",
    targetKind = "creator",
    platformCategoryPath = null,
    analysisSegment = "",
    collectionSessionId = "",
  } = {}
) {
  const resolvedTargetKind = target?.targetKind || (targetKind === "enterprise" ? "enterprise" : "creator");
  return {
    id: target?.id || null,
    douyinAccountId: target?.canonicalPlatformUid || target?.douyinAccountId || String(douyinAccountId || "").trim(),
    name: target?.name || String(name || "").trim(),
    targetKind: resolvedTargetKind,
    platformCategoryPath: target?.platformCategoryPath || platformCategoryPath || null,
    analysisSegment: target?.analysisSegment || String(analysisSegment || "").trim(),
    collectionSessionId: target?.collectionSessionId
      ? String(target.collectionSessionId)
      : String(collectionSessionId || ""),
  };
}

function collectionTargetDraftPayload(draft = {}) {
  return {
    douyinAccountId: String(draft.douyinAccountId || "").trim(),
    name: String(draft.name || "").trim(),
    targetKind: draft.targetKind === "enterprise" ? "enterprise" : "creator",
    platformCategoryPath: draft.platformCategoryPath && typeof draft.platformCategoryPath === "object" ? draft.platformCategoryPath : null,
    analysisSegment: String(draft.analysisSegment || "").trim(),
    collectionSessionId: String(draft.collectionSessionId || "").trim(),
  };
}

function removeStoredTargetDraft(storage) {
  try {
    storage?.removeItem?.(COLLECTION_TARGET_DRAFT_STORAGE_KEY);
  } catch {
    // 浏览器隐私模式不应阻断未提交草稿。
  }
}

export function readCollectionTargetDraft(storage) {
  try {
    const raw = storage?.getItem?.(COLLECTION_TARGET_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    if (stored?.version !== COLLECTION_TARGET_DRAFT_VERSION || !stored?.draft) {
      removeStoredTargetDraft(storage);
      return null;
    }
    const draft = collectionTargetDraftPayload(stored.draft);
    if (!draft.douyinAccountId && !draft.name) {
      removeStoredTargetDraft(storage);
      return null;
    }
    return createCollectionTargetDraft(null, draft);
  } catch {
    removeStoredTargetDraft(storage);
    return null;
  }
}

export function writeCollectionTargetDraft(storage, draft) {
  try {
    const payload = collectionTargetDraftPayload(draft);
    if (!payload.douyinAccountId && !payload.name) {
      removeStoredTargetDraft(storage);
      return false;
    }
    storage?.setItem?.(
      COLLECTION_TARGET_DRAFT_STORAGE_KEY,
      JSON.stringify({ version: COLLECTION_TARGET_DRAFT_VERSION, draft: payload })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearCollectionTargetDraft(storage) {
  removeStoredTargetDraft(storage);
}

export function validateCollectionTargetDraft(draft, sessions = []) {
  const douyinAccountId = String(draft?.douyinAccountId || "").trim();
  const targetKind = draft?.targetKind === "enterprise" ? "enterprise" : "creator";
  const collectionSessionId = Number(draft?.collectionSessionId);
  const session = filterCollectionSessions(sessions).find((item) => Number(item.id) === collectionSessionId);

  if (!douyinAccountId) throw new Error("请填写要监控的抖音号");
  const name = String(draft?.name || "").trim();
  if (targetKind === "enterprise" && !name) {
    throw new Error("企业号需要填写与罗盘达人榜单完全一致的账号名");
  }
  if (!session) throw new Error("请选择可用的抖店同行采集会话");
  if (!isCollectionSessionReady(session)) {
    throw new Error("所选同行采集会话当前" + collectionSessionLabel(session.status) + "，请先在采集电脑处理");
  }

  const platformCategoryPath = draft?.platformCategoryPath;
  if (!platformCategoryPath?.leafId || !platformCategoryNodes(platformCategoryPath).length) {
    throw new Error("所选抖店会话尚未确认可搜索的平台类目");
  }

  return {
    canonicalPlatformUid: douyinAccountId,
    name,
    targetKind,
    platformCategoryPath,
    analysisSegment: String(draft?.analysisSegment || "").trim(),
    collectionSessionId,
  };
}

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
  const todayRuns = runs.filter((run) => run.triggerType === "scheduled" && run.businessDate === businessDate);
  const scheduledDone = todayRuns.filter((run) => run.status === "succeeded").length;
  const needsAttention = todayRuns.filter((run) => {
    if (run.projectionStatus === "failed") return true;
    if (!["failed", "login_required", "paused_for_login", "missed"].includes(run.status)) return false;
    const currentSession = sessions.find((session) => Number(session?.id) === Number(run?.collectionSessionId));
    return !(["login_required", "paused_for_login"].includes(run.status) && currentSession?.status === "ready");
  }).length;
  return {
    targetCount: targets.length,
    todayRuns,
    scheduledDone,
    needsAttention,
    latestRun: runs[0] || null,
    healthCounts: health?.counts || {},
  };
}

export function buildCollectionReadiness({ sessions = [], targets = [], runs = [], health = null, now = new Date() } = {}) {
  const collectionSessions = filterCollectionSessions(sessions);
  const summary = buildCollectionSummary({ targets, runs, sessions, health, now });
  if (!collectionSessions.length) {
    return {
      key: "needs_session", tone: "warning", title: "还差已登录抖店会话",
      detail: "请在采集电脑的采集终端创建独立会话并手动登录抖店；终端会自动确认。",
      primaryAction: "show_sessions", primaryLabel: "查看会话指引", summary, collectionSessions,
    };
  }
  if (!targets.length) {
    return {
      key: "ready_to_add", tone: "info", title: "可以开始添加同行",
      detail: "输入抖音号后选择目标类型、已确认会话及其可用的平台类目。",
      primaryAction: "focus_add", primaryLabel: "添加同行", summary, collectionSessions,
    };
  }
  if (summary.needsAttention) {
    return {
      key: "needs_attention", tone: "warning", title: summary.needsAttention + " 个目标需要处理",
      detail: "请优先处理需要登录、采集失败、超时或资料库投影失败的每日任务。",
      primaryAction: "show_attention", primaryLabel: "查看待处理", summary, collectionSessions,
    };
  }
  if (!summary.todayRuns.length) {
    return {
      key: "waiting_schedule", tone: "info", title: "等待今日 12:00 计划生成",
      detail: "已有同行目标和抖店会话，系统会在上海时间 12:00 保存最新历史列表。",
      primaryAction: "focus_add", primaryLabel: "继续添加同行", summary, collectionSessions,
    };
  }
  return {
    key: "completed", tone: "success", title: "今日定时采集已完成",
    detail: "页面证据已回传；资料库是否已完成投影请查看每条任务的入库状态。",
    primaryAction: "focus_add", primaryLabel: "添加同行", summary, collectionSessions,
  };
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
  if (latestRun?.status === "succeeded" && latestRun?.projectionStatus === "failed") {
    return { key: "evidence", label: "处理入库失败", reason: "资料库投影失败", priority: 2 };
  }
  if (["login_required", "paused_for_login"].includes(latestRun?.status)) {
    return { key: "manual", label: "立即采集", reason: "上次检测到登录页，需以当前会话验证为准", priority: 2 };
  }
  if (["failed", "missed"].includes(latestRun?.status)) return { key: "manual", label: "立即采集", reason: collectionRunLabel(latestRun.status), priority: 2 };
  // 会话就绪、配置正确时始终提供手动采集入口；成功/无任务时作为补抓开关。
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
    // 进行中的任务优先展示执行阶段（终端已领取/等待插件接入/插件执行中），让卡点可见。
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
    if (typeof leftValue === "number" || typeof rightValue === "number") {
      return (Number(leftValue || 0) - Number(rightValue || 0)) * direction;
    }
    return String(leftValue || "").localeCompare(String(rightValue || ""), "zh-CN") * direction;
  });
}

// ---- 今日调度台 / 运行证据工作面的读模型标签（dashboard 聚合接口词汇） ----

// 会话恢复动作：与服务端 recoveryActionFor 的词表一致。
const RECOVERY_ACTION_LABELS = {
  reauthenticate: "重新登录",
  check_terminal: "确认电脑在线",
  update_terminal: "升级插件",
  review_access: "检查权限",
  switch_account: "核对账号",
  review_route: "检查路径",
  none: "",
};

export function collectionRecoveryActionLabel(action) {
  return RECOVERY_ACTION_LABELS[action] ?? action ?? "";
}

// 需处理原因：目标类为 run/投影状态，会话类直接落会话状态。
const ATTENTION_REASON_LABELS = {
  failed: "采集失败",
  missed: "超时未执行",
  login_required: "需登录",
  needs_login: "需登录",
  projection_failed: "投影失败",
};

export function collectionAttentionReasonLabel(reason) {
  return ATTENTION_REASON_LABELS[reason] || SESSION_LABELS[reason] || reason || "待处理";
}

// run 事件时间线：与服务端追加事件的 eventType 词表一致。
const RUN_EVENT_LABELS = {
  run_queued: "已入队",
  run_claimed: "已领取",
  progress_dispatched: "已分派",
  progress_capturing: "采集中",
  run_succeeded: "已完成",
  run_failed: "失败",
  run_retrying: "重试中",
  run_missed: "超时",
  projection_failed: "投影失败",
  session_ready: "会话就绪",
  session_needs_login: "会话需登录",
  session_unbound: "会话解绑",
  progress_claimed: "已领取",
  progress_environment_ready: "环境就绪",
  progress_reported: "已回传",
  projection_succeeded: "已入库",
};

export function collectionRunEventLabel(eventType) {
  return RUN_EVENT_LABELS[eventType] || eventType || "事件";
}

export function collectionRunEventTone(eventType) {
  if (["run_succeeded", "session_ready", "projection_succeeded"].includes(eventType)) return "success";
  if (["run_failed", "projection_failed", "session_unbound"].includes(eventType)) return "danger";
  if (["run_missed", "run_retrying", "session_needs_login"].includes(eventType)) return "warning";
  if (eventType) return "info";
  return "muted";
}

// dashboard.targets 的今日状态（读模型 healthState 与 run 状态并集）。
const DASHBOARD_TARGET_STATES = {
  succeeded: { label: "已完成", tone: "success" },
  failed: { label: "失败", tone: "danger" },
  pending: { label: "进行中", tone: "info" },
  missing: { label: "未执行", tone: "muted" },
  login_required: { label: "需登录", tone: "warning" },
  needs_login: { label: "需登录", tone: "warning" },
  missed: { label: "超时未执行", tone: "warning" },
  needs_upgrade: { label: "需升级", tone: "warning" },
};

export function collectionDashboardTargetState(state) {
  return DASHBOARD_TARGET_STATES[state] || { label: state || "未知", tone: "muted" };
}

// 运行证据：outcome × snapshotState 的业务结果含义（设计 §8 records / no_data / blocked）。
export function collectionRunOutcomeLabel(outcome, snapshotState) {
  if (outcome === "completed") return snapshotState === "no_data" ? "平台暂无数据" : "已取得证据";
  if (outcome === "blocked") return "需处理";
  if (outcome === "failed") {
    const labels = {
      target_not_found: "未找到目标",
      target_kind_mismatch: "目标类型不匹配",
      target_identity_unconfirmed: "无法确认达人身份",
      category_scope_mismatch: "类目范围不匹配",
      parse_failed: "页面解析失败",
      executor_unavailable: "采集电脑不可用",
      network_timeout: "页面响应超时",
      adapter_unclassified_failure: "页面采集异常",
    };
    return labels[snapshotState] || "采集失败";
  }
  if (outcome === "retryable") return "重试中";
  return outcome || "—";
}

export function collectionRunOutcomeTone(outcome, snapshotState) {
  if (outcome === "completed") return snapshotState === "no_data" ? "muted" : "success";
  if (outcome === "blocked") return "warning";
  if (outcome === "failed") return "danger";
  if (outcome === "retryable") return "info";
  return "muted";
}

const PROJECTION_STATUS_LABELS = {
  succeeded: "已入库",
  failed: "投影失败",
  skipped_no_data: "空结果跳过",
  skipped_no_profile: "未生成档案",
  pending: "待入库",
  processing: "入库中",
};

export function collectionProjectionLabel(status) {
  return PROJECTION_STATUS_LABELS[status] || status || "—";
}

export function collectionProjectionTone(status) {
  if (status === "succeeded") return "success";
  if (status === "failed") return "danger";
  if (["pending", "processing"].includes(status)) return "info";
  return "muted";
}

// 运行记录来自终端、插件和服务端。这里是工作台唯一的用户可读翻译层：
// 任务卡不泄漏浏览器内部错误或协议码，排障仍可在事件详情中通过 title 取得原码。
export function collectionRunResultPresentation(run = {}) {
  const errorCode = String(run?.errorCode || "").trim().toUpperCase();
  const errorMessage = String(run?.errorMessage || "").trim();
  const snapshotState = String(run?.snapshotState || "").trim().toLowerCase();
  const message = errorMessage.toLowerCase();

  if (run?.projectionStatus === "skipped_no_profile") {
    return {
      title: "未生成达人档案",
      detail: "原始采集证据已保存，但页面没有返回可入库的达人档案。",
      tone: "muted",
    };
  }
  if (run?.projectionStatus === "skipped_no_data") {
    return {
      title: "平台暂无可采集数据",
      detail: "本次页面没有返回可保存的记录，系统未创建空档案。",
      tone: "muted",
    };
  }
  if (run?.projectionStatus === "failed") {
    return {
      title: "证据已取得，入库未完成",
      detail: "页面数据已回传，但写入资料库时失败；打开本任务的运行记录后可选择“重试入库”。",
      tone: "danger",
    };
  }

  if (
    ["TARGET_IDENTITY_UNCONFIRMED", "TARGET_KIND_MISMATCH"].includes(errorCode) ||
    ["target_identity_unconfirmed", "target_kind_mismatch"].includes(snapshotState)
  ) {
    return {
      title: "无法确认达人身份",
      detail: "精选联盟没有回显可确认的抖音号。请补充准确达人名；系统会仅在名称完全一致且唯一时用它辅助确认。",
      tone: "warning",
    };
  }
  if (errorCode === "CATEGORY_SCOPE_MISMATCH" || snapshotState === "category_scope_mismatch") {
    return {
      title: "当前店铺类目范围不匹配",
      detail: "罗盘没有在当前抖店可用类目范围内找到该企业号；请核对平台类目或更换匹配的抖店会话。",
      tone: "warning",
    };
  }
  if (errorCode === "TARGET_NOT_FOUND" || snapshotState === "target_not_found") {
    return {
      title: "当前榜单未找到目标",
      detail: "请确认展示名称与当前榜单一致，并等待搜索结果完全刷新后重试。",
      tone: "warning",
    };
  }
  if (errorCode === "SEARCH_NOT_SETTLED" || message.includes("搜索结果未刷新")) {
    return {
      title: "搜索结果尚未加载完成",
      detail: "页面仍在刷新，系统没有进入详情采集。请等待榜单稳定后重新采集。",
      tone: "warning",
    };
  }
  if (message.includes("manifest must request permission") || message.includes("cannot access contents of the page")) {
    return {
      title: "插件没有当前页面的访问权限",
      detail: "请重新加载最新版插件，并确认扩展已允许访问当前平台页面后再重试。",
      tone: "warning",
    };
  }
  if (message.includes("listener indicated an asynchronous response") || message.includes("message channel closed")) {
    return {
      title: "插件与页面通信中断",
      detail: "请重新加载插件并刷新当前页面，然后重新采集。",
      tone: "warning",
    };
  }
  if (errorCode === "PARSE_FAILED" || snapshotState === "parse_failed") {
    return {
      title: "页面数据暂时无法解析",
      detail: "请刷新目标页面并重新加载插件后重试；若仍失败，请在事件时间线中查看诊断信息。",
      tone: "danger",
    };
  }
  if (errorCode === "EXECUTOR_UNAVAILABLE" || snapshotState === "executor_unavailable") {
    return {
      title: "采集电脑暂时不可用",
      detail: "请确认采集终端、浏览器和插件仍在线，然后重新采集。",
      tone: "warning",
    };
  }
  if (errorCode === "NETWORK_TIMEOUT" || snapshotState === "network_timeout") {
    return {
      title: "页面响应超时",
      detail: "请确认网络稳定、页面已加载完成后重新采集。",
      tone: "warning",
    };
  }
  if (run?.status === "failed" || run?.outcome === "failed") {
    return {
      title: "采集未完成",
      detail: "本次任务没有取得可用结果。请刷新页面和插件后重试。",
      tone: "danger",
    };
  }
  return null;
}
