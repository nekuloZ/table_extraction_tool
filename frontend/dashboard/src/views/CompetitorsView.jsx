import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MonitorPlay,
  MousePointerClick,
  Play,
  RefreshCcw,
  Search,
  Trash2,
  Users,
} from "lucide-react";

const DASHBOARD_BRIDGE_SOURCE = "table-extraction-dashboard";
const EXTENSION_BRIDGE_SOURCE = "page-capture-extension";
const SCENE_SORT_OPTIONS = [
  { value: "transactions", label: "成交人数" },
  { value: "conversion", label: "观看成交率" },
  { value: "clickRate", label: "点击率" },
  { value: "exposure", label: "曝光人数" },
  { value: "viewers", label: "观看人数" },
  { value: "peak", label: "峰值在线" },
  { value: "averageOnline", label: "平均在线" },
  { value: "latest", label: "最近开播" },
];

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

function formatPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return `${(value * 100).toFixed(2)}%`;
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

function formatShortDateTime(value) {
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

const INVALID_COMPETITOR_NAMES = new Set([
  "达人主页",
  "达人昵称",
  "达人名称",
  "达人名",
]);

function isDirtyCompetitorName(value) {
  const name = String(value || "").trim();
  return !name || INVALID_COMPETITOR_NAMES.has(name);
}

function displayCompetitorName(session = {}) {
  const name = String(session.profileName || "").trim();
  if (!isDirtyCompetitorName(name)) return name;
  return session.sourceKeyword || session.profileUid || "未命名达人";
}

function displayProfileName(profile = {}) {
  const name = String(profile.name || "").trim();
  if (!isDirtyCompetitorName(name)) return name;
  return profile.sourceKeyword || profile.uid || "未命名达人";
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sumMetric(items, key) {
  let hasValue = false;
  const sum = items.reduce((total, item) => {
    const number = numberValue(item[key]);
    if (number === null) return total;
    hasValue = true;
    return total + number;
  }, 0);
  return hasValue ? sum : null;
}

function averageMetric(items, key) {
  const values = items
    .map((item) => numberValue(item[key]))
    .filter((value) => value !== null);
  if (!values.length) return null;
  return Math.round(
    values.reduce((total, value) => total + value, 0) / values.length
  );
}

function maxMetric(items, key) {
  const values = items
    .map((item) => numberValue(item[key]))
    .filter((value) => value !== null);
  return values.length ? Math.max(...values) : null;
}

function timestampValue(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function sceneGroupSortValue(group, sortKey) {
  if (sortKey === "conversion") return numberValue(group.conversionRate) || 0;
  if (sortKey === "clickRate") return numberValue(group.clickRate) || 0;
  if (sortKey === "exposure") return numberValue(group.totalExposedViewers) || 0;
  if (sortKey === "viewers") return numberValue(group.totalViewers) || 0;
  if (sortKey === "peak") return numberValue(group.maxViewerPeak) || 0;
  if (sortKey === "averageOnline") return numberValue(group.averageOnlineUsers) || 0;
  if (sortKey === "latest") return timestampValue(group.latestLiveStartedAt);
  return numberValue(group.totalTransactions) || 0;
}

function sceneSessionSortValue(session, sortKey) {
  if (sortKey === "conversion") {
    const viewers = numberValue(session.viewers);
    const transactions = numberValue(session.transactionUsers);
    return viewers && transactions !== null ? transactions / viewers : 0;
  }
  if (sortKey === "clickRate") {
    const exposure = numberValue(session.exposedViewers);
    const viewers = numberValue(session.viewers);
    return exposure && viewers !== null ? viewers / exposure : 0;
  }
  if (sortKey === "exposure") return numberValue(session.exposedViewers) || 0;
  if (sortKey === "viewers") return numberValue(session.viewers) || 0;
  if (sortKey === "peak") return numberValue(session.viewerPeak) || 0;
  if (sortKey === "averageOnline") return numberValue(session.averageOnlineUsers) || 0;
  if (sortKey === "latest") return timestampValue(session.liveStartedAt);
  return numberValue(session.transactionUsers) || 0;
}

const REQUIRED_SESSION_FIELDS = [
  ["liveStartedAt", "开播时间"],
  ["durationSeconds", "时长"],
  ["exposedViewers", "曝光人数"],
  ["viewers", "观看人数"],
  ["transactionUsers", "成交人数"],
  ["viewerPeak", "峰值人数"],
  ["averageOnlineUsers", "平均在线"],
];

function sessionIssueLabels(session) {
  return REQUIRED_SESSION_FIELDS.filter(([key]) => {
    const value = session[key];
    return value === null || value === undefined || value === "";
  }).map(([, label]) => label);
}

function metricClass(isIssue) {
  return isIssue ? "font-semibold text-red-600" : "";
}

function ProfileAvatar({ src, name, size = "sm" }) {
  const [failed, setFailed] = useState(false);
  const sizeClass =
    size === "md"
      ? "h-10 w-10 text-sm"
      : size === "lg"
        ? "h-11 w-11 text-base"
        : "h-8 w-8 text-xs";
  const initial = String(name || "?").trim().slice(0, 1) || "?";
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ring-1 ring-ed-border`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full bg-ed-surface-soft font-semibold text-ed-muted ring-1 ring-ed-border`}
    >
      {initial}
    </div>
  );
}

function MetricValue({ value, issue = false, suffix = "" }) {
  if (issue) {
    return <span className="font-semibold text-red-600">缺</span>;
  }
  return <span className={metricClass(false)}>{value}{suffix}</span>;
}

function MetricCell({ value, issue = false, title = "" }) {
  return (
    <div
      className="whitespace-nowrap text-right font-semibold leading-tight tabular-nums text-ed-ink"
      title={title}
    >
      <MetricValue issue={issue} value={value} />
    </div>
  );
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
  const [profiles, setProfiles] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pluginBusy, setPluginBusy] = useState("");
  const [pluginStatus, setPluginStatus] = useState("unknown");
  const [pluginMessage, setPluginMessage] = useState("");
  const [pluginContext, setPluginContext] = useState(null);
  const [lastCapture, setLastCapture] = useState(null);
  const [detailBusyUid, setDetailBusyUid] = useState("");
  const [deletingUid, setDeletingUid] = useState("");
  const [clearingData, setClearingData] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedProfileKeys, setExpandedProfileKeys] = useState(() => new Set());
  const [profileViewMode, setProfileViewMode] = useState("list");
  const [sceneSortKey, setSceneSortKey] = useState("transactions");

  const profileCount = profiles.length;
  const sessionCount = sessions.length;
  const incompleteProfiles = profiles.filter(
    (profile) => !profile.sessionCount && profile.profileUrl
  );

  const competitorGroups = useMemo(() => {
    const groups = new Map();
    sessions.forEach((session) => {
      const key =
        session.profileUid ||
        `${session.profileName || session.sourceKeyword || "unknown"}-${session.profileUrl || ""}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          profileUid: session.profileUid,
          profileName: session.profileName,
          displayName: displayCompetitorName(session),
          profileAvatar: session.profileAvatar,
          profileUrl: session.profileUrl,
          sourceKeyword: session.sourceKeyword,
          sessions: [],
        });
      }
      groups.get(key).sessions.push(session);
    });
    return Array.from(groups.values())
      .map((group) => {
        const totalViewers = sumMetric(group.sessions, "viewers");
        const totalTransactions = sumMetric(group.sessions, "transactionUsers");
        const totalExposedViewers = sumMetric(group.sessions, "exposedViewers");
        const conversionRate =
          totalViewers && totalTransactions !== null
            ? totalTransactions / totalViewers
            : null;
        const clickRate =
          totalExposedViewers && totalViewers !== null
            ? totalViewers / totalExposedViewers
            : null;
        const maxViewerPeak = maxMetric(group.sessions, "viewerPeak");
        const averageOnlineUsers = averageMetric(group.sessions, "averageOnlineUsers");
        const issueSessions = group.sessions.filter(
          (session) => sessionIssueLabels(session).length > 0
        );
        const latestSession = group.sessions.find((session) => session.liveStartedAt);
        const latestLiveStartedAt = latestSession?.liveStartedAt || null;
        const sortedSessions = [...group.sessions].sort(
          (a, b) =>
            sceneSessionSortValue(b, sceneSortKey) -
            sceneSessionSortValue(a, sceneSortKey)
        );
        const sortValue = sceneGroupSortValue(
          {
            totalTransactions,
            totalViewers,
            totalExposedViewers,
            conversionRate,
            clickRate,
            maxViewerPeak,
            averageOnlineUsers,
            latestLiveStartedAt,
          },
          sceneSortKey
        );
        return {
          ...group,
          sessionCount: group.sessions.length,
          totalDurationSeconds: sumMetric(group.sessions, "durationSeconds"),
          totalExposedViewers,
          totalViewers,
          totalTransactions,
          conversionRate,
          clickRate,
          maxViewerPeak,
          averageOnlineUsers,
          latestLiveStartedAt,
          dirtyName: isDirtyCompetitorName(group.profileName),
          issueSessionCount: issueSessions.length,
          sortValue,
          sessions: sortedSessions,
        };
      })
      .sort((a, b) => {
        const sortDiff = (b.sortValue || 0) - (a.sortValue || 0);
        if (sortDiff) return sortDiff;
        return (b.totalViewers || 0) - (a.totalViewers || 0);
      });
  }, [sessions, sceneSortKey]);

  const dirtyProfileCount = competitorGroups.filter((group) => group.dirtyName).length;
  const issueSessionCount = competitorGroups.reduce(
    (total, group) => total + group.issueSessionCount,
    0
  );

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
      const [profileRes, sessionRes] = await Promise.all([
        api.get(`/api/competitors/profiles${suffix}`),
        api.get(`/api/competitors/sessions${suffix}`),
      ]);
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

  useEffect(() => {
    if (!competitorGroups.length) {
      setExpandedProfileKeys(new Set());
      return;
    }
    const defaults = competitorGroups
      .filter((group, index) => index < 3 || group.dirtyName || group.issueSessionCount)
      .map((group) => group.key);
    setExpandedProfileKeys(new Set(defaults));
  }, [competitorGroups]);

  function pluginErrorMessage(err) {
    const message = err?.message || "";
    if (message.includes("没有收到插件响应")) {
      return "没有检测到浏览器插件，请确认插件已安装并刷新当前页面。";
    }
    return message || "插件调用失败";
  }

  function isPluginConnectionError(err) {
    const message = err?.message || "";
    return message.includes("没有收到插件响应") || message.includes("Extension context invalidated");
  }

  function compactFailureText(value, maxLength = 96) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
  }

  function pluginCaptureMessage(data = {}) {
    if (data.loginRequired) return "buyin 需要登录，请在打开的页面完成登录后再采集。";
    const summary = data.summary || {};
    const profileCount = Number(summary.profileCount) || 0;
    const sessionCount = Number(summary.sessionCount) || 0;
    const failedDetailCount = Number(summary.failedDetailCount) || 0;
    if (data.kind === "profile_detail") {
      const detailName = data.details?.[0]?.name || data.capture?.payload?.opened?.name || "这个达人";
      const failure = data.failures?.find((item) => item?.error);
      if (failure) {
        return `「${failure.name || detailName}」详情采集失败：${compactFailureText(failure.error)}`;
      }
      return `已采集「${detailName}」详情，抓到 ${sessionCount} 场场景分析。`;
    }
    if (data.kind === "profile_details") {
      const successCount = Number(summary.detailProfileCount) || 0;
      const failureText = failedDetailCount ? `，${failedDetailCount} 个失败` : "";
      return `已处理 ${profileCount} 个达人详情，成功 ${successCount} 个，抓到 ${sessionCount} 场场景分析${failureText}。`;
    }
    if (data.kind === "search_and_detail") {
      const firstFailure = Array.isArray(data.failures)
        ? data.failures.find((failure) => failure?.error)
        : null;
      const firstFailureText = compactFailureText(firstFailure?.error);
      const failureText = failedDetailCount
        ? `，${failedDetailCount} 个达人详情失败${firstFailureText ? `（首个：${firstFailureText}）` : ""}`
        : "";
      return `后台采集完成：已导入 ${profileCount} 个同行达人，抓到 ${sessionCount} 场场景分析${failureText}。`;
    }
    if (data.kind === "search_list") {
      return `已导入 ${profileCount} 个同行达人；下一步可补采达人详情。`;
    }
    if (!data.imported) return data.message || "当前 buyin 页面没有可导入的数据。";
    return `已导入 ${profileCount} 个达人、${sessionCount} 场直播记录。`;
  }

  function profileStatus(profile) {
    if (profile.sessionCount) return { label: "已完成", className: "bg-emerald-50 text-emerald-700" };
    if (!profile.profileUrl) return { label: "缺详情页", className: "bg-red-50 text-red-700" };
    return { label: "待采集", className: "bg-amber-50 text-amber-700" };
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
    setLastCapture(null);
    setError("");
    try {
      await requestCapturePlugin("COMPETITOR_OPEN_BUYIN", {}, 8000);
      setPluginStatus("online");
      setPluginContext({
        connected: true,
        label: "达人广场",
        pageTitle: "buyin 达人广场",
      });
      setPluginMessage("已打开 buyin 达人广场；登录后回到本页点“搜索并导入达人”。");
    } catch (err) {
      const message = pluginErrorMessage(err);
      setPluginStatus(isPluginConnectionError(err) ? "offline" : "warn");
      setPluginMessage(message);
      setError(message);
    } finally {
      setPluginBusy("");
    }
  }

  async function captureSearchList() {
    setPluginBusy("searchList");
    setPluginMessage("");
    setError("");
    setNotice("");
    setLastCapture(null);
    try {
      const captureLimit = Math.max(1, Number(limit) || 1);
      const result = await requestCapturePlugin("COMPETITOR_CAPTURE_ACTIVE_TAB", {
        keyword,
        limit: captureLimit,
        mode: "search_list",
      }, Math.max(120000, captureLimit * 15000));
      const data = result.data || {};
      const message = pluginCaptureMessage(data);
      setLastCapture(data);
      setPluginStatus(data.imported ? "online" : "warn");
      setPluginMessage(message);
      if (data.imported) {
        setNotice(message);
        await refresh();
        await checkPlugin();
      } else {
        setError(message);
      }
    } catch (err) {
      const message = pluginErrorMessage(err);
      setPluginStatus(isPluginConnectionError(err) ? "offline" : "warn");
      setPluginMessage(message);
      setError(message);
    } finally {
      setPluginBusy("");
    }
  }

  async function captureProfileDetail(profile) {
    setDetailBusyUid(profile.uid);
    setPluginMessage("");
    setError("");
    setNotice("");
    setLastCapture(null);
    try {
      const result = await requestCapturePlugin("COMPETITOR_CAPTURE_ACTIVE_TAB", {
        mode: "profile_detail",
        keyword: profile.sourceKeyword || keyword,
        profileUrl: profile.profileUrl,
        profile,
      }, 90000);
      const data = result.data || {};
      const message = pluginCaptureMessage(data);
      setLastCapture(data);
      setPluginStatus(data.imported ? "online" : "warn");
      setPluginMessage(message);
      if (data.imported) {
        setNotice(message);
        await refresh();
      } else {
        setError(message);
      }
    } catch (err) {
      const message = pluginErrorMessage(err);
      const failureCapture = {
        kind: "profile_detail",
        imported: false,
        failures: [
          {
            uid: profile.uid,
            name: profile.name,
            profileUrl: profile.profileUrl,
            error: message,
          },
        ],
        summary: {
          profileCount: 1,
          sessionCount: 0,
          detailProfileCount: 0,
          failedDetailCount: 1,
        },
      };
      setLastCapture(failureCapture);
      setPluginStatus(isPluginConnectionError(err) ? "offline" : "warn");
      setPluginMessage(message);
      setError(message);
    } finally {
      setDetailBusyUid("");
    }
  }

  async function captureIncompleteProfiles() {
    const targets = incompleteProfiles.slice(0, 20);
    if (!targets.length) {
      setNotice("当前筛选范围没有待采集详情的达人。");
      return;
    }
    setPluginBusy("batchDetail");
    setPluginMessage("");
    setError("");
    setNotice("");
    setLastCapture(null);
    const details = [];
    const failures = [];
    let sessionCount = 0;
    for (const profile of targets) {
      setDetailBusyUid(profile.uid);
      try {
        const result = await requestCapturePlugin("COMPETITOR_CAPTURE_ACTIVE_TAB", {
          mode: "profile_detail",
          keyword: profile.sourceKeyword || keyword,
          profileUrl: profile.profileUrl,
          profile,
        }, 90000);
        const data = result.data || {};
        if (data.imported) {
          details.push(...(data.details || []));
          sessionCount += Number(data.summary?.sessionCount) || 0;
        }
        failures.push(...(data.failures || []));
      } catch (err) {
        failures.push({
          uid: profile.uid,
          name: profile.name,
          profileUrl: profile.profileUrl,
          error: pluginErrorMessage(err),
        });
      }
    }
    const summary = {
      profileCount: targets.length,
      sessionCount,
      detailProfileCount: details.length,
      failedDetailCount: failures.length,
    };
    const data = {
      kind: "profile_details",
      imported: details.length > 0,
      details,
      failures,
      summary,
    };
    const message = pluginCaptureMessage(data);
    setLastCapture(data);
    setPluginStatus(details.length ? "online" : "warn");
    setPluginMessage(message);
    if (details.length) {
      setNotice(message);
      await refresh();
    }
    if (!details.length && failures.length) setError(message);
    setDetailBusyUid("");
    setPluginBusy("");
  }

  async function deleteProfile(profile) {
    const name = profile.name || "这个同行达人";
    if (!window.confirm(`确认删除「${name}」？已抓到的同行场次也会一起删除。`)) {
      return;
    }
    setDeletingUid(profile.uid);
    setError("");
    setNotice("");
    try {
      await api.delete(`/api/competitors/profiles/${encodeURIComponent(profile.uid)}`);
      setNotice(`已删除「${name}」。`);
      await refresh();
    } catch (err) {
      setError(err.message || "删除同行达人失败");
    } finally {
      setDeletingUid("");
    }
  }

  async function clearCompetitorData() {
    if (
      !window.confirm(
        "确认清空同行对比数据？这会删除达人库、场景分析场次和历史采集记录，不能撤回。清空后需要重新搜索并导入达人，再采集详情。"
      )
    ) {
      return;
    }
    setClearingData(true);
    setError("");
    setNotice("");
    setLastCapture(null);
    try {
      const response = await api.delete("/api/competitors");
      const summary = response.data?.summary || {};
      setProfiles([]);
      setSessions([]);
      setExpandedProfileKeys(new Set());
      setNotice(
        `已清空同行数据：${summary.profileCount || 0} 个达人、${
          summary.sessionCount || 0
        } 场场景分析。请重新搜索并导入达人，再采集详情。`
      );
    } catch (err) {
      setError(err.message || "清空同行数据失败");
    } finally {
      setClearingData(false);
    }
  }

  function toggleProfileGroup(key) {
    setExpandedProfileKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function expandAllProfiles() {
    setExpandedProfileKeys(new Set(competitorGroups.map((group) => group.key)));
  }

  function collapseAllProfiles() {
    setExpandedProfileKeys(new Set());
  }

  const pluginAvailable = pluginStatus === "online" || pluginStatus === "warn";
  const buyinOpened = pluginAvailable && Boolean(pluginContext?.connected);
  const buyinLoggedIn = buyinOpened && !pluginContext?.isLoginPage;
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
      label: "详情采集",
      value: pluginBusy === "batchDetail" ? "逐个采集" : buyinLoggedIn ? "可逐个补齐" : "需先登录",
      done: buyinLoggedIn,
      active: pluginBusy === "batchDetail" || Boolean(detailBusyUid),
      warn: pluginContext?.isLoginPage || (!buyinLoggedIn && buyinOpened),
    },
    {
      label: "系统入库",
      value: notice ? "已导入" : `${profileCount} 达人 / ${sessionCount} 场`,
      done: Boolean(notice || profileCount || sessionCount),
      active: loading,
    },
  ];
  const captureFailures = Array.isArray(lastCapture?.failures)
    ? lastCapture.failures.filter((failure) => failure?.error)
    : [];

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
              输入关键词搜索同行，导入达人后补采主页「场景分析」表格；系统只保存达人和场次数据，不保存 buyin cookie。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={clearCompetitorData}
              disabled={clearingData || loading || (!profileCount && !sessionCount)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 shadow-sm hover:bg-red-100 disabled:opacity-60"
            >
              {clearingData ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              清空同行数据
            </button>
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
            >
              <RefreshCcw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              刷新
            </button>
          </div>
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
                onClick={captureSearchList}
                disabled={Boolean(pluginBusy) || Boolean(detailBusyUid) || !keyword.trim()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-white shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
              >
                {pluginBusy === "searchList" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                搜索并导入达人
              </button>
              <button
                type="button"
                onClick={captureIncompleteProfiles}
                disabled={Boolean(pluginBusy) || Boolean(detailBusyUid) || !incompleteProfiles.length}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {pluginBusy === "batchDetail" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                补采待完成达人 {incompleteProfiles.length ? incompleteProfiles.length : ""}
              </button>
            </div>
          </div>

          <div className={`mt-3 rounded-lg border px-3 py-2 text-sm ${pluginToneClass(pluginStatus)}`}>
            <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
              <span>
                {pluginMessage ||
                  "先搜索并导入达人列表，再补采达人详情和场景分析。"}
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
              <p className="text-xs text-ed-muted">当前关键词</p>
              <p className="mt-1 truncate text-sm font-semibold text-ed-ink">
                {keyword.trim() || "-"}
              </p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">待采集详情</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{incompleteProfiles.length}</p>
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

        {captureFailures.length > 0 && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">达人详情失败明细</h2>
                <p className="mt-1 text-xs text-amber-800">
                  列表达人已入库；下面这些达人主页或场景分析没有抓成功，按错误信息处理后可重新后台采集。
                </p>
                <div className="mt-3 divide-y divide-amber-200 rounded-lg border border-amber-200 bg-white/70">
                  {captureFailures.slice(0, 10).map((failure, index) => (
                    <div
                      key={`${failure.uid || failure.profileUrl || index}`}
                      className="grid gap-2 px-3 py-2 md:grid-cols-[180px_minmax(0,1fr)_auto] md:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold" title={failure.name || failure.uid || ""}>
                          {failure.name || failure.uid || `达人 ${index + 1}`}
                        </p>
                        {failure.uid ? (
                          <p className="truncate text-xs text-amber-700" title={failure.uid}>
                            {failure.uid}
                          </p>
                        ) : null}
                      </div>
                      <p className="break-words text-xs text-red-700">
                        {failure.error || "达人详情采集失败"}
                      </p>
                      {failure.profileUrl ? (
                        <a
                          href={failure.profileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-ed-primary hover:underline"
                        >
                          打开达人页
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                    </div>
                  ))}
                </div>
                {captureFailures.length > 10 ? (
                  <p className="mt-2 text-xs text-amber-800">
                    还有 {captureFailures.length - 10} 条失败记录未展开显示。
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        )}

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-ed-primary" />
              <div>
                <h2 className="text-base font-semibold text-ed-ink">同行达人库</h2>
                <p className="text-xs text-ed-muted">
                  达人按 uid 幂等更新；列表适合批量处理，卡片适合查看头像和摘要。
                </p>
              </div>
            </div>
            <div className="inline-flex w-fit rounded-lg border border-ed-border bg-ed-surface-soft p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setProfileViewMode("list")}
                className={`rounded-md px-3 py-1.5 ${
                  profileViewMode === "list"
                    ? "bg-ed-ink text-white shadow-sm"
                    : "text-ed-ink-soft hover:bg-white"
                }`}
              >
                列表
              </button>
              <button
                type="button"
                onClick={() => setProfileViewMode("card")}
                className={`rounded-md px-3 py-1.5 ${
                  profileViewMode === "card"
                    ? "bg-ed-ink text-white shadow-sm"
                    : "text-ed-ink-soft hover:bg-white"
                }`}
              >
                卡片
              </button>
            </div>
          </div>
          {profiles.length && profileViewMode === "list" ? (
            <div className="overflow-x-auto rounded-lg border border-ed-border">
              <table className="w-full min-w-[880px] table-fixed text-left text-sm">
                <thead className="bg-ed-surface-soft text-xs text-ed-muted">
                  <tr className="border-b border-ed-border">
                    <th className="w-[260px] px-3 py-2 font-semibold">达人</th>
                    <th className="w-[150px] border-l border-ed-border px-3 py-2 font-semibold">关键词</th>
                    <th className="w-[110px] border-l border-ed-border px-3 py-2 font-semibold">状态</th>
                    <th className="w-[110px] border-l border-ed-border px-3 py-2 text-right font-semibold">场景数</th>
                    <th className="border-l border-ed-border px-3 py-2 font-semibold">摘要</th>
                    <th className="w-[210px] border-l border-ed-border px-3 py-2 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ed-border">
                  {profiles.map((profile) => {
                    const profileName = displayProfileName(profile);
                    const dirtyName = isDirtyCompetitorName(profile.name);
                    const status = profileStatus(profile);
                    return (
                      <tr key={profile.uid} className="bg-white">
                        <td className="px-3 py-2 align-middle">
                          <div className="flex min-w-0 items-center gap-2">
                            <ProfileAvatar src={profile.avatar} name={profileName} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold text-ed-ink" title={profileName}>
                                  {profileName}
                                </span>
                                {dirtyName ? (
                                  <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                                    名称待修
                                  </span>
                                ) : null}
                              </div>
                              <div className="truncate text-xs text-ed-muted" title={profile.uid}>
                                {profile.uid || "-"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="truncate border-l border-ed-border px-3 py-2 align-middle text-xs text-ed-ink-soft" title={profile.sourceKeyword || ""}>
                          {profile.sourceKeyword || "未记录"}
                        </td>
                        <td className="border-l border-ed-border px-3 py-2 align-middle">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}>
                            {status.label}
                          </span>
                        </td>
                        <td className="border-l border-ed-border px-3 py-2 text-right align-middle tabular-nums">
                          {profile.sessionCount ? `${profile.sessionCount} 场` : "-"}
                        </td>
                        <td className="truncate border-l border-ed-border px-3 py-2 align-middle text-xs text-ed-muted" title={profile.summary || ""}>
                          {profile.summary || "暂无粉丝摘要"}
                        </td>
                        <td className="border-l border-ed-border px-3 py-2 align-middle">
                          <div className="flex justify-end gap-2">
                            {profile.profileUrl ? (
                              <a
                                href={profile.profileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-ed-border px-2 py-1 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                打开
                              </a>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => captureProfileDetail(profile)}
                              disabled={
                                Boolean(pluginBusy) ||
                                Boolean(detailBusyUid) ||
                                !profile.profileUrl
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-ed-border px-2 py-1 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60"
                            >
                              {detailBusyUid === profile.uid ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                              {profile.sessionCount ? "重采" : "采集"}
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteProfile(profile)}
                              disabled={deletingUid === profile.uid}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
                            >
                              {deletingUid === profile.uid ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : profiles.length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {profiles.map((profile) => {
                const profileName = displayProfileName(profile);
                const dirtyName = isDirtyCompetitorName(profile.name);
                const status = profileStatus(profile);
                return (
                  <article
                    key={profile.uid}
                    className="rounded-lg border border-ed-border bg-white p-3"
                  >
                    <div className="flex items-start gap-3">
                      <ProfileAvatar src={profile.avatar} name={profileName} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="min-w-0 flex-1 truncate font-semibold text-ed-ink">
                            {profileName}
                          </h3>
                          {dirtyName ? (
                            <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                              名称待修
                            </span>
                          ) : null}
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}
                          >
                            {status.label}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-ed-muted">
                          {profile.summary || "暂无粉丝摘要"}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-ed-border pt-3 text-xs text-ed-muted">
                      <span
                        className="truncate"
                        title={profile.sourceKeyword ? `关键词：${profile.sourceKeyword}` : ""}
                      >
                        关键词：{profile.sourceKeyword || "未记录"}
                      </span>
                      <span
                        className={
                          profile.sessionCount
                            ? "font-semibold text-emerald-700"
                            : "text-ed-muted"
                        }
                      >
                        {profile.sessionCount
                          ? `${profile.sessionCount} 场详情`
                          : "仅列表"}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {profile.profileUrl ? (
                          <a
                            href={profile.profileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-ed-border px-2 py-1 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            打开
                          </a>
                        ) : (
                          <span className="text-xs text-ed-muted">缺少详情页 URL</span>
                        )}
                        <button
                          type="button"
                          onClick={() => captureProfileDetail(profile)}
                          disabled={
                            Boolean(pluginBusy) ||
                            Boolean(detailBusyUid) ||
                            !profile.profileUrl
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-ed-border px-2 py-1 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60"
                        >
                          {detailBusyUid === profile.uid ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          {profile.sessionCount ? "重新采集" : "采集详情"}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteProfile(profile)}
                        disabled={deletingUid === profile.uid}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
                      >
                        {deletingUid === profile.uid ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        删除
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState>
              {loading ? "正在读取同行达人..." : "暂无同行达人，先用插件采集当前 buyin 页面。"}
            </EmptyState>
          )}
        </section>

        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-base font-semibold text-ed-ink">同行场景分析</h2>
              <p className="text-xs text-ed-muted">
                父行按达人汇总，展开后查看达人主页「场景分析」的单场证据。
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-ed-surface-soft px-2 py-1 text-ed-muted">
                  {competitorGroups.length} 位达人
                </span>
                <span className="rounded-full bg-ed-surface-soft px-2 py-1 text-ed-muted">
                  {sessionCount} 场直播
                </span>
                {dirtyProfileCount ? (
                  <span className="rounded-full bg-amber-50 px-2 py-1 font-semibold text-amber-700">
                    {dirtyProfileCount} 位名称待修
                  </span>
                ) : null}
                {issueSessionCount ? (
                  <span className="rounded-full bg-red-50 px-2 py-1 font-semibold text-red-700">
                    {issueSessionCount} 场缺字段
                  </span>
                ) : null}
              </div>
            </div>
            {competitorGroups.length ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-ed-muted">
                  排序
                  <select
                    value={sceneSortKey}
                    onChange={(event) => setSceneSortKey(event.target.value)}
                    className="h-9 rounded-lg border border-ed-border bg-white px-2 text-xs font-semibold text-ed-ink outline-none focus:border-ed-primary"
                  >
                    {SCENE_SORT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={expandAllProfiles}
                  className="rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"
                >
                  展开全部
                </button>
                <button
                  type="button"
                  onClick={collapseAllProfiles}
                  className="rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"
                >
                  折叠全部
                </button>
              </div>
            ) : null}
          </div>
          {competitorGroups.length ? (
            <div className="overflow-x-auto rounded-lg border border-ed-border">
              <table className="w-full min-w-[1180px] table-fixed text-left text-sm">
                <thead className="bg-ed-surface-soft text-xs text-ed-muted">
                  <tr className="border-b border-ed-border">
                    <th className="sticky left-0 z-10 w-[270px] bg-ed-surface-soft px-3 py-2 font-semibold">
                      达人 / 单场
                    </th>
                    <th className="w-[100px] border-l border-ed-border px-3 py-2 text-right font-semibold">
                      场次 / 时长
                    </th>
                    <th className="w-[120px] border-l border-ed-border px-3 py-2 text-right font-semibold">
                      曝光人数
                    </th>
                    <th className="w-[120px] border-l border-ed-border px-3 py-2 text-right font-semibold">
                      观看人数
                    </th>
                    <th
                      className="w-[105px] border-l border-ed-border px-3 py-2 text-right font-semibold"
                      title="点击率：观看人数 / 曝光人数"
                    >
                      点击率
                    </th>
                    <th className="w-[110px] border-l border-ed-border px-3 py-2 text-right font-semibold">
                      成交人数
                    </th>
                    <th
                      className="w-[120px] border-l border-ed-border px-3 py-2 text-right font-semibold"
                      title="观看成交率：成交人数 / 观看人数"
                    >
                      观看成交率
                    </th>
                    <th className="w-[105px] border-l border-ed-border px-3 py-2 text-right font-semibold">
                      峰值在线
                    </th>
                    <th className="w-[105px] border-l border-ed-border px-3 py-2 text-right font-semibold">
                      平均在线
                    </th>
                    <th className="w-[110px] border-l border-ed-border px-3 py-2 font-semibold">
                      状态
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ed-border">
                  {competitorGroups.map((group) => {
                    const expanded = expandedProfileKeys.has(group.key);
                    const groupIssue = group.dirtyName || group.issueSessionCount > 0;
                    return (
                      <Fragment key={group.key}>
                        <tr
                          className={groupIssue ? "bg-amber-50/50" : "bg-white"}
                        >
                          <td
                            className={`sticky left-0 z-[1] px-3 py-2 align-middle ${
                              groupIssue ? "bg-amber-50" : "bg-white"
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() => toggleProfileGroup(group.key)}
                                className="mt-0.5 rounded-md border border-ed-border bg-ed-surface p-0.5 text-ed-ink hover:bg-ed-surface-soft"
                                aria-label={expanded ? "折叠达人场次" : "展开达人场次"}
                              >
                                {expanded ? (
                                  <ChevronDown className="h-4 w-4" />
                                ) : (
                                  <ChevronRight className="h-4 w-4" />
                                )}
                              </button>
                              <ProfileAvatar
                                src={group.profileAvatar}
                                name={group.displayName}
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-ed-ink">
                                    {group.displayName}
                                  </span>
                                  {group.dirtyName ? (
                                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                                      名称待修
                                    </span>
                                  ) : null}
                                  {group.issueSessionCount ? (
                                    <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                                      缺字段 {group.issueSessionCount}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-2 text-xs text-ed-muted">
                                  <span>关键词：{group.sourceKeyword || "未记录"}</span>
                                  <span>最近 {formatShortDateTime(group.latestLiveStartedAt)}</span>
                                  {group.profileUrl ? (
                                    <a
                                      href={group.profileUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-medium text-ed-primary hover:underline"
                                    >
                                      达人主页
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 text-right align-middle leading-tight tabular-nums">
                            <div className="font-semibold text-ed-ink">
                              {group.sessionCount} 场
                            </div>
                            <div className="mt-1 text-xs text-ed-muted">
                              {formatDuration(group.totalDurationSeconds)}
                            </div>
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatNumber(group.totalExposedViewers)}
                              title="曝光人数"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatNumber(group.totalViewers)}
                              title="观看人数"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatPercent(group.clickRate)}
                              title="点击率：观看人数 / 曝光人数"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatNumber(group.totalTransactions)}
                              title="成交人数"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatPercent(group.conversionRate)}
                              title="观看成交率：成交人数 / 观看人数"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatNumber(group.maxViewerPeak)}
                              title="峰值在线"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            <MetricCell
                              value={formatNumber(group.averageOnlineUsers)}
                              title="平均在线"
                            />
                          </td>
                          <td className="border-l border-ed-border px-3 py-2 align-middle">
                            {groupIssue ? (
                              <div className="flex flex-wrap gap-1">
                                {group.dirtyName ? (
                                  <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
                                    名称待修
                                  </span>
                                ) : null}
                                {group.issueSessionCount ? (
                                  <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                                    {group.issueSessionCount} 场缺字段
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                                全部完整
                              </span>
                            )}
                          </td>
                        </tr>
                        {expanded
                          ? group.sessions.map((session) => {
                              const issues = sessionIssueLabels(session);
                              const issueSet = new Set(
                                REQUIRED_SESSION_FIELDS.filter(([, label]) =>
                                  issues.includes(label)
                                ).map(([key]) => key)
                              );
                              const sessionViewers = numberValue(session.viewers);
                              const sessionTransactions = numberValue(
                                session.transactionUsers
                              );
                              const conversionRate =
                                sessionViewers && sessionTransactions !== null
                                  ? sessionTransactions / sessionViewers
                                  : null;
                              const sessionExposure = numberValue(session.exposedViewers);
                              const clickRate =
                                sessionExposure && sessionViewers !== null
                                  ? sessionViewers / sessionExposure
                                  : null;
                              return (
                                <tr key={session.id} className="bg-ed-surface/60">
                                  <td className="sticky left-0 z-[1] bg-ed-surface px-3 py-1.5 pl-11 align-middle">
                                    <div className="flex items-center gap-2">
                                      {issues.length ? (
                                        <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                                      ) : (
                                        <span className="h-4 w-4 shrink-0" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="font-semibold leading-tight text-ed-ink">
                                          {issueSet.has("liveStartedAt")
                                            ? "缺开播时间"
                                            : formatDateTime(session.liveStartedAt)}
                                        </div>
                                        {issues.length ? (
                                          <div className="mt-0.5 truncate text-xs leading-tight text-red-600" title={issues.join("、")}>
                                            缺：{issues.join("、")}
                                          </div>
                                        ) : (
                                          <div className="mt-0.5 text-xs leading-tight text-ed-muted">
                                            单场证据 · 数据完整
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 text-right align-middle leading-tight tabular-nums">
                                    <MetricValue
                                      issue={issueSet.has("durationSeconds")}
                                      value={formatDuration(session.durationSeconds)}
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatNumber(session.exposedViewers)}
                                      issue={issueSet.has("exposedViewers")}
                                      title="曝光人数"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatNumber(session.viewers)}
                                      issue={issueSet.has("viewers")}
                                      title="观看人数"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatPercent(clickRate)}
                                      issue={
                                        issueSet.has("exposedViewers") ||
                                        issueSet.has("viewers")
                                      }
                                      title="点击率：观看人数 / 曝光人数"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatNumber(session.transactionUsers)}
                                      issue={issueSet.has("transactionUsers")}
                                      title="成交人数"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatPercent(conversionRate)}
                                      issue={
                                        issueSet.has("transactionUsers") ||
                                        issueSet.has("viewers")
                                      }
                                      title="观看成交率：成交人数 / 观看人数"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatNumber(session.viewerPeak)}
                                      issue={issueSet.has("viewerPeak")}
                                      title="峰值在线"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    <MetricCell
                                      value={formatNumber(session.averageOnlineUsers)}
                                      issue={issueSet.has("averageOnlineUsers")}
                                      title="平均在线"
                                    />
                                  </td>
                                  <td className="border-l border-ed-border px-3 py-1.5 align-middle">
                                    {issues.length ? (
                                      <span
                                        className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700"
                                        title={issues.join("、")}
                                      >
                                        缺 {issues.length} 项
                                      </span>
                                    ) : (
                                      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                                        完整
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })}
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
