export function matchesCompetitorProductTag(tagMap, identity, activeTag, unknownTag) {
  const tags = tagMap.get(identity);
  if (tags) return tags.has(activeTag);
  return activeTag === unknownTag;
}

const INVALID_COMPETITOR_NAMES = new Set([
  "达人主页",
  "达人昵称",
  "达人名称",
  "达人名",
]);

export const REQUIRED_COMPETITOR_SESSION_FIELDS = [
  ["liveStartedAt", "开播时间"],
  ["durationSeconds", "时长"],
  ["exposedViewers", "曝光人数"],
  ["viewers", "观看人数"],
  ["transactionUsers", "成交人数"],
  ["viewerPeak", "峰值人数"],
  ["averageOnlineUsers", "平均在线"],
];

const NUMERIC_SESSION_FIELDS = new Set(REQUIRED_COMPETITOR_SESSION_FIELDS.slice(1).map(([key]) => key));


function normalizeArray(value) {
  return Array.isArray(value) ? value : [];
}

function textValue(value) {
  return String(value || "").trim();
}

function classificationForTarget(sourceKeyword, classificationsByDouyinId = {}) {
  const key = textValue(sourceKeyword).toLowerCase();
  const value = key && classificationsByDouyinId && typeof classificationsByDouyinId === "object"
    ? classificationsByDouyinId[key]
    : null;
  const platformCategoryPath =
    value?.platformCategoryPath && typeof value.platformCategoryPath === "object"
      ? value.platformCategoryPath
      : null;
  const platformCategoryNodes = Array.isArray(platformCategoryPath?.nodes)
    ? platformCategoryPath.nodes
        .map((node) => ({
          id: textValue(node?.id),
          parentId: textValue(node?.parentId) || null,
          name: textValue(node?.name),
          level: Number(node?.level) || null,
        }))
        .filter((node) => node.id && node.name)
    : [];

  return {
    platformCategoryPath,
    platformCategoryNodes,
    platformCategoryNodeIds: platformCategoryNodes.map((node) => node.id),
    analysisSegment: textValue(value?.analysisSegment),
    // 历史目标未迁移到平台目录时仍可查看；新筛选优先使用 platformCategoryNodes。
    industry: textValue(value?.industry),
    primaryCategory: textValue(value?.primaryCategory),
    subCategory: textValue(value?.subCategory),
  };
}

export function competitorClassificationLabel(row = {}) {
  const categoryNames = Array.isArray(row.platformCategoryNodes)
    ? row.platformCategoryNodes.map((node) => textValue(node?.name)).filter(Boolean)
    : Array.isArray(row.platformCategoryPath?.nodes)
      ? row.platformCategoryPath.nodes.map((node) => textValue(node?.name)).filter(Boolean)
      : [];
  if (categoryNames.length) {
    const category = categoryNames.join(" / ");
    return row.analysisSegment ? `${category} · ${row.analysisSegment}` : category;
  }
  const industry = textValue(row.industry) || "待归类";
  const primaryCategory = textValue(row.primaryCategory) || "未配置一级品类";
  const subCategory = textValue(row.subCategory);
  return subCategory ? `${industry} / ${primaryCategory} / ${subCategory}` : `${industry} / ${primaryCategory}`;
}

