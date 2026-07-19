const WINDOW_MS = 10 * 60 * 1000;
const MIN_BASELINE_SAMPLES = 7;
const MAX_BASELINE_SESSIONS = 12;
const DEFAULT_EXPECTED_CAPTURE_INTERVAL_SECONDS = 60;
const FRESHNESS_GRACE_MS = 30 * 1000;

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value) {
  return String(value || "").trim();
}

function expectedIntervalSeconds(value) {
  const seconds = numberOrNull(value);
  return seconds && seconds > 0 ? seconds : DEFAULT_EXPECTED_CAPTURE_INTERVAL_SECONDS;
}

function percentile(values = [], ratio) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * ratio;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

function metricValue(snapshot = {}, key) {
  const metric = snapshot.metrics?.[key];
  return numberOrNull(metric?.value ?? metric);
}

function snapshotFromRun(run = {}) {
  const raw = run.raw_payload || run.rawPayload || {};
  const snapshot = raw.snapshot;
  if (!snapshot || snapshot.source !== "qianchuan_dashboard") return null;

  const capturedAt = new Date(snapshot.capturedAt || run.finished_at || run.finishedAt || "");
  const startedAt = new Date(snapshot.session?.liveStartTime || "");
  if (!Number.isFinite(capturedAt.getTime()) || !Number.isFinite(startedAt.getTime())) {
    return null;
  }

  const roomName = text(snapshot.session?.roomName || raw.roomName);
  const accountName = text(snapshot.session?.accountName || snapshot.accountName || raw.accountName);
  if (!roomName || !accountName) return null;

  const liveRoomId = text(snapshot.context?.liveRoomId);
  return {
    id: Number(run.id) || 0,
    roomName,
    accountName,
    liveRoomId,
    sessionKey: [roomName, accountName, liveRoomId, startedAt.toISOString()].join("|"),
    capturedAt: capturedAt.toISOString(),
    startedAt: startedAt.toISOString(),
    expectedCaptureIntervalSeconds: expectedIntervalSeconds(
      snapshot.expectedCaptureIntervalSeconds ||
        snapshot.expected_capture_interval_seconds ||
        raw.expectedCaptureIntervalSeconds ||
        raw.expected_capture_interval_seconds
    ),
    online: metricValue(snapshot, "qianchuanOnlineViewers"),
    viewers: metricValue(snapshot, "qianchuanViewers"),
    spend: metricValue(snapshot, "qianchuanSpend"),
    gmv: metricValue(snapshot, "qianchuanGmv"),
  };
}

function collectSnapshots(runs = []) {
  const snapshots = new Map();
  for (const run of runs) {
    const snapshot = snapshotFromRun(run);
    if (!snapshot) continue;
    const key = `${snapshot.sessionKey}|${snapshot.capturedAt}`;
    const previous = snapshots.get(key);
    if (!previous || snapshot.id > previous.id) snapshots.set(key, snapshot);
  }
  return Array.from(snapshots.values()).sort(
    (left, right) => new Date(left.capturedAt).getTime() - new Date(right.capturedAt).getTime()
  );
}

function average(values = []) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

function createWindows(session = {}) {
  const snapshots = [...(session.snapshots || [])].sort(
    (left, right) => new Date(left.capturedAt).getTime() - new Date(right.capturedAt).getTime()
  );
  const startedAtMs = new Date(session.startedAt).getTime();
  const buckets = new Map();

  snapshots.forEach((snapshot) => {
    const elapsed = new Date(snapshot.capturedAt).getTime() - startedAtMs;
    if (!Number.isFinite(elapsed) || elapsed < 0) return;
    const phaseIndex = Math.floor(elapsed / WINDOW_MS);
    const bucket = buckets.get(phaseIndex) || [];
    bucket.push(snapshot);
    buckets.set(phaseIndex, bucket);
  });

  return Array.from(buckets.entries())
    .sort(([left], [right]) => left - right)
    .map(([phaseIndex, bucket]) => {
      const latest = bucket.at(-1);
      const previousBucket = buckets.get(phaseIndex - 1) || [];
      const comparisonSnapshot = previousBucket.at(-1) || bucket[0];
      const spendDelta =
        latest.spend !== null && comparisonSnapshot.spend !== null
          ? latest.spend - comparisonSnapshot.spend
          : null;
      const gmvDelta =
        latest.gmv !== null && comparisonSnapshot.gmv !== null
          ? latest.gmv - comparisonSnapshot.gmv
          : null;
      const viewersDelta =
        latest.viewers !== null && comparisonSnapshot.viewers !== null
          ? latest.viewers - comparisonSnapshot.viewers
          : null;

      return {
        phaseIndex,
        startedAt: new Date(startedAtMs + phaseIndex * WINDOW_MS).toISOString(),
        endedAt: new Date(startedAtMs + (phaseIndex + 1) * WINDOW_MS).toISOString(),
        capturedAt: latest.capturedAt,
        expectedCaptureIntervalSeconds: latest.expectedCaptureIntervalSeconds,
        sampleCount: bucket.length,
        online: average(bucket.map((snapshot) => snapshot.online)),
        viewersDelta,
        spendDelta,
        gmvDelta,
        roi:
          Number.isFinite(spendDelta) && spendDelta > 0 && Number.isFinite(gmvDelta)
            ? gmvDelta / spendDelta
            : null,
      };
    });
}

