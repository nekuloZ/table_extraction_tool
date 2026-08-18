import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import ComparisonApp from "@/comparison/App";

function returnTarget(search) {
  const candidate = new URLSearchParams(search).get("returnTo") || "";
  return candidate.startsWith("/streamers") ? candidate : "/streamers";
}

/**
 * 主播详情以 stable streamerId 为唯一入口；历史同名主播不会被合并。
 * 场次数据复用来源隔离的对比树，保留账号→日期→连续开播链的证据层级。
 */
export function StreamerDetailView() {
  const { streamerId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const stableStreamerId = Number(streamerId);
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/api/schedules/streamers");
      setStreamers(response.data || []);
    } catch (requestError) {
      setError(requestError.message || "读取主播档案失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const currentStreamer = useMemo(
    () => streamers.find((streamer) => Number(streamer.id) === stableStreamerId) || null,
    [stableStreamerId, streamers]
  );
  const currentReturnTarget = useMemo(() => returnTarget(location.search), [location.search]);

  if (!Number.isInteger(stableStreamerId) || stableStreamerId <= 0) {
    return (
      <Layout>
        <section className="mx-auto max-w-xl border border-ed-danger/40 bg-ed-danger-soft p-5 text-sm text-ed-danger" role="alert">
          <h1 className="sr-only">主播详情</h1>
          主播标识无效。
          <button type="button" onClick={() => navigate("/streamers")} className="ml-3 font-semibold underline">返回主播列表</button>
        </section>
      </Layout>
    );
  }

  if (loading) {
    return (
      <Layout>
        <div className="mx-auto max-w-[1680px] space-y-3" aria-busy="true" aria-label="正在读取主播档案">
          <h1 className="sr-only">主播详情</h1>
          <div className="h-16 animate-pulse border border-ed-border bg-ed-surface" />
          <div className="h-64 animate-pulse border border-ed-border bg-ed-surface" />
        </div>
      </Layout>
    );
  }

  if (error || !currentStreamer) {
    return (
      <Layout>
        <section className="mx-auto max-w-xl border border-ed-danger/40 bg-ed-danger-soft p-5 text-sm text-ed-danger" role="alert">
          <h1 className="sr-only">主播详情</h1>
          <p>{error || "未找到该主播档案；它可能已被删除。"}</p>
          <div className="mt-3 flex gap-3">
            {error ? <button type="button" onClick={load} className="font-semibold underline">重新读取</button> : null}
            <button type="button" onClick={() => navigate(currentReturnTarget)} className="font-semibold underline">返回主播列表</button>
          </div>
        </section>
      </Layout>
    );
  }

  return (
    <Layout>
      <ComparisonApp
        streamerId={stableStreamerId}
        eyebrow="主播管理 · 账号与场次记录"
        pageTitle={`${currentStreamer.name} · 场次记录`}
        description="按账号展开日期内的连续开播链；直播与千川数据分别核对。"
        onBack={() => navigate(currentReturnTarget)}
      />
    </Layout>
  );
}
