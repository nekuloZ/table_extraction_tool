const SOURCE_LABELS = {
  buyin: "精选联盟",
  compass: "抖音罗盘",
};

const RUN_LABELS = {
  queued: "等待采集",
  claimed: "采集中",
  succeeded: "已完成",
  failed: "采集失败",
  login_required: "需要登录",
  missed: "已错过",
};

export const COLLECTION_TARGET_DRAFT_STORAGE_KEY =
  "table-extraction.competitor-collection-draft.v1";
const COLLECTION_TARGET_DRAFT_VERSION = 1;

export function collectionSourceLabel(sourceType) {
  return SOURCE_LABELS[sourceType] || sourceType || "未指定";
}

export function collectionTargetKindLabel(targetKind) {
  return targetKind === "enterprise" ? "企业号" : "达人号";
}

export function collectionRunLabel(status) {
  return RUN_LABELS[status] || status || "未知";
}

export function collectionRunTone(status) {
  if (status === "succeeded") return "success";
  if (status === "queued" || status === "claimed") return "info";
  if (status === "login_required" || status === "missed") return "warning";
  if (status === "failed") return "danger";
  return "muted";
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

export function connectionKey(connection = {}) {
  return [connection.sourceType, connection.roomName, connection.accountName]
    .map((item) => String(item || "").trim())
    .join("::");
}

export function filterCollectionConnections(connections = []) {
  const qianchuanContainerIds = new Set(
    connections
      .filter((connection) => String(connection?.sourceType || "").toLowerCase() === "qianchuan")
      .map((connection) => String(connection?.containerId || ""))
      .filter(Boolean)
  );
  return connections.filter((connection) => {
    const sourceType = String(connection?.sourceType || "").toLowerCase();
    return (
      (sourceType === "buyin" || sourceType === "compass") &&
      connection?.containerId &&
      connection?.ownerDeviceId &&
      !qianchuanContainerIds.has(String(connection.containerId)) &&
      connection?.bindingStatus !== "released"
    );
  });
}

export function createCollectionTargetDraft(
  target = null,
  {
    douyinAccountId = "",
    targetKind = "creator",
    primaryCategory = "",
    accessAccountId = "",
    sourceType = "",
    connectionKey: draftConnectionKey = "",
  } = {}
) {
  const resolvedTargetKind = target?.targetKind || (targetKind === "enterprise" ? "enterprise" : "creator");
  return {
    id: target?.id || null,
    douyinAccountId: target?.douyinAccountId || String(douyinAccountId || "").trim(),
    targetKind: resolvedTargetKind,
    primaryCategory: target?.primaryCategory || String(primaryCategory || "").trim(),
    accessAccountId: target?.accessAccountId ? String(target.accessAccountId) : String(accessAccountId || ""),
    sourceType: target?.sourceType || sourceType || (resolvedTargetKind === "enterprise" ? "compass" : "buyin"),
    connectionKey: target?.browserConnection ? connectionKey(target.browserConnection) : String(draftConnectionKey || ""),
  };
}

function collectionTargetDraftPayload(draft = {}) {
  return {
    douyinAccountId: String(draft.douyinAccountId || "").trim(),
    targetKind: draft.targetKind === "enterprise" ? "enterprise" : "creator",
    primaryCategory: String(draft.primaryCategory || "").trim(),
    accessAccountId: String(draft.accessAccountId || "").trim(),
    sourceType: draft.targetKind === "enterprise" ? "compass" : "buyin",
    connectionKey: String(draft.connectionKey || "").trim(),
  };
}

function removeStoredTargetDraft(storage) {
  try {
    storage?.removeItem?.(COLLECTION_TARGET_DRAFT_STORAGE_KEY);
  } catch {
    // 浏览器隐私模式或受限环境不应阻断页面中的未提交配置。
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
    if (!draft.douyinAccountId) {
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
    if (!payload.douyinAccountId) {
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

export function validateCollectionTargetDraft(draft, accessAccounts = [], connections = []) {
  const douyinAccountId = String(draft?.douyinAccountId || "").trim();
  const targetKind = draft?.targetKind === "enterprise" ? "enterprise" : "creator";
  const sourceType = targetKind === "enterprise" ? "compass" : "buyin";
  const accessAccountId = Number(draft?.accessAccountId);
  const account = accessAccounts.find((item) => Number(item.id) === accessAccountId);
  const connection = filterCollectionConnections(connections).find(
    (item) => connectionKey(item) === draft?.connectionKey
  );

  if (!douyinAccountId) throw new Error("请填写要监控的抖音号");
  if (!account || account.status !== "active") throw new Error("请选择启用中的抖店访问账号");
  if (!connection || connection.sourceType !== sourceType) {
    throw new Error("请选择可用的" + collectionSourceLabel(sourceType) + "固定来源");
  }

  const primaryCategory = String(draft?.primaryCategory || "").trim();
  if (targetKind === "enterprise") {
    const supportedCategories = (account.categories || []).map((item) => String(item).trim());
    if (!primaryCategory) throw new Error("企业号必须选择一个主品类");
    if (!supportedCategories.some((item) => item.toLowerCase() === primaryCategory.toLowerCase())) {
      throw new Error("主品类必须属于所选抖店访问账号的品类范围");
    }
  }

  return {
    douyinAccountId,
    targetKind,
    primaryCategory: targetKind === "enterprise" ? primaryCategory : "",
    accessAccountId,
    sourceType,
    deviceId: String(connection.ownerDeviceId),
    containerId: String(connection.containerId),
    browserConnection: {
      sourceType: String(connection.sourceType),
      roomName: String(connection.roomName || ""),
      accountName: String(connection.accountName || ""),
    },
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

export function buildCollectionSummary({ targets = [], runs = [], now = new Date() } = {}) {
  const businessDate = shanghaiBusinessDate(now);
  const todayRuns = runs.filter(
    (run) => run.triggerType === "scheduled" && run.businessDate === businessDate
  );
  const scheduledDone = todayRuns.filter((run) => run.status === "succeeded").length;
  const needsAttention = todayRuns.filter((run) =>
    ["failed", "login_required", "missed"].includes(run.status)
  ).length;
  return {
    targetCount: targets.length,
    todayRuns,
    scheduledDone,
    needsAttention,
    latestRun: runs[0] || null,
  };
}

export function buildCollectionReadiness({
  accounts = [],
  connections = [],
  targets = [],
  runs = [],
  now = new Date(),
} = {}) {
  const activeAccounts = accounts.filter((account) => account?.status === "active");
  const collectionConnections = filterCollectionConnections(connections);
  const summary = buildCollectionSummary({ targets, runs, now });

  if (!activeAccounts.length) {
    return {
      key: "needs_account",
      tone: "warning",
      title: "还差访问账号",
      detail: "先登记可登录抖店的访问账号，再为同行选择查询来源。",
      primaryAction: "add_account",
      primaryLabel: "添加抖店访问账号",
      summary,
      collectionConnections,
    };
  }
  if (!collectionConnections.length) {
    return {
      key: "needs_source",
      tone: "warning",
      title: "还差已登录固定来源",
      detail: "请在采集电脑创建独立会话、手动登录并完成侧边插件绑定。",
      primaryAction: "show_sources",
      primaryLabel: "查看固定来源",
      summary,
      collectionConnections,
    };
  }
  if (!targets.length) {
    return {
      key: "ready_to_add",
      tone: "info",
      title: "可以开始添加同行",
      detail: "输入抖音号后，按达人号或企业号选择对应查询规则。",
      primaryAction: "focus_add",
      primaryLabel: "添加同行",
      summary,
      collectionConnections,
    };
  }
  if (summary.needsAttention) {
    return {
      key: "needs_attention",
      tone: "warning",
      title: summary.needsAttention + " 个目标需要处理",
      detail: "请优先处理登录失效、采集失败或错过的每日任务。",
      primaryAction: "show_attention",
      primaryLabel: "查看待处理",
      summary,
      collectionConnections,
    };
  }
  if (!summary.todayRuns.length) {
    return {
      key: "waiting_schedule",
      tone: "info",
      title: "等待今日 07:00 计划生成",
      detail: "已有同行目标和固定来源，系统会在上海时间 07:00 保存最新历史列表。",
      primaryAction: "focus_add",
      primaryLabel: "继续添加同行",
      summary,
      collectionConnections,
    };
  }
  if (summary.scheduledDone === targets.length) {
    return {
      key: "completed",
      tone: "success",
      title: "今日定时采集已完成",
      detail: "最近一批历史列表已保存；可继续添加同行或查看运行证据。",
      primaryAction: "focus_add",
      primaryLabel: "添加同行",
      summary,
      collectionConnections,
    };
  }
  return {
    key: "partially_completed",
    tone: "info",
    title: "今日采集部分完成",
    detail: "部分目标仍在等待、采集中或尚未生成任务。",
    primaryAction: "show_attention",
    primaryLabel: "查看目标状态",
    summary,
    collectionConnections,
  };
}

function timeValue(value) {
  const timestamp = new Date(value || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function latestRunForTarget(targetId, runs = []) {
  return runs
    .filter((run) => Number(run?.watchTargetId) === Number(targetId))
    .sort(
      (left, right) =>
        timeValue(right?.finishedAt || right?.scheduledFor || right?.createdAt) -
        timeValue(left?.finishedAt || left?.scheduledFor || left?.createdAt)
    )[0] || null;
}

function connectionForTarget(target, connections) {
  const targetConnectionKey = connectionKey(target?.browserConnection);
  return (
    connections.find(
      (connection) =>
        String(connection?.ownerDeviceId) === String(target?.deviceId) &&
        String(connection?.containerId) === String(target?.containerId)
    ) ||
    connections.find((connection) => connectionKey(connection) === targetConnectionKey) ||
    null
  );
}

function sourceHealth(target, connections, devices) {
  const connection = connectionForTarget(target, connections);
  if (!connection) return { key: "source_missing", label: "固定来源未绑定", ready: false, connection: null };
  if (connection.bindingStatus === "released") {
    return { key: "source_released", label: "固定来源已释放", ready: false, connection };
  }
  const device = devices.find((item) => String(item?.id) === String(connection.ownerDeviceId));
  if (device?.status && device.status !== "authorized") {
    return { key: "device_pending", label: "终端待授权", ready: false, connection, device };
  }
  if (device?.isOnline === false) {
    return { key: "device_offline", label: "终端离线", ready: false, connection, device };
  }
  return { key: "ready", label: "可执行", ready: true, connection, device };
}

function accountMatchesTarget(target, accounts) {
  const account = accounts.find((item) => Number(item?.id) === Number(target?.accessAccountId));
  if (!account || account.status !== "active") return { account, matches: false };
  if (target?.targetKind !== "enterprise") return { account, matches: true };
  const targetCategory = String(target?.primaryCategory || "").trim().toLowerCase();
  const matches = (account.categories || []).some(
    (category) => String(category).trim().toLowerCase() === targetCategory
  );
  return { account, matches };
}

function resultRecordCount(run) {
  const snapshot = run?.resultSnapshot || {};
  const candidates = [
    snapshot.recordCount,
    snapshot.records?.length,
    snapshot.items?.length,
    snapshot.rows?.length,
  ];
  const value = candidates.find((item) => Number.isFinite(Number(item)));
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function targetAction(target, latestRun, source, accountState) {
  if (!source.ready) {
    return {
      key: "source",
      label: latestRun?.status === "login_required" ? "打开会话登录" : "查看固定来源",
      reason: latestRun?.status === "login_required" ? "固定来源需要重新登录" : source.label,
      priority: 0,
    };
  }
  if (!accountState.account || accountState.account.status !== "active") {
    return { key: "edit", label: "检查账号", reason: "访问账号不可用", priority: 1 };
  }
  if (!accountState.matches) {
    return { key: "category", label: "检查品类", reason: "主品类不属于访问账号", priority: 1 };
  }
  if (latestRun?.status === "login_required") {
    return { key: "source", label: "打开会话登录", reason: "固定来源需要重新登录", priority: 2 };
  }
  if (["failed", "missed"].includes(latestRun?.status)) {
    return { key: "manual", label: "立即补抓", reason: collectionRunLabel(latestRun.status), priority: 2 };
  }
  if (!latestRun) {
    return { key: "source", label: "查看固定来源", reason: "尚无任务记录", priority: 3 };
  }
  return { key: "evidence", label: "查看证据", reason: collectionRunLabel(latestRun.status), priority: 4 };
}

function attentionRank(latestRun, source, accountState) {
  if (!source.ready || !accountState.account || !accountState.matches) return 0;
  if (latestRun?.status === "login_required") return 1;
  if (latestRun?.status === "failed") return 2;
  if (latestRun?.status === "missed") return 3;
  if (latestRun?.status === "claimed" || latestRun?.status === "queued") return 4;
  return 5;
}

export function buildCollectionTargetRows({
  targets = [],
  runs = [],
  accounts = [],
  connections = [],
  devices = [],
} = {}) {
  const collectionConnections = filterCollectionConnections(connections);
  return targets.map((target) => {
    const latestRun = latestRunForTarget(target.id, runs);
    const source = sourceHealth(target, collectionConnections, devices);
    const accountState = accountMatchesTarget(target, accounts);
    const action = targetAction(target, latestRun, source, accountState);
    const recordCount = resultRecordCount(latestRun);
    const lastRunAt = latestRun?.finishedAt || latestRun?.capturedAt || latestRun?.scheduledFor || latestRun?.createdAt || null;
    const sourceName = source.connection?.accountName || source.connection?.roomName || target.accessAccountName || "未命名来源";
    const detailRows = latestRun
      ? [
          {
            rowKey: "target-" + target.id + "-run-" + latestRun.id,
            isEvidence: true,
            targetLabel: "运行证据 #" + latestRun.id,
            sourceLabel: "终端 " + (target.deviceId || "—") + " · 容器 " + (target.containerId || "—"),
            latestLabel: [
              latestRun.claimedAt ? "领取 " + latestRun.claimedAt : "未领取时间",
              latestRun.finishedAt ? "完成 " + latestRun.finishedAt : "未完成时间",
              recordCount === null ? "未返回条数" : "入库 " + recordCount + " 条",
            ].join(" · "),
            nextLabel: latestRun.errorMessage || latestRun.errorCode || "无错误信息",
            actionLabel: latestRun.resultSnapshot?.evidenceUrl ? "打开证据链接" : "查看任务历史",
            evidenceUrl: latestRun.resultSnapshot?.evidenceUrl || "",
          },
        ]
      : [];
    return {
      rowKey: "target-" + target.id,
      target,
      targetLabel: target.douyinAccountId,
      targetKindLabel: collectionTargetKindLabel(target.targetKind),
      ruleLabel: target.targetKind === "enterprise" ? target.primaryCategory || "未选择主品类" : "精选联盟达人搜索",
      sourceLabel: sourceName,
      sourcePlatformLabel: collectionSourceLabel(target.sourceType),
      sourceHealthLabel: source.label,
      sourceHealthKey: source.key,
      latestRun,
      latestRunLabel: latestRun ? collectionRunLabel(latestRun.status) : "尚无任务记录",
      latestRunTone: latestRun ? collectionRunTone(latestRun.status) : "muted",
      lastRunAt,
      recordCount,
      nextLabel: action.reason,
      action,
      attentionRank: attentionRank(latestRun, source, accountState),
      detailRows,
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