function createSessions(snapshots = []) {
  const groups = new Map();
  for (const snapshot of snapshots) {
    const group = groups.get(snapshot.sessionKey) || {
      key: snapshot.sessionKey,
      roomName: snapshot.roomName,
      accountName: snapshot.accountName,
      liveRoomId: snapshot.liveRoomId,
      startedAt: snapshot.startedAt,
      snapshots: [],
    };
    group.snapshots.push(snapshot);
    groups.set(snapshot.sessionKey, group);
  }

  return Array.from(groups.values())
    .map((session) => ({
      ...session,
      windows: createWindows(session),
      lastCapturedAt: session.snapshots.at(-1)?.capturedAt || null,
      expectedCaptureIntervalSeconds:
        session.snapshots.at(-1)?.expectedCaptureIntervalSeconds ||
        DEFAULT_EXPECTED_CAPTURE_INTERVAL_SECONDS,
    }))
    .sort((left, right) => new Date(left.startedAt).getTime() - new Date(right.startedAt).getTime());
}

function rangeFor(values = []) {
  const valid = values.filter(Number.isFinite);
  if (valid.length < MIN_BASELINE_SAMPLES) return null;
  return {
    samples: valid.length,
    p10: percentile(valid, 0.1),
    p25: percentile(valid, 0.25),
    p50: percentile(valid, 0.5),
    p75: percentile(valid, 0.75),
  };
}

function baselineFor(sessions = [], currentSession, phaseIndex) {
  const currentStartedAtMs = new Date(currentSession.startedAt).getTime();
  const historical = sessions
    .filter((session) => session.key !== currentSession.key)
    .filter((session) => session.roomName === currentSession.roomName)
    .filter((session) => session.accountName === currentSession.accountName)
    .filter((session) => new Date(session.startedAt).getTime() < currentStartedAtMs)
    .filter((session) => session.windows.some((window) => window.phaseIndex === phaseIndex))
    .slice(-MAX_BASELINE_SESSIONS);
  const windows = historical
    .map((session) => session.windows.find((window) => window.phaseIndex === phaseIndex))
    .filter(Boolean);

  return {
    sourceSessionCount: historical.length,
    online: rangeFor(windows.map((window) => window.online)),
    viewersDelta: rangeFor(windows.map((window) => window.viewersDelta)),
    spendDelta: rangeFor(windows.map((window) => window.spendDelta)),
    gmvDelta: rangeFor(windows.map((window) => window.gmvDelta)),
    roi: rangeFor(windows.map((window) => window.roi)),
  };
}

function issueFor(window, baseline) {
  const signals = {
    onlineLow: Boolean(
      baseline.online && Number.isFinite(window.online) && window.online < baseline.online.p25
    ),
    viewersDeltaLow: Boolean(
      baseline.viewersDelta &&
        Number.isFinite(window.viewersDelta) &&
        window.viewersDelta < baseline.viewersDelta.p25
    ),
    spendDeltaHigh: Boolean(
      baseline.spendDelta &&
        Number.isFinite(window.spendDelta) &&
        window.spendDelta > baseline.spendDelta.p75
    ),
    roiLow: Boolean(
      baseline.roi && Number.isFinite(window.roi) && window.roi < baseline.roi.p25
    ),
    gmvDeltaLow: Boolean(
      baseline.gmvDelta &&
        Number.isFinite(window.gmvDelta) &&
        window.gmvDelta < baseline.gmvDelta.p25
    ),
  };
  const traffic = signals.onlineLow || signals.viewersDeltaLow;
  const efficiency = signals.spendDeltaHigh && (signals.roiLow || signals.gmvDeltaLow);

  return { signals, traffic, efficiency };
}

