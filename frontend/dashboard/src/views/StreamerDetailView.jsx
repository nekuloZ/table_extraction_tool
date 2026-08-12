import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { ArrowLeft, Check, ChevronsUpDown, RefreshCw, Search } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { loadHostDetailData } from "@/comparison/dataLoaders";
import DateRangeFilter, {
  buildDateRangeParams,
} from "@/comparison/components/DateRangeFilter";
import HostDetailView from "@/comparison/views/HostDetailView";
import { streamerRoomNames } from "@/lib/streamers";
import { isAbandonedStreamer, streamerStatusLabel } from "@/lib/streamer-status";

function streamerOptionRooms(streamer) {
  return streamerRoomNames(streamer).join("、") || "未绑定直播间";
}

function streamerOptionMeta(streamer) {
  return `${streamerOptionRooms(streamer)} · ${streamerStatusLabel(
    streamer.cooperationStatus
  )}`;
}

function matchesStreamerQuery(streamer, query) {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return true;
  return `${streamer.name} ${streamerOptionMeta(streamer)}`
    .toLowerCase()
    .includes(keyword);
}

export function StreamerDetailView() {
  const navigate = useNavigate();
  const location = useLocation();
  const { hostName = "" } = useParams();
  const switcherRef = useRef(null);
  const [data, setData] = useState(null);
  const [params, setParams] = useState(() =>
    buildDateRangeParams(new URLSearchParams(location.search))
  );
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [switcherLoading, setSwitcherLoading] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [streamerQuery, setStreamerQuery] = useState("");
  const [error, setError] = useState("");
  const [switcherError, setSwitcherError] = useState("");
  const returnTo = useMemo(() => {
    const candidate = new URLSearchParams(location.search).get("returnTo") || "";
    return candidate.startsWith("/streamers") ? candidate : "/streamers";
  }, [location.search]);

  const sortedStreamers = useMemo(
    () =>
      [...streamers].sort(
        (left, right) =>
          Number(right.isActive) - Number(left.isActive) ||
          left.name.localeCompare(right.name, "zh-CN")
      ),
    [streamers]
  );

  const detailData = data?.hostName === hostName ? data : null;
  const currentStreamer = sortedStreamers.find(
    (streamer) => streamer.name === hostName
  );
  const filteredStreamers = useMemo(
    () =>
      sortedStreamers.filter((streamer) =>
        matchesStreamerQuery(streamer, streamerQuery)
      ),
    [sortedStreamers, streamerQuery]
  );

  const load = useCallback(async () => {
    if (!hostName) return;
    setLoading(true);
    setError("");
    try {
      setData(await loadHostDetailData(hostName, params));
    } catch (err) {
      setError(err.message || "读取主播详情失败");
    } finally {
      setLoading(false);
    }
  }, [hostName, params]);

  const loadStreamers = useCallback(async () => {
    setSwitcherLoading(true);
    setSwitcherError("");
    try {
      const result = await api.get("/api/schedules/streamers");
      setStreamers(result.data || []);
    } catch (err) {
      setSwitcherError(err.message || "读取主播列表失败");
    } finally {
      setSwitcherLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadStreamers();
  }, [loadStreamers]);

  useEffect(() => {
    setParams(buildDateRangeParams(new URLSearchParams(location.search)));
  }, [location.search]);

  useEffect(() => {
    setSwitcherOpen(false);
    setStreamerQuery("");
  }, [hostName]);

  useEffect(() => {
    if (!switcherOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!switcherRef.current?.contains(event.target)) {
        setSwitcherOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [switcherOpen]);

  const handleOpenSession = useCallback(
    (sheetId) => {
      if (!sheetId) return;
      navigate(`/live-comparison/session/${sheetId}`);
    },
    [navigate]
  );

  const handleHostSelect = useCallback(
    (nextHostName) => {
      if (!nextHostName || nextHostName === hostName) return;
      navigate({
        pathname: `/streamers/${encodeURIComponent(nextHostName)}`,
        search: location.search,
      });
    },
    [hostName, location.search, navigate]
  );

  const handleDateRangeChange = useCallback((nextParams) => {
    setParams(nextParams);
    setData(null);
  }, []);

  return (
    <Layout>
      <div className="mx-auto max-w-7xl">
        <header className="mb-4 space-y-3 md:mb-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
                主播管理 · 主播详情
              </p>
              <h1 className="mt-1 text-2xl font-bold text-ed-ink">
                {detailData?.hostName || hostName || "主播详情"}
              </h1>
            </div>
            <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto sm:justify-end">
              <div ref={switcherRef} className="relative w-full sm:w-72">
                <span
                  id="streamer-switcher-label"
                  className="mb-1 block text-xs text-ed-muted"
                >
                  切换主播
                </span>
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={switcherOpen}
                  aria-labelledby="streamer-switcher-label"
                  disabled={sortedStreamers.length === 0 && !switcherLoading}
                  onClick={() => setSwitcherOpen((open) => !open)}
                  className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-left text-ed-ink shadow-sm outline-none transition hover:bg-ed-surface-soft focus:border-ed-primary disabled:cursor-not-allowed disabled:text-ed-muted"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">
                      {currentStreamer?.name || hostName || "选择主播"}
                    </span>
                    <span
                      className="block truncate text-[11px] text-ed-muted"
                      title={
                        currentStreamer
                          ? streamerOptionMeta(currentStreamer)
                          : switcherLoading
                            ? "主播列表加载中"
                            : "当前页面主播"
                      }
                    >
                      {currentStreamer
                        ? streamerOptionMeta(currentStreamer)
                        : switcherLoading
                          ? "主播列表加载中"
                          : "当前页面主播"}
                    </span>
                  </span>
                  <ChevronsUpDown className="h-4 w-4 shrink-0 text-ed-muted" />
                </button>

                {switcherOpen ? (
                  <div className="absolute right-0 z-30 mt-2 w-full min-w-[20rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-ed-border bg-ed-surface shadow-lg">
                    <div className="border-b border-ed-border p-2">
                      <label className="relative block">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
                        <input
                          type="search"
                          autoFocus
                          aria-label="搜索主播或直播间"
                          value={streamerQuery}
                          onChange={(event) => setStreamerQuery(event.target.value)}
                          placeholder="搜索主播或直播间"
                          className="h-9 w-full rounded-md border border-ed-border bg-ed-surface-soft pl-8 pr-3 text-sm text-ed-ink outline-none focus:border-ed-primary"
                        />
                      </label>
                    </div>
                    <div
                      role="listbox"
                      aria-labelledby="streamer-switcher-label"
                      className="max-h-80 overflow-y-auto py-1"
                    >
                      {switcherLoading ? (
                        <div className="px-3 py-3 text-sm text-ed-muted">
                          主播列表加载中
                        </div>
                      ) : filteredStreamers.length > 0 ? (
                        filteredStreamers.map((streamer) => {
                          const selected = streamer.name === hostName;
                          const meta = streamerOptionMeta(streamer);
                          const archived =
                            !streamer.isActive || isAbandonedStreamer(streamer);
                          return (
                            <button
                              key={streamer.id || streamer.name}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => handleHostSelect(streamer.name)}
                              className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left text-sm transition hover:bg-ed-surface-soft ${
                                selected ? "bg-emerald-50 text-ed-ink" : "text-ed-ink"
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="flex min-w-0 items-center gap-2">
                                  <span className="truncate font-semibold">
                                    {streamer.name}
                                  </span>
                                  {archived ? (
                                    <span className="shrink-0 rounded-full bg-ed-border px-1.5 py-0.5 text-[11px] font-medium text-ed-muted">
                                      已归档
                                    </span>
                                  ) : null}
                                </span>
                                <span className="block truncate text-xs text-ed-muted" title={meta}>
                                  {meta}
                                </span>
                              </span>
                              {selected ? (
                                <Check className="h-4 w-4 text-emerald-600" />
                              ) : null}
                            </button>
                          );
                        })
                      ) : (
                        <div className="px-3 py-3 text-sm text-ed-muted">
                          没有匹配的主播
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
              <Button
                type="button"
                variant="secondary"
                icon={ArrowLeft}
                onClick={() => navigate(returnTo)}
                className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft"
              >
                返回主播管理
              </Button>
              <Button
                type="button"
                variant="secondary"
                icon={RefreshCw}
                loading={loading}
                onClick={load}
                className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft"
              >
                刷新
              </Button>
            </div>
          </div>
          <DateRangeFilter params={params} onChange={handleDateRangeChange} />
        </header>

        {switcherError ? (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
            主播切换器加载失败：{switcherError}
          </div>
        ) : null}

        {error ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {loading && !detailData ? (
          <div className="space-y-4">
            <div className="h-28 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
            <div className="h-40 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
            <div className="h-80 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
          </div>
        ) : detailData ? (
          <HostDetailView data={detailData} onOpenSession={handleOpenSession} />
        ) : null}
      </div>
    </Layout>
  );
}
