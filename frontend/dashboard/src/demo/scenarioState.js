export const DEMO_SCENARIO_GLOBAL = "__LIVE_WORKBENCH_DEMO__";

export const DEMO_SCENARIO_MODES = Object.freeze([
  "success",
  "loading",
  "system-empty",
  "filter-empty",
  "first-error",
  "stale-refresh-error",
  "partial",
  "comparison-chains-empty",
  "streamer-availability-race",
  "streamer-availability-error",
  "streamer-current-only",
  "competitor-classification-initial-error",
  "competitor-classification-stale",
  "competitor-note-error",
  "competitor-race",
]);

export const DEMO_SCENARIO_TARGETS = Object.freeze([
  "all",
  "schedule",
  "streamers",
  "live-data",
  "qianchuan-data",
  "qianchuan-materials",
  "comparison",
  "streamer-comparison",
  "competitors",
  "browser-sessions",
  "capture",
]);

const DEFAULT_SCENARIO = Object.freeze({
  target: "all",
  mode: "success",
  delay: null,
});

const MODE_ALIASES = Object.freeze({
  empty: "system-empty",
  error: "first-error",
  stale: "stale-refresh-error",
  "stale-error": "stale-refresh-error",
});

function asAllowed(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function asDelay(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), 0), 30_000);
}

function scenarioFromSearch(search = "") {
  const params = new URLSearchParams(search);
  const requestedMode = params.get("demoState") || params.get("demoMode");
  return {
    target: params.get("demoTarget") || DEFAULT_SCENARIO.target,
    mode: MODE_ALIASES[requestedMode] || requestedMode || DEFAULT_SCENARIO.mode,
    delay: asDelay(params.get("demoDelay")),
  };
}

function normalizeScenario(candidate = {}) {
  const requestedMode = MODE_ALIASES[candidate.mode] || candidate.mode;
  return {
    target: asAllowed(
      candidate.target,
      DEMO_SCENARIO_TARGETS,
      DEFAULT_SCENARIO.target
    ),
    mode: asAllowed(
      requestedMode,
      DEMO_SCENARIO_MODES,
      DEFAULT_SCENARIO.mode
    ),
    delay: asDelay(candidate.delay),
  };
}

export function resolveDemoTarget(path) {
  const pathname = new URL(path, "http://localhost").pathname;
  if (pathname.startsWith("/api/schedules/streamers")) return "streamers";
  if (pathname.startsWith("/api/schedules")) return "schedule";
  if (pathname.startsWith("/api/live-data-sheets")) return "live-data";
  if (pathname.startsWith("/api/qianchuan-data-sheets")) {
    return "qianchuan-data";
  }
  if (pathname.startsWith("/api/qianchuan-materials")) {
    return "qianchuan-materials";
  }
  if (pathname.startsWith("/api/live-comparison")) return "comparison";
  if (pathname.startsWith("/api/streamer-comparison")) return "streamer-comparison";
  if (pathname.startsWith("/api/competitors")) return "competitors";
  if (pathname.startsWith("/api/browser-sessions")) {
    return "browser-sessions";
  }
  if (pathname.startsWith("/api/capture")) return "capture";
  return "all";
}

function requestKey({ method = "GET", path }) {
  const url = new URL(path, "http://localhost");
  const suffix = url.pathname === "/api/streamer-comparison/availability"
    ? url.search
    : "";
  return `${method.toUpperCase()} ${url.pathname}${suffix}`;
}

function zeroSummary(summary) {
  return Object.fromEntries(
    Object.entries(summary).map(([key, value]) => [
      key,
      typeof value === "number" ? 0 : value,
    ])
  );
}

function mapResultData(result, transformArray) {
  if (!result || result instanceof Error || typeof result !== "object") {
    return result;
  }
  if (!("data" in result)) return result;
  if (Array.isArray(result.data)) {
    return { ...result, data: transformArray(result.data) };
  }
  if (!result.data || typeof result.data !== "object") return result;

  const data = { ...result.data };
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) data[key] = transformArray(value);
  }
  if (data.summary && typeof data.summary === "object") {
    data.summary = zeroSummary(data.summary);
  }
  return { ...result, data };
}

