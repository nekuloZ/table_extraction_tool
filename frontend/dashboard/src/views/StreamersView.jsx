import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { streamerRecovery } from "@/lib/api-recovery";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { STREAMER_STATUS_OPTIONS } from "@/lib/streamer-status";
import {
  buildStreamerRosterStats,
  filterAndSortStreamers,
  hasStreamerRosterFilters,
  streamerId,
  streamerStage,
} from "@/streamers/lib/roster";
import {
  FilterButton,
  FilterGroup,
  FilterSelect,
} from "@/streamers/components/StreamerControls";
import {
  StreamerSelectionList,
} from "@/streamers/components/StreamerRosterList";
import { useStreamerCreation, useStreamerRequest } from "@/streamers/hooks/useStreamerCreation";
import { createLifecycleWriter, readLifecycleDetail, previewLifecycleEnd } from "@/streamers/lib/lifecycle-client";
import { StreamerEditDrawer } from "@/streamers/components/StreamerEditDrawer";
import { streamerDetailHref } from "@/streamers/lib/detail-link";
import { StreamerHrDetail } from "@/streamers/components/StreamerHrDetail";
import "@/streamers/hr-workspace.css";

function identityIssueSummary(issue, streamers) {
  const candidates = (issue.candidateStreamerIds || [])
    .map((id) => streamers.find((streamer) => Number(streamer.id) === Number(id)))
    .filter(Boolean)
    .map((streamer) => streamer.name);
  return candidates.length
    ? `候选：${candidates.join("、")}`
    : "没有可自动确认的候选档案";
}

