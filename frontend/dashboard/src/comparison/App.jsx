import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  loadLiveComparisonData,
  loadQianchuanComparisonData,
  loadSessionDetailData,
} from "./dataLoaders";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import DateRangeFilter, { buildDateRangeParams } from "./components/DateRangeFilter";
import CombinedComparisonView from "./views/CombinedComparisonView";
import QianchuanComparisonView from "./views/QianchuanComparisonView";
import SessionDetailView from "./views/SessionDetailView";
import {
  buildComparisonNavigationContext,
  createComparisonCacheKey,
  failComparisonEntry,
  isComparisonInitialLoading,
  isCurrentComparisonRequest,
  nextComparisonRequestToken,
  startComparisonEntry,
  succeedComparisonEntry,
  updateComparisonEntryMap,
  hasComparisonSessions,
  readComparisonSource,
  shouldForceComparisonRefresh,
  writeComparisonSearch,
} from "./comparisonState";
import { cleanupComparisonRequest, getComparisonNavigationState, getOrStartComparisonRequest, mergeComparisonNavigationMap, readComparisonScrollTop, restoreComparisonScrollTop, shouldRestoreComparisonScroll, updateComparisonNavigationMap } from "./comparisonState";
import {
  restoreComparisonNavigationState,
  serializeComparisonNavigationState,
} from "./navigationState";
import {
  buildSessionReturnTarget,
  resolveSessionDetailBranch,
} from "./sessionDetailState";

function formatTime(timestamp) {
  if (!timestamp) return "";
  return new Date(timestamp).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

const DATA_SOURCES = [
  {
    id: "live",
    label: "直播数据",
    eyebrow: "直播数据源",
    description: "只读取直播数据单；直播来源独立展示。",
  },
  {
    id: "qianchuan",
    label: "千川数据（实验）",
    eyebrow: "千川数据源",
    description: "只展示已匹配千川数据单的场次；千川来源独立展示。",
  },
];

function ComparisonSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="对比数据首次加载中">
      <div
        data-testid="comparison-room-skeleton"
        className="h-14 animate-pulse rounded-xl border border-ed-border bg-ed-surface"
      />
      <div
        data-testid="comparison-summary-skeleton"
        className="h-44 animate-pulse rounded-xl border border-ed-border bg-ed-surface"
      />
      <div
        data-testid="comparison-table-skeleton"
        className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface"
      />
    </div>
  );
}

function ComparisonEmptyState({ rangeRef }) {
  return (
    <section className="rounded-xl border border-ed-border bg-ed-surface p-6 text-center">
      <h2 className="text-base font-semibold text-ed-ink">当前范围没有可比较场次</h2>
      <p className="mt-1 text-sm text-ed-muted">当前来源在这个日期范围内没有可展示的数据。</p>
      <button
        type="button"
        className="mt-4 rounded-lg border border-ed-border px-3 py-2 text-sm font-medium text-ed-ink-soft hover:bg-ed-surface-soft"
        onClick={() => {
          rangeRef.current?.focus();
          rangeRef.current?.scrollIntoView?.({ block: "nearest" });
        }}
      >
        调整范围
      </button>
    </section>
  );
}

function ComparisonError({ sourceLabel, message, hasValue, onRetry }) {
  return (
    <div
      className="mb-5 flex flex-col gap-2 rounded-lg border border-ed-danger bg-ed-danger-soft px-4 py-3 text-sm text-ed-danger sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <span>
        {sourceLabel}：{hasValue ? "刷新失败，继续显示最近一次成功内容。" : "读取失败。"} {message}
      </span>
      <Button
        variant="secondary"
        onClick={onRetry}
        className="border-ed-danger bg-ed-surface text-ed-danger hover:bg-ed-surface-soft"
      >
        重试
      </Button>
    </div>
  );
}