function availableBaselineMetrics(baseline = {}) {
  return ["online", "viewersDelta", "spendDelta", "gmvDelta", "roi"].filter(
    (key) => Boolean(baseline[key])
  );
}

function alertTimeline(windows = []) {
  return windows.map((window, index) => {
    const previous = windows[index - 1];
    const trafficContinuous = Boolean(window.traffic && previous?.traffic);
    const efficiencyContinuous = Boolean(window.efficiency && previous?.efficiency);
    const severity =
      trafficContinuous && efficiencyContinuous
        ? "critical"
        : trafficContinuous || efficiencyContinuous
          ? "warning"
          : "normal";
    return {
      ...window,
      continuity: { traffic: trafficContinuous, efficiency: efficiencyContinuous },
      severity,
    };
  });
}

function freshness(lastCapturedAt, expectedCaptureIntervalSeconds, nowMs) {
  const capturedAtMs = new Date(lastCapturedAt).getTime();
  const intervalSeconds =
    numberOrNull(expectedCaptureIntervalSeconds) || DEFAULT_EXPECTED_CAPTURE_INTERVAL_SECONDS;
  const maximumAgeMs = intervalSeconds * 2 * 1000 + FRESHNESS_GRACE_MS;
  const ageMs = Number.isFinite(capturedAtMs) ? Math.max(0, nowMs - capturedAtMs) : null;
  return {
    ageSeconds: ageMs === null ? null : Math.round(ageMs / 1000),
    maximumAgeSeconds: Math.round(maximumAgeMs / 1000),
    isFresh: ageMs !== null && ageMs <= maximumAgeMs,
  };
}

function enrichSession(sessions, session, nowMs) {
  const timeline = alertTimeline(
    session.windows.map((window) => {
      const baseline = baselineFor(sessions, session, window.phaseIndex);
      return { ...window, baseline, ...issueFor(window, baseline) };
    })
  );
  const current = timeline.at(-1) || null;
  const dataFreshness = freshness(
    session.lastCapturedAt,
    session.expectedCaptureIntervalSeconds,
    nowMs
  );
  const availableMetrics = availableBaselineMetrics(current?.baseline);
  const buildingMetrics = ["online", "viewersDelta", "spendDelta", "gmvDelta", "roi"].filter(
    (key) => !availableMetrics.includes(key)
  );

  return {
    id: session.key,
    roomName: session.roomName,
    accountName: session.accountName,
    liveRoomId: session.liveRoomId,
    startedAt: session.startedAt,
    lastCapturedAt: session.lastCapturedAt,
    expectedCaptureIntervalSeconds: session.expectedCaptureIntervalSeconds,
    isActive: dataFreshness.isFresh,
    freshness: dataFreshness,
    severity: dataFreshness.isFresh ? current?.severity || "normal" : "normal",
    baselineReady: availableMetrics.length > 0,
    baselineAvailableMetrics: availableMetrics,
    baselineBuildingMetrics: buildingMetrics,
    baselineSessionCount: current?.baseline?.sourceSessionCount || 0,
    current,
    timeline,
  };
}

function buildLiveMonitorStatus(runs = [], { now = new Date() } = {}) {
  const sessions = createSessions(collectSnapshots(runs));
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const enriched = sessions.map((session) => enrichSession(sessions, session, nowMs));
  const currentSession = enriched.at(-1) || null;
  const activeSessions = enriched
    .filter((session) => session.isActive)
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt));

  return {
    generatedAt: new Date(nowMs).toISOString(),
    windowMinutes: WINDOW_MS / 60000,
    minimumBaselineSamples: MIN_BASELINE_SAMPLES,
    currentSession,
    activeSessions,
    summary: {
      activeCount: activeSessions.length,
      warningCount: activeSessions.filter((session) => session.severity === "warning").length,
      criticalCount: activeSessions.filter((session) => session.severity === "critical").length,
      baselineBuildingCount: activeSessions.filter((session) => !session.baselineReady).length,
    },
  };
}

module.exports = {
  DEFAULT_EXPECTED_CAPTURE_INTERVAL_SECONDS,
  FRESHNESS_GRACE_MS,
  MAX_BASELINE_SESSIONS,
  MIN_BASELINE_SAMPLES,
  WINDOW_MS,
  alertTimeline,
  baselineFor,
  buildLiveMonitorStatus,
  collectSnapshots,
  createSessions,
  createWindows,
  freshness,
  issueFor,
  percentile,
  snapshotFromRun,
};
