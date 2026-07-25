import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Ellipsis,
  History,
  Link2,
  Loader2,
  Monitor,
  Pencil,
  Play,
  Plus,
  RefreshCcw,
  Settings2,
} from "lucide-react";
import { api } from "@/api";
import { StatusPill } from "../../components/StatusPill";
import DataTable from "../../comparison/components/DataTable";
import { CompetitorTaskDrawer } from "../CompetitorTaskDrawer";
import {
  buildCollectionReadiness,
  buildCollectionSummary,
  buildCollectionTargetRows,
  clearCollectionTargetDraft,
  collectionRunLabel,
  collectionRunTone,
  collectionClassificationLabel,
  collectionSessionRecovery,
  collectionSessionRecoverySteps,
  collectionSessionLabel,
  createCollectionTargetDraft,
  filterCollectionSessions,
  normalizeCategories,
  readCollectionTargetDraft,
  sortCollectionTargetRows,
  validateCollectionTargetDraft,
  writeCollectionTargetDraft,
} from "./collectionModel";

const EMPTY_DATA = { accounts: [], targets: [], runs: [], sessions: [], health: null };
const INPUT_CLASS = "mt-2 h-10 w-full rounded-lg border border-ed-border bg-ed-background px-3 text-sm text-ed-ink outline-none focus:border-ed-focus";
const MANUAL_RUN_STATUS_POLL_INTERVAL_MS = 3_000;
const MANUAL_RUN_STATUS_POLL_ATTEMPTS = 30;
const ACTIVE_RUN_STATUSES = new Set(["queued", "claimed", "running", "retrying"]);

function responseData(response) {
  return Array.isArray(response?.data) ? response.data : [];
}

function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function sessionStorageForBrowser() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

function resultCountLabel(recordCount) {
  return Number.isFinite(recordCount) ? "入库 " + recordCount + " 条" : "未返回入库条数";
}

function nextScheduleLabel(row) {
  if (row.action.key === "evidence" && row.latestRun?.status === "succeeded") return "明日 12:00 计划采集";
  if (row.latestRun?.status === "claimed") return "正在采集，等待结果";
  if (row.latestRun?.status === "queued") return "任务已排队，等待终端领取";
  return row.nextLabel;
}