function numberValue(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sumMetric(items, key) {
  let hasValue = false;
  const total = items.reduce((sum, item) => {
    const value = numberValue(item?.[key]);
    if (value === null) return sum;
    hasValue = true;
    return sum + value;
  }, 0);
  return hasValue ? total : null;
}

function averageMetric(items, key) {
  const values = items
    .map((item) => numberValue(item?.[key]))
    .filter((value) => value !== null);
  if (!values.length) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function maxMetric(items, key) {
  const values = items
    .map((item) => numberValue(item?.[key]))
    .filter((value) => value !== null);
  return values.length ? Math.max(...values) : null;
}

export function timestampValue(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function isDirtyName(value) {
  const name = textValue(value);
  return !name || INVALID_COMPETITOR_NAMES.has(name);
}

function displayName(profile, session) {
  const profileName = textValue(profile?.name);
  if (!isDirtyName(profileName)) return profileName;
  const sessionName = textValue(session?.profileName);
  if (!isDirtyName(sessionName)) return sessionName;
  return (
    textValue(profile?.sourceKeyword) ||
    textValue(session?.sourceKeyword) ||
    textValue(profile?.uid) ||
    textValue(session?.profileUid) ||
    "未命名达人"
  );
}

function normalizeTags(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value
    .map((tag) => textValue(tag?.tag || tag?.label || tag?.name || tag))
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function profileIdentity(profile, index) {
  return (
    textValue(profile?.uid) ||
    textValue(profile?.profileUrl) ||
    textValue(profile?.sourceKeyword) ||
    textValue(profile?.name) ||
    `profile-${index}`
  );
}

function sessionIdentity(session, index) {
  return (
    textValue(session?.profileUid) ||
    textValue(session?.profileUrl) ||
    textValue(session?.sourceKeyword) ||
    textValue(session?.profileName) ||
    `session-profile-${index}`
  );
}
function identityAliases(entries, fallbackName) {
  const aliases = entries
    .map(([kind, value]) => {
      const normalized = textValue(value);
      return normalized ? `${kind}:${normalized}` : "";
    })
    .filter(Boolean);
  if (aliases.length) return aliases;
  const fallback = textValue(fallbackName);
  return fallback ? [`name:${fallback}`] : [];
}

function profileAliases(profile) {
  return identityAliases(
    [
      ["uid", profile?.uid],
      ["url", profile?.profileUrl],
      ["keyword", profile?.sourceKeyword],
    ],
    profile?.name
  );
}

function sessionAliases(session) {
  return identityAliases(
    [
      ["uid", session?.profileUid],
      ["url", session?.profileUrl],
      ["keyword", session?.sourceKeyword],
    ],
    session?.profileName
  );
}

function sessionIssueState(session) {
  const missing = REQUIRED_COMPETITOR_SESSION_FIELDS.filter(([key]) =>
    NUMERIC_SESSION_FIELDS.has(key) ? numberValue(session?.[key]) === null : !textValue(session?.[key])
  );
  return {
    issueFieldKeys: missing.map(([key]) => key),
    issueLabels: missing.map(([, label]) => label),
  };
}

function sessionSortValue(session, sortKey) {
  if (sortKey === "profileLabel" || sortKey === "latestLiveStartedAt") {
    return timestampValue(session.liveStartedAt);
  }
  if (sortKey === "conversionRate") {
    const viewers = numberValue(session.viewers);
    const transactions = numberValue(session.transactionUsers);
    return viewers > 0 && transactions !== null ? transactions / viewers : 0;
  }
  if (sortKey === "clickRate") {
    const exposure = numberValue(session.exposedViewers);
    const viewers = numberValue(session.viewers);
    return exposure > 0 && viewers !== null ? viewers / exposure : 0;
  }
  const sourceKey = {
    totalExposedViewers: "exposedViewers",
    totalViewers: "viewers",
    maxViewerPeak: "viewerPeak",
    averageOnlineUsers: "averageOnlineUsers",
  }[sortKey];
  return numberValue(session[sourceKey || "transactionUsers"]) || 0;
}

function groupSortValue(group, sortKey) {
  if (sortKey === "profileLabel" || sortKey === "latestLiveStartedAt") {
    return timestampValue(group.latestLiveStartedAt);
  }
  return numberValue(group[sortKey || "totalTransactions"]) || 0;
}

function createSessionRow(session, parentKey, index, recaptureProfile, classification = {}) {
  const viewers = numberValue(session.viewers);
  const transactions = numberValue(session.transactionUsers);
  const exposure = numberValue(session.exposedViewers);
  const issues = sessionIssueState(session);
  const stableId = textValue(session.id) || `${parentKey}-${index}`;

  return {
    key: `competitor-session-${stableId}`,
    id: `competitor-session-${stableId}`,
    isSessionRow: true,
    rawSession: session,
    recaptureProfile,
    profileLabel: session.liveStartedAt || `session-${stableId}`,
    platformCategoryPath: classification.platformCategoryPath || null,
    platformCategoryNodes: classification.platformCategoryNodes || [],
    platformCategoryNodeIds: classification.platformCategoryNodeIds || [],
    analysisSegment: classification.analysisSegment || "",
    industry: classification.industry || "",
    primaryCategory: classification.primaryCategory || "",
    subCategory: classification.subCategory || "",
    liveStartedAt: session.liveStartedAt || null,
    latestLiveStartedAt: session.liveStartedAt || null,
    durationSeconds: numberValue(session.durationSeconds),
    sessionCount: null,
    totalDurationSeconds: numberValue(session.durationSeconds),
    totalExposedViewers: exposure,
    totalViewers: viewers,
    clickRate: exposure > 0 && viewers !== null ? viewers / exposure : null,
    totalTransactions: transactions,
    conversionRate:
      viewers > 0 && transactions !== null ? transactions / viewers : null,
    maxViewerPeak: numberValue(session.viewerPeak),
    averageOnlineUsers: numberValue(session.averageOnlineUsers),
    issueLabels: issues.issueLabels,
    issueFieldKeys: issues.issueFieldKeys,
    isAnomaly: issues.issueLabels.length > 0,
    anomalyReasons: issues.issueLabels.map((label) => `缺${label}`),
  };
}

export function buildCompetitorTableRows({
  profiles = [],
  sessions = [],
  classificationsByDouyinId = {},
  sortKey = "totalTransactions",
  sortDirection = "desc",
} = {}) {
  const groups = new Map();
  const aliasToIdentity = new Map();
  const sourceIndexBySession = new Map();

  function mergeMappedGroups(mappedIdentities, fallbackIdentity) {
    const existing = Array.from(new Set(mappedIdentities)).filter((identity) =>
      groups.has(identity)
    );
    if (!existing.length) return fallbackIdentity;

    const canonicalIdentity =
      existing.find((identity) => groups.get(identity).hasPersistedProfile) ||
      existing[0];
    const canonical = groups.get(canonicalIdentity);
    existing.forEach((identity) => {
      if (identity === canonicalIdentity) return;
      const duplicate = groups.get(identity);
      if (!duplicate) return;
      for (const field of ["uid", "name", "avatar", "profileUrl", "sourceKeyword"]) {
        if (!canonical.profile[field] && duplicate.profile[field]) {
          canonical.profile[field] = duplicate.profile[field];
        }
      }
      if (!canonical.seedSession) canonical.seedSession = duplicate.seedSession;
      canonical.sessions.push(...duplicate.sessions);
      groups.delete(identity);
      aliasToIdentity.forEach((mappedIdentity, alias) => {
        if (mappedIdentity === identity) aliasToIdentity.set(alias, canonicalIdentity);
      });
    });
    return canonicalIdentity;
  }


  normalizeArray(profiles).forEach((profile, index) => {
    const aliases = profileAliases(profile);
    const identity = mergeMappedGroups(
      aliases.map((alias) => aliasToIdentity.get(alias)).filter(Boolean),
      profileIdentity(profile, index)
    );
    if (!groups.has(identity)) {
      groups.set(identity, {
        identity,
        profile,
        hasPersistedProfile: true,
        seedSession: null,
        sessions: [],
      });
    }
    groups.get(identity).profile = profile;
    groups.get(identity).hasPersistedProfile = true;
    aliases.forEach((alias) => aliasToIdentity.set(alias, identity));
  });

  normalizeArray(sessions).forEach((session, index) => {
    sourceIndexBySession.set(session, index);
    const aliases = sessionAliases(session);
    const identity = mergeMappedGroups(
      aliases.map((alias) => aliasToIdentity.get(alias)).filter(Boolean),
      sessionIdentity(session, index)
    );
    if (!groups.has(identity)) {
      const syntheticProfile = {
        uid: session.profileUid || identity,
        name: session.profileName || "",
        avatar: session.profileAvatar || "",
        profileUrl: session.profileUrl || "",
        sourceKeyword: session.sourceKeyword || "",
        manualTags: [],
        sessionCount: 0,
      };
      groups.set(identity, {
        identity,
        profile: syntheticProfile,
        hasPersistedProfile: false,
        seedSession: session,
        sessions: [],
      });
    }
    aliases.forEach((alias) => aliasToIdentity.set(alias, identity));
    const group = groups.get(identity);
    if (!group.seedSession) group.seedSession = session;
    group.sessions.push(session);
  });

  const direction = sortDirection === "asc" ? 1 : -1;
  return Array.from(groups.values())
    .map((group) => {
      const { profile, seedSession } = group;
      const sortedSessions = [...group.sessions].sort(
        (left, right) =>
          (sessionSortValue(left, sortKey) - sessionSortValue(right, sortKey)) *
          direction
      );
      const totalViewers = sumMetric(sortedSessions, "viewers");
      const totalTransactions = sumMetric(sortedSessions, "transactionUsers");
      const totalExposedViewers = sumMetric(sortedSessions, "exposedViewers");
      const latestLiveStartedAt =
        sortedSessions.reduce((latest, session) => {
          if (!session.liveStartedAt) return latest;
          return timestampValue(session.liveStartedAt) > timestampValue(latest)
            ? session.liveStartedAt
            : latest;
        }, null) || null;
      const display = displayName(profile, seedSession);
      const classification = classificationForTarget(
        profile.sourceKeyword || seedSession?.sourceKeyword,
        classificationsByDouyinId
      );
      const uid =
        textValue(profile.uid) ||
        textValue(seedSession?.profileUid) ||
        group.identity;
      const dirtyName = isDirtyName(profile.name || seedSession?.profileName);
      const issueSessionCount = sortedSessions.filter(
        (session) => sessionIssueState(session).issueLabels.length > 0
      ).length;
      const key = `competitor-profile-${group.identity}`;
      const row = {
        key,
        id: key,
        uid,
        douyinId:
          textValue(profile.sourceKeyword) ||
          textValue(seedSession?.sourceKeyword),
        productTags: normalizeTags(profile.manualTags),
        followerText:
          profile.followerCount === null || profile.followerCount === undefined || profile.followerCount === ""
            ? profile.summary || ""
            : profile.followerCount,
        profile,
        hasPersistedProfile: group.hasPersistedProfile,
        isSyntheticProfile: !group.hasPersistedProfile,
        profileUid: uid,
        profileName: profile.name || seedSession?.profileName || "",
        displayName: display,
        profileLabel: display,
        profileAvatar: profile.avatar || seedSession?.profileAvatar || "",
        profileUrl: profile.profileUrl || seedSession?.profileUrl || "",
        sourceKeyword:
          profile.sourceKeyword || seedSession?.sourceKeyword || "",
        platformCategoryPath: classification.platformCategoryPath,
        platformCategoryNodes: classification.platformCategoryNodes,
        platformCategoryNodeIds: classification.platformCategoryNodeIds,
        analysisSegment: classification.analysisSegment,
        industry: classification.industry,
        primaryCategory: classification.primaryCategory,
        subCategory: classification.subCategory,
        sessionCount: sortedSessions.length,
        reportedSessionCount: numberValue(profile.sessionCount),
        totalDurationSeconds: sumMetric(sortedSessions, "durationSeconds"),
        totalExposedViewers,
        totalViewers,
        totalTransactions,
        conversionRate:
          totalViewers > 0 && totalTransactions !== null
            ? totalTransactions / totalViewers
            : null,
        clickRate:
          totalExposedViewers > 0 && totalViewers !== null
            ? totalViewers / totalExposedViewers
            : null,
        maxViewerPeak: maxMetric(sortedSessions, "viewerPeak"),
        averageOnlineUsers: averageMetric(sortedSessions, "averageOnlineUsers"),
        latestLiveStartedAt,
        dirtyName,
        issueSessionCount,
        isAnomaly: dirtyName || issueSessionCount > 0,
        anomalyReasons: [
          ...(dirtyName ? ["达人名称待修"] : []),
          ...(issueSessionCount ? [`${issueSessionCount} 场缺字段`] : []),
        ],
        sessions: sortedSessions,
      };
      row.detailRows = sortedSessions.map((session, index) =>
        createSessionRow(session, key, sourceIndexBySession.get(session) ?? index, profile, classification)
      );
      row.sortValue = groupSortValue(row, sortKey);
      return row;
    })
    .sort((left, right) => {
      const diff = (left.sortValue || 0) - (right.sortValue || 0);
      if (diff) return diff * direction;
      return (right.totalViewers || 0) - (left.totalViewers || 0);
    });
}

export function needsCompetitorDetailBackfill(row = {}) {
  if (!String(row.profileUrl || row.profile?.profileUrl || "").trim()) return false;
  const sessionCount = numberValue(row.sessionCount) ?? 0;
  const reportedSessionCount = numberValue(row.reportedSessionCount);
  // 旧版单页采集常停在 20 场；重复采集由后端 liveKey 幂等处理。
  return sessionCount === 0 || reportedSessionCount === 20;
}

export function isCompetitorProfileUrlMissing(row = {}) {
  return !String(row.profileUrl || row.profile?.profileUrl || "").trim();
}

export function hasCompetitorAttention(row = {}) {
  return Boolean(
    row.dirtyName ||
      Number(row.issueSessionCount || 0) > 0 ||
      isCompetitorProfileUrlMissing(row) ||
      needsCompetitorDetailBackfill(row)
  );
}

export function filterCompetitorAttentionRows(rows = []) {
  return normalizeArray(rows).filter(hasCompetitorAttention);
}

export function filterCompetitorClassificationRows(
  rows = [],
  { platformCategoryNodeId = "", analysisSegment = "", industry = "", primaryCategory = "", subCategory = "" } = {}
) {
  const expectedNodeId = textValue(platformCategoryNodeId);
  const expectedSegment = textValue(analysisSegment).toLowerCase();
  const expected = [industry, primaryCategory, subCategory].map((value) => textValue(value).toLowerCase());
  return normalizeArray(rows).filter((row) => {
    const nodeIds = Array.isArray(row.platformCategoryNodeIds)
      ? row.platformCategoryNodeIds.map((value) => textValue(value))
      : [];
    if (expectedNodeId === "__unclassified__" && nodeIds.length) return false;
    if (expectedNodeId && expectedNodeId !== "__unclassified__" && !nodeIds.includes(expectedNodeId)) return false;
    if (expectedSegment && expectedSegment !== textValue(row.analysisSegment).toLowerCase()) return false;
    const actual = [row.industry, row.primaryCategory, row.subCategory].map((value) => textValue(value).toLowerCase());
    return expected.every((value, index) => {
      if (!value) return true;
      if (value === "__unclassified__") return !actual[index];
      return value === actual[index];
    });
  });
}

export function buildCompetitorAnalysisSummary(rows = []) {
  const parentRows = normalizeArray(rows).filter((row) => !row?.isSessionRow);
  const sessionCount = parentRows.reduce(
    (total, row) => total + (numberValue(row.sessionCount) ?? 0),
    0
  );
  const issueSessionCount = parentRows.reduce(
    (total, row) => total + (numberValue(row.issueSessionCount) ?? 0),
    0
  );
  const completeSessionCount = Math.max(0, sessionCount - issueSessionCount);
  const pendingDetailProfileCount = parentRows.filter(needsCompetitorDetailBackfill).length;
  const missingProfileUrlCount = parentRows.filter(isCompetitorProfileUrlMissing).length;
  const dirtyProfileCount = parentRows.filter((row) => row.dirtyName).length;
  const attentionProfileCount = filterCompetitorAttentionRows(parentRows).length;

  return {
    profileCount: parentRows.length,
    sessionCount,
    completeSessionCount,
    completeRate: sessionCount ? completeSessionCount / sessionCount : null,
    issueSessionCount,
    pendingDetailProfileCount,
    missingProfileUrlCount,
    dirtyProfileCount,
    attentionProfileCount,
  };
}
