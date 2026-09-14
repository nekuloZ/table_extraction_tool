import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  History,
  Link2,
  Loader2,
  Plus,
  RefreshCcw,
} from "lucide-react";
import { api } from "@/api";
import { StatusPill } from "../../components/StatusPill";
import { CompetitorTaskDrawer } from "../CompetitorTaskDrawer";
import { RunEvidencePanel } from "./RunEvidencePanel";
import { CollectionTargetLedger } from "./CollectionTargetLedger";
import { ProfileConfirmationDrawer } from "./ProfileConfirmationDrawer";
import {
  COLLECTION_INPUT_CLASS,
  FieldHint,
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  formatCollectionTime,
} from "./collectionUi";
import {
  buildCollectionReadiness,
  buildCollectionSummary,
  buildCollectionTargetRows,
  clearCollectionTargetDraft,
  collectionCategoryOptions,
  collectionSessionLabel,
  isCollectionSessionReady,
  createCollectionTargetDraft,
  filterCollectionSessions,
  readCollectionTargetDraft,
  sortCollectionTargetRows,
  platformCategoryPathFromLeaf,
  refreshPlatformCategoryPath,
  validateCollectionTargetDraft,
  writeCollectionTargetDraft,
} from "./collectionModel";

const EMPTY_DATA = { targets: [], runs: [], sessions: [], health: null, revision: null, computedAt: null };
const INPUT_CLASS = COLLECTION_INPUT_CLASS;
const formatTime = formatCollectionTime;
const MANUAL_RUN_STATUS_POLL_INTERVAL_MS = 3_000;
const MANUAL_RUN_STATUS_POLL_ATTEMPTS = 30;
const IDENTITY_LOOKUP_POLL_INTERVAL_MS = 2_000;
// 与服务端 30 分钟 TTL 对齐。查询由单个抽屉触发，2 秒一次的轻量状态读取
// 能在终端离线恢复或数据库主动标记 expired 后立即解除“查询中”锁定。
const IDENTITY_LOOKUP_POLL_ATTEMPTS = 900;
const ACTIVE_RUN_STATUSES = new Set(["queued", "claimed", "running", "retrying"]);

// 业务工作台只保留目标账本与运行记录；终端拥有会话管理和登录态。
const WORK_SURFACES = [
  { key: "targets", label: "同行目标", icon: Link2 },
  { key: "evidence", label: "运行记录", icon: History },
];

function dashboardData(value = {}) {
  return {
    targets: Array.isArray(value.targets) ? value.targets : [],
    // 当前账本只携带每个目标的一条最新任务。历史任务必须进入运行证据面
    // 按目标翻页，不能被全局最近 50 条截断。
    runs: Array.isArray(value.latestRuns) ? value.latestRuns : [],
    sessions: Array.isArray(value.sessions) ? value.sessions : [],
    health: {
      businessDate: value.businessDate || "",
      scheduleWindow: value.schedule || null,
      counts: value.today?.counts || {},
      manual: { counts: value.today?.manualCounts || {} },
      targets: Array.isArray(value.today?.targets) ? value.today.targets : [],
      attentionTargetCount: Number(value.today?.attentionTargetCount || 0),
    },
    revision: value.revision || null,
    computedAt: value.computedAt || null,
  };
}

function sessionStorageForBrowser() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

