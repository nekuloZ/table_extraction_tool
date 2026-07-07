import { useCallback, useEffect, useMemo, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MonitorPlay,
  MousePointerClick,
  Play,
  RefreshCcw,
  Search,
  Users,
} from "lucide-react";

const DASHBOARD_BRIDGE_SOURCE = "table-extraction-dashboard";
const EXTENSION_BRIDGE_SOURCE = "page-capture-extension";

function requestCapturePlugin(type, payload = {}, timeoutMs = 120000) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("当前环境不能调用浏览器插件"));
  }
  const requestId = `competitor-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}`;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error("没有收到插件响应，请确认已安装并刷新页面。"));
    }, timeoutMs);
    function onMessage(event) {
      const data = event.data || {};
      if (
        event.source !== window ||
        data.source !== EXTENSION_BRIDGE_SOURCE ||
        data.requestId !== requestId
      ) {
        return;
      }
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      if (!data.ok) {
        reject(new Error(data.error || "插件调用失败"));
        return;
      }
      resolve(data);
    }
    window.addEventListener("message", onMessage);
    window.postMessage(
      {
        source: DASHBOARD_BRIDGE_SOURCE,
        requestId,
        type,
        payload,
      },
      "*"
    );
  });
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

function pluginToneClass(status) {
  if (status === "online") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "offline") return "border-red-200 bg-red-50 text-red-700";
  if (status === "warn") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-ed-border bg-ed-surface-soft text-ed-muted";
}

function workflowStepClass(step) {
  if (step.done) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (step.active) return "border-blue-200 bg-blue-50 text-blue-700";
  if (step.warn) return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-ed-border bg-ed-surface-soft text-ed-muted";
}