export default function App({ scrollContainerRef }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { sheetId = "" } = useParams();
  const rangeRef = useRef(null);
  const params = useMemo(() => buildDateRangeParams(new URLSearchParams(location.search || "")), [location.search]);
  const dataSource = useMemo(() => readComparisonSource(location.search || ""), [location.search]);
  const [comparisonEntries, setComparisonEntries] = useState(() => new Map());
  const comparisonEntriesRef = useRef(comparisonEntries);
  const [sessionEntries, setSessionEntries] = useState(() => new Map());
  const sessionEntriesRef = useRef(sessionEntries);
  const requestTokensRef = useRef(new Map());
  const inFlightRequestsRef = useRef(new Map());
  const [comparisonNavigationBySource, setComparisonNavigationBySource] = useState(() => new Map());
  const comparisonNavigationBySourceRef = useRef(comparisonNavigationBySource);
  const restoreOnceRef = useRef("");
  const restoredNavigationKeyRef = useRef("");

  const currentKey = useMemo(
    () => createComparisonCacheKey(dataSource, params),
    [dataSource, params]
  );
  const currentEntry = comparisonEntries.get(currentKey) || null;
  const sessionKey = sheetId ? `session:${String(sheetId)}` : "";
  const sessionEntry = sessionKey ? sessionEntries.get(sessionKey) || null : null;
  const isSessionDetail = Boolean(sheetId);
  const activeSource = DATA_SOURCES.find((source) => source.id === dataSource) || DATA_SOURCES[0];
  const restoredNavigation = useMemo(() => {
    const raw = location.state?.restoreState;
    return raw ? restoreComparisonNavigationState(raw) : null;
  }, [location.state]);
  const restoredSourceNavigation = restoredNavigation?.source === dataSource ? restoredNavigation : null;
  const restoreKey = location.key || "default";
  const mergedRestoredNavigation = restoredSourceNavigation && restoredNavigationKeyRef.current !== restoreKey
    ? mergeComparisonNavigationMap(comparisonNavigationBySource, dataSource, restoredSourceNavigation).get(dataSource)
    : null;
  const activeNavigationState = mergedRestoredNavigation || getComparisonNavigationState(comparisonNavigationBySource, dataSource);
  const updateNavigationForSource = useCallback((source, navigation) => {
    const nextMap = updateComparisonNavigationMap(comparisonNavigationBySourceRef.current, source, navigation);
    comparisonNavigationBySourceRef.current = nextMap;
    setComparisonNavigationBySource(nextMap);
  }, []);
  const handleNavigationStateChange = useCallback((navigation) => {
    updateNavigationForSource(dataSource, navigation);
  }, [dataSource, updateNavigationForSource]);

  useEffect(() => {
    const navigationKey = location.key || "default";
    if (!restoredSourceNavigation || restoredNavigationKeyRef.current === navigationKey) return;
    restoredNavigationKeyRef.current = navigationKey;
    updateNavigationForSource(dataSource, restoredSourceNavigation);
  }, [dataSource, location.key, restoredSourceNavigation, updateNavigationForSource]);

  const updateEntry = useCallback((key, patch) => {
    const entries = updateComparisonEntryMap(comparisonEntriesRef.current, key, patch);
    comparisonEntriesRef.current = entries;
    setComparisonEntries(entries);
  }, []);

  const updateSessionEntry = useCallback((key, patch) => {
    const entries = updateComparisonEntryMap(sessionEntriesRef.current, key, patch);
    sessionEntriesRef.current = entries;
    setSessionEntries(entries);
  }, []);

  const nextRequestToken = useCallback((key) => {
    return nextComparisonRequestToken(requestTokensRef.current, key);
  }, []);

  const isCurrentRequest = useCallback(
    (key, token) => isCurrentComparisonRequest(requestTokensRef.current, key, token),
    []
  );

  const loadComparison = useCallback(
    (source, nextParams, force = false) => {
      const key = createComparisonCacheKey(source, nextParams);
      const request = getOrStartComparisonRequest(inFlightRequestsRef.current, key, force, () => {
        const cached = comparisonEntriesRef.current.get(key);
        if (!force && cached?.value) {
          updateEntry(key, { status: "ready", error: "" });
          return Promise.resolve(cached.value);
        }
        const token = nextRequestToken(key);
        updateEntry(key, startComparisonEntry(cached));
        return (async () => {
          try {
            const value = source === "qianchuan"
              ? await loadQianchuanComparisonData(nextParams)
              : await loadLiveComparisonData(nextParams);
            if (!isCurrentRequest(key, token)) return;
            updateEntry(key, succeedComparisonEntry(comparisonEntriesRef.current.get(key), value, Date.now()));
          } catch (error) {
            if (!isCurrentRequest(key, token)) return;
            updateEntry(key, failComparisonEntry(comparisonEntriesRef.current.get(key), error));
          }
        })();
      });
      request.promise.then(
        () => cleanupComparisonRequest(inFlightRequestsRef.current, key, request.promise),
        () => cleanupComparisonRequest(inFlightRequestsRef.current, key, request.promise)
      );
      return request.promise;
    },
    [isCurrentRequest, nextRequestToken, updateEntry]
  );

  const loadSession = useCallback(
    (nextSheetId, force = false) => {
      const key = `session:${String(nextSheetId)}`;
      const request = getOrStartComparisonRequest(inFlightRequestsRef.current, key, force, () => {
        const cached = sessionEntriesRef.current.get(key);
        if (!force && cached?.value) {
          updateSessionEntry(key, { status: "ready", error: "" });
          return Promise.resolve(cached.value);
        }
        const token = nextRequestToken(key);
        updateSessionEntry(key, startComparisonEntry(cached));
        return (async () => {
          try {
            const value = await loadSessionDetailData(nextSheetId);
            if (!isCurrentRequest(key, token)) return;
            updateSessionEntry(key, succeedComparisonEntry(sessionEntriesRef.current.get(key), value, Date.now()));
          } catch (error) {
            if (!isCurrentRequest(key, token)) return;
            updateSessionEntry(key, failComparisonEntry(sessionEntriesRef.current.get(key), error));
          }
        })();
      });
      request.promise.then(
        () => cleanupComparisonRequest(inFlightRequestsRef.current, key, request.promise),
        () => cleanupComparisonRequest(inFlightRequestsRef.current, key, request.promise)
      );
      return request.promise;
    },
    [isCurrentRequest, nextRequestToken, updateSessionEntry]
  );
  useEffect(() => {
    if (isSessionDetail) return;
    loadComparison(dataSource, params, false);
  }, [dataSource, isSessionDetail, loadComparison, params]);

  useEffect(() => {
    if (!isSessionDetail) return;
    loadSession(sheetId, false);
  }, [isSessionDetail, loadSession, sheetId]);

  useEffect(() => {
    if (isSessionDetail || !restoredNavigation || !currentEntry?.value) return;
    const navigationKey = location.key || "default";
    if (!shouldRestoreComparisonScroll(navigationKey, restoreOnceRef.current)) return;
    restoreOnceRef.current = navigationKey;
    restoreComparisonScrollTop(scrollContainerRef?.current, restoredNavigation.scrollTop);
  }, [currentEntry?.value, isSessionDetail, location.key, restoredNavigation, scrollContainerRef]);

  const handleDateRangeChange = useCallback(
    (nextParams) => {
      navigate(
        { pathname: location.pathname, search: writeComparisonSearch(location.search, { source: dataSource, params: nextParams }) },
        { replace: true }
      );
    },
    [dataSource, location.pathname, location.search, navigate]
  );

  const handleDataSourceChange = useCallback(
    (nextSource) => {
      if (!DATA_SOURCES.some((source) => source.id === nextSource)) return;
      navigate(
        { pathname: location.pathname, search: writeComparisonSearch(location.search, { source: nextSource, params }) },
        { replace: true }
      );
    },
    [location.pathname, location.search, navigate, params]
  );

  const handleRefresh = useCallback(() => {
    if (isSessionDetail) return loadSession(sheetId, shouldForceComparisonRefresh(true));
    return loadComparison(dataSource, params, shouldForceComparisonRefresh(true));
  }, [dataSource, isSessionDetail, loadComparison, loadSession, params, sheetId]);

  const refreshFromRealtime = useCallback(() => handleRefresh(), [handleRefresh]);
  useRealtimeRefresh({
    topics: ["live-data", "qianchuan-data", "qianchuan-materials", "schedule", "streamers", "comparison"],
    refresh: refreshFromRealtime,
  });

  const handleOpenSession = useCallback(
    (nextSheetId, navigationContext = {}) => {
      if (!nextSheetId) return;
      const returnNavigation = buildComparisonNavigationContext({
        ...navigationContext,
        source: navigationContext.source || dataSource,
        scrollTop: readComparisonScrollTop(scrollContainerRef?.current),
      });
      updateNavigationForSource(dataSource, returnNavigation);
      navigate(
        {
          pathname: `/live-comparison/session/${nextSheetId}`,
          search: location.search,
        },
        {
          state: {
            returnState: {
              search: location.search,
              navigation: serializeComparisonNavigationState(returnNavigation),
            },
          },
        }
      );
    },
    [dataSource, location.search, navigate, scrollContainerRef, updateNavigationForSource]
  );

  const handleBack = useCallback(() => {
    const target = buildSessionReturnTarget({
      returnState: location.state?.returnState,
      currentSearch: location.search,
      restoreNavigation: restoreComparisonNavigationState,
    });
    navigate(target.to, target.options);
  }, [location.search, location.state, navigate]);

  const currentValue = currentEntry?.value || null;
  const currentError = isSessionDetail ? sessionEntry?.error : currentEntry?.error;
  const initialLoading = isSessionDetail
    ? isComparisonInitialLoading(sessionEntry)
    : isComparisonInitialLoading(currentEntry);
  const refreshing = isSessionDetail
    ? sessionEntry?.status === "refreshing" || initialLoading
    : currentEntry?.status === "refreshing" || initialLoading;
  const hasCurrentValue = isSessionDetail ? Boolean(sessionEntry?.value) : Boolean(currentValue);
  const isEmpty = !isSessionDetail && currentEntry?.status === "ready" && !hasComparisonSessions(currentValue);
  const sessionBranch = resolveSessionDetailBranch({
    value: sessionEntry?.value,
    initialLoading,
    error: currentError,
  });

  return (
    <div className="flex h-full min-h-0 flex-col" aria-busy={refreshing}>
      <header className="mb-4 space-y-3 md:mb-6 md:space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ed-muted">
              {isSessionDetail ? "单场数据详情" : activeSource.eyebrow}
            </p>
            <h1 className="mt-1 text-xl font-semibold text-ed-ink md:text-2xl">
              {isSessionDetail ? "单场直播详情" : `${activeSource.label}对比`}
            </h1>
            {!isSessionDetail ? <p className="mt-1 text-xs text-ed-muted">{activeSource.description}</p> : null}
          </div>
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <div className="flex items-center gap-2">
              {isSessionDetail ? (
                <Button variant="secondary" onClick={handleBack} className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft">
                  返回
                </Button>
              ) : null}
              <Button
                variant="secondary"
                loading={refreshing}
                onClick={handleRefresh}
                className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft"
              >
                刷新数据
              </Button>
            </div>
            {(isSessionDetail ? sessionEntry?.updatedAt : currentEntry?.updatedAt) ? (
              <span className="text-right text-[11px] text-ed-muted">更新于 {formatTime(isSessionDetail ? sessionEntry.updatedAt : currentEntry.updatedAt)}</span>
            ) : null}
          </div>
        </div>

        {!isSessionDetail ? (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 rounded-lg border border-ed-border bg-ed-surface p-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="px-1">
                <div className="text-xs font-medium text-ed-muted">数据来源</div>
                <div className="text-[11px] text-ed-muted">来源独立读取、独立缓存和独立报错。</div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DATA_SOURCES.map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    aria-pressed={dataSource === source.id}
                    onClick={() => handleDataSourceChange(source.id)}
                    className={[
                      "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      dataSource === source.id ? "bg-ed-primary text-ed-background" : "text-ed-ink-soft hover:bg-ed-surface-soft",
                    ].join(" ")}
                  >
                    {source.label}
                  </button>
                ))}
              </div>
            </div>
            <div ref={rangeRef} tabIndex={-1} className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ed-focus">
              <DateRangeFilter params={params} onChange={handleDateRangeChange} />
            </div>
          </div>
        ) : null}
      </header>

      {currentError ? (
        <ComparisonError
          sourceLabel={isSessionDetail ? "单场数据" : activeSource.label}
          message={currentError}
          hasValue={hasCurrentValue}
          onRetry={handleRefresh}
        />
      ) : null}

      {isSessionDetail ? (
        sessionBranch === "content" ? (
          <SessionDetailView data={sessionEntry.value} />
        ) : sessionBranch === "loading" ? (
          <ComparisonSkeleton />
        ) : sessionBranch === "not-found" ? (
          <div className="rounded-lg border border-ed-border bg-ed-surface px-4 py-8 text-center">
            <h2 className="text-base font-semibold text-ed-ink">场次不存在或无权限</h2>
            <p className="mt-1 text-sm text-ed-muted">
              这场直播可能已删除，或当前账号无法读取对应数据单。
            </p>
            <Button
              variant="secondary"
              onClick={handleBack}
              className="mt-4 border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft"
            >
              返回数据对比
            </Button>
          </div>
        ) : null
      ) : initialLoading ? (
        <ComparisonSkeleton />
      ) : isEmpty ? (
        <ComparisonEmptyState rangeRef={rangeRef} />
      ) : currentValue ? (
        <div className="relative">
          {refreshing ? <span className="absolute right-0 top-0 text-xs text-ed-muted" aria-live="polite">正在刷新 {activeSource.label}…</span> : null}
          {dataSource === "live" ? (
            <CombinedComparisonView
              data={currentValue}
              source={dataSource}
              navigationState={activeNavigationState}
               onNavigationStateChange={handleNavigationStateChange}
              onOpenSession={handleOpenSession}
            />
          ) : (
            <QianchuanComparisonView
              data={currentValue}
              source={dataSource}
              navigationState={activeNavigationState}
               onNavigationStateChange={handleNavigationStateChange}
              onOpenSession={handleOpenSession}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