export function StreamersView() {
  const location = useLocation();
  const navigate = useNavigate();
  const restoredContext = new URLSearchParams(location.search);
  const [products, setProducts] = useState([]);
  const creation = useStreamerCreation(api);
  const createPending = creation.pending;
  const lifecycle = useStreamerRequest(api, { scope: "lifecycle", createWriter: createLifecycleWriter });
  const [lifecycleEditing, setLifecycleEditing] = useState(false);
  const [streamers, setStreamers] = useState([]);
  const [identityIssues, setIdentityIssues] = useState([]);
  const [identityIssuesOpen, setIdentityIssuesOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [dataMayBeStale, setDataMayBeStale] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const rosterHeadingRef = useRef(null);
  const workspaceRef = useRef(null);
  const [productFilter, setProductFilter] = useState(
    () => restoredContext.get("productId") || ""
  );
  const [rosterFilter, setRosterFilter] = useState(
    () => restoredContext.get("scope") || "hired"
  );
  const [stageFilter, setStageFilter] = useState(
    () => restoredContext.get("stage") || ""
  );
  const [query, setQuery] = useState(() => restoredContext.get("query") || "");
  const [editingStreamerId, setEditingStreamerId] = useState(
    () => restoredContext.get("selected") || null
  );
  const [editorOpen, setEditorOpen] = useState(() => restoredContext.get("edit") === "1");
  const [hrSection, setHrSection] = useState('work');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [draftIsDirty, setDraftIsDirty] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(null);
  const [navigationPromptOpen, setNavigationPromptOpen] = useState(false);
  const [saveRequest, setSaveRequest] = useState(0);
  const [discardRequest, setDiscardRequest] = useState(0);
  const restoredScrollY = Number(restoredContext.get("scrollY")) || 0;

  useEffect(() => {
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    if (mobileDetailOpen) workspaceRef.current?.focus();
  }, [mobileDetailOpen, editingStreamerId]);

  useEffect(() => {
    if (createPending) { setEditingStreamerId("new"); setEditorOpen(true); }
  }, [createPending?.requestId, creation.ownerKey]);

  useEffect(() => {
    if (lifecycle.pending && !createPending) { setEditingStreamerId(String(lifecycle.pending.body.streamerId)); setEditorOpen(true); }
  }, [lifecycle.pending?.requestId, lifecycle.ownerKey, createPending?.requestId]);

  const load = async ({ preserveFeedback = false } = {}) => {
    setLoading(true);
    try {
      const [streamersResult, identityIssuesResult, productsResult] = await Promise.all([
        api.get("/api/schedules/streamers"),
        api.get("/api/schedules/streamers/identity-issues").catch((error) => ({
          data: [],
          error,
        })),
        api.get("/api/schedules/operating-products"),
      ]);
      if (!Array.isArray(productsResult.data)) throw new Error("经营品读取结果无效，请重试。");
      setProducts(productsResult.data);
      setStreamers(streamersResult.data || []);
      setIdentityIssues(identityIssuesResult.data || []);
      setHasLoaded(true);
      setDataMayBeStale(false);
      if (identityIssuesResult.error) {
        setFeedback(streamerRecovery(identityIssuesResult.error));
      } else if (!preserveFeedback) {
        setFeedback(null);
      }
      return { ok: true };
    } catch (err) {
      setFeedback(streamerRecovery(err));
      setDataMayBeStale(hasLoaded);
      return { ok: false };
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!createPending && !lifecycle.pending && !lifecycleEditing) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [createPending, lifecycle.pending, lifecycleEditing]);

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!hasLoaded || !restoredScrollY || typeof window === "undefined") return;
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, restoredScrollY));
    return () => window.cancelAnimationFrame(frame);
  }, [hasLoaded, restoredScrollY]);


  const { hiredCount, attentionCount, archivedCount } = useMemo(
    () => buildStreamerRosterStats(streamers, products),
    [streamers, products]
  );
  const rosterFilterOptions = useMemo(
    () => [
      { value: "hired", label: `录用池 ${hiredCount}` },
      { value: "attention", label: `需处理 ${attentionCount}` },
      { value: "archived", label: `归档 ${archivedCount}` },
      { value: "all", label: `全部 ${streamers.length}` },
    ],
    [archivedCount, attentionCount, hiredCount, streamers.length]
  );
  const stageFilterOptions = useMemo(() => {
    const counts = new Map();
    streamers.forEach((streamer) => {
      const stage = streamerStage(streamer);
      counts.set(stage, (counts.get(stage) || 0) + 1);
    });
    return [
      { value: "", label: `全部阶段 ${streamers.length}` },
      ...STREAMER_STATUS_OPTIONS.map((option) => ({
        ...option,
        label: `${option.label} ${counts.get(option.value) || 0}`,
      })),
    ];
  }, [streamers]);
  const hasFilters = hasStreamerRosterFilters({
    productFilter,
    query,
    rosterFilter,
    stageFilter,
  });

  const sortedStreamers = useMemo(() => {
    return filterAndSortStreamers(streamers, {
      productFilter,
      rosterFilter,
      stageFilter,
      query,
      products,
    });
  }, [streamers, products, productFilter, rosterFilter, stageFilter, query]);

  useEffect(() => {
    if (!hasLoaded || lifecycle.pending || lifecycleEditing || editorOpen) return;
    setEditingStreamerId((currentId) => {
      if (currentId === "new") return currentId;
      const currentVisible = sortedStreamers.some(
        (streamer) => streamerId(streamer) === String(currentId || "")
      );
      return currentVisible
        ? currentId
        : sortedStreamers[0]
          ? streamerId(sortedStreamers[0])
          : null;
    });
  }, [hasLoaded, sortedStreamers, lifecycle.pending, lifecycleEditing, editorOpen]);

  const editingStreamer = useMemo(
    () =>
      streamers.find(
        (streamer) => streamerId(streamer) === String(editingStreamerId || "")
      ) || null,
    [streamers, editingStreamerId]
  );

  const isCreatingStreamer = editingStreamerId === "new";
  const selectedIndex = sortedStreamers.findIndex(streamer => streamerId(streamer) === String(editingStreamerId));
  const openCreate = () => { setEditingStreamerId("new"); setEditorOpen(true); };
  const closeEditor = () => {
    setEditorOpen(false);
    setEditingStreamerId(current => current === "new" ? null : current);
    const next = new URLSearchParams(location.search); next.delete('edit');
    navigate('/streamers?' + next, { replace: true });
  };

  const detailHref = (streamer) => {
    const context = new URLSearchParams();
    if (productFilter) context.set("productId", productFilter);
    if (rosterFilter) context.set("scope", rosterFilter);
    if (stageFilter) context.set("stage", stageFilter);
    if (query) context.set("query", query);
    context.set("selected", streamerId(streamer));
    for (const key of ['startDate', 'endDate', 'pendingOnly']) {
      if (restoredContext.has(key)) context.set(key, restoredContext.get(key));
    }
    if (typeof window !== "undefined" && window.scrollY > 0) {
      context.set("scrollY", String(Math.round(window.scrollY)));
    }
    const returnTo = `/streamers?${context.toString()}`;
    return streamerDetailHref(streamerId(streamer), returnTo);
  };
  const openHr = (streamer, section = 'work') => guardDraftNavigation(() => {
    setEditingStreamerId(streamerId(streamer)); setHrSection(section); setMobileDetailOpen(true);
    setEditorOpen(false);
    const target = new URLSearchParams(detailHref(streamer).split('?')[1]).get('returnTo');
    navigate(target, { replace: true });
  });

  const guardDraftNavigation = (next) => {
    if (lifecycle.pending || lifecycleEditing) {
      setFeedback({ mode: "warning", message: "请先完成或取消当前生命周期操作；结果未知时须核对原请求。" });
      return;
    }
    if (createPending) {
      setFeedback({ mode: "warning", message: "创建结果尚未核对，请在原表单再次保存以核对原请求，不要重复新增。" });
      return;
    }
    if (!draftIsDirty) {
      next();
      return;
    }
    setPendingNavigation(() => next);
    setNavigationPromptOpen(true);
  };

  const completePendingNavigation = () => {
    const next = pendingNavigation;
    setDraftIsDirty(false);
    setNavigationPromptOpen(false);
    setPendingNavigation(null);
    next?.();
    return Boolean(next);
  };

  const discardAndContinue = () => {
    setDiscardRequest((current) => current + 1);
    completePendingNavigation();
  };

  const saveAndContinue = () => {
    setNavigationPromptOpen(false);
    setSaveRequest((current) => current + 1);
  };

  const applyClearFilters = () => {
    setProductFilter("");
    setRosterFilter("hired");
    setStageFilter("");
    setQuery("");
  };

  const clearFilters = () => guardDraftNavigation(applyClearFilters);

  const handleCreate = async (payload) => {
    try {
      const result = await creation.submit(payload);
      setStreamers(result.streamers);
      setEditingStreamerId(streamerId(result.streamer));
      setProductFilter("");
      setRosterFilter(result.streamer.isActive ? "hired" : "archived");
      setStageFilter("");
      setQuery("");
      setFeedback({ message: `已核对主播“${result.streamer.name}”的当前档案`, mode: "success" });
      return result.streamer;
    } catch (err) {
      const recovery = streamerRecovery(err);
      if (recovery.code !== "STREAMER_ROOM_IN_USE") {
        setFeedback(recovery);
      }
      throw err;
    }
  };

  const handleResolveRoomInUse = (affectedEntries) => {
    const firstEntry = Array.isArray(affectedEntries)
      ? affectedEntries[0]
      : null;
    if (!firstEntry?.roomId || !firstEntry?.scheduleDate || !firstEntry?.id) return;
    const context = new URLSearchParams({
      roomId: String(firstEntry.roomId),
      date: String(firstEntry.scheduleDate),
      entryId: String(firstEntry.id),
    });
    navigate(`/schedule?${context.toString()}`);
  };

  const handleUpdate = async (id, patch) => {
    try {
      const result = await api.put(`/api/schedules/streamers/${id}`, patch);
      setStreamers((prev) =>
        prev.map((item) => (item.id === id ? result.data : item))
      );
      setFeedback({
        message: `已更新主播“${result.data.name}”`,
        mode: "success",
      });
      return result.data;
    } catch (err) {
      setFeedback(streamerRecovery(err));
      throw err;
    }
  };

  const handleDelete = async (streamer) => {
    if (!window.confirm(`删除主播“${streamer.name}”？`)) return false;
    try {
      await api.delete(`/api/schedules/streamers/${streamer.id}`, {
        expectedRevision: streamer.revision,
      });
      setStreamers((prev) => prev.filter((item) => item.id !== streamer.id));
      setFeedback({ message: `已删除主播“${streamer.name}”`, mode: "success" });
      return { removed: true };
    } catch (err) {
      const recovery = streamerRecovery(err);
      setFeedback(recovery);
      return {
        removed: false,
        archiveSuggested: recovery.code === "STREAMER_IN_USE",
      };
    }
  };

  const handleLifecycle = async (body) => {
    const result = await lifecycle.submit(body);
    setStreamers(previous => previous.map(row => Number(row.id) === Number(result.streamer.id) ? result.streamer : row));
    setFeedback({ mode: "success", message: "生命周期操作已核对，已读取当前档案；历史与未来排班保留。" });
    return result.streamer;
  };
  const handleLifecycleDetail = streamer => readLifecycleDetail(api, streamer.id);
  const handleArchivePreview = body => previewLifecycleEnd(api, body);

  const handleRecoveryRefresh = async () => {
    const result = await load({ preserveFeedback: true });
    if (result.ok) {
      setFeedback({
        message: "已刷新主播列表；当前编辑草稿已保留，请核对后再次保存。",
        mode: "success",
      });
    }
    return result.ok;
  };

  const pendingMessages = feedback && hasLoaded
    ? [{
        id: "streamer-feedback",
        title: "主播管理",
        message: feedback.message,
        mode: feedback.mode,
        actionLabel: feedback.action === "refresh" ? "刷新并保留草稿" : null,
        onAction: feedback.action === "refresh" ? handleRecoveryRefresh : null,
        pending: loading,
        onDismiss: () => setFeedback(null),
      }]
    : [];

  return (
    <Layout pendingMessages={pendingMessages}>
    {!creation.ready ? (
      <section role="status" className="mb-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-3 text-sm text-ed-ink">
        <p>{creation.error || "正在核对创建请求所属员工，新增操作暂不可用。"}</p>
        {creation.error ? <div className="mt-2 flex flex-wrap gap-3">
          <button type="button" onClick={() => creation.refresh()} className="min-h-11 rounded-md border border-ed-border px-3">重试核对创建请求</button>
          <a href="/login?returnPath=%2Fstreamers" className="inline-flex min-h-11 items-center underline">登录与退出</a>
        </div> : null}
      </section>
    ) : null}
    <div className={`streamer-hr mx-auto max-w-screen-2xl space-y-4 ${mobileDetailOpen ? 'streamer-hr-open' : ''}`}>
        <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · 人事工作台
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">主播管理</h1>
            <p className="mt-1 text-sm text-ed-ink-soft">
              核对直播工作量，维护人员档案与合作历程。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => guardDraftNavigation(() => load())}
              disabled={loading}
              title={draftIsDirty ? "先保存或放弃当前草稿后刷新" : "刷新主播列表"}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={() => guardDraftNavigation(openCreate)}
              aria-expanded={isCreatingStreamer}
              disabled={!hasLoaded || dataMayBeStale || !creation.ready}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              新增主播
            </button>
          </div>
        </header>

        {lifecycle.pending && (!editingStreamer || Number(editingStreamer.id) !== lifecycle.pending.body.streamerId) ? (
          <section role="alert" className="break-all border border-ed-warning/35 bg-ed-warning-soft p-3 text-sm">
            <p>主播 #{lifecycle.pending.body.streamerId} 的生命周期请求尚未核清；当前列表无法定位原档案，不能改绑其他主播。</p>
            <p>请求编号：{lifecycle.pending.requestId}</p>
            <button type="button" disabled={!lifecycle.ready || Boolean(createPending)} className="min-h-11 underline" onClick={() => handleLifecycle(lifecycle.pending.body).catch(error => setFeedback(streamerRecovery(error)))}>核对原生命周期请求</button>
          </section>
        ) : null}

        <div className="streamer-hr-grid">
          <aside className="streamer-hr-filters space-y-4">
          <section className="rounded-lg border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4 xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none">
          <div className="space-y-4">
            <label className="relative block xl:hidden">
              <span className="sr-only">搜索主播、经营品、录用状态或备注</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
              <input
                type="search"
                value={query}
                  onChange={(event) =>
                    guardDraftNavigation(() => setQuery(event.target.value))
                  }
                placeholder="搜索主播、经营品、状态或备注"
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface pl-9 pr-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <div className="space-y-3">
              <FilterGroup label="管理视角">
                {rosterFilterOptions.map((option) => (
                  <FilterButton
                    key={option.value}
                    active={rosterFilter === option.value}
                        onClick={() =>
                          guardDraftNavigation(() => setRosterFilter(option.value))
                        }
                    label={option.label}
                  />
                ))}
              </FilterGroup>
              <FilterGroup label="合作阶段">
                <FilterSelect
                  value={stageFilter}
                      onChange={(value) =>
                        guardDraftNavigation(() => setStageFilter(value))
                      }
                  options={stageFilterOptions}
                  ariaLabel="按合作阶段筛选"
                />
              </FilterGroup>
              {restoredContext.has("room") && !restoredContext.has("productId") ? (
                <p role="status" className="text-xs text-ed-warning">直播间筛选不再使用，请按经营品重新选择。</p>
              ) : null}
              <FilterGroup label="经营品">
                <FilterButton
                  active={!productFilter}
                      onClick={() => guardDraftNavigation(() => setProductFilter(""))}
                  label="全部"
                />
                {productFilter && !products.some(product => String(product.id) === productFilter) ? (
                  <p role="status" className="text-xs text-ed-warning">筛选品 #{productFilter} 不在当前字典中；范围已保留，请重新选择或清除筛选。</p>
                ) : null}
                {products.map((product) => (
                  <FilterButton
                    key={product.id}
                    active={productFilter === String(product.id)}
                        onClick={() =>
                          guardDraftNavigation(() => setProductFilter(String(product.id)))
                        }
                    label={product.name}
                  />
                ))}
              </FilterGroup>
            </div>
          </div>
        </section>

        {identityIssues.length > 0 ? (
          <section aria-label="主播身份待确认" className="rounded-lg border border-ed-border bg-ed-surface p-3 text-sm md:p-4">
            <button
              type="button"
              aria-expanded={identityIssuesOpen}
              onClick={() => setIdentityIssuesOpen((open) => !open)}
              className="flex w-full items-start justify-between gap-3 text-left"
            >
              <span>
                <strong className="block text-ed-ink">身份检查 · {identityIssues.length} 条待人工确认</strong>
                <span className="mt-1 block text-xs text-ed-muted">只读展示历史快照与候选档案；系统不会自动合并或改写排班。</span>
              </span>
              <span className="shrink-0 text-sm text-ed-primary">{identityIssuesOpen ? "收起" : "展开检查"}</span>
            </button>
            {identityIssuesOpen && (
              <ul className="mt-3 divide-y divide-ed-border border-t border-ed-border text-xs">
                {identityIssues.map((issue) => (
                  <li key={issue.id} className="py-2 text-ed-ink-soft">
                    {issue.scheduleDate || "历史排班"} · {issue.roomName || "未命名直播间"} · {issue.hostNameSnapshot || "未命名主播"} · {identityIssueSummary(issue, streamers)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
          </aside>

        <section className="streamer-hr-roster space-y-2">
          <div className="xl:border-b xl:border-ed-border xl:p-4">
          <div className="hidden xl:flex items-center gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">搜索主播、经营品、录用状态或备注</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
              <input
                type="search"
                value={query}
                onChange={(event) =>
                  guardDraftNavigation(() => setQuery(event.target.value))
                }
                placeholder="搜索主播、经营品或备注"
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface pl-9 pr-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <button
              type="button"
              onClick={() => guardDraftNavigation(() => load())}
              disabled={loading}
              title={draftIsDirty ? "先保存或放弃当前草稿后刷新" : "刷新主播列表"}
              aria-label="刷新主播列表"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => guardDraftNavigation(openCreate)}
              aria-label="新增主播"
              aria-expanded={isCreatingStreamer}
              disabled={!hasLoaded || dataMayBeStale || !creation.ready}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ed-primary text-ed-surface shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between xl:mt-3">
            <div>
              <h2
                ref={rosterHeadingRef}
                tabIndex={-1}
                className="text-base font-bold text-ed-ink"
              >
                {rosterFilterOptions.find((option) => option.value === rosterFilter)?.label || "主播花名册"}
              </h2>
              <p className="text-xs text-ed-muted">
                显示 {sortedStreamers.length} / {streamers.length} 位
              </p>
            </div>
              <div className="flex flex-wrap gap-2">
                {hasFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
                >
                  <X className="h-4 w-4" />
                    清除筛选
                  </button>
                ) : null}
              </div>
          </div>
          </div>

          <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          {loading && !hasLoaded ? (
            <div className="rounded-lg border border-ed-border bg-ed-surface p-8 text-center text-sm text-ed-muted">
              正在读取主播…
            </div>
          ) : !hasLoaded && feedback?.mode === "error" ? (
            <div
              role="alert"
              className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft p-8 text-center text-sm"
            >
              <strong className="mb-1 block text-ed-danger">主播列表读取失败</strong>
              <span className="block text-ed-ink-soft">
                请重试，读取成功前不会把数据源异常显示成空花名册。
              </span>
              <button
                type="button"
                onClick={() => load()}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 font-medium text-ed-danger transition hover:bg-ed-surface-soft"
              >
                <RefreshCw className="h-4 w-4" />
                重新读取
              </button>
            </div>
          ) : streamers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface p-8 text-center text-sm">
              <strong className="mb-1 block text-ed-ink">还没有主播档案</strong>
              <span className="block text-ed-muted">
                新建第一位主播后，即可维护合作阶段和归属品。
              </span>
              <button
                type="button"
                  disabled={dataMayBeStale || !creation.ready}
                  onClick={() =>
                    guardDraftNavigation(openCreate)
                    }
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-ed-primary px-3 font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                新建主播
              </button>
            </div>
          ) : sortedStreamers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface p-8 text-center text-sm">
              <strong className="mb-1 block text-ed-ink">暂无匹配主播</strong>
              <span className="block text-ed-muted">
                可以清除筛选，或点击右上角新增主播。
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-3 font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
              >
                <X className="h-4 w-4" />
                清除筛选
              </button>
            </div>
              ) : (
                <StreamerSelectionList
                  streamers={sortedStreamers}
                  products={products}
                  selectedId={editingStreamerId}
                  workbench
                  onSelect={(streamer) =>
                    openHr(streamer)
                  }
                  onOpenSection={openHr}
                />
              )}
          </div>
            </section>
            <section ref={workspaceRef} tabIndex={-1} className="streamer-hr-workspace" aria-label="主播核对工作区">
              <button type="button" className="streamer-hr-button streamer-hr-back" onClick={() => { setMobileDetailOpen(false); window.requestAnimationFrame(() => rosterHeadingRef.current?.focus()); }}>返回主播名册</button>
              {editingStreamer && !isCreatingStreamer ? <StreamerHrDetail
                key={editingStreamer.id} id={Number(editingStreamer.id)} embedded section={hrSection}
                onSectionChange={setHrSection} revision={editingStreamer.revision}
                returnTo={new URLSearchParams(detailHref(editingStreamer).split('?')[1]).get('returnTo')}
                onEdit={() => guardDraftNavigation(() => setEditorOpen(true))}
                navigation={<>
                  <button type="button" className="streamer-hr-button" disabled={selectedIndex <= 0} onClick={() => openHr(sortedStreamers[selectedIndex - 1], hrSection)}>上一位</button>
                  <button type="button" className="streamer-hr-button" disabled={selectedIndex < 0 || selectedIndex >= sortedStreamers.length - 1} onClick={() => openHr(sortedStreamers[selectedIndex + 1], hrSection)}>下一位</button>
                </>}/>
                : <p className="p-6 text-sm text-ed-muted">从人员清单选择一位主播，或新建一份完整档案。</p>}
            </section>
            </div>
      </div>
              {editorOpen && (editingStreamer || isCreatingStreamer) ? (
                <StreamerEditDrawer
                  key={creation.ownerKey + ":" + lifecycle.ownerKey}
                  streamer={editingStreamer}
                  products={products}
                  createPending={createPending}
                  createBlocked={!creation.ready}
                  onRetryCreation={creation.refresh}
                  creationError={creation.error}
                  onClose={closeEditor}
                  isNew={isCreatingStreamer}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onDelete={handleDelete}
                  onLifecycle={handleLifecycle}
                  onLifecycleDetail={handleLifecycleDetail}
                  onArchivePreview={handleArchivePreview}
                  lifecycle={lifecycle}
                  onLifecycleEditingChange={setLifecycleEditing}
                  onResolveRoomInUse={handleResolveRoomInUse}
                  onRefresh={handleRecoveryRefresh}
                  fallbackFocusRef={rosterHeadingRef}
                  embedded={false}
                  detailHref={editingStreamer ? detailHref(editingStreamer) : ""}
                  onDirtyChange={setDraftIsDirty}
                  saveRequest={saveRequest}
                  discardRequest={discardRequest}
                  onSaveComplete={completePendingNavigation}
                  writesBlocked={dataMayBeStale}
                />
              ) : null}
          {navigationPromptOpen ? (
            <div className="fixed inset-0 z-[60] flex items-end bg-ed-ink/30 p-4 sm:items-center sm:justify-center">
              <section
                role="alertdialog"
                aria-modal="true"
                aria-label="未保存主播修改"
                className="w-full max-w-md rounded-lg border border-ed-border bg-ed-surface p-4 shadow-xl"
              >
                <h2 className="text-base font-semibold text-ed-ink">保留未保存修改？</h2>
                <p className="mt-2 text-sm text-ed-ink-soft">
                  切换主播或范围前，请保存当前配置，或明确放弃本次修改。
                </p>
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setNavigationPromptOpen(false)}
                    className="h-10 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink-soft hover:bg-ed-surface-soft"
                  >
                    继续编辑
                  </button>
                  <button
                    type="button"
                    onClick={discardAndContinue}
                    className="h-10 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 text-sm font-medium text-ed-danger hover:bg-ed-danger-soft"
                  >
                    放弃修改
                  </button>
                  <button
                    type="button"
                    onClick={saveAndContinue}
                    className="h-10 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface hover:opacity-90"
                  >
                    保存并继续
                  </button>
                </div>
              </section>
            </div>
          ) : null}
    </Layout>
  );
}
