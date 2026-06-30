import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@tremor/react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { loadHostDetailData } from "@/comparison/dataLoaders";
import HostDetailView from "@/comparison/views/HostDetailView";
import { streamerRoomNames } from "@/lib/streamers";

function streamerOptionLabel(streamer) {
  const rooms = streamerRoomNames(streamer).join("、");
  const status = streamer.isActive ? "" : " · 已停用";
  return `${streamer.name}${rooms ? ` · ${rooms}` : ""}${status}`;
}

export function StreamerDetailView() {
  const navigate = useNavigate();
  const { hostName = "" } = useParams();
  const [data, setData] = useState(null);
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [switcherLoading, setSwitcherLoading] = useState(false);
  const [error, setError] = useState("");
  const [switcherError, setSwitcherError] = useState("");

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
  const currentInSwitcher = sortedStreamers.some(
    (streamer) => streamer.name === hostName
  );

  const load = useCallback(async () => {
    if (!hostName) return;
    setLoading(true);
    setError("");
    try {
      setData(await loadHostDetailData(hostName));
    } catch (err) {
      setError(err.message || "读取主播详情失败");
    } finally {
      setLoading(false);
    }
  }, [hostName]);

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

  const handleOpenSession = useCallback(
    (sheetId) => {
      if (!sheetId) return;
      navigate(`/live-comparison/session/${sheetId}`);
    },
    [navigate]
  );

  const handleHostChange = useCallback(
    (event) => {
      const nextHostName = event.target.value;
      if (!nextHostName || nextHostName === hostName) return;
      navigate(`/streamers/${encodeURIComponent(nextHostName)}`);
    },
    [hostName, navigate]
  );

  return (
    <Layout>
      <div className="mx-auto max-w-7xl">
        <header className="mb-4 md:mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
              主播管理 · 主播详情
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">
              {detailData?.hostName || hostName || "主播详情"}
            </h1>
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto sm:justify-end">
            <label className="grid w-full gap-1 text-xs text-ed-muted sm:w-64">
              <span>切换主播</span>
              <select
                value={hostName}
                onChange={handleHostChange}
                disabled={switcherLoading || sortedStreamers.length === 0}
                className="h-9 w-full rounded-md border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none focus:border-ed-primary disabled:cursor-not-allowed disabled:text-ed-muted"
              >
                {!currentInSwitcher && hostName ? (
                  <option value={hostName}>{hostName}</option>
                ) : null}
                {sortedStreamers.map((streamer) => (
                  <option key={streamer.id || streamer.name} value={streamer.name}>
                    {streamerOptionLabel(streamer)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="secondary"
              icon={ArrowLeft}
              onClick={() => navigate("/streamers")}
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