function applyScenarioResult(result, effect) {
  if (effect.isCompetitorRace && effect.pathname === "/api/competitors/profiles" && Array.isArray(result?.data)) {
    const snapshotName = effect.attempt === 1 ? "过期读取" : "最新读取";
    return {
      ...result,
      data: result.data.map((profile, index) => index === 0
        ? { ...profile, name: snapshotName }
        : profile),
    };
  }
  if (effect.isStreamerCurrentOnly) {
    if (!result?.data) return result;
    if (effect.pathname === "/api/streamer-comparison/performance") {
      const data = result.data;
      const currentOnly = row => ({ ...row, baseline: null, comparisonMetrics: {},
        availability: "missing_baseline", compositionChanged: false });
      const streamers = data.streamers.map(currentOnly);
      const evidenceIds = new Set(streamers.flatMap(row => row.current?.evidenceIds || []));
      return { ...result, data: { ...data, streamers,
        accountOptions: data.accountOptions.map(account => ({ ...account, baseline: false })),
        accountBreakdowns: Object.fromEntries(Object.entries(data.accountBreakdowns).map(([id, rows]) => [id, rows.map(currentOnly)])),
        periodCoverage: { ...data.periodCoverage, baseline: zeroSummary(data.periodCoverage.baseline) },
        identityUnresolved: { ...data.identityUnresolved, baseline: {
          coverage: zeroSummary(data.identityUnresolved.baseline.coverage), evidenceIds: [], missingSourceTopologyIds: [] } },
        evidenceById: Object.fromEntries(Object.entries(data.evidenceById).filter(([id]) => evidenceIds.has(id))),
      } };
    }
    if (effect.pathname === "/api/streamer-comparison/availability") {
      return {
        ...result,
        data: {
          ...result.data,
          availabilityByStreamerId: Object.fromEntries(
            Object.entries(result.data.availabilityByStreamerId || {}).map(([streamerId, item]) => [
              streamerId,
              item?.self
                ? {
                  ...item,
                  self: {
                    ...item.self,
                    baseline: { status: "none", confirmedSessionCount: 0, reason: null },
                    comparisonEligible: false,
                  },
                }
                : item,
            ])
          ),
        },
      };
    }
    if (effect.pathname === "/api/streamer-comparison/overview") {
      return {
        ...result,
        data: {
          ...result.data,
          comparison: {
            ...result.data.comparison,
            availability: { status: "missing_baseline", reason: "baseline_empty" },
          },
          selectedProfiles: (result.data.selectedProfiles || []).map(({ baselineSessionCount, baselineDurationMinutes, baselineMetrics, comparisonMetrics, ...profile }) => profile),
          breakdowns: {
            ...result.data.breakdowns,
            accounts: (result.data.breakdowns?.accounts || []).map(({ baselineSessionCount, baselineDurationMinutes, baselineMetrics, comparisonMetrics, ...item }) => item),
            slots: (result.data.breakdowns?.slots || []).map(({ baselineSessionCount, baselineDurationMinutes, baselineMetrics, comparisonMetrics, ...item }) => item),
          },
          history: (result.data.history || []).filter((item) => item.period === "current"),
        },
      };
    }
  }
  if (effect.isComparisonChainsEmpty) {
    if (!result?.data || Array.isArray(result.data) || !Array.isArray(result.data.accounts)) {
      return result;
    }
    return {
      ...result,
      data: {
        ...result.data,
        accounts: result.data.accounts.map((account) => ({
          ...account,
          dates: (account.dates || []).map((date) => ({
            ...date,
            chains: [],
          })),
        })),
      },
    };
  }
  if (effect.isEmpty) {
    const empty = mapResultData(result, () => []);
    if (empty?.data?.roster && Array.isArray(empty.data.roster)) {
      return {
        ...empty,
        data: {
          ...empty.data,
          focusedProfile: null,
          selectedProfiles: [],
          history: [],
          identityUnresolvedCount: 0,
        },
      };
    }
    return empty;
  }
  if (!effect.isPartial) return result;

  const partial = mapResultData(result, (items) =>
    items.slice(0, Math.max(1, Math.ceil(items.length / 2)))
  );
  if (partial?.data && !Array.isArray(partial.data)) {
    const issues = Array.isArray(partial.data.issues) ? partial.data.issues : [];
    return {
      ...partial,
      data: {
        ...partial.data,
        issues: [
          ...issues,
          {
            code: "DEMO_PARTIAL_DATA",
            message: "Demo: 部分数据源暂不可用，当前结果可继续查看。",
          },
        ],
      },
    };
  }
  return partial;
}