export function CompetitorCollectionManagement() {
  const [activeSurface, setActiveSurface] = useState("targets");
  const [evidenceTargetId, setEvidenceTargetId] = useState("");
  const [data, setData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drawer, setDrawer] = useState(null);
  const [profileTarget, setProfileTarget] = useState(null);
  const [quickDouyinAccountId, setQuickDouyinAccountId] = useState("");
  const [quickEntryError, setQuickEntryError] = useState("");
  const [targetDraft, setTargetDraft] = useState(createCollectionTargetDraft());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [identityLookup, setIdentityLookup] = useState(null);
  const [identityLookupPollsRemaining, setIdentityLookupPollsRemaining] = useState(0);
  const [categoryCatalog, setCategoryCatalog] = useState(null);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [draftRecovered, setDraftRecovered] = useState(false);
  const [returnToTargetAfterSession, setReturnToTargetAfterSession] = useState(false);
  const [highlightedTargetId, setHighlightedTargetId] = useState(null);
  const [selectedTargetId, setSelectedTargetId] = useState(null);
  const [manualRunTargetId, setManualRunTargetId] = useState(null);
  const [manualRunStatusPollsRemaining, setManualRunStatusPollsRemaining] = useState(0);
  const [actionMenuTargetId, setActionMenuTargetId] = useState(null);
  const [targetFilter, setTargetFilter] = useState("all");
  const [targetSort, setTargetSort] = useState({ key: "attentionRank", direction: "asc" });
  const quickEntryRef = useRef(null);
  const firstFieldRef = useRef(null);
  const dataRef = useRef(EMPTY_DATA);
  const loadRevisionRef = useRef(0);
  const loadInFlightRef = useRef(0);

  const load = async ({ quiet = false, background = false } = {}) => {
    const revision = ++loadRevisionRef.current;
    loadInFlightRef.current += 1;
    if (!background) {
      if (quiet) setRefreshing(true);
      else setLoading(true);
    }
    if (!background) setError("");
    try {
      const response = await api.get("/api/competitors/collection/dashboard");
      const nextData = dashboardData(response?.data || {});
      if (revision !== loadRevisionRef.current) return dataRef.current;
      dataRef.current = nextData;
      setData(nextData);
      setError("");
    } catch (loadError) {
      if (revision !== loadRevisionRef.current) return dataRef.current;
      setError(loadError?.message || "同行采集当前账本读取失败，请重试。");
    } finally {
      loadInFlightRef.current -= 1;
      if (!background) {
        setLoading(false);
        setRefreshing(false);
      }
    }
    return dataRef.current;
  };

  useEffect(() => {
    load();
    const recoveredDraft = readCollectionTargetDraft(sessionStorageForBrowser());
    if (!recoveredDraft) return;
    setTargetDraft(recoveredDraft);
    setQuickDouyinAccountId(recoveredDraft.douyinAccountId);
    setDraftRecovered(true);
  }, []);

  // 后台保留账本、选择和编辑草稿；切回页面立即读取服务端当前状态。
  useEffect(() => {
    let pending = false;
    const refreshVisible = async () => {
      if (document.visibilityState === "hidden" || pending || loadInFlightRef.current) return;
      pending = true;
      try { await load({ background: true }); }
      finally { pending = false; }
    };
    const timer = window.setInterval(refreshVisible, 10_000);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, []);

  const collectionSessions = useMemo(() => filterCollectionSessions(data.sessions), [data.sessions]);
  const summary = useMemo(() => buildCollectionSummary({ targets: data.targets, runs: data.runs, sessions: data.sessions, health: data.health }), [data.targets, data.runs, data.sessions, data.health]);
  const scheduleWindow = data.health?.scheduleWindow || { start: "12:00", end: "12:15", label: "12:00–12:15" };
  const readiness = useMemo(
    () => buildCollectionReadiness({ ...data, now: new Date() }),
    [data]
  );
  const targetRows = useMemo(
    () => buildCollectionTargetRows({ ...data }),
    [data]
  );
  const visibleTargetRows = useMemo(() => {
    const filteredRows = targetFilter === "attention"
      ? targetRows.filter((row) => row.attentionRank < 5)
      : targetRows;
    return sortCollectionTargetRows(filteredRows, targetSort.key, targetSort.direction);
  }, [targetFilter, targetRows, targetSort]);
  const selectedTargetRow = useMemo(
    () => visibleTargetRows.find((row) => Number(row.target?.id) === Number(selectedTargetId)) || visibleTargetRows[0] || null,
    [selectedTargetId, visibleTargetRows]
  );
  const compatibleSessions = useMemo(
    () => collectionSessions.filter(isCollectionSessionReady),
    [collectionSessions]
  );
  const categoryOptions = useMemo(() => collectionCategoryOptions(categoryCatalog || {}), [categoryCatalog]);
  const confirmedCategoryScopeLabel = useMemo(
    () => categoryOptions.map((option) => option.label).join("；"),
    [categoryOptions]
  );

  useEffect(() => {
    if (drawer?.mode !== "target" || drawer.editing) return;
    writeCollectionTargetDraft(sessionStorageForBrowser(), targetDraft);
    setDraftRecovered(false);
  }, [drawer?.editing, drawer?.mode, targetDraft]);

  useEffect(() => {
    const sessionId = Number(targetDraft.collectionSessionId);
    if (drawer?.mode !== "target" || !sessionId) {
      setCategoryCatalog(null);
      setCategoryError("");
      return undefined;
    }
    let cancelled = false;
    setCategoryLoading(true);
    setCategoryError("");
    api.get("/api/competitors/collection/sessions/" + sessionId + "/categories")
      .then((response) => {
        if (!cancelled) setCategoryCatalog(response?.data || null);
      })
      .catch((loadError) => {
        if (!cancelled) {
          setCategoryCatalog(null);
          setCategoryError(loadError?.message || "当前会话的类目范围尚未确认");
        }
      })
      .finally(() => {
        if (!cancelled) setCategoryLoading(false);
      });
    return () => { cancelled = true; };
  }, [drawer?.mode, targetDraft.collectionSessionId]);

  // 平台类目是所选抖店会话在电商罗盘中确认的可搜索范围，不是用户为同行目标
  // 人工选择的标签。当前一个抖店会话对应一个确认叶子类目，读取成功后自动写入。
  useEffect(() => {
    if (drawer?.mode !== "target" || categoryLoading || !categoryCatalog || categoryOptions.length !== 1) return;
    const confirmedPath = platformCategoryPathFromLeaf(categoryCatalog, categoryOptions[0].leafId);
    if (!confirmedPath) return;
    setTargetDraft((current) => {
      if (
        String(current.collectionSessionId) !== String(targetDraft.collectionSessionId)
        || (
          current.platformCategoryPath?.leafId === confirmedPath.leafId
          && current.platformCategoryPath?.catalogVersion === confirmedPath.catalogVersion
          && current.platformCategoryPath?.confirmedAt === confirmedPath.confirmedAt
        )
      ) return current;
      return { ...current, platformCategoryPath: confirmedPath };
    });
  }, [categoryCatalog, categoryLoading, categoryOptions, drawer?.mode, targetDraft.collectionSessionId]);

  useEffect(() => {
    if (!highlightedTargetId) return undefined;
    const clearTimer = window.setTimeout(() => setHighlightedTargetId(null), 3600);
    return () => window.clearTimeout(clearTimer);
  }, [highlightedTargetId]);

  useEffect(() => {
    if (!manualRunStatusPollsRemaining) return undefined;
    const hasActiveManualRun = data.runs.some((run) =>
      run?.triggerType === "manual" && ACTIVE_RUN_STATUSES.has(run?.status)
    );
    if (!hasActiveManualRun) {
      setManualRunStatusPollsRemaining(0);
      return undefined;
    }
    const timer = window.setTimeout(async () => {
      await load({ quiet: true, background: true });
      setManualRunStatusPollsRemaining((remaining) => Math.max(0, remaining - 1));
    }, MANUAL_RUN_STATUS_POLL_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [data.runs, manualRunStatusPollsRemaining]);

  useEffect(() => {
    if (drawer?.mode !== "target" || !identityLookup?.id || !identityLookupPollsRemaining || !["queued", "claimed"].includes(identityLookup.status)) return undefined;
    const timer = window.setTimeout(async () => {
      try {
        const response = await api.get("/api/competitors/collection/identity-lookups/" + identityLookup.id);
        setIdentityLookup(response?.data || null);
        // 查询状态已能从服务端读到时，之前短暂的网关/轮询错误不再代表当前状态。
        // 真正的任务失败会由 identityLookup.errorMessage 在同一区域单独呈现。
        setFormError("");
      } catch (lookupError) {
        setFormError(lookupError?.message || "企业号查询状态读取失败，请重新查询");
        setIdentityLookupPollsRemaining(0);
        return;
      }
      setIdentityLookupPollsRemaining((remaining) => Math.max(0, remaining - 1));
    }, IDENTITY_LOOKUP_POLL_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [drawer?.mode, identityLookup, identityLookupPollsRemaining]);

  const openTargetDrawer = (target = null, options = {}) => {
    setFormError("");
    setTargetDraft(options.draft || createCollectionTargetDraft(target, options));
    setIdentityLookup(null);
    setIdentityLookupPollsRemaining(0);
    setDrawer({ mode: "target", editing: Boolean(target) });
  };

  const startTargetSetup = (event) => {
    event.preventDefault();
    const douyinAccountId = quickDouyinAccountId.trim();
    setQuickEntryError("");
    openTargetDrawer(null, { douyinAccountId });
  };

  const discardTargetDraft = () => {
    clearCollectionTargetDraft(sessionStorageForBrowser());
    setDraftRecovered(false);
    setReturnToTargetAfterSession(false);
    setTargetDraft(createCollectionTargetDraft());
  };

  const closeDrawer = () => {
    if (saving) return;
    if (drawer?.mode === "target" && !drawer.editing) discardTargetDraft();
    setIdentityLookup(null);
    setIdentityLookupPollsRemaining(0);
    setDrawer(null);
  };

  const showSessionSetup = () => {
    const shouldResumeTargetDraft = Boolean(
      drawer?.mode === "target" && !drawer.editing && targetDraft.douyinAccountId
    );
    setDrawer(null);
    setReturnToTargetAfterSession(shouldResumeTargetDraft);
    setNotice(
      shouldResumeTargetDraft
        ? "请在采集电脑的采集终端创建独立会话并登录抖店；终端自动确认后，回来刷新并继续配置。"
        : "请在采集电脑的采集终端创建独立会话并登录抖店；终端自动确认后，回来刷新本页。"
    );
  };

  const refreshSessionsAndResume = async () => {
    const nextData = await load({ quiet: true });
    const nextSessions = filterCollectionSessions(nextData?.sessions || []).filter((session) => session.status === "ready");
    if (!nextSessions.length) {
      setNotice("暂未检测到可用会话，请确认采集电脑的采集终端已完成登录并保持运行。");
      return;
    }
    setReturnToTargetAfterSession(false);
    setNotice("已检测到抖店同行采集会话，请继续完成同行配置。");
    openTargetDrawer(null, { draft: targetDraft });
  };

  const saveTarget = async () => {
    try {
      setSaving(true);
      setFormError("");
      const normalizedDraft = {
        ...targetDraft,
        platformCategoryPath: refreshPlatformCategoryPath(targetDraft.platformCategoryPath, categoryCatalog || {}),
      };
      const payload = validateCollectionTargetDraft(normalizedDraft, data.sessions);
      if (!targetDraft.id) {
        setDrawer(null);
        setProfileTarget(payload);
        return;
      }
      const response = targetDraft.id
        ? await api.patch("/api/competitors/collection/targets/" + targetDraft.id, payload)
        : await api.post("/api/competitors/collection/targets", payload);
      const savedTarget = response?.data || null;
      setDrawer(null);
      setNotice(targetDraft.id ? "同行目标已更新。" : "同行目标已创建，将在每日 " + scheduleWindow.start + " 采集。");
      await load({ quiet: true });
      if (!targetDraft.id && savedTarget?.id) {
        setTargetFilter("all");
        setHighlightedTargetId(savedTarget.id);
      }
      if (!targetDraft.id) discardTargetDraft();
    } catch (saveError) {
      setFormError(saveError?.message || "保存同行目标失败");
    } finally {
      setSaving(false);
    }
  };

  const beginEnterpriseIdentityLookup = async () => {
    const accountName = String(targetDraft.name || "").trim();
    const collectionSessionId = Number(targetDraft.collectionSessionId);
    if (!accountName || !collectionSessionId) {
      setFormError("请先填写罗盘账号名并选择已确认会话，再查询同名候选。");
      return;
    }
    try {
      setFormError("");
      setIdentityLookup(null);
      const requestId = typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : "identity-" + Date.now() + "-" + Math.random().toString(36).slice(2);
      const response = await api.post("/api/competitors/collection/identity-lookups", { requestId, accountName, collectionSessionId });
      setIdentityLookup(response?.data || null);
      setIdentityLookupPollsRemaining(IDENTITY_LOOKUP_POLL_ATTEMPTS);
    } catch (lookupError) {
      setFormError(lookupError?.message || "无法创建企业号查询");
    }
  };

  const selectEnterpriseCandidate = (candidate) => {
    setTargetDraft((current) => ({
      ...current,
      douyinAccountId: candidate.canonicalPlatformUid,
      name: candidate.name,
    }));
    setNotice("已选择实际企业号身份，可继续选择类目后保存。");
  };

  const createManualRun = async (target) => {
    if (!window.confirm("现在为抖音号「" + target.douyinAccountId + "」创建一次手动补抓？这不会覆盖每日 " + scheduleWindow.start + " 的定时记录。")) return;
    try {
      setManualRunTargetId(target.id);
      setNotice("");
      const response = await api.post("/api/competitors/collection/targets/" + target.id + "/manual-runs", {});
      const createdRun = response?.data || null;
      if (createdRun?.id) {
        const currentData = dataRef.current;
        const nextData = {
          ...currentData,
          runs: [createdRun, ...currentData.runs.filter((run) => Number(run?.id) !== Number(createdRun.id))],
        };
        dataRef.current = nextData;
        setData(nextData);
      }
      setNotice("已创建手动补抓任务，终端会在可用时领取。");
      await load({ quiet: true });
      setManualRunStatusPollsRemaining(MANUAL_RUN_STATUS_POLL_ATTEMPTS);
    } catch (runError) {
      setError(runError?.message || "创建手动补抓任务失败");
    } finally {
      setManualRunTargetId(null);
    }
  };

  const handleReadinessAction = () => {
    if (readiness.primaryAction === "show_sessions") return showSessionSetup();
    if (readiness.primaryAction === "show_attention") {
      setTargetFilter("attention");
      return;
    }
    quickEntryRef.current?.focus();
  };

  const handleTargetAction = (row) => {
    setActionMenuTargetId(null);
    if (row.action.key === "manual") return createManualRun(row.target);
    if (row.action.key === "category" || row.action.key === "edit") return openTargetDrawer(row.target);
    if (row.action.key === "session") return showSessionSetup();
    if (row.action.key === "evidence") {
      setEvidenceTargetId(String(row.target.id));
      setActiveSurface("evidence");
      return;
    }
    setSelectedTargetId(row.target.id);
  };

  const deleteTarget = async (target) => {
    setActionMenuTargetId(null);
    if (!window.confirm("删除同行「" + target.douyinAccountId + "」后将停止后续采集，历史任务和历史列表仍会保留。确定继续？")) return;
    try {
      await api.delete("/api/competitors/collection/targets/" + target.id);
      setNotice("已停止同行「" + target.douyinAccountId + "」的后续采集，历史记录已保留。");
      await load({ quiet: true });
    } catch (deleteError) {
      setError(deleteError?.message || "删除同行目标失败");
    }
  };

  const messageClass = error
    ? "border-ed-warning bg-ed-warning-soft text-ed-warning"
    : "border-ed-success bg-ed-success-soft text-ed-success";
  const drawerTitle = drawer?.editing ? "编辑同行目标" : "配置同行采集";
  const drawerDescription = "确认查询规则，并选择已由采集终端确认可用的抖店会话。登录态只保留在所属采集电脑的浏览器容器里。";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 rounded-xl border border-ed-border bg-ed-surface p-2" role="tablist" aria-label="同行采集工作面">
        {WORK_SURFACES.map((surface) => {
          const SurfaceIcon = surface.icon;
          const selected = activeSurface === surface.key;
          return (
            <button
              key={surface.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveSurface(surface.key)}
              className={"inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition " + (selected ? "bg-ed-primary text-ed-background shadow-sm" : "text-ed-ink hover:bg-ed-surface-soft")}
            >
              <SurfaceIcon className="h-4 w-4" />{surface.label}
            </button>
          );
        })}
      </div>

      {activeSurface === "evidence" ? <RunEvidencePanel initialTargetId={evidenceTargetId} /> : null}

      {activeSurface === "targets" ? (
      <>
      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-ed-ink">今日采集状态</h2>
              <StatusPill tone={readiness.tone}>{readiness.title}</StatusPill>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ed-muted">{readiness.detail}</p>
            {data.health ? <p className="mt-2 text-xs text-ed-muted">今日健康：已完成 {summary.healthCounts.succeeded || 0} · 待处理 {summary.healthCounts.pending || 0} · 需登录 {summary.healthCounts.needs_login || 0} · 缺口 {summary.healthCounts.missing || 0} · 需升级 {summary.healthCounts.needs_upgrade || 0}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <SecondaryButton onClick={() => load({ quiet: true })} disabled={refreshing}>
              {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新
            </SecondaryButton>
            <PrimaryButton onClick={handleReadinessAction}>{readiness.primaryLabel}</PrimaryButton>
          </div>
        </div>
        <div className="mt-5 grid divide-y divide-ed-border border-y border-ed-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
<div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">今日 {scheduleWindow.start}</p><p className="mt-1 text-lg font-bold text-ed-ink">{summary.scheduledDone} / {summary.targetCount}</p><p className="mt-1 text-xs text-ed-muted">采集完成 / 已监控目标</p></div>
          <div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">抖店采集会话</p><p className="mt-1 text-lg font-bold text-ed-ink">{collectionSessions.filter((session) => session.connection ? session.connection.online && session.canRequestCollection : isCollectionSessionReady(session)).length} / {collectionSessions.length}</p><p className="mt-1 text-xs text-ed-muted">终端在线 / 已登记的独立会话</p></div>
          <div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">需处理</p><p className="mt-1 text-lg font-bold text-ed-ink">{summary.needsAttention}</p><p className="mt-1 text-xs text-ed-muted">失败、需登录、超时或入库未完成</p></div>
          <div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">最近更新</p><p className="mt-1 text-sm font-semibold text-ed-ink">{summary.latestRun ? formatTime(summary.latestRun.finishedAt || summary.latestRun.createdAt || summary.latestRun.scheduledFor) : "尚无任务"}</p><p className="mt-1 text-xs text-ed-muted">每日记录不会被补抓覆盖</p></div>
        </div>
      </section>

      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <form onSubmit={startTargetSetup} noValidate>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <FieldLabel>预填抖音号（可选）</FieldLabel>
              <input
                ref={quickEntryRef}
                value={quickDouyinAccountId}
                onChange={(event) => {
                  setQuickDouyinAccountId(event.target.value);
                  if (quickEntryError) setQuickEntryError("");
                }}
                placeholder="达人号可先填；企业号下一步按罗盘账号名查询"
                aria-describedby="competitor-id-entry-hint"
                className={INPUT_CLASS}
              />
              <p id="competitor-id-entry-hint" className="mt-1 text-xs leading-5 text-ed-muted">达人号可预填抖音号；企业号将在下一步按罗盘账号名查询并人工选择实际账号。</p>
            </div>
            <PrimaryButton type="submit"><Plus className="h-4 w-4" />开始配置</PrimaryButton>
          </div>
          {quickEntryError ? <p role="alert" className="mt-3 rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{quickEntryError}</p> : null}
        </form>
        {draftRecovered ? <div className="mt-4 flex flex-col gap-3 border-t border-ed-border pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-ed-ink-soft">已恢复未完成的同行配置：{targetDraft.name || targetDraft.douyinAccountId || "未命名目标"}</p><div className="flex gap-2"><SecondaryButton onClick={discardTargetDraft}>取消并清除</SecondaryButton><PrimaryButton onClick={() => openTargetDrawer(null, { draft: targetDraft })}>继续配置</PrimaryButton></div></div> : null}
      </section>

      {notice || error ? <div className={"flex items-start gap-2 rounded-lg border px-3 py-2 text-sm " + messageClass}>
        {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}<span>{error || notice}</span>
      </div> : null}

      <CollectionTargetLedger
        actionMenuTargetId={actionMenuTargetId}
        data={data}
        deleteTarget={deleteTarget}
        formatTime={formatTime}
        handleTargetAction={handleTargetAction}
        highlightedTargetId={highlightedTargetId}
        loading={loading}
        manualRunTargetId={manualRunTargetId}
        openTargetDrawer={openTargetDrawer}
        openProfileUpdate={target => { setActionMenuTargetId(null); setProfileTarget(target); }}
        selectedTargetRow={selectedTargetRow}
        setActionMenuTargetId={setActionMenuTargetId}
        setSelectedTargetId={setSelectedTargetId}
        setTargetFilter={setTargetFilter}
        setTargetSort={setTargetSort}
        targetFilter={targetFilter}
        targetSort={targetSort}
        visibleTargetRows={visibleTargetRows}
      />

      {returnToTargetAfterSession ? <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5"><p className="text-sm text-ed-ink-soft">在采集电脑的采集终端完成登录后，刷新可用会话以继续当前配置。</p><div className="mt-3"><PrimaryButton onClick={refreshSessionsAndResume} disabled={refreshing}>{refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新可用会话并继续配置</PrimaryButton></div></section> : null}
      </>
      ) : null}

      <CompetitorTaskDrawer open={Boolean(drawer)} onClose={closeDrawer} initialFocusRef={firstFieldRef} title={drawerTitle} description={drawerDescription} panelId="competitor-collection-drawer">
        <div className="space-y-5">
          {targetDraft.targetKind !== "enterprise" ? <div><FieldLabel required>抖音号</FieldLabel><input ref={firstFieldRef} value={targetDraft.douyinAccountId} onChange={(event) => setTargetDraft((current) => ({ ...current, douyinAccountId: event.target.value }))} placeholder="输入抖音号搜索使用的账号 ID" className={INPUT_CLASS} /></div> : null}
          <fieldset><legend className="text-sm font-semibold text-ed-ink">目标类型</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => { setIdentityLookup(null); setTargetDraft((current) => ({ ...current, targetKind: "creator" })); }} className={"rounded-lg border p-3 text-left " + (targetDraft.targetKind === "creator" ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border")}><p className="font-semibold text-ed-ink">达人号</p><p className="mt-1 text-xs text-ed-muted">系统会在会话内进入精选联盟按抖音号搜索</p></button><button type="button" onClick={() => { setIdentityLookup(null); setTargetDraft((current) => ({ ...current, targetKind: "enterprise", douyinAccountId: current.targetKind === "enterprise" ? current.douyinAccountId : "" })); }} className={"rounded-lg border p-3 text-left " + (targetDraft.targetKind === "enterprise" ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border")}><p className="font-semibold text-ed-ink">企业号</p><p className="mt-1 text-xs text-ed-muted">系统会在会话内进入商家罗盘达人榜单搜索</p></button></div></fieldset>
          <div><FieldLabel required={targetDraft.targetKind === "enterprise"}>{targetDraft.targetKind === "enterprise" ? "罗盘账号名" : "账号名（用于辅助匹配）"}</FieldLabel><input value={targetDraft.name} onChange={(event) => { setTargetDraft((current) => ({ ...current, name: event.target.value, ...(current.targetKind === "enterprise" ? { douyinAccountId: "" } : {}) })); setIdentityLookup(null); }} placeholder={targetDraft.targetKind === "enterprise" ? "例如：无线水泵工厂；用于搜索候选账号" : "例如：锦汐；抖音号搜索失败时会按名称再搜一次"} className={INPUT_CLASS} /><FieldHint>{targetDraft.targetKind === "enterprise" ? "罗盘只能按账号名搜索。系统会返回当前搜索结果，由你按账号名、粉丝数和 Author ID 选择实际账号。" : "可选。填写后采集插件会优先用抖音号搜索，未匹配时再用账号名兜底。"}</FieldHint></div>
          <div><FieldLabel required>同行采集会话</FieldLabel><select value={targetDraft.collectionSessionId} onChange={(event) => { setIdentityLookup(null); setIdentityLookupPollsRemaining(0); setTargetDraft((current) => ({ ...current, collectionSessionId: event.target.value, platformCategoryPath: null, ...(current.targetKind === "enterprise" ? { douyinAccountId: "" } : {}) })); }} className={INPUT_CLASS}><option value="">请选择已确认会话</option>{compatibleSessions.map((session) => <option key={session.id} value={session.id}>{session.label} · {session.deviceLabel || "采集电脑"} · {collectionSessionLabel(session.status)}</option>)}</select><FieldHint>{compatibleSessions.length ? "会话决定由哪台采集电脑执行；平台类目范围由该抖店的电商罗盘确认。" : "暂时没有类目已确认的会话，请在采集电脑的采集终端登录抖店并等待确认完成。"}</FieldHint>{!compatibleSessions.length ? <button type="button" onClick={showSessionSetup} className="mt-2 text-xs font-semibold text-ed-primary hover:underline">查看终端操作说明</button> : null}</div>
          {targetDraft.targetKind === "enterprise" ? <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-ed-ink">确认实际企业号</p><p className="mt-1 text-xs text-ed-muted">终端将在已选会话的罗盘中搜索，并返回当前结果中的账户名、粉丝数与罗盘 Author ID。</p></div><SecondaryButton onClick={beginEnterpriseIdentityLookup} disabled={!targetDraft.name.trim() || !targetDraft.collectionSessionId || ["queued", "claimed"].includes(identityLookup?.status)}>{["queued", "claimed"].includes(identityLookup?.status) ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{identityLookup?.status === "failed" ? "重新查询" : "查询账号"}</SecondaryButton></div>{identityLookup?.status === "succeeded" && !identityLookup.candidates?.length ? <p role="status" className="mt-3 text-sm text-ed-muted">罗盘没有返回可选择的账号；请确认搜索结果已加载后重试。</p> : null}{identityLookup?.status === "failed" ? <p role="alert" className="mt-3 text-sm text-ed-danger">{identityLookup.errorMessage || "查询失败，请重新查询。"}</p> : null}{identityLookup?.candidates?.length ? <div className="mt-3 grid gap-2">{identityLookup.candidates.map((candidate) => { const selected = targetDraft.douyinAccountId === candidate.canonicalPlatformUid; return <button key={candidate.canonicalPlatformUid} type="button" onClick={() => selectEnterpriseCandidate(candidate)} className={(selected ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border bg-ed-surface") + " rounded-lg border p-3 text-left"} aria-pressed={selected}><p className="font-semibold text-ed-ink">{candidate.name}{selected ? " · 已选择" : ""}</p><p className="mt-1 text-xs text-ed-muted">罗盘 Author ID {candidate.canonicalPlatformUid} · 粉丝 {candidate.followerCount || "-"}{candidate.shortId ? " · 抖音号 " + candidate.shortId : ""}{candidate.brand ? " · " + candidate.brand : ""}</p></button>; })}</div> : null}</div> : null}
          <div><FieldLabel required>会话可搜索的平台类目</FieldLabel><div className="mt-2 min-h-10 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm text-ed-ink">{!targetDraft.collectionSessionId ? "请先选择同行采集会话" : categoryLoading ? "正在读取该抖店会话已确认的类目范围…" : categoryError ? "该会话尚未确认可搜索的平台类目" : confirmedCategoryScopeLabel || "该会话尚未确认可搜索的平台类目"}</div><FieldHint>{categoryError || (categoryOptions.length > 1 ? "当前会话确认了多个可搜索类目，暂不能自动归属同行目标；请先在终端核对该抖店会话的类目范围。" : "由所选抖店会话的电商罗盘确认并自动带入，不可手动修改。")}</FieldHint></div>
          <div><FieldLabel>实际品类（可选）</FieldLabel><input value={targetDraft.analysisSegment} onChange={(event) => setTargetDraft((current) => ({ ...current, analysisSegment: event.target.value }))} placeholder="例如：无线水泵" className={INPUT_CLASS} /><FieldHint>平台类目是唯一采集归属；实际品类由人工填写，只用于内部分析与筛选，不影响平台采集。</FieldHint></div>
          {identityLookup?.status === "expired" ? <p role="status" className="rounded-lg bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">{identityLookup.errorMessage || "企业号查询已过期，请重新查询。"}</p> : null}
          {formError ? <p className="rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{formError}</p> : null}
          <div className="flex justify-end gap-2 border-t border-ed-border pt-4"><SecondaryButton onClick={closeDrawer} disabled={saving}>取消</SecondaryButton><PrimaryButton onClick={saveTarget} disabled={saving || (targetDraft.targetKind === "enterprise" && !targetDraft.douyinAccountId)}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{targetDraft.id ? "保存修改" : "创建同行"}</PrimaryButton></div>
        </div>
      </CompetitorTaskDrawer>
      {profileTarget ? <ProfileConfirmationDrawer target={profileTarget}
        onClose={() => { const isNew = !profileTarget.id; setProfileTarget(null); if (isNew) setDrawer({ mode: "target", editing: false }); }}
        onSaved={receipt => { const isNew = !profileTarget.id; setProfileTarget(null); setNotice(isNew ? "同行已添加，后续采集直达主页。" : "资料已更新，历史记录与计划保留。");
          if (isNew) discardTargetDraft(); setHighlightedTargetId(receipt.targetId); load({ quiet: true }); }} /> : null}
    </div>
  );
}