function pluginContextMessage(data = {}) {
  if (data.error) return data.error;
  if (!data.connected) return "插件已响应，但还没有打开 buyin 页面。";
  const title = data.pageTitle || data.pageUrl || "";
  return `${data.label || "buyin 已打开"}${title ? `：${title}` : ""}`;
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
  const [runs, setRuns] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pluginBusy, setPluginBusy] = useState("");
  const [pluginStatus, setPluginStatus] = useState("unknown");
  const [pluginMessage, setPluginMessage] = useState("");
  const [pluginContext, setPluginContext] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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

  useEffect(() => {
    checkPlugin();
  }, []);

  function pluginErrorMessage(err) {
    const message = err?.message || "";
    if (message.includes("没有收到插件响应")) {
      return "没有检测到浏览器插件，请确认插件已安装并刷新当前页面。";
    }
    return message || "插件调用失败";
  }

  function pluginCaptureMessage(data = {}) {
    if (data.loginRequired) return "buyin 需要登录，请在打开的页面完成登录后再采集。";
    if (!data.imported) return data.message || "当前 buyin 页面没有可导入的数据。";
    const summary = data.summary || {};
    const profileCount = Number(summary.profileCount) || 0;
    const sessionCount = Number(summary.sessionCount) || 0;
    if (data.kind === "search_list") return `已导入 ${profileCount} 个同行达人。`;
    return `已导入 ${profileCount} 个达人、${sessionCount} 场直播记录。`;
  }

  async function checkPlugin() {
    setPluginBusy("check");
    setPluginMessage("");
    try {
      const result = await requestCapturePlugin("COMPETITOR_STATUS", {}, 5000);
      const data = result.data || {};
      setPluginContext(data);
      setPluginStatus(data.connected && !data.isLoginPage ? "online" : "warn");
      setPluginMessage(pluginContextMessage(data));
    } catch (err) {
      setPluginStatus("offline");
      setPluginMessage(pluginErrorMessage(err));
      setPluginContext(null);
    } finally {
      setPluginBusy("");
    }
  }

  async function openBuyinWithPlugin() {
    setPluginBusy("open");
    setPluginMessage("");
    setError("");
    try {
      await requestCapturePlugin("COMPETITOR_OPEN_BUYIN", {}, 8000);
      setPluginStatus("online");
      setPluginContext({
        connected: true,
        label: "达人广场",
        pageTitle: "buyin 达人广场",
      });
      setPluginMessage("已打开 buyin 达人广场；登录后回到本页点“采集当前页”。");
    } catch (err) {
      const message = pluginErrorMessage(err);
      setPluginStatus("offline");
      setPluginMessage(message);
      setError(message);
    } finally {
      setPluginBusy("");
    }
  }

  async function captureWithPlugin() {
    setPluginBusy("capture");
    setPluginMessage("");
    setError("");
    setNotice("");
    try {
      const result = await requestCapturePlugin("COMPETITOR_CAPTURE_ACTIVE_TAB", {
        keyword,
        limit: Number(limit),
      });
      const message = pluginCaptureMessage(result.data || {});
      setPluginStatus(result.data?.imported ? "online" : "warn");
      setPluginMessage(message);
      if (result.data?.imported) {
        setNotice(message);
        await refresh();
        await checkPlugin();
      } else {
        setError(message);
      }
    } catch (err) {
      const message = pluginErrorMessage(err);
      setPluginStatus("offline");
      setPluginMessage(message);
      setError(message);
    } finally {
      setPluginBusy("");
    }
  }

  const pluginAvailable = pluginStatus === "online" || pluginStatus === "warn";
  const buyinOpened = pluginAvailable && Boolean(pluginContext?.connected);
  const buyinLoggedIn = buyinOpened && !pluginContext?.isLoginPage;
  const buyinCollectable =
    buyinLoggedIn &&
    (pluginContext?.isBuyinDarenSquarePage || pluginContext?.isBuyinDarenProfilePage);
  const workflowSteps = [
    {
      label: "插件",
      value: pluginAvailable ? "已响应" : pluginStatus === "offline" ? "未检测" : "待检测",
      done: pluginAvailable,
      active: pluginBusy === "check",
      warn: pluginStatus === "offline",
    },
    {
      label: "buyin 登录",
      value: buyinLoggedIn ? "可用" : pluginContext?.isLoginPage ? "需登录" : "待打开",
      done: buyinLoggedIn,
      active: pluginBusy === "open",
      warn: Boolean(pluginContext?.isLoginPage),
    },
    {
      label: "当前页采集",
      value: buyinCollectable ? pluginContext.label || "可采集" : "列表或详情",
      done: buyinCollectable,
      active: pluginBusy === "capture",
      warn: buyinLoggedIn && !buyinCollectable,
    },
    {
      label: "系统入库",
      value: notice ? "已导入" : `${profileCount} 达人 / ${sessionCount} 场`,
      done: Boolean(notice || profileCount || sessionCount),
      active: loading,
    },
  ];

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
              系统负责流程和结果，插件只负责打开和读取 buyin 页面；系统只保存达人和场次数据，不保存 buyin cookie。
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
          <div className="grid gap-3 lg:grid-cols-[minmax(260px,1fr)_140px_auto] lg:items-end">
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
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={checkPlugin}
                disabled={Boolean(pluginBusy)}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {pluginBusy === "check" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MonitorPlay className="h-4 w-4" />
                )}
                检测插件
              </button>
              <button
                type="button"
                onClick={openBuyinWithPlugin}
                disabled={Boolean(pluginBusy)}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {pluginBusy === "open" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MousePointerClick className="h-4 w-4" />
                )}
                打开 buyin
              </button>
              <button
                type="button"
                onClick={captureWithPlugin}
                disabled={Boolean(pluginBusy) || !keyword.trim()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-white shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
              >
                {pluginBusy === "capture" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                采集当前页
              </button>
            </div>
          </div>

          <div className={`mt-3 rounded-lg border px-3 py-2 text-sm ${pluginToneClass(pluginStatus)}`}>
            <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
              <span>
                {pluginMessage ||
                  "先点“打开 buyin”，登录后可采集当前达人列表；打开某个达人详情后可采集场次明细。"}
              </span>
              <span className="shrink-0 text-xs">
                当前 buyin：{pluginContext?.label || "未检测"}
              </span>
            </div>
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-4">
            {workflowSteps.map((step, index) => (
              <div
                key={step.label}
                className={`rounded-lg border px-3 py-2 text-sm ${workflowStepClass(step)}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {String(index + 1).padStart(2, "0")} · {step.label}
                  </span>
                  {step.active ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                </div>
                <div className="mt-1 truncate font-semibold" title={step.value}>
                  {step.value}
                </div>
              </div>
            ))}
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
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ed-ink">采集任务</h2>
              <p className="text-xs text-ed-muted">
                兼容旧任务记录；新的采集优先使用上方浏览器插件入口。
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
              {loading ? "正在读取同行达人..." : "暂无同行达人，先用插件采集当前 buyin 页面。"}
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
