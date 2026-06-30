import { useCallback, useEffect, useState } from "react";
import { Button } from "@tremor/react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { loadHostDetailData } from "@/comparison/dataLoaders";
import HostDetailView from "@/comparison/views/HostDetailView";

export function StreamerDetailView() {
  const navigate = useNavigate();
  const { hostName = "" } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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

  useEffect(() => {
    load();
  }, [load]);

  const handleOpenSession = useCallback(
    (sheetId) => {
      if (!sheetId) return;
      navigate(`/live-comparison/session/${sheetId}`);
    },
    [navigate]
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
              {data?.hostName || hostName || "主播详情"}
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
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

        {error ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {loading && !data ? (
          <div className="space-y-4">
            <div className="h-28 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
            <div className="h-40 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
            <div className="h-80 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
          </div>
        ) : data ? (
          <HostDetailView data={data} onOpenSession={handleOpenSession} />
        ) : null}
      </div>
    </Layout>
  );
}
