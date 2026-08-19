import { Navigate, useLocation, useParams } from "react-router-dom";
import { Layout } from "@/components/Layout";

function stableReturnTarget(search) {
  const candidate = new URLSearchParams(search).get("returnTo") || "";
  return candidate.startsWith("/streamers") ? candidate : "/streamers";
}

/**
 * 主播管理页的详情入口收口为分析模块的主播档案。
 * 稳定 streamerId 与返回主播管理的上下文被保留，详情展示职责统一迁入分析模块。
 */
export function StreamerDetailView() {
  const { streamerId = "" } = useParams();
  const location = useLocation();
  const stableStreamerId = Number(streamerId);

  if (!Number.isInteger(stableStreamerId) || stableStreamerId <= 0) {
    return (
      <Layout>
        <section className="mx-auto max-w-xl border border-ed-danger/40 bg-ed-danger-soft p-5 text-sm text-ed-danger" role="alert">
          主播标识无效。
        </section>
      </Layout>
    );
  }

  const search = new URLSearchParams(location.search);
  search.set("focusStreamerId", String(stableStreamerId));
  search.set("streamerIds", String(stableStreamerId));
  search.set("returnTo", stableReturnTarget(location.search));
  return <Navigate to={{ pathname: "/streamer-comparison", search: `?${search.toString()}` }} replace />;
}