function SectionTitle({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col gap-3 border-b border-ed-border pb-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ed-primary-soft text-ed-primary">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-base font-bold text-ed-ink">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-ed-muted">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

function EmptyPanel({ title, description, action }) {
  return (
    <div className="rounded-xl border border-dashed border-ed-border bg-ed-surface px-5 py-8 text-center">
      <p className="font-semibold text-ed-ink">{title}</p>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-ed-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function SecondaryButton({ children, ...props }) {
  return <button type="button" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-60" {...props}>{children}</button>;
}

function PrimaryButton({ children, ...props }) {
  return <button type="button" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60" {...props}>{children}</button>;
}

function FieldLabel({ children, required = false }) {
  return <label className="block text-sm font-semibold text-ed-ink">{children}{required ? <span className="ml-1 text-ed-danger">*</span> : null}</label>;
}

function FieldHint({ children }) {
  return <p className="mt-1 text-xs leading-5 text-ed-muted">{children}</p>;
}

function CollectionSessionCard({ session, onRecover }) {
  const recovery = collectionSessionRecovery(session);
  const validation = session.validation || {};
  return (
    <div className="rounded-lg border border-ed-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ed-ink">{session.accessAccountName || "抖店账号"} · {session.label}</p>
          <p className="mt-1 text-xs text-ed-muted">{session.deviceLabel || "采集电脑"} · 上次成功 {formatTime(session.lastSuccessAt)}</p>
        </div>
        <StatusPill tone={recovery.tone}>{recovery.label}</StatusPill>
      </div>
      <p className="mt-2 text-xs leading-5 text-ed-muted">{recovery.detail}</p>
      {recovery.state === "READY" ? (
        <p className="mt-1 text-xs leading-5 text-ed-muted">
          自动验证：上次 {formatTime(validation.lastValidatedAt || session.verifiedAt)} · 下次 {formatTime(validation.nextValidationAt)}
        </p>
      ) : null}
      {session.recovery?.diagnosticCode ? <p className="mt-1 font-mono text-xs text-ed-muted">诊断码：{session.recovery.diagnosticCode}</p> : null}
      {recovery.actionLabel ? <div className="mt-3"><SecondaryButton onClick={() => onRecover(session)}>{recovery.actionLabel}</SecondaryButton></div> : null}
    </div>
  );
}

export function CompetitorCollectionManagement() {
  const [data, setData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drawer, setDrawer] = useState(null);
  const [quickDouyinAccountId, setQuickDouyinAccountId] = useState("");
  const [quickEntryError, setQuickEntryError] = useState("");
  const [targetDraft, setTargetDraft] = useState(createCollectionTargetDraft());
  const [accountDraft, setAccountDraft] = useState({ id: null, name: "", categories: "", status: "active" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [draftRecovered, setDraftRecovered] = useState(false);
  const [returnToTargetAfterAccount, setReturnToTargetAfterAccount] = useState(false);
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

  const load = async ({ quiet = false, background = false } = {}) => {
    const revision = ++loadRevisionRef.current;
    if (!background) {
      if (quiet) setRefreshing(true);
      else setLoading(true);
    }
    if (!background) setError("");
    const requests = [
      api.get("/api/competitors/collection/access-accounts"),
      api.get("/api/competitors/collection/targets"),
      api.get("/api/competitors/collection/runs?limit=50"),
      api.get("/api/competitors/collection/sessions"),
      api.get("/api/competitors/collection/health"),
    ];
    const labels = ["访问账号", "同行目标", "任务历史", "同行采集会话", "今日健康摘要"];
    const settled = await Promise.allSettled(requests);
    const failures = settled.map((item, index) => item.status === "rejected" ? labels[index] : null).filter(Boolean);
    const [accounts, targets, runs, sessions] = settled.map((item) =>
      item.status === "fulfilled" ? responseData(item.value) : null
    );
    const currentData = dataRef.current;
    const nextHealth = settled[4]?.status === "fulfilled" ? settled[4].value?.data || null : currentData.health;
    const nextData = {
      accounts: accounts || currentData.accounts,
      targets: targets || currentData.targets,
      runs: runs || currentData.runs,
      sessions: sessions || currentData.sessions,
      health: nextHealth,
    };
    if (revision !== loadRevisionRef.current) return dataRef.current;
    dataRef.current = nextData;
    setData(nextData);
    if (failures.length) setError("部分信息暂时不可用：" + failures.join("、") + "。可先处理其余配置。");
    if (!background) {
      setLoading(false);
      setRefreshing(false);
    }
    return nextData;
  };

  useEffect(() => {
    load();
    const recoveredDraft = readCollectionTargetDraft(sessionStorageForBrowser());
    if (!recoveredDraft) return;
    setTargetDraft(recoveredDraft);
    setQuickDouyinAccountId(recoveredDraft.douyinAccountId);
    setDraftRecovered(true);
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
  const industrySuggestions = useMemo(
    () => [...new Set(data.targets.map((target) => String(target?.industry || "").trim()).filter(Boolean))],
    [data.targets]
  );
  const selectedAccount = data.accounts.find((item) => String(item.id) === String(targetDraft.accessAccountId));
  const compatibleSessions = collectionSessions.filter((item) => Number(item.accessAccountId) === Number(targetDraft.accessAccountId));

  useEffect(() => {
    if (drawer?.mode !== "target" || drawer.editing) return;
    writeCollectionTargetDraft(sessionStorageForBrowser(), targetDraft);
    setDraftRecovered(false);
  }, [drawer?.editing, drawer?.mode, targetDraft]);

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

  const openTargetDrawer = (target = null, options = {}) => {
    setFormError("");
    setTargetDraft(options.draft || createCollectionTargetDraft(target, options));
    setDrawer({ mode: "target", editing: Boolean(target) });
  };

  const startTargetSetup = (event) => {
    event.preventDefault();
    const douyinAccountId = quickDouyinAccountId.trim();
    if (!douyinAccountId) {
      setQuickEntryError("请输入要添加的同行抖音号，再继续配置采集。");
      return;
    }
    setQuickEntryError("");
    openTargetDrawer(null, { douyinAccountId });
  };

  const openAccountDrawer = (account = null, { returnToTarget = false } = {}) => {
    setFormError("");
    setAccountDraft({ id: account?.id || null, name: account?.name || "", categories: (account?.categories || []).join("，"), status: account?.status || "active" });
    setReturnToTargetAfterAccount(returnToTarget);
    setDrawer({ mode: "account", editing: Boolean(account) });
  };

  const discardTargetDraft = () => {
    clearCollectionTargetDraft(sessionStorageForBrowser());
    setDraftRecovered(false);
    setReturnToTargetAfterAccount(false);
    setReturnToTargetAfterSession(false);
    setTargetDraft(createCollectionTargetDraft());
  };

  const closeDrawer = () => {
    if (saving) return;
    if (drawer?.mode === "target" && !drawer.editing) discardTargetDraft();
    setDrawer(null);
  };

  const closeAccountDrawer = () => {
    if (saving) return;
    if (returnToTargetAfterAccount) {
      setDrawer({ mode: "target", editing: false });
      setReturnToTargetAfterAccount(false);
      return;
    }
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
        ? "请在采集电脑完成独立会话登录，并在插件中绑定为同行采集会话；完成后点击“刷新会话并继续配置”。"
        : "请在采集电脑完成独立会话登录，并在插件中绑定为同行采集会话；完成后刷新本页确认会话状态。"
    );
  };

  const showSessionRecovery = (session) => {
    setFormError("");
    setDrawer({ mode: "recovery", session });
  };

  const refreshSessionRecovery = async () => {
    const sessionId = drawer?.session?.id;
    const nextData = await load({ quiet: true });
    const refreshed = filterCollectionSessions(nextData?.sessions || []).find((session) => Number(session.id) === Number(sessionId));
    if (!refreshed) {
      setFormError("未找到该会话；请确认采集终端仍绑定到此账号后重试。");
      return;
    }
    if (collectionSessionRecovery(refreshed).state === "READY") {
      setDrawer(null);
      setNotice("会话已恢复为可执行状态，可以继续使用每日 12:00 定时采集或发起手动补抓。");
      return;
    }
    setDrawer({ mode: "recovery", session: refreshed });
    setFormError("终端已返回最新状态，但尚未恢复可执行；请按当前恢复清单继续处理。");
  };

  const refreshSessionsAndResume = async () => {
    const nextData = await load({ quiet: true });
    const nextSessions = filterCollectionSessions(nextData?.sessions || []);
    const hasCompatibleSession = nextSessions.some((session) => Number(session.accessAccountId) === Number(targetDraft.accessAccountId));
    if (!hasCompatibleSession) {
      setNotice("暂未检测到该抖店账号的同行采集会话，请确认采集电脑已完成登录和插件绑定。");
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
      const payload = validateCollectionTargetDraft(targetDraft, data.accounts, data.sessions);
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

  const saveAccount = async () => {
    const name = accountDraft.name.trim();
    const categories = normalizeCategories(accountDraft.categories);
    if (!name) return setFormError("请填写抖店访问账号名称");
    if (!categories.length) return setFormError("至少添加一个可查询的品类");
    try {
      setSaving(true);
      setFormError("");
      const payload = { name, categories, status: accountDraft.status };
      if (accountDraft.id) await api.patch("/api/competitors/collection/access-accounts/" + accountDraft.id, payload);
      else await api.post("/api/competitors/collection/access-accounts", payload);
      const nextData = await load({ quiet: true });
      if (returnToTargetAfterAccount) {
        setDrawer({ mode: "target", editing: false });
        setReturnToTargetAfterAccount(false);
        setNotice("访问账号已保存，请继续选择账号和同行采集会话。");
      } else {
        setDrawer(null);
        setNotice(accountDraft.id ? "访问账号已更新。" : "访问账号已添加。");
      }
      if (!nextData?.accounts?.length) setError("访问账号已保存，但刷新账号列表失败，请刷新后继续配置。");
    } catch (saveError) {
      setFormError(saveError?.message || "保存访问账号失败");
    } finally {
      setSaving(false);
    }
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
    if (readiness.primaryAction === "add_account") return openAccountDrawer();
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

  const targetColumns = [
    {
      key: "targetLabel",
      label: "同行目标",
      width: 230,
      fixed: true,
      fixedLocked: true,
      truncate: false,
      format: (value, row) => row.isEvidence ? (
        <span className="text-xs text-ed-muted">{value}</span>
      ) : (
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ed-ink">{value}</span>
          <span className="mt-1 flex flex-wrap gap-1.5 text-xs text-ed-muted">
            <StatusPill tone="neutral">{row.targetKindLabel}</StatusPill>
          </span>
        </span>
      ),
    },
    {
      key: "classificationLabel",
      label: "行业 / 品类",
      width: 205,
      truncate: false,
      format: (value, row) => row.isEvidence ? <span className="text-xs text-ed-muted">—</span> : <span className="text-xs leading-5 text-ed-ink-soft">{value}</span>,
    },
    {
      key: "sessionLabel",
      label: "同行采集会话",
      width: 215,
      truncate: false,
      format: (value, row) => row.isEvidence ? (
        <span className="break-words text-xs text-ed-muted">{value}</span>
      ) : (
        <span className="min-w-0">
          <span className="block truncate font-medium text-ed-ink">{value}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ed-muted">
            <span>抖店独立登录态</span>
            <StatusPill tone={row.sessionHealthKey === "ready" ? "success" : "warning"}>{row.sessionHealthLabel}</StatusPill>
          </span>
        </span>
      ),
    },
    {
      key: "latestRunLabel",
      label: "最新采集",
      width: 205,
      truncate: false,
      format: (value, row) => row.isEvidence ? (
        <span className="break-words text-xs leading-5 text-ed-muted">{row.latestLabel}</span>
      ) : (
        <span className="min-w-0">
          <StatusPill tone={row.latestRunTone}>{value}</StatusPill>
          <span className="mt-1 block text-xs text-ed-muted">{row.lastRunAt ? formatTime(row.lastRunAt) : "等待首次任务"}</span>
          {row.latestRun ? <span className="mt-1 block text-xs text-ed-muted">{resultCountLabel(row.recordCount)}</span> : null}
        </span>
      ),
    },
    {
      key: "nextLabel",
      label: "计划与下一步",
      width: 220,
      truncate: false,
      format: (value, row) => row.isEvidence ? (
        <span className="break-words text-xs leading-5 text-ed-muted">{value}</span>
      ) : (
        <span className="break-words text-sm leading-5 text-ed-ink-soft">{nextScheduleLabel(row)}</span>
      ),
    },
    {
      key: "actionLabel",
      label: "操作",
      width: 170,
      sortable: false,
      mono: false,
      truncate: false,
      format: (value, row) => {
        if (row.isEvidence) {
          return row.evidenceUrl ? (
            <a className="text-xs font-semibold text-ed-primary hover:underline" href={row.evidenceUrl} target="_blank" rel="noreferrer">打开证据链接</a>
          ) : (
            <button type="button" onClick={() => setSelectedTargetId(row.target?.id || null)} className="text-xs font-semibold text-ed-primary hover:underline">查看任务证据</button>
          );
        }
        const isManualRunning = manualRunTargetId === row.target.id;
        const menuOpen = actionMenuTargetId === row.target.id;
        return (
          <span className="relative flex flex-wrap justify-end gap-1">
            <button
              type="button"
              onClick={() => handleTargetAction(row)}
              disabled={isManualRunning}
              aria-busy={isManualRunning || undefined}
              aria-label={row.action.label + " 同行 " + row.target.douyinAccountId}
              className="inline-flex min-h-11 items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60"
            >
              {isManualRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {row.action.label}
            </button>
            <button
              type="button"
              onClick={() => setActionMenuTargetId(menuOpen ? null : row.target.id)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={"更多同行操作 " + row.target.douyinAccountId}
              className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-ed-border text-ed-ink hover:bg-ed-surface-soft"
            >
              <Ellipsis className="h-4 w-4" />
            </button>
            {menuOpen ? (
              <span role="menu" className="absolute right-0 top-10 z-30 w-28 rounded-lg border border-ed-border bg-ed-surface p-1 shadow-lg">
                <button type="button" role="menuitem" onClick={() => { setActionMenuTargetId(null); openTargetDrawer(row.target); }} className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-ed-ink hover:bg-ed-surface-soft"><Pencil className="h-3.5 w-3.5" />编辑同行</button>
                <button type="button" role="menuitem" onClick={() => { setActionMenuTargetId(null); setSelectedTargetId(row.target.id); }} className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-ed-ink hover:bg-ed-surface-soft"><History className="h-3.5 w-3.5" />查看证据</button>
                <button type="button" role="menuitem" onClick={() => deleteTarget(row.target)} className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-ed-danger hover:bg-ed-danger-soft">删除同行</button>
              </span>
            ) : null}
          </span>
        );
      },
    },
  ];
  const messageClass = error
    ? "border-ed-warning bg-ed-warning-soft text-ed-warning"
    : "border-ed-success bg-ed-success-soft text-ed-success";
  const drawerTitle = drawer?.mode === "account"
    ? (drawer.editing ? "编辑访问账号" : "新增访问账号")
    : drawer?.mode === "recovery"
      ? "恢复同行采集会话"
      : (drawer?.editing ? "编辑同行目标" : "配置同行采集");
  const drawerDescription = drawer?.mode === "account"
    ? "配置这个抖店账号可用于查询的品类；不会保存密码或登录态。"
    : drawer?.mode === "recovery"
      ? "登录、账号验证和终端更新都只在绑定采集电脑执行；本页不接收或展示任何凭据。"
      : "确认查询规则，并选择负责采集的抖店独立会话。登录态只保留在所属采集电脑的浏览器容器里。";

  return (
    <div className="space-y-5">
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
            <SecondaryButton onClick={() => openAccountDrawer()}><Settings2 className="h-4 w-4" />管理抖店访问账号</SecondaryButton>
            <PrimaryButton onClick={handleReadinessAction}>{readiness.primaryLabel}</PrimaryButton>
          </div>
        </div>
        <div className="mt-5 grid divide-y divide-ed-border border-y border-ed-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
<div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">今日 {scheduleWindow.start}</p><p className="mt-1 text-lg font-bold text-ed-ink">{summary.scheduledDone} / {summary.targetCount}</p><p className="mt-1 text-xs text-ed-muted">已完成 / 已监控目标</p></div>
          <div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">抖店采集会话</p><p className="mt-1 text-lg font-bold text-ed-ink">{collectionSessions.length}</p><p className="mt-1 text-xs text-ed-muted">独立容器中的已登录会话</p></div>
          <div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">需处理</p><p className="mt-1 text-lg font-bold text-ed-ink">{summary.needsAttention}</p><p className="mt-1 text-xs text-ed-muted">失败、需登录或已错过</p></div>
          <div className="px-0 py-3 sm:px-3"><p className="text-xs font-semibold text-ed-muted">最近更新</p><p className="mt-1 text-sm font-semibold text-ed-ink">{summary.latestRun ? formatTime(summary.latestRun.finishedAt || summary.latestRun.createdAt || summary.latestRun.scheduledFor) : "尚无任务"}</p><p className="mt-1 text-xs text-ed-muted">每日记录不会被补抓覆盖</p></div>
        </div>
      </section>

      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <form onSubmit={startTargetSetup} noValidate>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <FieldLabel required>添加同行抖音号</FieldLabel>
              <input
                ref={quickEntryRef}
                value={quickDouyinAccountId}
                onChange={(event) => {
                  setQuickDouyinAccountId(event.target.value);
                  if (quickEntryError) setQuickEntryError("");
                }}
                placeholder="输入要监控的同行抖音号"
                aria-describedby="competitor-id-entry-hint"
                className={INPUT_CLASS}
              />
              <p id="competitor-id-entry-hint" className="mt-1 text-xs leading-5 text-ed-muted">下一步选择行业、一级品类、可选细分品类、抖店访问账号与负责采集的会话。</p>
            </div>
            <PrimaryButton type="submit"><Plus className="h-4 w-4" />开始配置采集</PrimaryButton>
          </div>
          {quickEntryError ? <p role="alert" className="mt-3 rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{quickEntryError}</p> : null}
        </form>
        {draftRecovered ? <div className="mt-4 flex flex-col gap-3 border-t border-ed-border pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-ed-ink-soft">已恢复未完成的同行配置：{targetDraft.douyinAccountId}</p><div className="flex gap-2"><SecondaryButton onClick={discardTargetDraft}>取消并清除</SecondaryButton><PrimaryButton onClick={() => openTargetDrawer(null, { draft: targetDraft })}>继续配置</PrimaryButton></div></div> : null}
      </section>

      {notice || error ? <div className={"flex items-start gap-2 rounded-lg border px-3 py-2 text-sm " + messageClass}>
        {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}<span>{error || notice}</span>
      </div> : null}

      <section id="collection-targets" className="rounded-xl border border-ed-border bg-ed-surface p-4 sm:p-5">
        <SectionTitle icon={Link2} title="同行目标账本" description="按需要处理优先排序；行业 / 一级品类 / 细分品类、会话当前状态和任务证据保持在同一行。" action={<div className="flex items-center gap-2"><button type="button" onClick={() => setTargetFilter(targetFilter === "attention" ? "all" : "attention")} className="text-sm font-semibold text-ed-primary hover:underline">{targetFilter === "attention" ? "查看全部" : "查看待处理"}</button><StatusPill tone="neutral">{data.targets.length} 个目标</StatusPill></div>} />
        {loading ? <div className="flex items-center justify-center gap-2 py-12 text-sm text-ed-muted"><Loader2 className="h-4 w-4 animate-spin" />正在加载采集配置…</div> : null}
        {!loading && visibleTargetRows.length ? <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
          <DataTable
            tableId="competitor-collection-targets"
            columns={targetColumns}
            rows={visibleTargetRows}
            sortKey={targetSort.key}
            sortDirection={targetSort.direction}
            onSort={(key) => setTargetSort((current) => ({ key, direction: current.key === key && current.direction === "asc" ? "desc" : "asc" }))}
            getSubRows={(row) => row.detailRows || []}
            getRowKey={(row) => row.rowKey}
            getRowClassName={(row) => [
              Number(row.target?.id) === Number(highlightedTargetId) ? "bg-ed-success-soft/70 outline outline-2 outline-ed-success/30" : "",
              Number(row.target?.id) === Number(selectedTargetRow?.target?.id) ? "bg-ed-surface-soft" : "",
            ].join(" ")}
            onRowActivate={(row) => {
              if (!row.isEvidence && row.target?.id) setSelectedTargetId(row.target.id);
            }}
            emptyText={targetFilter === "attention" ? "当前没有需要处理的同行目标" : "还没有同行目标"}
          />
          {selectedTargetRow ? <aside className="rounded-lg border border-ed-border bg-ed-surface xl:sticky xl:top-4">
            <div className="border-b border-ed-border px-4 py-3">
              <p className="text-xs font-semibold tracking-wide text-ed-accent">当前目标检查器</p>
              <div className="mt-2 flex items-center justify-between gap-3"><p className="truncate font-semibold text-ed-ink">{selectedTargetRow.targetLabel}</p><StatusPill tone={selectedTargetRow.sessionHealthKey === "ready" ? "success" : "warning"}>{selectedTargetRow.sessionHealthLabel}</StatusPill></div>
            </div>
            <dl className="divide-y divide-ed-border text-sm"><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">行业层级</dt><dd className="min-w-0 break-words text-ed-ink-soft">{selectedTargetRow.classificationLabel}</dd></div><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">绑定会话</dt><dd className="min-w-0 break-words text-ed-ink-soft">{selectedTargetRow.sessionLabel}</dd></div><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">最新任务</dt><dd className="min-w-0 break-words text-ed-ink-soft">{selectedTargetRow.latestRunLabel} · {selectedTargetRow.lastRunAt ? formatTime(selectedTargetRow.lastRunAt) : "尚无记录"}</dd></div><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">下一步</dt><dd className="min-w-0 break-words text-ed-ink-soft">{nextScheduleLabel(selectedTargetRow)}</dd></div></dl>
            <div className="m-4 rounded-lg border border-ed-border bg-ed-surface-soft p-3"><StatusPill tone={selectedTargetRow.sessionHealthKey === "ready" ? "success" : "warning"}>会话当前真相</StatusPill><p className="mt-2 text-xs leading-5 text-ed-muted">当前会话状态独立于历史任务结果；会话已恢复为可执行时，旧的登录失败不会阻断补抓。</p></div>
            <div className="grid grid-cols-2 gap-2 border-t border-ed-border p-4"><SecondaryButton onClick={() => openTargetDrawer(selectedTargetRow.target)}>编辑归属</SecondaryButton><PrimaryButton onClick={() => handleTargetAction(selectedTargetRow)} disabled={manualRunTargetId === selectedTargetRow.target.id}>{selectedTargetRow.action.label}</PrimaryButton></div>
          </aside> : null}
        </div> : null}
        {!loading && !visibleTargetRows.length ? <div className="mt-4"><EmptyPanel title={targetFilter === "attention" ? "当前没有需要处理的同行目标" : "还没有同行目标"} description={targetFilter === "attention" ? "所有目标当前均可继续等待每日计划或查看最新结果。" : "在上方输入同行抖音号后，选择对应抖店账号和已登录的同行采集会话。"} action={targetFilter === "attention" ? <SecondaryButton onClick={() => setTargetFilter("all")}>查看全部同行</SecondaryButton> : null} /></div> : null}
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section id="collection-accounts" className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
          <SectionTitle icon={Settings2} title="访问账号" description="一个抖店账号可覆盖多个一级品类；行业与细分品类归属配置在同行目标上。" action={<button type="button" onClick={() => openAccountDrawer()} className="text-sm font-semibold text-ed-primary hover:underline">新增账号</button>} />
          <div className="mt-4 space-y-3">
            {data.accounts.length ? data.accounts.map((account) => <div key={account.id} className="flex gap-3 rounded-lg border border-ed-border p-3"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="truncate font-semibold text-ed-ink">{account.name}</p><StatusPill tone={account.status === "active" ? "success" : "muted"}>{account.status === "active" ? "启用" : "停用"}</StatusPill></div><p className="mt-2 text-xs leading-5 text-ed-muted">{account.categories?.join(" · ") || "未配置品类"}</p></div><button type="button" onClick={() => openAccountDrawer(account)} aria-label={"编辑" + account.name} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ed-ink hover:bg-ed-surface-soft"><Pencil className="h-4 w-4" /></button></div>) : <EmptyPanel title="还没有访问账号" description="添加可登录抖店的访问账号后，才能绑定同行目标。" />}
          </div>
        </section>
        <section id="collection-sessions" className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
          <SectionTitle icon={Monitor} title="抖店同行采集会话" description="浏览器登录态只保留在采集电脑的独立容器里；达人与企业任务会在同一会话内自动进入对应页面。" action={<StatusPill tone={collectionSessions.length ? "success" : "warning"}>{collectionSessions.length ? "会话可选" : "等待绑定"}</StatusPill>} />
          <div className="mt-4 space-y-3">
            {collectionSessions.length ? collectionSessions.map((session) => <CollectionSessionCard key={session.id} session={session} onRecover={showSessionRecovery} />) : <EmptyPanel title="暂时没有抖店同行采集会话" description="请在采集电脑创建独立会话并手动登录抖店，然后在插件“账号会话”中绑定当前会话。" />}
            {returnToTargetAfterSession ? <div className="flex flex-col gap-2 border-t border-ed-border pt-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-ed-ink-soft">完成绑定后刷新会话，会回到原来的同行配置。</p><PrimaryButton onClick={refreshSessionsAndResume} disabled={refreshing}>{refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新会话并继续配置</PrimaryButton></div> : null}
          </div>
        </section>
      </div>

      <section id="collection-history" className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
<SectionTitle icon={Clock3} title="任务历史" description="保留最近 50 条定时与手动任务，便于确认每天 12:00 的采集结果。" action={<StatusPill tone="neutral">最近 50 条</StatusPill>} />
{data.runs.length ? <div className="mt-4 overflow-x-auto"><table className="min-w-[760px] w-full text-left text-sm"><thead className="border-b border-ed-border text-xs text-ed-muted"><tr><th className="px-3 py-3 font-semibold">时间</th><th className="px-3 py-3 font-semibold">目标</th><th className="px-3 py-3 font-semibold">触发方式</th><th className="px-3 py-3 font-semibold">结果</th><th className="px-3 py-3 font-semibold">说明</th></tr></thead><tbody className="divide-y divide-ed-border">{data.runs.map((run) => <tr key={run.id}><td className="px-3 py-3 text-ed-muted">{formatTime(run.finishedAt || run.scheduledFor || run.createdAt)}</td><td className="px-3 py-3 font-medium text-ed-ink">{run.targetSnapshot?.douyinAccountId || data.targets.find((item) => Number(item.id) === Number(run.watchTargetId))?.douyinAccountId || "目标 #" + run.watchTargetId}</td><td className="px-3 py-3 text-ed-ink">{run.triggerType === "manual" ? "手动补抓" : "每日 12:00"}</td><td className="px-3 py-3"><StatusPill tone={collectionRunTone(run.status)}>{collectionRunLabel(run.status)}</StatusPill></td><td className="max-w-sm px-3 py-3 text-xs leading-5 text-ed-muted">{run.errorMessage || run.errorCode || (run.snapshotState === "no_data" ? (run.resultSnapshot?.noDataReason || "平台正常响应，暂无数据") : run.status === "succeeded" ? "已保存历史列表" : "—")}</td></tr>)}</tbody></table></div> : <div className="mt-4"><EmptyPanel title="尚无任务历史" description="新增同行后，系统会在下一次每日 12:00 采集；也可以对单个目标发起手动补抓。" /></div>}
      </section>

      <CompetitorTaskDrawer open={Boolean(drawer)} onClose={drawer?.mode === "account" ? closeAccountDrawer : closeDrawer} initialFocusRef={firstFieldRef} title={drawerTitle} description={drawerDescription} panelId="competitor-collection-drawer">
        {drawer?.mode === "account" ? <div className="space-y-5">
          <div><FieldLabel required>抖店访问账号名称</FieldLabel><input ref={firstFieldRef} value={accountDraft.name} onChange={(event) => setAccountDraft((current) => ({ ...current, name: event.target.value }))} placeholder="例如：抖店主账号" className={INPUT_CLASS} /></div>
          <div><FieldLabel required>可查询品类</FieldLabel><textarea value={accountDraft.categories} onChange={(event) => setAccountDraft((current) => ({ ...current, categories: event.target.value }))} placeholder="智能家居，汽车用品，3C数码家电/电器" rows={4} className="mt-2 w-full rounded-lg border border-ed-border bg-ed-background px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-focus" /><FieldHint>用逗号或换行分隔。每个同行目标都必须从这里选择一个所属品类。</FieldHint></div>
          <div><FieldLabel>状态</FieldLabel><select value={accountDraft.status} onChange={(event) => setAccountDraft((current) => ({ ...current, status: event.target.value }))} className={INPUT_CLASS}><option value="active">启用</option><option value="inactive">停用</option></select></div>
          {formError ? <p className="rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{formError}</p> : null}
          <div className="flex justify-end gap-2 border-t border-ed-border pt-4"><SecondaryButton onClick={closeAccountDrawer} disabled={saving}>{returnToTargetAfterAccount ? "返回同行配置" : "取消"}</SecondaryButton><PrimaryButton onClick={saveAccount} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}保存账号</PrimaryButton></div>
        </div> : drawer?.mode === "recovery" ? <div className="space-y-5">
          <div className="rounded-lg border border-ed-border bg-ed-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-ed-ink">{drawer.session.accessAccountName || "抖店账号"} · {drawer.session.label}</p><StatusPill tone={collectionSessionRecovery(drawer.session).tone}>{collectionSessionRecovery(drawer.session).label}</StatusPill></div>
            <p className="mt-2 text-sm leading-6 text-ed-muted">{collectionSessionRecovery(drawer.session).detail}</p>
            {drawer.session.recovery?.diagnosticCode ? <p className="mt-2 font-mono text-xs text-ed-muted">诊断码：{drawer.session.recovery.diagnosticCode}</p> : null}
          </div>
          <ol className="space-y-3" aria-label="会话恢复步骤">
            {collectionSessionRecoverySteps(drawer.session).map((step, index) => <li key={step} className="flex gap-3 text-sm leading-6 text-ed-ink"><span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ed-primary-soft text-xs font-bold text-ed-primary">{index + 1}</span><span>{step}</span></li>)}
          </ol>
          {formError ? <p role="alert" className="rounded-lg bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">{formError}</p> : null}
          <div className="flex flex-col-reverse justify-end gap-2 border-t border-ed-border pt-4 sm:flex-row"><SecondaryButton onClick={closeDrawer} disabled={refreshing}>稍后处理</SecondaryButton><PrimaryButton onClick={refreshSessionRecovery} disabled={refreshing}>{refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新状态</PrimaryButton></div>
        </div> : <div className="space-y-5">
          <div><FieldLabel required>抖音号</FieldLabel><input ref={firstFieldRef} value={targetDraft.douyinAccountId} onChange={(event) => setTargetDraft((current) => ({ ...current, douyinAccountId: event.target.value }))} placeholder="输入抖音号搜索使用的账号 ID" className={INPUT_CLASS} /></div>
          <fieldset><legend className="text-sm font-semibold text-ed-ink">目标类型</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => setTargetDraft((current) => ({ ...current, targetKind: "creator" }))} className={"rounded-lg border p-3 text-left " + (targetDraft.targetKind === "creator" ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border")}><p className="font-semibold text-ed-ink">达人号</p><p className="mt-1 text-xs text-ed-muted">系统会在会话内进入精选联盟按抖音号搜索</p></button><button type="button" onClick={() => setTargetDraft((current) => ({ ...current, targetKind: "enterprise" }))} className={"rounded-lg border p-3 text-left " + (targetDraft.targetKind === "enterprise" ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border")}><p className="font-semibold text-ed-ink">企业号</p><p className="mt-1 text-xs text-ed-muted">系统会在会话内进入商家罗盘达人榜单搜索</p></button></div></fieldset>
          <div><FieldLabel required={targetDraft.targetKind === "enterprise"}>{targetDraft.targetKind === "enterprise" ? "罗盘账号名" : "账号名（用于辅助匹配）"}</FieldLabel><input value={targetDraft.name} onChange={(event) => setTargetDraft((current) => ({ ...current, name: event.target.value }))} placeholder={targetDraft.targetKind === "enterprise" ? "必须与罗盘达人榜单显示的账号名完全一致" : "例如：锦汐；抖音号搜索失败时会按名称再搜一次"} className={INPUT_CLASS} /><FieldHint>{targetDraft.targetKind === "enterprise" ? "罗盘榜单只能按达人名搜索；若页面显示“暂无数据”，任务会明确回传“按配置账号名未找到”。" : "可选。填写后采集插件会优先用抖音号搜索，未匹配时再用账号名兜底。"}</FieldHint></div>
          <div><FieldLabel required>抖店访问账号</FieldLabel><select value={targetDraft.accessAccountId} onChange={(event) => setTargetDraft((current) => ({ ...current, accessAccountId: event.target.value, primaryCategory: "", collectionSessionId: "" }))} className={INPUT_CLASS}><option value="">请选择访问账号</option>{data.accounts.filter((item) => item.status === "active").map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>{!data.accounts.some((item) => item.status === "active") ? <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-ed-warning-soft px-3 py-2"><span className="text-xs text-ed-warning">还没有启用中的访问账号。</span><button type="button" onClick={() => openAccountDrawer(null, { returnToTarget: true })} className="text-xs font-semibold text-ed-primary hover:underline">先添加账号</button></div> : null}</div>
          <div><FieldLabel required>所属行业</FieldLabel><input list="competitor-industry-options" value={targetDraft.industry} onChange={(event) => setTargetDraft((current) => ({ ...current, industry: event.target.value }))} placeholder="例如：家居生活" className={INPUT_CLASS} /><datalist id="competitor-industry-options">{industrySuggestions.map((industry) => <option key={industry} value={industry} />)}</datalist><FieldHint>行业用于同行对比的范围、分组与后续细分；历史目标尚未归类时可在这里补齐。</FieldHint></div>
          <div><FieldLabel required>一级品类</FieldLabel><select value={targetDraft.primaryCategory} onChange={(event) => setTargetDraft((current) => ({ ...current, primaryCategory: event.target.value }))} disabled={!selectedAccount} className={INPUT_CLASS + " disabled:opacity-50"}><option value="">请选择一个一级品类</option>{(selectedAccount?.categories || []).map((category) => <option key={category} value={category}>{category}</option>)}</select><FieldHint>一级品类沿用当前抖店访问账号可查询范围，保证采集路径不变。</FieldHint></div>
          <div><FieldLabel>细分品类</FieldLabel><input value={targetDraft.subCategory} onChange={(event) => setTargetDraft((current) => ({ ...current, subCategory: event.target.value }))} placeholder="可选；例如：智能水泵" className={INPUT_CLASS} /><FieldHint>暂无细分时留空；后续可直接按细分品类筛选与对比。</FieldHint></div>
          <div><FieldLabel required>同行采集会话</FieldLabel><select value={targetDraft.collectionSessionId} onChange={(event) => setTargetDraft((current) => ({ ...current, collectionSessionId: event.target.value }))} className={INPUT_CLASS}><option value="">请选择该账号的已登录会话</option>{compatibleSessions.map((session) => <option key={session.id} value={session.id}>{session.label} · {session.deviceLabel || "采集电脑"} · {collectionSessionLabel(session.status)}</option>)}</select><FieldHint>{compatibleSessions.length ? "任务只会由这个会话所属电脑领取；达人和企业会自动打开不同查询页面。" : "暂时没有该抖店账号可用的会话，请先在采集电脑创建独立会话、登录并在插件中绑定。"}</FieldHint>{!compatibleSessions.length ? <button type="button" onClick={showSessionSetup} className="mt-2 text-xs font-semibold text-ed-primary hover:underline">查看绑定指引</button> : null}</div>
          {formError ? <p className="rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{formError}</p> : null}
          <div className="flex justify-end gap-2 border-t border-ed-border pt-4"><SecondaryButton onClick={closeDrawer} disabled={saving}>取消</SecondaryButton><PrimaryButton onClick={saveTarget} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{targetDraft.id ? "保存修改" : "创建同行"}</PrimaryButton></div>
        </div>}
      </CompetitorTaskDrawer>
    </div>
  );
}
