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

export function createCollectionTargetDraft(target = null, { douyinAccountId = "" } = {}) {
  return {
    id: target?.id || null,
    douyinAccountId: target?.douyinAccountId || String(douyinAccountId || "").trim(),
    targetKind: target?.targetKind || "creator",
    primaryCategory: target?.primaryCategory || "",
    accessAccountId: target?.accessAccountId ? String(target.accessAccountId) : "",
    sourceType: target?.sourceType || "buyin",
    connectionKey: target?.browserConnection ? connectionKey(target.browserConnection) : "",
  };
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
