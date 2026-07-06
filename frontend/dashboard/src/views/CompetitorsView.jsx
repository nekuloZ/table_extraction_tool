import { useCallback, useEffect, useMemo, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import {
  AlertCircle,
  CheckCircle2,
  Globe2,
  KeyRound,
  Loader2,
  MonitorPlay,
  MousePointerClick,
  Play,
  RefreshCcw,
  Search,
  Terminal,
  Users,
} from "lucide-react";

const LOCAL_EXECUTOR_BASE = "http://127.0.0.1:27891";

async function requestLocalExecutor(path, options = {}) {
  const init = {
    method: options.method || "GET",
    headers: {
      Accept: "application/json",
      ...(options.headers || {}),
    },
  };
  if (options.body) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  const response = await fetch(`${LOCAL_EXECUTOR_BASE}${path}`, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `HTTP ${response.status}`);
  }
  return data;
}

function formatNumber(value) {
  if (value === null || value === undefined || value === "") return "-";
  return new Intl.NumberFormat("zh-CN").format(Number(value));
}

function formatDuration(seconds) {
  if (!seconds) return "-";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (hours && minutes) return `${hours}h ${minutes}m`;
  if (hours) return `${hours}h`;
  return `${minutes}m`;
}

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function statusLabel(status) {
  const labels = {
    pending: "待执行",
    running: "采集中",
    login_required: "需登录",
    completed: "已完成",
    failed: "失败",
    cancelled: "已取消",
  };
  return labels[status] || status || "-";
}

function statusClassName(status) {
  if (status === "completed") return "bg-emerald-50 text-emerald-700";
  if (status === "running") return "bg-blue-50 text-blue-700";
  if (status === "login_required") return "bg-amber-50 text-amber-700";
  if (status === "failed") return "bg-red-50 text-red-700";
  return "bg-ed-surface-soft text-ed-ink-soft";
}

function EmptyState({ children }) {
  return (
    <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface/70 px-4 py-8 text-center text-sm text-ed-muted">
      {children}
    </div>
  );
}