function createScenarioError(effect) {
  const error = new Error(
    effect.mode === "stale-refresh-error"
      ? "Demo: 刷新失败，保留最近一次成功数据。"
      : "Demo: 首次请求失败，请重试。"
  );
  error.status = 503;
  error.data = {
    code: "DEMO_SCENARIO_ERROR",
    mode: effect.mode,
    target: effect.target,
  };
  return error;
}

export function createDemoScenarioController({ search = "" } = {}) {
  const initialState = normalizeScenario(scenarioFromSearch(search));
  let state = initialState;
  const attempts = new Map();
  const requests = [];

  return {
    getState() {
      return { ...state };
    },

    getRequests() {
      return requests.map((request) => ({ ...request }));
    },

    setScenario(next = {}) {
      state = normalizeScenario({ ...state, ...next });
      attempts.clear();
      requests.length = 0;
      return this.getState();
    },

    resetScenario() {
      state = initialState;
      attempts.clear();
      requests.length = 0;
      return this.getState();
    },

    prepareRequest({ method = "GET", path, delay = 250 }) {
      const target = resolveDemoTarget(path);
      const applies = state.target === "all" || state.target === target;
      if (!applies) {
        return {
          target,
          mode: "success",
          delay: asDelay(delay, 250),
          attempt: 0,
          shouldError: false,
          isEmpty: false,
          isPartial: false,
          isComparisonChainsEmpty: false,
        };
      }

      const key = requestKey({ method, path });
      const attempt = (attempts.get(key) || 0) + 1;
      attempts.set(key, attempt);
      const pathname = new URL(path, "http://localhost").pathname;
      // Keep old scenario URLs usable, but exercise the active performance API too.
      const streamerEndpoint = ["/api/streamer-comparison/availability", "/api/streamer-comparison/performance"].includes(pathname);
      const availabilityRace = state.mode === "streamer-availability-race" && streamerEndpoint;
      const competitorRace = state.mode === "competitor-race" && target === "competitors" && method.toUpperCase() === "GET";
      const liveAvailabilityRequest = new URL(path, "http://localhost").searchParams.get("source") === "live";
      const fallbackDelay =
        state.mode === "loading" ? Math.max(asDelay(delay, 250), 5_000) : delay;

      const effect = {
        target,
        mode: state.mode,
        delay: availabilityRace
          ? (liveAvailabilityRequest ? 1_200 : 0)
          : competitorRace && attempt === 1
            ? 1_200
            : asDelay(state.delay, asDelay(fallbackDelay, 250)),
        attempt,
        shouldError:
          state.mode === "first-error" ||
          (state.mode === "stale-refresh-error" && attempt > 1)
          || (state.mode === "streamer-availability-error"
            && streamerEndpoint
            && attempt === 1)
          || ((state.mode === "competitor-classification-initial-error"
            || (state.mode === "competitor-classification-stale" && attempt > 1))
            && target === "competitors"
            && pathname === "/api/competitors/collection/targets")
          || (state.mode === "competitor-note-error"
            && target === "competitors"
            && method.toUpperCase() === "PATCH"
            && /\/note$/.test(pathname)),
        isEmpty:
          state.mode === "system-empty" || state.mode === "filter-empty",
        isPartial: state.mode === "partial",
        isComparisonChainsEmpty:
          target === "comparison" && state.mode === "comparison-chains-empty",
        isStreamerCurrentOnly:
          target === "streamer-comparison" && state.mode === "streamer-current-only",
        isCompetitorRace: competitorRace,
        pathname,
      };
      requests.push({ method: method.toUpperCase(), path, target, mode: state.mode, attempt });
      if (requests.length > 200) requests.shift();
      return effect;
    },

    applyResult(result, effect) {
      return applyScenarioResult(result, effect);
    },

    createError(effect) {
      return createScenarioError(effect);
    },
  };
}

let fallbackController;

export function installDemoScenarioController(windowObject = globalThis.window) {
  if (!windowObject) {
    fallbackController ||= createDemoScenarioController();
    return fallbackController;
  }
  if (windowObject[DEMO_SCENARIO_GLOBAL]?.prepareRequest) {
    return windowObject[DEMO_SCENARIO_GLOBAL];
  }

  const controller = createDemoScenarioController({
    search: windowObject.location?.search || "",
  });
  windowObject[DEMO_SCENARIO_GLOBAL] = controller;
  return controller;
}

export function getDemoScenarioController() {
  return installDemoScenarioController(globalThis.window);
}
