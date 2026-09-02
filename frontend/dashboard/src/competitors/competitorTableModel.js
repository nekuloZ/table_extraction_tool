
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


function classificationForTarget(douyinAccountId, classificationsByDouyinId = {}) {
  const key = textValue(douyinAccountId).toLowerCase();
  const value = key && classificationsByDouyinId && typeof classificationsByDouyinId === "object"
    ? classificationsByDouyinId[key]
    : null;

  return {
    analysisSegment: textValue(value?.analysisSegment),
  };
}
export function competitorClassificationLabel(row = {}) {
  return textValue(row.analysisSegment) || "待分类";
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

function perHourMetric(count, durationSeconds) {
  const numericCount = numberValue(count);
  const numericDuration = numberValue(durationSeconds);
  if (numericCount === null || numericDuration === null || numericDuration <= 0) return null;
  return numericCount / (numericDuration / 3600);
}

export const DEFAULT_COMPETITOR_SCENE_SORT = Object.freeze({
  key: "latestLiveStartedAt",
  direction: "desc",
});

export function nextCompetitorSceneSort(currentSort = {}, nextKey) {
  const key = String(nextKey || "").trim();
  if (!key) return { ...DEFAULT_COMPETITOR_SCENE_SORT };
  if (currentSort?.key !== key) return { key, direction: "desc" };
  if (currentSort?.direction === "desc") return { key, direction: "asc" };
  return { ...DEFAULT_COMPETITOR_SCENE_SORT };
}

const ANALYSIS_DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function analysisDayKey(value) {
  const timestamp = timestampValue(value);
  if (!timestamp) return "";
  const parts = ANALYSIS_DAY_FORMATTER.formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function analysisDayStartTimestamp(dayKey) {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey || "");
  if (!matched) return 0;
  return Date.UTC(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3])) - 8 * 60 * 60 * 1000;
}