export function CompetitorsView() {
  const [keyword, setKeyword] = useState("无线水泵厂商");
  const [limit, setLimit] = useState(3);
  const [mode, setMode] = useState("search_and_detail");
  const [runs, setRuns] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [executorBusy, setExecutorBusy] = useState("");
  const [executorStatus, setExecutorStatus] = useState("unknown");
  const [executorMessage, setExecutorMessage] = useState("");
  const [webbridgeBusy, setWebbridgeBusy] = useState("");
  const [webbridgeStatus, setWebbridgeStatus] = useState("unknown");
  const [webbridgeMessage, setWebbridgeMessage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const helperCommand = useMemo(() => {
    const server = window.location.origin;
    return `python scripts\\buyin-competitor-runner.py --server ${server} --serve`;
  }, []);

  const profileCount = profiles.length;
  const sessionCount = sessions.length;
  const latestRun = runs[0] || null;
  const activeCount = runs.filter((run) =>
    ["pending", "running", "login_required"].includes(run.status)
  ).length;

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (keyword.trim()) params.set("keyword", keyword.trim());
    return params.toString();
  }, [keyword]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const suffix = queryString ? `?${queryString}` : "";
      const [runRes, profileRes, sessionRes] = await Promise.all([
        api.get("/api/competitors/scrape-runs?limit=10"),
        api.get(`/api/competitors/profiles${suffix}`),
        api.get(`/api/competitors/sessions${suffix}`),
      ]);
      setRuns(runRes.data || []);
      setProfiles(profileRes.data || []);
      setSessions(sessionRes.data || []);
    } catch (err) {
      setError(err.message || "读取同行数据失败");
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function createRun() {
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const result = await api.post("/api/competitors/scrape-runs", {
        keyword,
        limit: Number(limit),
        mode,
      });
      setNotice(`已创建采集任务 #${result.data.id}，等待本机执行器领取。`);
      await refresh();
    } catch (err) {
      setError(err.message || "创建采集任务失败");
    } finally {
      setCreating(false);
    }
  }

  function localBridgeErrorMessage(err) {
    const message = err?.message || "";
    if (message === "Failed to fetch" || message.includes("NetworkError")) {
      return "本机助手未启动，先运行下方命令。";
    }
    return message || "本机连接失败";
  }

  async function checkWebBridge() {
    setWebbridgeBusy("check");
    setWebbridgeMessage("");
    try {
      const result = await requestLocalExecutor("/webbridge/health");
      setWebbridgeStatus("online");
      setWebbridgeMessage(`Kimi WebBridge 已连接，当前浏览器 ${result.tabCount} 个标签。`);
    } catch (err) {
      setWebbridgeStatus("offline");
      setWebbridgeMessage(localBridgeErrorMessage(err));
    } finally {
      setWebbridgeBusy("");
    }
  }

  async function openBuyinByWebBridge() {
    setWebbridgeBusy("open");
    setWebbridgeMessage("");
    try {
      const result = await requestLocalExecutor("/webbridge/open", {
        method: "POST",
      });
      setWebbridgeStatus("online");
      setWebbridgeMessage(result.message || "已在当前浏览器打开 buyin 达人广场。");
    } catch (err) {
      setWebbridgeStatus("offline");
      setWebbridgeMessage(localBridgeErrorMessage(err));
    } finally {
      setWebbridgeBusy("");
    }
  }

  async function captureWithWebBridge() {
    setWebbridgeBusy("capture");
    setWebbridgeMessage("");
    setError("");
    setNotice("");
    try {
      const result = await requestLocalExecutor("/webbridge/scrape", {
        method: "POST",
        body: {
          keyword,
          limit: Number(limit),
          mode,
        },
      });
      setWebbridgeStatus("online");
      setWebbridgeMessage(result.message || "当前浏览器采集完成。");
      setNotice(result.message || "当前浏览器采集完成。");
      await refresh();
    } catch (err) {
      const message = localBridgeErrorMessage(err);
      setWebbridgeStatus(err?.message?.includes("未登录") ? "login" : "offline");
      setWebbridgeMessage(message);
      setError(message);
    } finally {
      setWebbridgeBusy("");
    }
  }

  async function checkLocalExecutor() {
    setExecutorBusy("check");
    setExecutorMessage("");
    try {
      const result = await requestLocalExecutor("/health");
      setExecutorStatus("online");
      setExecutorMessage(`本机助手在线，任务服务：${result.server}`);
    } catch (err) {
      setExecutorStatus("offline");
      setExecutorMessage("本机助手未启动，先在 PowerShell 运行下方命令。");
    } finally {
      setExecutorBusy("");
    }
  }

  async function openBuyinLogin() {
    setExecutorBusy("login");
    setExecutorMessage("");
    try {
      const result = await requestLocalExecutor("/login", { method: "POST" });
      setExecutorStatus("online");
      setExecutorMessage(result.message || "buyin 登录窗口已打开。");
    } catch (err) {
      setExecutorStatus("offline");
      setExecutorMessage("无法打开登录窗口：本机助手未启动。");
    } finally {
      setExecutorBusy("");
    }
  }

  async function runLocalOnce() {
    setExecutorBusy("run");
    setExecutorMessage("");
    try {
      const result = await requestLocalExecutor("/run-once", { method: "POST" });
      setExecutorStatus("online");
      setExecutorMessage(result.message || "已启动一次采集，稍后刷新查看进度。");
      window.setTimeout(refresh, 1200);
    } catch (err) {
      setExecutorStatus("offline");
      setExecutorMessage("无法启动采集：本机助手未启动。");
    } finally {
      setExecutorBusy("");
    }
  }

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              数据中心 · 同行对比
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">同行对比</h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              优先用 Kimi WebBridge 采集当前浏览器里的 buyin 达人广场；Playwright 本机执行器保留为后台兜底。
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
          >
            <RefreshCcw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            刷新
          </button>
        </header>

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_140px_190px_auto] lg:items-end">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-ed-ink-soft">关键词</span>
              <div className="flex items-center gap-2 rounded-lg border border-ed-border bg-white px-3 py-2">
                <Search className="h-4 w-4 text-ed-muted" />
                <input
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                  placeholder="例如：无线水泵厂商"
                />
              </div>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-ed-ink-soft">抓取数量</span>
              <input
                type="number"
                min="1"
                max="50"
                value={limit}
                onChange={(event) => setLimit(event.target.value)}
                className="rounded-lg border border-ed-border bg-white px-3 py-2 text-sm outline-none focus:border-ed-primary"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-ed-ink-soft">采集模式</span>
              <select
                value={mode}
                onChange={(event) => setMode(event.target.value)}
                className="rounded-lg border border-ed-border bg-white px-3 py-2 text-sm outline-none focus:border-ed-primary"
              >
                <option value="search_and_detail">列表 + 达人详情</option>
                <option value="search_only">只抓搜索列表</option>
              </select>
            </label>
            <button
              type="button"
              onClick={createRun}
              disabled={creating || !keyword.trim()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-white shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
            >
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              创建采集任务
            </button>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-4">
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">同行达人</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{profileCount}</p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">直播场次</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{sessionCount}</p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">待处理任务</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{activeCount}</p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">最新任务</p>
              <p className="mt-1 truncate text-sm font-semibold text-ed-ink">
                {latestRun ? `#${latestRun.id} ${statusLabel(latestRun.status)}` : "-"}
              </p>
            </div>
          </div>
        </section>

        {(notice || error) && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
              error
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {error ? (
              <AlertCircle className="mt-0.5 h-4 w-4" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4" />
            )}
            <span>{error || notice}</span>
          </div>
        )}

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-ed-primary" />
                <h2 className="text-base font-semibold text-ed-ink">
                  当前浏览器采集
                </h2>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                  Kimi WebBridge
                </span>
              </div>
              <p className="mt-1 text-xs text-ed-muted">
                使用你当前浏览器的 buyin 登录态；本机助手只做代理，不保存 cookie。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={checkWebBridge}
                disabled={Boolean(webbridgeBusy)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {webbridgeBusy === "check" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MonitorPlay className="h-4 w-4" />
                )}
                检测 WebBridge
              </button>
              <button
                type="button"
                onClick={openBuyinByWebBridge}
                disabled={Boolean(webbridgeBusy)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {webbridgeBusy === "open" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MousePointerClick className="h-4 w-4" />
                )}
                打开 buyin
              </button>
              <button
                type="button"
                onClick={captureWithWebBridge}
                disabled={Boolean(webbridgeBusy) || !keyword.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-ed-primary px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
              >
                {webbridgeBusy === "capture" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                当前浏览器采集
              </button>
            </div>
          </div>
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
              webbridgeStatus === "online"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : webbridgeStatus === "login"
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : webbridgeStatus === "offline"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-ed-border bg-ed-surface-soft text-ed-muted"
            }`}
          >
            {webbridgeMessage || "先检测 WebBridge；未登录时点“打开 buyin”后在当前浏览器完成登录。"}
          </div>
          {webbridgeStatus !== "online" && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-xs text-ed-ink-soft">
              <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-ed-muted" />
              <code className="break-all">{helperCommand}</code>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-base font-semibold text-ed-ink">后台执行器</h2>
              <p className="text-xs text-ed-muted">
                Playwright 独立浏览器用于后台领取 pending 任务；当前浏览器采集不可用时再用它。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={checkLocalExecutor}
                disabled={Boolean(executorBusy)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {executorBusy === "check" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MonitorPlay className="h-4 w-4" />
                )}
                检测助手
              </button>
              <button
                type="button"
                onClick={openBuyinLogin}
                disabled={Boolean(executorBusy)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {executorBusy === "login" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                登录 buyin
              </button>
              <button
                type="button"
                onClick={runLocalOnce}
                disabled={Boolean(executorBusy)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-ed-primary px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
              >
                {executorBusy === "run" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                执行一次采集
              </button>
            </div>
          </div>
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
              executorStatus === "online"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : executorStatus === "offline"
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-ed-border bg-ed-surface-soft text-ed-muted"
            }`}
          >
            {executorMessage || "第一次使用先启动本机助手，然后点“登录 buyin”。"}
          </div>
          {executorStatus !== "online" && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-xs text-ed-ink-soft">
              <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-ed-muted" />
              <code className="break-all">{helperCommand}</code>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ed-ink">采集任务</h2>
              <p className="text-xs text-ed-muted">
                本机执行器领取 pending 任务后采集；登录失效时会标记为需登录。
              </p>
            </div>
          </div>
          {runs.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-y border-ed-border bg-ed-surface-soft text-xs text-ed-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">任务</th>
                    <th className="px-3 py-2 font-semibold">关键词</th>
                    <th className="px-3 py-2 font-semibold">模式</th>
                    <th className="px-3 py-2 font-semibold">进度</th>
                    <th className="px-3 py-2 font-semibold">更新时间</th>
                    <th className="px-3 py-2 font-semibold">错误</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ed-border">
                  {runs.map((run) => (
                    <tr key={run.id}>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${statusClassName(
                            run.status
                          )}`}
                        >
                          #{run.id} {statusLabel(run.status)}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-medium text-ed-ink">
                        {run.keyword}
                      </td>
                      <td className="px-3 py-2 text-ed-ink-soft">
                        {run.mode === "search_only" ? "只抓列表" : "列表+详情"}
                      </td>
                      <td className="px-3 py-2">
                        {run.progressCurrent} / {run.progressTotal || run.limit}
                      </td>
                      <td className="px-3 py-2">{formatDateTime(run.updatedAt)}</td>
                      <td className="max-w-xs truncate px-3 py-2 text-red-600">
                        {run.errorMessage || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState>还没有采集任务。</EmptyState>
          )}
        </section>

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-2">
            <Users className="h-4 w-4 text-ed-primary" />
            <div>
              <h2 className="text-base font-semibold text-ed-ink">同行达人库</h2>
              <p className="text-xs text-ed-muted">
                达人按 uid 幂等更新，重复采集不会重复创建。
              </p>
            </div>
          </div>
          {profiles.length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {profiles.map((profile) => (
                <article
                  key={profile.uid}
                  className="rounded-lg border border-ed-border bg-white p-3"
                >
                  <div className="flex items-start gap-3">
                    {profile.avatar ? (
                      <img
                        src={profile.avatar}
                        alt=""
                        className="h-10 w-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-ed-surface-soft text-sm font-semibold text-ed-muted">
                        同
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-semibold text-ed-ink">
                        {profile.name || "未命名达人"}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-xs text-ed-muted">
                        {profile.summary || "暂无简介"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-ed-border pt-3 text-xs text-ed-muted">
                    <span>{profile.sourceKeyword || "无关键词"}</span>
                    <span>{profile.sessionCount} 场</span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>
              {loading ? "正在读取同行达人..." : "暂无同行达人，先创建采集任务。"}
            </EmptyState>
          )}
        </section>

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-ed-ink">同行场次表现</h2>
            <p className="text-xs text-ed-muted">
              第一版只展示 buyin 场景分析里的核心流量与成交人数，后续再接我方直播数据对比。
            </p>
          </div>
          {sessions.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-y border-ed-border bg-ed-surface-soft text-xs text-ed-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">达人</th>
                    <th className="px-3 py-2 font-semibold">开播时间</th>
                    <th className="px-3 py-2 font-semibold">时长</th>
                    <th className="px-3 py-2 text-right font-semibold">曝光人数</th>
                    <th className="px-3 py-2 text-right font-semibold">观看人数</th>
                    <th className="px-3 py-2 text-right font-semibold">成交人数</th>
                    <th className="px-3 py-2 text-right font-semibold">峰值人数</th>
                    <th className="px-3 py-2 text-right font-semibold">平均在线</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ed-border">
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td className="px-3 py-2 font-medium text-ed-ink">
                        {session.profileName || session.profileUid}
                      </td>
                      <td className="px-3 py-2">{formatDateTime(session.liveStartedAt)}</td>
                      <td className="px-3 py-2">{formatDuration(session.durationSeconds)}</td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(session.exposedViewers)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(session.viewers)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(session.transactionUsers)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(session.viewerPeak)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(session.averageOnlineUsers)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState>
              {loading ? "正在读取场次..." : "暂无同行场次，等待详情采集完成。"}
            </EmptyState>
          )}
        </section>
      </div>
    </Layout>
  );
}