export function timestampValue(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

export function resolveCompetitorAnalysisTimeRange(sessions = [], { days = 7 } = {}) {
  const normalizedDays = Number(days) === 30 ? 30 : 7;
  const latestTimestamp = normalizeArray(sessions).reduce(
    (latest, session) => Math.max(latest, timestampValue(session?.liveStartedAt)),
    0
  );
  if (!latestTimestamp) return { days: normalizedDays, startAt: null, endAt: null };

  const latestDayKey = analysisDayKey(latestTimestamp);
  const startDayKey = previousAnalysisDay(latestDayKey, normalizedDays - 1);
  const startTimestamp = analysisDayStartTimestamp(startDayKey);
  return {
    days: normalizedDays,
    startAt: startTimestamp ? new Date(startTimestamp).toISOString() : null,
    endAt: new Date(latestTimestamp).toISOString(),
  };
}

export function filterCompetitorSessionsByTimeRange(sessions = [], timeRange = {}) {
  const startTimestamp = timestampValue(timeRange?.startAt);
  const endTimestamp = timestampValue(timeRange?.endAt);
  if (!startTimestamp || !endTimestamp) return [];
  return normalizeArray(sessions).filter((session) => {
    const timestamp = timestampValue(session?.liveStartedAt);
    return timestamp >= startTimestamp && timestamp <= endTimestamp;
  });
}

export function resolveCompetitorDailyComparisonTimeRange(timeRange = {}) {
  const startTimestamp = timestampValue(timeRange?.startAt);
  const endTimestamp = timestampValue(timeRange?.endAt);
  if (!startTimestamp || !endTimestamp || endTimestamp < startTimestamp) {
    return { startAt: null, endAt: null };
  }

  const startDayKey = analysisDayKey(startTimestamp);
  const baselineStartTimestamp = analysisDayStartTimestamp(previousAnalysisDay(startDayKey, 1));
  return {
    startAt: baselineStartTimestamp ? new Date(baselineStartTimestamp).toISOString() : null,
    endAt: new Date(endTimestamp).toISOString(),
  };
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
  if (sortKey === "transactionsPerHour") {
    return perHourMetric(session.transactionUsers, session.durationSeconds) || 0;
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

function createSessionRow(session, parentKey, index, recaptureProfile) {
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
    transactionsPerHour: perHourMetric(transactions, session.durationSeconds),
    maxViewerPeak: numberValue(session.viewerPeak),
    averageOnlineUsers: numberValue(session.averageOnlineUsers),
    productsText: textValue(session.productsText),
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
      const totalDurationSeconds = sumMetric(sortedSessions, "durationSeconds");
      const latestSession = sortedSessions.reduce((latest, session) => {
        if (!latest || timestampValue(session.liveStartedAt) > timestampValue(latest.liveStartedAt)) {
          return session;
        }
        return latest;
      }, null);
      const latestLiveStartedAt = latestSession?.liveStartedAt || null;
      const display = displayName(profile, seedSession);
      const douyinAccountId = textValue(profile.douyinAccountId);
      const classification = classificationForTarget(douyinAccountId, classificationsByDouyinId);
      const uid =
        textValue(profile.uid) ||
        textValue(seedSession?.profileUid) ||
        group.identity;
      const dirtyName = isDirtyName(profile.name || seedSession?.profileName);
      const issueSessionCount = sortedSessions.filter(
        (session) => sessionIssueState(session).issueLabels.length > 0
      ).length;
      const key = `competitor-profile-${group.identity}`;
      const profileUrl = profile.profileUrl || seedSession?.profileUrl || "";
      const reportedSessionCount = numberValue(profile.sessionCount);
      const missingProfileUrl = !textValue(profileUrl);
      const needsDetailBackfill = Boolean(profileUrl) && (
        sortedSessions.length === 0 || reportedSessionCount === 20
      );
      const attentionReasons = [
        ...(dirtyName ? ["达人名称待修"] : []),
        ...(issueSessionCount ? [`${issueSessionCount} 场缺字段`] : []),
        ...(missingProfileUrl ? ["缺达人详情页"] : []),
        ...(needsDetailBackfill ? ["待补详情"] : []),
      ];
      const row = {
        key,
        id: key,
        uid,
        douyinAccountId,
        accountNote: textValue(profile.note),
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
        profileUrl,
        analysisSegment: classification.analysisSegment,
        sessionCount: sortedSessions.length,
        reportedSessionCount,
        totalDurationSeconds,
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
        transactionsPerHour: perHourMetric(totalTransactions, totalDurationSeconds),
        maxViewerPeak: maxMetric(sortedSessions, "viewerPeak"),
        averageOnlineUsers: averageMetric(sortedSessions, "averageOnlineUsers"),
        productsText: textValue(latestSession?.productsText),
        latestLiveStartedAt,
        dirtyName,
        issueSessionCount,
        isProfileUrlMissing: missingProfileUrl,
        needsDetailBackfill,
        isAnomaly: attentionReasons.length > 0,
        attentionReasons,
        anomalyReasons: attentionReasons,
        sessions: sortedSessions,
      };
      row.detailRows = sortedSessions.map((session, index) =>
        createSessionRow(session, key, sourceIndexBySession.get(session) ?? index, profile)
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

const COMPARISON_METRIC_KEYS = [
  "totalExposedViewers",
  "totalViewers",
  "totalTransactions",
  "transactionsPerHour",
];

function aggregateCompetitorDetailRows(detailRows = []) {
  const rows = normalizeArray(detailRows);
  const latestSession = rows.reduce((latest, session) => {
    if (!latest || timestampValue(session.liveStartedAt) > timestampValue(latest.liveStartedAt)) {
      return session;
    }
    return latest;
  }, null);
  const totalDurationSeconds = sumMetric(rows, "totalDurationSeconds");
  const totalExposedViewers = sumMetric(rows, "totalExposedViewers");
  const totalViewers = sumMetric(rows, "totalViewers");
  const totalTransactions = sumMetric(rows, "totalTransactions");

  return {
    sessionCount: rows.length,
    totalDurationSeconds,
    totalExposedViewers,
    totalViewers,
    totalTransactions,
    clickRate:
      totalExposedViewers > 0 && totalViewers !== null
        ? totalViewers / totalExposedViewers
        : null,
    conversionRate:
      totalViewers > 0 && totalTransactions !== null
        ? totalTransactions / totalViewers
        : null,
    transactionsPerHour: perHourMetric(totalTransactions, totalDurationSeconds),
    maxViewerPeak: maxMetric(rows, "maxViewerPeak"),
    averageOnlineUsers: averageMetric(rows, "averageOnlineUsers"),
    productsText: textValue(latestSession?.productsText),
  };
}

function previousAnalysisDay(dayKey, days) {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey || "");
  if (!matched) return "";
  const timestamp = Date.UTC(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]));
  return new Date(timestamp - Number(days || 0) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

function comparisonMetrics(source = {}) {
  return {
    sessionCount: numberValue(source?.sessionCount) || 0,
    totalExposedViewers: numberValue(source?.totalExposedViewers),
    totalViewers: numberValue(source?.totalViewers),
    totalTransactions: numberValue(source?.totalTransactions),
    transactionsPerHour: numberValue(source?.transactionsPerHour),
  };
}

function buildMetricDelta(currentValue, baselineValue) {
  if (currentValue === null || baselineValue === null) return null;
  return {
    currentValue,
    baselineValue,
    deltaValue: currentValue - baselineValue,
    deltaRate: baselineValue === 0 ? null : (currentValue - baselineValue) / baselineValue,
  };
}

export function buildCompetitorMetricComparison(current = {}, baseline = null, {
  isBaselineComplete = true,
  comparisonDays = 1,
} = {}) {
  const currentMetrics = comparisonMetrics(current);
  const baselineMetrics = baseline ? comparisonMetrics(baseline) : null;
  const state = !isBaselineComplete
    ? "no_baseline"
    : !baselineMetrics || !baselineMetrics.sessionCount
      ? "no_activity"
      : "comparable";

  return {
    state,
    comparisonDays,
    currentSessionCount: currentMetrics.sessionCount,
    baselineSessionCount: baselineMetrics?.sessionCount || 0,
    metrics: Object.fromEntries(
      COMPARISON_METRIC_KEYS.map((key) => [
        key,
        buildMetricDelta(currentMetrics[key], baselineMetrics?.[key] ?? null),
      ])
    ),
  };
}

function groupDetailRowsByAnalysisDay(detailRows = []) {
  return normalizeArray(detailRows).reduce((groups, detailRow) => {
    const dayKey = analysisDayKey(detailRow?.liveStartedAt) || "unknown";
    if (!groups.has(dayKey)) groups.set(dayKey, []);
    groups.get(dayKey).push(detailRow);
    return groups;
  }, new Map());
}

export function buildCompetitorDailyComparisonGroups(row = {}, baselineRow = null, {
  comparisonDays = 1,
  isBaselineComplete = true,
} = {}) {
  const currentByDay = groupDetailRowsByAnalysisDay(row?.detailRows);
  const baselineByDay = groupDetailRowsByAnalysisDay(baselineRow?.detailRows);

  return Array.from(currentByDay.entries())
    .map(([dayKey, sessions]) => {
      const baselineDayKey = previousAnalysisDay(dayKey, comparisonDays);
      const current = aggregateCompetitorDetailRows(sessions);
      const baselineSessions = baselineByDay.get(baselineDayKey) || [];
      const baseline = baselineSessions.length
        ? aggregateCompetitorDetailRows(baselineSessions)
        : null;
      const comparison = buildCompetitorMetricComparison(current, baseline, {
        comparisonDays,
        isBaselineComplete,
      });
      return {
        key: `${row.key}-day-${dayKey}`,
        dayKey,
        baselineDayKey,
        sessions,
        ...current,
        comparison,
        growthState: buildCompetitorDailyGrowthState(comparison),
      };
    })
    .sort((left, right) => right.dayKey.localeCompare(left.dayKey));
}

function comparisonMetricDelta(comparison, key) {
  const delta = comparison?.metrics?.[key]?.deltaValue;
  return Number.isFinite(delta) ? delta : null;
}

export function buildCompetitorDailyGrowthState(comparison = {}) {
  if (comparison?.state === "no_activity") return "no_activity";
  if (comparison?.state !== "comparable") return "no_baseline";

  const transactionsDelta = comparisonMetricDelta(comparison, "totalTransactions");
  const hourlyTransactionsDelta = comparisonMetricDelta(comparison, "transactionsPerHour");
  if (transactionsDelta === null || hourlyTransactionsDelta === null) return "metrics_missing";
  if (transactionsDelta > 0 && hourlyTransactionsDelta > 0) return "growing";
  if (comparison.currentSessionCount > comparison.baselineSessionCount && hourlyTransactionsDelta <= 0) {
    return "frequency_driven";
  }
  if (transactionsDelta < 0 && hourlyTransactionsDelta < 0) return "declining";
  return "mixed";
}

function consecutiveGrowthDays(dailyComparisonGroups = []) {
  let count = 0;
  for (const dayGroup of normalizeArray(dailyComparisonGroups)) {
    if (dayGroup.growthState !== "growing") break;
    count += 1;
  }
  return count;
}

export function buildCompetitorDailyTrendRows(rows = [], comparisonRows = []) {
  const comparisonByIdentity = new Map();
  normalizeArray(comparisonRows).forEach((row) => {
    comparisonByIdentity.set(`key:${row.key}`, row);
    if (row.uid) comparisonByIdentity.set(`uid:${row.uid}`, row);
  });

  return normalizeArray(rows).map((row) => {
    const comparisonRow = comparisonByIdentity.get(`key:${row.key}`) || comparisonByIdentity.get(`uid:${row.uid}`) || null;
    const dailyComparisonGroups = buildCompetitorDailyComparisonGroups(row, comparisonRow, {
      comparisonDays: 1,
      isBaselineComplete: true,
    });
    const growthStreak = consecutiveGrowthDays(dailyComparisonGroups);
    return {
      ...row,
      activeDayCount: dailyComparisonGroups.length,
      dailyComparisonGroups,
      growthStreak,
      isContinuouslyGrowing: growthStreak >= 3,
    };
  });
}

export function buildCompetitorPeriodAverageRows(rows = []) {
  return normalizeArray(rows).map((row) => {
    const sessions = normalizeArray(row?.detailRows);
    if (!sessions.length) return row;

    const totalDurationSeconds = averageMetric(sessions, "totalDurationSeconds");
    const totalExposedViewers = averageMetric(sessions, "totalExposedViewers");
    const totalViewers = averageMetric(sessions, "totalViewers");
    const totalTransactions = averageMetric(sessions, "totalTransactions");

    return {
      ...row,
      totalDurationSeconds,
      totalExposedViewers,
      totalViewers,
      totalTransactions,
      clickRate: totalExposedViewers > 0 && totalViewers !== null
        ? totalViewers / totalExposedViewers
        : null,
      conversionRate: totalViewers > 0 && totalTransactions !== null
        ? totalTransactions / totalViewers
        : null,
      transactionsPerHour: perHourMetric(totalTransactions, totalDurationSeconds),
      maxViewerPeak: averageMetric(sessions, "maxViewerPeak"),
      averageOnlineUsers: averageMetric(sessions, "averageOnlineUsers"),
    };
  });
}

export function buildCompetitorLatestDayRows(rows = []) {
  return normalizeArray(rows).map((row) => {
    const sessions = normalizeArray(row?.detailRows);
    const latestSession = sessions.reduce((latest, session) => {
      if (!latest || timestampValue(session.liveStartedAt) > timestampValue(latest.liveStartedAt)) {
        return session;
      }
      return latest;
    }, null);
    if (!latestSession) return row;

    const latestDay = analysisDayKey(latestSession.liveStartedAt);
    const latestDaySessions = latestDay
      ? sessions.filter((session) => analysisDayKey(session.liveStartedAt) === latestDay)
      : [latestSession];
    const { sessionCount: latestDaySessionCount } = aggregateCompetitorDetailRows(latestDaySessions);

    const latestDayGroup = normalizeArray(row.dailyComparisonGroups)
      .find((dayGroup) => dayGroup.dayKey === latestDay) || null;
    return {
      ...row,
      latestDaySessionCount,
      latestDayKey: latestDay,
      latestDayBaselineDayKey: latestDayGroup?.baselineDayKey || "",
      latestDayComparison: latestDayGroup?.comparison || { state: "no_baseline" },
      latestDayGrowthState: latestDayGroup?.growthState || "no_baseline",
    };
  });
}
export function needsCompetitorDetailBackfill(row = {}) {
  if (typeof row.needsDetailBackfill === "boolean") return row.needsDetailBackfill;
  if (!String(row.profileUrl || row.profile?.profileUrl || "").trim()) return false;
  const sessionCount = numberValue(row.sessionCount) ?? 0;
  const reportedSessionCount = numberValue(row.reportedSessionCount);
  // 旧版单页采集常停在 20 场；重复采集由后端 liveKey 幂等处理。
  return sessionCount === 0 || reportedSessionCount === 20;
}

export function isCompetitorProfileUrlMissing(row = {}) {
  if (typeof row.isProfileUrlMissing === "boolean") return row.isProfileUrlMissing;
  return !String(row.profileUrl || row.profile?.profileUrl || "").trim();
}

export function hasCompetitorAttention(row = {}) {
  if (Array.isArray(row.attentionReasons)) return row.attentionReasons.length > 0;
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

export function filterCompetitorClassificationRows(rows = [], { analysisSegment = "" } = {}) {
  return filterCompetitorAnalysisRows(rows, { analysisSegment });
}

export function filterCompetitorAnalysisRows(rows = [], { analysisSegment = "", query = "" } = {}) {
  const expectedSegment = textValue(analysisSegment).toLowerCase();
  const normalizedQuery = textValue(query).toLowerCase();
  return normalizeArray(rows).filter((row) => {
    const actualSegment = textValue(row.analysisSegment).toLowerCase();
    const categoryMatches = expectedSegment === "__unclassified__"
      ? !actualSegment
      : !expectedSegment || expectedSegment === actualSegment;
    if (!categoryMatches || !normalizedQuery) return categoryMatches;
    return [row.displayName, row.douyinAccountId]
      .some((value) => textValue(value).toLowerCase().includes(normalizedQuery));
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
    totalExposedViewers: sumMetric(parentRows, "totalExposedViewers"),
    totalViewers: sumMetric(parentRows, "totalViewers"),
    totalTransactions: sumMetric(parentRows, "totalTransactions"),
    classifiedProfileCount: parentRows.filter((row) => textValue(row.analysisSegment)).length,
    unclassifiedProfileCount: parentRows.filter((row) => !textValue(row.analysisSegment)).length,
  };
}
