import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import DataTable from "../comparison/components/DataTable";
import { CompetitorTaskDrawer } from "../competitors/CompetitorTaskDrawer";
import { CompetitorCollectionManagement } from "../competitors/collection/CompetitorCollectionManagement";
import {
  buildCompetitorAnalysisSummary,
  buildCompetitorTableRows,
  filterCompetitorAttentionRows,
  hasCompetitorAttention,
  needsCompetitorDetailBackfill,
  timestampValue,
  matchesCompetitorProductTag,
} from "../competitors/competitorTableModel";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MonitorPlay,
  MousePointerClick,
  Play,
  Plus,
  RefreshCcw,
  Search,
  Tag,
  Trash2,
  Users,
  X,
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

function formatPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return `${(value * 100).toFixed(2)}%`;
}

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined || seconds === "") return "-";
  seconds = Number(seconds);
  if (!Number.isFinite(seconds)) return "-";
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
const MAX_PROFILE_DETAIL_BATCH = 50;
const DEFAULT_COMPETITOR_SCHEDULE_TIME = "03:00";
const PRODUCT_TAG_ALL = "__all__";
const PRODUCT_TAG_UNKNOWN = "__unknown__";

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

function profileFollowerText(profile = {}) {
  return profile.followerCount || profile.summary || "";
}

function normalizeProductTag(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || text === "-" || text === "--" || text === "[object Object]") return "";
  if (/^(\+?\d+\s*)?商品$/.test(text)) return "";
  return text;
}

function manualTagText(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return (
    value.tag ||
    value.label ||
    value.name ||
    value.title ||
    value.value ||
    value.text ||
    value.productName ||
    value.productTitle ||
    ""
  );
}

function normalizeManualTags(value) {
  if (Array.isArray(value)) {
    const seen = new Set();
    const tags = [];
    value
      .flatMap(normalizeManualTags)
      .forEach((tag) => {
        const key = tag.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        tags.push(tag);
      });
    return tags.slice(0, 8);
  }
  const text = normalizeProductTag(manualTagText(value));
  if (!text) return [];
  return text
    .split(/[、,，/|]/)
    .map(normalizeProductTag)
    .filter(Boolean)
    .slice(0, 6);
}

function profileManualTags(profile = {}) {
  return normalizeManualTags(profile.manualTags);
}

function productTagLabel(tag) {
  if (tag === PRODUCT_TAG_ALL) return "全部标签";
  if (tag === PRODUCT_TAG_UNKNOWN) return "未打标签";
  return tag;
}

function normalizeScheduleTime(value) {
  const text = String(value || "").trim();
  return /^\d{2}:\d{2}$/.test(text) ? text : DEFAULT_COMPETITOR_SCHEDULE_TIME;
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

function hasAnyIssue(row, keys = []) {
  if (!Array.isArray(row?.issueFieldKeys)) return false;
  return keys.some((key) => row.issueFieldKeys.includes(key));
}

function sceneMetricColumn(key, label, formatter, options = {}) {
  const { issueKeys = [key], width = 116, ...restOptions } = options;
  return (
    {
      key,
      label,
      align: "right",
      width,
      format: (value, row) => (hasAnyIssue(row, issueKeys) ? "缺" : formatter(value)),
      getCellClassName: (_value, row) =>
        hasAnyIssue(row, issueKeys) ? "font-semibold text-ed-danger" : "",
      ...restOptions,
    }
  );
}

function CompetitorSceneCell({ row }) {
  if (row.isSessionRow) {
    const issueText = row.issueLabels?.length
      ? `缺：${row.issueLabels.join("、")}`
      : "单场证据 · 数据完整";
    return (
      <span className="inline-flex min-w-0 flex-col items-start leading-tight">
        <span className="max-w-full truncate font-semibold text-ed-ink">
          {hasAnyIssue(row, ["liveStartedAt"]) ? "缺开播时间" : formatDateTime(row.liveStartedAt)}
        </span>
        <span
          className={[
            "mt-0.5 max-w-full truncate text-xs",
            row.issueLabels?.length ? "text-ed-danger" : "text-ed-muted",
          ].join(" ")}
          title={issueText}
        >
          {issueText}
        </span>
      </span>
    );
  }

  return (
    <span className="flex min-w-0 items-start gap-2">
      <ProfileAvatar src={row.profileAvatar} name={row.displayName} />
      <span className="flex min-w-0 flex-1 flex-col items-start leading-tight">
        <span className="flex max-w-full items-center gap-1.5">
          <span className="min-w-0 truncate font-semibold text-ed-ink">
            {row.displayName}
          </span>
          {row.dirtyName ? (
            <span className="shrink-0 rounded-full bg-ed-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-ed-warning">
              名称待修
            </span>
          ) : null}
          {row.issueSessionCount ? (
            <span className="shrink-0 rounded-full bg-ed-danger-soft px-1.5 py-0.5 text-[11px] font-semibold text-ed-danger">
              缺字段 {row.issueSessionCount}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block max-w-full truncate text-xs text-ed-muted">
          UID：{row.uid || "未记录"}
        </span>
        <span className="mt-1 flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ed-muted">
          <span>最近 {formatShortDateTime(row.latestLiveStartedAt)}</span>
          {row.profileUrl ? (
            <a
              href={row.profileUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-medium text-ed-primary hover:underline"
            >
              达人主页
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </span>
      </span>
    </span>
  );
}

function SceneCountDurationCell({ row }) {
  if (row.isSessionRow) {
    return (
      <span className="inline-flex flex-col items-end leading-tight">
        <span className="font-semibold text-ed-ink">
          {hasAnyIssue(row, ["transactionUsers"])
            ? "成交缺"
            : `成交 ${formatNumber(row.totalTransactions)} 人`}
        </span>
        <span className="mt-0.5 text-xs text-ed-muted">
          {hasAnyIssue(row, ["durationSeconds"])
            ? "时长缺失"
            : formatDuration(row.durationSeconds)}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className="font-semibold text-ed-ink">
        {row.sessionCount} 场 / {formatNumber(row.totalTransactions)} 人
      </span>
      <span className="mt-0.5 text-xs text-ed-muted">
        {formatDuration(row.totalDurationSeconds)}
      </span>
    </span>
  );
}

function SceneStatusCell({ row }) {
  if (row.isSessionRow) {
    if (row.issueLabels?.length) {
      return (
        <span
          className="inline-flex rounded-full bg-ed-danger-soft px-2 py-0.5 text-xs font-semibold text-ed-danger"
          title={row.issueLabels.join("、")}
        >
          缺 {row.issueLabels.length} 项
        </span>
      );
    }
    return (
      <span className="inline-flex rounded-full bg-ed-success-soft px-2 py-0.5 text-xs font-semibold text-ed-success">
        完整
      </span>
    );
  }

  const hasIssue = row.dirtyName || row.issueSessionCount > 0;
  if (!hasIssue) {
    return (
      <span className="inline-flex rounded-full bg-ed-success-soft px-2 py-0.5 text-xs font-semibold text-ed-success">
        全部完整
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {row.dirtyName ? (
        <span className="inline-flex rounded-full bg-ed-warning-soft px-2 py-0.5 text-xs font-semibold text-ed-warning">
          名称待修
        </span>
      ) : null}
      {row.issueSessionCount ? (
        <span className="inline-flex rounded-full bg-ed-danger-soft px-2 py-0.5 text-xs font-semibold text-ed-danger">
          {row.issueSessionCount} 场缺字段
        </span>
      ) : null}
    </span>
  );
}

function pluginToneClass(status) {
  if (status === "online") return "border-ed-success/30 bg-ed-success-soft text-ed-success";
  if (status === "offline") return "border-ed-danger/30 bg-ed-danger-soft text-ed-danger";
  if (status === "warn") return "border-ed-warning/30 bg-ed-warning-soft text-ed-warning";
  return "border-ed-border bg-ed-surface-soft text-ed-muted";
}

function workflowStepClass(step) {
  if (step.done) return "border-ed-success/30 bg-ed-success-soft text-ed-success";
  if (step.active) return "border-ed-info/30 bg-ed-info-soft text-ed-info";
  if (step.warn) return "border-ed-warning/30 bg-ed-warning-soft text-ed-warning";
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

function TagPill({
  label,
  count,
  active = false,
  removable = false,
  muted = false,
  onClick,
  onRemove,
  title,
}) {
  const baseClass =
    "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition";
  const toneClass = active
    ? "border-ed-primary bg-ed-primary text-ed-background shadow-sm"
    : muted
      ? "border-ed-border bg-ed-surface-soft text-ed-muted"
      : "border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft";
  const content = (
    <>
      <span className="truncate">{label}</span>
      {count !== undefined ? (
        <span
          className={`rounded-full px-1.5 py-0.5 text-[11px] ${
            active ? "bg-ed-background/15 text-ed-background" : "bg-ed-surface-soft text-ed-muted"
          }`}
        >
          {count}
        </span>
      ) : null}
      {removable ? (
        <button
          type="button"
          aria-label={`删除标签 ${label}`}
          onClick={(event) => {
            event.stopPropagation();
            onRemove?.();
          }}
          className={`rounded-full p-0.5 ${
            active ? "hover:bg-ed-background/15" : "hover:bg-ed-border"
          }`}
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} ${toneClass}`}
        title={title || label}
      >
        {content}
      </button>
    );
  }

  return (
    <span className={`${baseClass} ${toneClass}`} title={title || label}>
      {content}
    </span>
  );
}

function ProfileTagEditor({
  tags,
  draft,
  saving,
  editing,
  suggestions,
  compact = false,
  onEdit,
  onDraftChange,
  onAdd,
  onRemove,
  onClose,
}) {
  const suggestionTags = suggestions.filter((tag) => !tags.includes(tag)).slice(0, 6);
  return (
    <div className={compact ? "space-y-2" : "min-w-0 space-y-2"}>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {tags.length ? (
          tags.map((tag) => (
            <TagPill
              key={tag}
              label={tag}
              removable={!saving}
              onRemove={() => onRemove(tag)}
            />
          ))
        ) : (
          <TagPill label="未打标签" muted />
        )}
        <button
          type="button"
          onClick={editing ? onClose : onEdit}
          disabled={saving}
          className="inline-flex h-7 items-center rounded-full border border-ed-border bg-ed-surface px-2 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft"
        >
          {editing ? "收起" : "编辑"}
        </button>
      </div>

      {editing ? (
        <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onAdd();
                }
              }}
              placeholder="输入商品标签"
              aria-label="商品标签"
              disabled={saving}
              className="h-8 min-w-0 flex-1 rounded-md border border-ed-border bg-ed-surface px-2 text-xs outline-none focus:border-ed-primary disabled:bg-ed-surface-soft"
            />
            <button
              type="button"
              onClick={onAdd}
              disabled={saving || !normalizeManualTags(draft).length}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
              aria-label="添加商品标签"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          {suggestionTags.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestionTags.map((tag) => (
                <TagPill
                  key={tag}
                  label={tag}
                  onClick={saving ? undefined : () => onAdd(tag)}
                  title={`添加 ${tag}`}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AnalysisMetric({ label, value, note }) {
  return (
    <div className="min-w-0 border-b border-ed-border px-3 py-3 sm:border-b-0 sm:border-r last:border-r-0">
      <p className="text-xs font-medium text-ed-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-ed-ink">{value}</p>
      {note ? <p className="mt-1 text-[11px] text-ed-muted">{note}</p> : null}
    </div>
  );
}

function CompetitorAnalysisOverview({ summary, refreshing, refreshedAt }) {
  return (
    <section className="border-y border-ed-border bg-ed-surface" aria-label="同行概览">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ed-border px-3 py-2">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">同行概览</h2>
          <p className="mt-0.5 text-xs text-ed-muted">只汇总当前范围内已保存的达人档案与单场证据。</p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-ed-muted" role="status">
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          列表刷新于 {refreshedAt ? formatShortDateTime(refreshedAt) : "-"}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4">
        <AnalysisMetric label="达人档案" value={formatNumber(summary.profileCount)} />
        <AnalysisMetric label="单场证据" value={formatNumber(summary.sessionCount)} />
        <AnalysisMetric
          label="数据完整率"
          value={formatPercent(summary.completeRate)}
          note={summary.sessionCount ? `${summary.completeSessionCount} 场字段完整` : "暂无单场证据"}
        />
        <AnalysisMetric
          label="待处理"
          value={formatNumber(summary.attentionProfileCount)}
          note={summary.attentionProfileCount ? "需查看缺失、待补详情或名称异常" : "当前范围无需处理"}
        />
      </div>
    </section>
  );
}

export function CompetitorsView() {
  const [activeTab, setActiveTab] = useState("analysis");
  const [keyword, setKeyword] = useState("");
  const [profiles, setProfiles] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasSuccessfullyLoaded, setHasSuccessfullyLoaded] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const [showAttentionOnly, setShowAttentionOnly] = useState(false);
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [pluginBusy, setPluginBusy] = useState("");
  const [pluginStatus, setPluginStatus] = useState("unknown");
  const [pluginMessage, setPluginMessage] = useState("");
  const [pluginContext, setPluginContext] = useState(null);
  const [competitorSchedule, setCompetitorSchedule] = useState(null);
  const [competitorScheduleDueCount, setCompetitorScheduleDueCount] = useState(0);
  const [scheduleBusy, setScheduleBusy] = useState("");
  const [lastCapture, setLastCapture] = useState(null);
  const [detailBusyUid, setDetailBusyUid] = useState("");
  const [deletingUid, setDeletingUid] = useState("");
  const [savingTagUid, setSavingTagUid] = useState("");
  const [editingTagUid, setEditingTagUid] = useState("");
  const [tagDraftByUid, setTagDraftByUid] = useState({});
  const [clearingData, setClearingData] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedProfileKeys, setExpandedProfileKeys] = useState(() => new Set());
  const expansionInitializedRef = useRef(false);
  const keywordInputRef = useRef(null);
  const [activeProductTag, setActiveProductTag] = useState(PRODUCT_TAG_ALL);
  const [scheduleTimeOfDay, setScheduleTimeOfDay] = useState(
    DEFAULT_COMPETITOR_SCHEDULE_TIME
  );
  const [sceneSort, setSceneSort] = useState({
    key: "totalTransactions",
    direction: "desc",
  });
  const sceneSortKey = sceneSort.key;
  const sceneSortDirection = sceneSort.direction;

  const profileProductTags = useMemo(() => {
    const tagMap = new Map();
    profiles.forEach((profile) => {
      const key = profile.uid || "";
      if (!key) return;
      const tags = profileManualTags(profile);
      tagMap.set(key, new Set(tags.length ? tags : [PRODUCT_TAG_UNKNOWN]));
    });
    return tagMap;
  }, [profiles]);

  const productTagOptions = useMemo(() => {
    const summaries = new Map();
    const ensureSummary = (tag) => {
      if (!summaries.has(tag)) {
        summaries.set(tag, {
          tag,
          label: productTagLabel(tag),
          count: 0,
          sessionCount: 0,
          collectableCount: 0,
        });
      }
      return summaries.get(tag);
    };

    profiles.forEach((profile) => {
      const tags = profileProductTags.get(profile.uid) || new Set([PRODUCT_TAG_UNKNOWN]);
      tags.forEach((tag) => {
        const summary = ensureSummary(tag);
        summary.count += 1;
        if (profile.profileUrl) summary.collectableCount += 1;
      });
    });

    sessions.forEach((session) => {
      const tags = profileProductTags.get(session.profileUid) || new Set([PRODUCT_TAG_UNKNOWN]);
      tags.forEach((tag) => {
        ensureSummary(tag).sessionCount += 1;
      });
    });

    return [
      {
        tag: PRODUCT_TAG_ALL,
        label: productTagLabel(PRODUCT_TAG_ALL),
        count: profiles.length,
        sessionCount: sessions.length,
        collectableCount: profiles.filter((profile) => profile.profileUrl).length,
      },
      ...Array.from(summaries.values()).sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-CN")
      ),
    ];
  }, [profileProductTags, profiles, sessions]);

  const manualProductTagOptions = useMemo(
    () =>
      productTagOptions
        .filter((option) => ![PRODUCT_TAG_ALL, PRODUCT_TAG_UNKNOWN].includes(option.tag))
        .map((option) => option.tag),
    [productTagOptions]
  );

  const filteredSessions = useMemo(() => {
    if (activeProductTag === PRODUCT_TAG_ALL) return sessions;
    return sessions.filter((session) => {
      return matchesCompetitorProductTag(profileProductTags, session.profileUid, activeProductTag, PRODUCT_TAG_UNKNOWN);
    });
  }, [activeProductTag, profileProductTags, sessions]);

  const filteredProfiles = useMemo(() => {
    if (activeProductTag === PRODUCT_TAG_ALL) return profiles;
    return profiles.filter((profile) => {
      return matchesCompetitorProductTag(profileProductTags, profile.uid, activeProductTag, PRODUCT_TAG_UNKNOWN);
    });
  }, [activeProductTag, profileProductTags, profiles]);

  const profileCount = profiles.length;
  const sessionCount = sessions.length;
  const backfillProfiles = filteredProfiles.filter(needsCompetitorDetailBackfill);
  const collectableProfiles = filteredProfiles.filter((profile) => profile.profileUrl);
  const hasProductFilter = activeProductTag !== PRODUCT_TAG_ALL;

  useEffect(() => {
    if (
      activeProductTag !== PRODUCT_TAG_ALL &&
      !productTagOptions.some((option) => option.tag === activeProductTag)
    ) {
      setActiveProductTag(PRODUCT_TAG_ALL);
    }
  }, [activeProductTag, productTagOptions]);

  useEffect(() => {
    if (competitorSchedule?.timeOfDay) {
      setScheduleTimeOfDay(normalizeScheduleTime(competitorSchedule.timeOfDay));
    }
  }, [competitorSchedule?.timeOfDay]);


  const competitorRows = useMemo(
    () =>
      buildCompetitorTableRows({
        profiles: filteredProfiles,
        sessions: filteredSessions,
        sortKey: sceneSortKey,
        sortDirection: sceneSortDirection,
      }),
    [
      filteredProfiles,
      filteredSessions,
      sceneSortDirection,
      sceneSortKey,
    ]
  );

  const competitorAnalysisSummary = useMemo(
    () => buildCompetitorAnalysisSummary(competitorRows),
    [competitorRows]
  );
  const visibleCompetitorRows = useMemo(
    () =>
      showAttentionOnly
        ? filterCompetitorAttentionRows(competitorRows)
        : competitorRows,
    [competitorRows, showAttentionOnly]
  );
  const isInitialLoading = loading && !hasSuccessfullyLoaded;
  const hasInitialLoadError = Boolean(error) && !hasSuccessfullyLoaded;
  const competitorColumns = [
    {
      key: "profileLabel",
      label: "达人 / 单场证据",
      fixed: true,
      hideable: false,
      mono: false,
      truncate: false,
      title: "达人档案父行；展开后为单场场景证据",
      sortValue: (row) => timestampValue(row.latestLiveStartedAt),
      width: 300,
      format: (_value, row) => <CompetitorSceneCell row={row} />,
    },
    {
      key: "douyinId",
      label: "抖音号",
      mono: false,
      width: 138,
      format: (value, row) => (row.isSessionRow ? "-" : value || "未记录"),
    },
    {
      key: "productTags",
      label: "商品标签",
      mono: false,
      sortable: false,
      truncate: false,
      width: 230,
      format: (_value, row) =>
        row.isSessionRow ? <span className="text-ed-muted">-</span> : !row.hasPersistedProfile ? (
          <span className="text-xs text-ed-warning">无达人档案</span>
        ) : profileTagEditor(row.profile),
    },
    {
      key: "status",
      label: "完整状态",
      mono: false,
      sortable: false,
      width: 150,
      format: (_value, row) => competitorStatusCell(row),
    },
    {
      key: "sessionCount",
      label: "场景 / 成交",
      align: "right",
      width: 128,
      sortValue: (row) => row.totalTransactions,
      format: (_value, row) => <SceneCountDurationCell row={row} />,
    },
    sceneMetricColumn("totalExposedViewers", "曝光", formatNumber, {
      issueKeys: ["exposedViewers"],
      width: 108,
    }),
    sceneMetricColumn("totalViewers", "观看", formatNumber, {
      issueKeys: ["viewers"],
      width: 108,
    }),
    sceneMetricColumn("conversionRate", "转化率", formatPercent, {
      issueKeys: ["transactionUsers", "viewers"],
      title: "观看成交率：成交人数 / 观看人数",
      width: 108,
    }),
    {
      key: "followerText",
      label: "粉丝",
      mono: false,
      width: 130,
      format: (value, row) =>
        row.isSessionRow ? "-" : value === null || value === undefined || value === "" ? "暂无" : value,
    },
    {
      key: "actions",
      label: "操作",
      mono: false,
      sortable: false,
      hideable: false,
      truncate: false,
      align: "right",
      width: 238,
      format: (_value, row) => competitorActions(row),
    },
    sceneMetricColumn("clickRate", "点击率", formatPercent, {
      issueKeys: ["exposedViewers", "viewers"],
      title: "点击率：观看人数 / 曝光人数",
      width: 104,
      defaultHidden: true,
    }),
    sceneMetricColumn("maxViewerPeak", "峰值在线", formatNumber, {
      issueKeys: ["viewerPeak"],
      width: 104,
      defaultHidden: true,
    }),
    sceneMetricColumn("averageOnlineUsers", "平均在线", formatNumber, {
      issueKeys: ["averageOnlineUsers"],
      width: 104,
      defaultHidden: true,
    }),
    {
      key: "latestLiveStartedAt",
      label: "最近开播",
      width: 124,
      defaultHidden: true,
      format: (value) => formatShortDateTime(value),
    },
  ];
  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [profileRes, sessionRes] = await Promise.all([
        api.get("/api/competitors/profiles"),
        api.get("/api/competitors/sessions"),
      ]);
      setProfiles(profileRes.data || []);
      setSessions(sessionRes.data || []);
      setLastRefreshedAt(new Date().toISOString());
      setHasSuccessfullyLoaded(true);
    } catch (err) {
      setError(err.message || "读取同行数据失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    checkPlugin();
  }, []);

  useEffect(() => {
    if (expansionInitializedRef.current || !competitorRows.length) return;
    const defaults = competitorRows
      .filter((group, index) => index < 3 || group.dirtyName || group.issueSessionCount)
      .map((group) => group.key);
    expansionInitializedRef.current = true;
    setExpandedProfileKeys(new Set(defaults));
  }, [competitorRows]);

  function pluginErrorMessage(err) {
    const message = err?.message || "";
    if (message.includes("Extension context invalidated")) {
      return "浏览器插件刚重载，当前系统页里的旧脚本已失效。请刷新本系统页面后再检测 buyin。";
    }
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
      return `已导入 ${profileCount} 个同行达人；下一步可采集达人详情。`;
    }
    if (!data.imported) return data.message || "当前 buyin 页面没有可导入的数据。";
    return `已导入 ${profileCount} 个达人、${sessionCount} 场直播记录。`;
  }

  function competitorScheduleMessage(schedule = competitorSchedule) {
    if (!schedule) return "定时采集未检测";
    const lastResult = schedule.lastResult || {};
    const lastText = schedule.lastRunAt
      ? `上次 ${formatShortDateTime(schedule.lastRunAt)}：成功 ${
          lastResult.successCount || 0
        } 个，新增 ${lastResult.sessionCount || 0} 场`
      : "尚未执行";
    if (!schedule.enabled) {
      return `定时采集未开启 · 待采 ${competitorScheduleDueCount} 个 · ${lastText}`;
    }
    return `每天 ${normalizeScheduleTime(schedule.timeOfDay)} 采集 · 待采 ${competitorScheduleDueCount} 个 · 下次 ${formatShortDateTime(
      schedule.nextRunAt
    )} · ${lastText}`;
  }

  function profileStatus(profile) {
    if (profile.sessionCount) {
      return { label: "已完成", className: "bg-ed-success-soft text-ed-success" };
    }
    if (!profile.profileUrl) {
      return { label: "缺详情页", className: "bg-ed-danger-soft text-ed-danger" };
    }
    return {
      label: "待采集",
      className: "bg-ed-warning-soft text-ed-warning",
    };
  }


  function competitorStatusCell(row) {
    if (row.isSessionRow) return <SceneStatusCell row={row} />;
    const status = row.issueSessionCount
      ? { label: "部分缺失", className: "bg-ed-warning-soft text-ed-warning" }
      : needsCompetitorDetailBackfill(row)
        ? { label: "待补详情", className: "bg-ed-warning-soft text-ed-warning" }
      : profileStatus({
          ...row.profile,
          sessionCount: row.sessionCount,
        });
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}
        >
          {status.label}
        </span>
        {row.dirtyName ? (
          <span className="inline-flex rounded-full bg-ed-warning-soft px-2 py-0.5 text-xs font-semibold text-ed-warning">
            名称待修
          </span>
        ) : null}
        {row.issueSessionCount ? (
          <span className="inline-flex rounded-full bg-ed-danger-soft px-2 py-0.5 text-xs font-semibold text-ed-danger">
            缺字段 {row.issueSessionCount}
          </span>
        ) : null}
      </span>
    );
  }

  function competitorActions(row) {
    const profile = row.isSessionRow ? row.recaptureProfile : row.profile;
    if (!profile) return <span className="text-xs text-ed-muted">无可用操作</span>;
    const busy = detailBusyUid === profile.uid;
    const captureDisabled =
      Boolean(pluginBusy) || Boolean(detailBusyUid) || !profile.profileUrl;
    const needsAttention = !row.isSessionRow && hasCompetitorAttention(row);

    if (row.isSessionRow) {
      return (
        <button
          type="button"
          onClick={() => captureProfileDetail(profile)}
          disabled={captureDisabled}
          className="inline-flex items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2 py-1 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60"
          aria-label={`重采 ${displayProfileName(profile)} 的全部场次证据`}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCcw className="h-3.5 w-3.5" />
          )}
          重采该达人
        </button>
      );
    }

    return (
      <span className="flex flex-wrap justify-end gap-1.5">
        {profile.profileUrl ? (
          <a
            href={profile.profileUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`打开 ${displayProfileName(profile)} 达人页`}
            className="inline-flex items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2 py-1 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            打开
          </a>
        ) : null}
        <button
          type="button"
          onClick={() => captureProfileDetail(profile)}
          disabled={captureDisabled}
          aria-label={`${row.sessionCount ? "重采" : "采集"} ${displayProfileName(profile)}`}
          title={captureDisabled && !profile.profileUrl ? "缺少达人页面，暂时无法采集" : undefined}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold disabled:opacity-60 ${
            needsAttention
              ? "border-ed-primary bg-ed-primary text-ed-background hover:opacity-90"
              : "border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft"
          }`}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {row.sessionCount ? "重采" : "采集"}
        </button>
        {row.hasPersistedProfile ? (
          <button
            type="button"
            onClick={() => deleteProfile(profile)}
            disabled={deletingUid === profile.uid}
            aria-label={`删除 ${displayProfileName(profile)}`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ed-danger/80 hover:bg-ed-danger-soft hover:text-ed-danger disabled:opacity-60"
          >
            {deletingUid === profile.uid ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            删除
          </button>
        ) : null}
      </span>
    );
  }

  function retryCaptureFailure(failure) {
    const profile =
      profiles.find((item) => item.uid === failure.uid) ||
      {
        uid: failure.uid || failure.profileUrl,
        name: failure.name || "采集失败达人",
        profileUrl: failure.profileUrl || "",
        sourceKeyword: failure.uid || "",
      };
    return captureProfileDetail(profile);
  }
  async function refreshCompetitorSchedule({ silent = false } = {}) {
    try {
      const result = await requestCapturePlugin("COMPETITOR_SCHEDULE_STATUS", {}, 5000);
      const data = result.data || {};
      setCompetitorSchedule(data.schedule || null);
      setCompetitorScheduleDueCount(Number(data.dueCount) || 0);
      return data;
    } catch (err) {
      if (!silent) {
        const message = pluginErrorMessage(err);
        setPluginStatus(isPluginConnectionError(err) ? "offline" : "warn");
        setPluginMessage(message);
      }
      return null;
    }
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
      await refreshCompetitorSchedule({ silent: true });
    } catch (err) {
      setPluginStatus("offline");
      setPluginMessage(pluginErrorMessage(err));
      setPluginContext(null);
      setCompetitorSchedule(null);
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
      setPluginMessage("已打开 buyin 达人广场；登录后回到本页点“按抖音号导入第一个达人”。");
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
      const result = await requestCapturePlugin("COMPETITOR_CAPTURE_ACTIVE_TAB", {
        keyword,
        limit: 1,
        mode: "search_and_detail",
      }, 180000);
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
        await refreshCompetitorSchedule({ silent: true });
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

  async function captureProfileDetails(
    profilesToCapture,
    {
      busyKey = "batchDetail",
      emptyMessage = "当前没有可采集详情的达人。",
      limitCount = MAX_PROFILE_DETAIL_BATCH,
    } = {}
  ) {
    const availableTargets = profilesToCapture.filter((profile) => profile.profileUrl);
    const targets = availableTargets.slice(0, limitCount);
    if (!targets.length) {
      setNotice(emptyMessage);
      return;
    }
    setPluginBusy(busyKey);
    setPluginMessage("");
    setError("");
    setNotice("");
    setLastCapture(null);
    const details = [];
    const failures = [];
    let sessionCount = 0;
    for (const [index, profile] of targets.entries()) {
      setDetailBusyUid(profile.uid);
      setPluginMessage(
        `正在采集 ${index + 1}/${targets.length}：${displayProfileName(profile)}`
      );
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
    const finalMessage =
      targets.length < availableTargets.length
        ? `${message} 单次最多处理 ${limitCount} 个达人，剩余可再次点击继续。`
        : message;
    setPluginMessage(finalMessage);
    if (details.length) {
      setNotice(finalMessage);
      await refresh();
      await refreshCompetitorSchedule({ silent: true });
    }
    if (!details.length && failures.length) setError(message);
    setDetailBusyUid("");
    setPluginBusy("");
  }

  async function updateAllProfileDetails() {
    await captureProfileDetails(collectableProfiles, {
      busyKey: "batchCollectDetails",
      emptyMessage: "当前筛选下没有带详情页 URL 的可采集达人。",
      limitCount: MAX_PROFILE_DETAIL_BATCH,
    });
  }

  async function toggleCompetitorSchedule() {
    setScheduleBusy(competitorSchedule?.enabled ? "stop" : "start");
    setError("");
    setNotice("");
    try {
      const messageType = competitorSchedule?.enabled
        ? "COMPETITOR_SCHEDULE_STOP"
        : "COMPETITOR_SCHEDULE_START";
      const result = await requestCapturePlugin(
        messageType,
        { timeOfDay: scheduleTimeOfDay },
        8000
      );
      const data = result.data || {};
      setCompetitorSchedule(data.schedule || null);
      setCompetitorScheduleDueCount(Number(data.dueCount) || 0);
      setPluginStatus("online");
      setPluginMessage(
        data.schedule?.enabled
          ? `已开启同行定时采集：插件会在每天 ${scheduleTimeOfDay} 后台采集一批达人详情。`
          : "已关闭同行定时采集。"
      );
    } catch (err) {
      const message = pluginErrorMessage(err);
      setPluginStatus(isPluginConnectionError(err) ? "offline" : "warn");
      setPluginMessage(message);
      setError(message);
    } finally {
      setScheduleBusy("");
    }
  }

  async function runCompetitorScheduleOnce() {
    await captureProfileDetails(collectableProfiles, {
      busyKey: "runOnce",
      emptyMessage: "当前筛选下没有带详情页 URL 的可采集达人。",
      limitCount: MAX_PROFILE_DETAIL_BATCH,
    });
  }

  function setTagDraft(uid, value) {
    setTagDraftByUid((current) => ({
      ...current,
      [uid]: value,
    }));
  }

  function replaceProfileTags(uid, manualTags) {
    setProfiles((current) =>
      current.map((profile) =>
        profile.uid === uid ? { ...profile, manualTags } : profile
      )
    );
  }

  async function saveProfileTags(profile, manualTags) {
    setSavingTagUid(profile.uid);
    setError("");
    setNotice("");
    try {
      const response = await api.put(
        `/api/competitors/profiles/${encodeURIComponent(profile.uid)}/tags`,
        { tags: manualTags }
      );
      const savedTags = normalizeManualTags(response.data?.manualTags || manualTags);
      replaceProfileTags(profile.uid, savedTags);
      setNotice(`已更新「${displayProfileName(profile)}」的商品标签。`);
    } catch (err) {
      setError(err.message || "保存商品标签失败");
    } finally {
      setSavingTagUid("");
    }
  }

  async function addProfileTag(profile, explicitTag = "") {
    const draft = explicitTag || tagDraftByUid[profile.uid] || "";
    const nextTags = normalizeManualTags([
      ...profileManualTags(profile),
      ...normalizeManualTags(draft),
    ]);
    if (!nextTags.length) return;
    setTagDraft(profile.uid, "");
    await saveProfileTags(profile, nextTags);
  }

  async function removeProfileTag(profile, tag) {
    const nextTags = profileManualTags(profile).filter((item) => item !== tag);
    await saveProfileTags(profile, nextTags);
  }

  function profileTagEditor(profile, compact = false) {
    const tags = profileManualTags(profile);
    const draft = tagDraftByUid[profile.uid] || "";
    const saving = savingTagUid === profile.uid;
    return (
      <ProfileTagEditor
        tags={tags}
        draft={draft}
        saving={saving}
        editing={editingTagUid === profile.uid}
        suggestions={manualProductTagOptions}
        compact={compact}
        onEdit={() => setEditingTagUid(profile.uid)}
        onDraftChange={(value) => setTagDraft(profile.uid, value)}
        onAdd={(tag) => addProfileTag(profile, tag)}
        onRemove={(tag) => removeProfileTag(profile, tag)}
        onClose={() => setEditingTagUid("")}
      />
    );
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
        "确认清空同行对比数据？这会删除达人库、场景分析场次和历史采集记录，不能撤回。清空后需要重新按抖音号导入达人，再采集详情。"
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
      setCompetitorScheduleDueCount(0);
      setExpandedProfileKeys(new Set());
      setNotice(
        `已清空同行数据：${summary.profileCount || 0} 个达人、${
          summary.sessionCount || 0
        } 场场景分析。请重新按抖音号导入达人，再采集详情。`
      );
    } catch (err) {
      setError(err.message || "清空同行数据失败");
    } finally {
      setClearingData(false);
    }
  }

  function handleSceneSort(key) {
    setSceneSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === "asc" ? "desc" : "asc",
          }
        : { key, direction: "desc" }
    );
  }

  function expandAllProfiles() {
    setExpandedProfileKeys(new Set(visibleCompetitorRows.map((row) => row.key)));
  }

  function collapseAllProfiles() {
    setExpandedProfileKeys(new Set());
  }

  const pluginAvailable = pluginStatus === "online" || pluginStatus === "warn";
  const buyinOpened = pluginAvailable && Boolean(pluginContext?.connected);
  const buyinLoggedIn = buyinOpened && !pluginContext?.isLoginPage;
  const detailStepValue = scheduleBusy
    ? "定时处理中"
    : competitorSchedule?.enabled
      ? "后台定时采集"
      : pluginBusy === "batchDetail" || pluginBusy === "batchCollectDetails"
        ? "逐个采集"
        : buyinLoggedIn
          ? "可逐个采集"
          : "需先登录";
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
      value: detailStepValue,
      done: buyinLoggedIn,
      active:
        pluginBusy === "batchDetail" ||
        pluginBusy === "batchCollectDetails" ||
        Boolean(scheduleBusy) ||
        Boolean(detailBusyUid),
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
    <>
      <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              数据中心 · 同行对比
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">
              {activeTab === "analysis" ? "同行对比" : "同行采集管理"}
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              {activeTab === "analysis"
                ? "查看已采集同行的直播历史与场景分析；输入抖音号搜索同行的配置与采集已迁移到“采集管理”。"
                : "配置每日 07:00 的同行历史采集，并查看固定来源、终端与任务记录。"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("analysis")}
              aria-pressed={activeTab === "analysis"}
              className={activeTab === "analysis"
                ? "inline-flex h-10 items-center justify-center rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm"
                : "inline-flex h-10 items-center justify-center rounded-lg border border-ed-border bg-ed-surface px-4 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft"}
            >
              同行分析
            </button>
            <button
              type="button"
              onClick={() => {
                setTaskDrawerOpen(false);
                setActiveTab("collection");
              }}
              aria-pressed={activeTab === "collection"}
              className={activeTab === "collection"
                ? "inline-flex h-10 items-center justify-center rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm"
                : "inline-flex h-10 items-center justify-center rounded-lg border border-ed-border bg-ed-surface px-4 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft"}
            >
              采集管理
            </button>
            {activeTab === "analysis" ? (
              <button
                type="button"
                onClick={refresh}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                <RefreshCcw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                刷新
              </button>
            ) : null}
          </div>
        </header>

        {activeTab === "analysis" && !taskDrawerOpen && (notice || error) && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
              error
                ? "border-ed-danger bg-ed-danger-soft text-ed-danger"
                : "border-ed-success bg-ed-success-soft text-ed-success"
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

        {activeTab === "collection" ? (
          <CompetitorCollectionManagement />
        ) : (
          <>
        <section className="border-y border-ed-border bg-ed-surface px-3 py-3" aria-label="同行分析范围">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-ed-primary" />
              <div>
                <h2 className="text-sm font-semibold text-ed-ink">同行达人与单场证据</h2>
                <p className="mt-0.5 text-xs text-ed-muted">先确认范围和数据质量，再展开父行复核单场证据。</p>
              </div>
            </div>
            <label className="inline-flex h-9 w-full items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-xs font-semibold text-ed-ink sm:w-auto">
              <Tag className="h-3.5 w-3.5 text-ed-muted" />
              <span className="sr-only">按商品标签筛选</span>
              <select
                value={activeProductTag}
                onChange={(event) => {
                  setActiveProductTag(event.target.value);
                  setShowAttentionOnly(false);
                }}
                className="min-w-0 flex-1 bg-transparent outline-none sm:w-52"
                aria-label="按商品标签筛选"
              >
                {productTagOptions.map((option) => (
                  <option key={option.tag} value={option.tag}>
                    {isInitialLoading
                      ? "正在读取范围…"
                      : hasInitialLoadError
                        ? "范围暂不可用"
                        : `${option.label} · ${option.count} 位达人`}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {isInitialLoading ? (
          <section className="space-y-3" aria-busy="true" aria-label="正在读取同行分析">
            <div className="h-24 animate-pulse border-y border-ed-border bg-ed-surface-soft" />
            <div className="h-20 animate-pulse border border-ed-border bg-ed-surface-soft" />
            <div className="h-72 animate-pulse border-y border-ed-border bg-ed-surface-soft" />
          </section>
        ) : hasInitialLoadError ? (
          <section
            role="alert"
            className="border border-ed-danger/40 bg-ed-danger-soft px-4 py-8 text-center"
            aria-label="同行数据读取失败"
          >
            <p className="text-sm font-semibold text-ed-danger">同行数据暂时无法读取</p>
            <p className="mt-1 text-xs text-ed-ink-soft">尚未获得可展示的数据，重试后再查看概览和证据。</p>
            <button
              type="button"
              onClick={refresh}
              className="mt-3 rounded-lg border border-ed-danger/40 bg-ed-surface px-3 py-2 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft"
            >
              重试读取
            </button>
          </section>
        ) : (
          <>
            <CompetitorAnalysisOverview
              summary={competitorAnalysisSummary}
              refreshing={loading}
              refreshedAt={lastRefreshedAt}
            />

            {competitorAnalysisSummary.attentionProfileCount ? (
              <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-3" aria-label="待处理同行">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-ed-ink">待处理</p>
                    <p className="mt-1 text-xs text-ed-ink-soft">
                      {competitorAnalysisSummary.attentionProfileCount} 位达人需要复核
                      {competitorAnalysisSummary.issueSessionCount
                        ? `，其中 ${competitorAnalysisSummary.issueSessionCount} 场缺字段`
                        : ""}
                      {competitorAnalysisSummary.pendingDetailProfileCount
                        ? `，${competitorAnalysisSummary.pendingDetailProfileCount} 位待补详情`
                        : ""}
                      {competitorAnalysisSummary.missingProfileUrlCount
                        ? `，${competitorAnalysisSummary.missingProfileUrlCount} 位缺详情页`
                        : ""}
                      {competitorAnalysisSummary.dirtyProfileCount
                        ? `，${competitorAnalysisSummary.dirtyProfileCount} 位名称异常`
                        : ""}
                      。
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAttentionOnly((current) => !current)}
                      aria-pressed={showAttentionOnly}
                      className="rounded-lg border border-ed-warning/50 bg-ed-surface px-3 py-2 text-xs font-semibold text-ed-ink hover:bg-ed-warning-soft"
                    >
                      {showAttentionOnly ? "查看全部" : "只看待处理"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTaskDrawerOpen(false);
                        setActiveTab("collection");
                      }}
                      className="rounded-lg bg-ed-primary px-3 py-2 text-xs font-semibold text-ed-background hover:opacity-90"
                    >
                      前往采集管理
                    </button>
                  </div>
                </div>
              </section>
            ) : null}

            <section className="border-y border-ed-border bg-ed-surface py-4" aria-busy={loading}>
              <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-ed-ink">达人父行 / 单场证据</h2>
                  <p className="mt-1 text-xs text-ed-muted">父行保留档案、标签与采集操作；展开后查看完整单场证据。</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {visibleCompetitorRows.length ? (
                    <>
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
                    </>
                  ) : null}
                </div>
              </div>

              {visibleCompetitorRows.length ? (
                <DataTable
                  tableId="competitor-analysis"
                  columns={competitorColumns}
                  rows={visibleCompetitorRows}
                  sortKey={sceneSort.key}
                  sortDirection={sceneSort.direction}
                  onSort={handleSceneSort}
                  getSubRows={(row) => row.detailRows || []}
                  getRowKey={(row) => row.key}
                  getRowClassName={(row) => row.isSessionRow ? "text-ed-ink-soft" : ""}
                  expandedRowKeys={expandedProfileKeys}
                  onExpandedRowKeysChange={setExpandedProfileKeys}
                  maxHeight="min(62vh, 620px)"
                />
              ) : showAttentionOnly ? (
                <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-8 text-center">
                  <p className="text-sm text-ed-muted">当前范围没有待处理达人。</p>
                  <button
                    type="button"
                    onClick={() => setShowAttentionOnly(false)}
                    className="mt-3 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"
                  >
                    查看全部达人
                  </button>
                </div>
              ) : hasProductFilter ? (
                <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-8 text-center">
                  <p className="text-sm text-ed-muted">当前筛选下暂无达人。</p>
                  <button
                    type="button"
                    onClick={() => setActiveProductTag(PRODUCT_TAG_ALL)}
                    className="mt-3 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"
                  >
                    清空筛选
                  </button>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface-soft px-4 py-8 text-center">
                  <p className="text-sm text-ed-muted">暂无同行达人，先在采集管理中按抖音号导入达人。</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("collection")}
                    className="mt-3 rounded-lg bg-ed-primary px-3 py-2 text-xs font-semibold text-ed-background hover:opacity-90"
                  >
                    前往采集管理
                  </button>
                </div>
              )}
            </section>
          </>
        )}
          </>
        )}
      </div>
      </Layout>

      <CompetitorTaskDrawer
        open={taskDrawerOpen && activeTab === "analysis"}
        onClose={() => setTaskDrawerOpen(false)}
        initialFocusRef={keywordInputRef}
      >
        <div className="space-y-4">
        <section className="space-y-4">
          <div className="grid gap-4">
            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold text-ed-muted">01 · 搜索导入</p>
                <h2 className="mt-1 text-base font-semibold text-ed-ink">按抖音号导入达人</h2>
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-ed-ink-soft">抖音号</span>
                <div className="flex items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 py-2">
                  <Search className="h-4 w-4 text-ed-muted" />
                  <input
                    ref={keywordInputRef}
                    value={keyword}
                    id="competitor-import-keyword"
                    onChange={(event) => setKeyword(event.target.value)}
                    className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                    placeholder="例如：gaosu1888 / 73310033564"
                  />
                </div>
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
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
                >
                  {pluginBusy === "searchList" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  导入第一个达人
                </button>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-ed-border bg-ed-surface-soft p-3">
              <div>
                <p className="text-xs font-semibold text-ed-muted">02 · 采集计划</p>
                <h2 className="mt-1 text-base font-semibold text-ed-ink">定时和立即批量采集</h2>
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-ed-ink-soft">每日采集时间</span>
                <input
                  type="time"
                  value={scheduleTimeOfDay}
                  onChange={(event) =>
                    setScheduleTimeOfDay(normalizeScheduleTime(event.target.value))
                  }
                  disabled={competitorSchedule?.enabled || Boolean(scheduleBusy)}
                  className="h-10 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink outline-none disabled:bg-ed-surface-soft disabled:text-ed-muted"
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={toggleCompetitorSchedule}
                  disabled={Boolean(pluginBusy) || Boolean(detailBusyUid) || Boolean(scheduleBusy)}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
                >
                  {scheduleBusy === "start" || scheduleBusy === "stop" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCcw className="h-4 w-4" />
                  )}
                  {competitorSchedule?.enabled ? "关闭定时" : "开启定时"}
                </button>
                <button
                  type="button"
                  onClick={runCompetitorScheduleOnce}
                  disabled={
                    Boolean(pluginBusy) ||
                    Boolean(detailBusyUid) ||
                    Boolean(scheduleBusy) ||
                    !collectableProfiles.length
                  }
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-background shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
                >
                  {pluginBusy === "runOnce" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  立即批量采集
                </button>
              </div>
              <p className="text-xs leading-5 text-ed-muted">
                定时采集按每天固定时间触发；立即批量采集可随时手动执行。若 buyin 掉登录，系统会保留失败原因。
              </p>
            </div>
          </div>

          <div className={`mt-4 rounded-lg border px-3 py-2 text-sm ${pluginToneClass(pluginStatus)}`}>
            <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
              <span>
                {pluginMessage ||
                  "输入抖音号后只导入搜索结果第一个达人；已有达人可用定时或立即批量采集更新场景分析。"}
              </span>
              <span className="shrink-0 text-xs">
                当前 buyin：{pluginContext?.label || "未检测"}
              </span>
            </div>
            <div className="mt-1 text-xs opacity-80">{competitorScheduleMessage()}</div>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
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

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">同行达人</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{profileCount}</p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">直播场次</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{sessionCount}</p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">当前抖音号</p>
              <p className="mt-1 truncate text-sm font-semibold text-ed-ink">
                {keyword.trim() || "-"}
              </p>
            </div>
            <div className="rounded-lg bg-ed-surface-soft p-3">
              <p className="text-xs text-ed-muted">当前可采</p>
              <p className="mt-1 text-xl font-bold text-ed-ink">{collectableProfiles.length}</p>
              <p className="mt-1 truncate text-xs text-ed-muted">
                {productTagLabel(activeProductTag)}
              </p>
            </div>
          </div>
        </section>

          <section className="rounded-lg border border-ed-border bg-ed-surface p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ed-ink">当前标签采集</h2>
                <p className="mt-1 text-xs text-ed-muted">
                  {productTagLabel(activeProductTag)} · {collectableProfiles.length} 位可采达人
                </p>
              </div>
              <button
                type="button"
                onClick={updateAllProfileDetails}
                disabled={
                  Boolean(pluginBusy) ||
                  Boolean(detailBusyUid) ||
                  !collectableProfiles.length
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-3 text-xs font-semibold text-ed-ink shadow-sm hover:bg-ed-surface-soft disabled:opacity-60"
              >
                {pluginBusy === "batchCollectDetails" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCcw className="h-3.5 w-3.5" />
                )}
                采集当前筛选
              </button>
            </div>
          </section>

        {(notice || error) && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
              error
                ? "border-ed-danger bg-ed-danger-soft text-ed-danger"
                : "border-ed-success bg-ed-success-soft text-ed-success"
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
          <section className="rounded-lg border border-ed-warning bg-ed-warning-soft p-4 text-sm text-ed-ink">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">达人详情失败明细</h2>
                <p className="mt-1 text-xs text-ed-warning">
                  列表达人已入库；下面这些达人主页或场景分析没有抓成功，按错误信息处理后可重新后台采集。
                </p>
                <div className="mt-3 divide-y divide-ed-border rounded-lg border border-ed-warning bg-ed-surface">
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
                          <p className="truncate text-xs text-ed-warning" title={failure.uid}>
                            {failure.uid}
                          </p>
                        ) : null}
                      </div>
                      <p className="break-words text-xs text-ed-danger">
                        {failure.error || "达人详情采集失败"}
                      </p>
                      <div className="flex flex-wrap justify-end gap-2">
                        {failure.profileUrl ? (
                          <a
                            href={failure.profileUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`打开 ${failure.name || "采集失败达人"} 达人页`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-ed-primary hover:underline"
                          >
                            打开达人页
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => retryCaptureFailure(failure)}
                          disabled={
                            Boolean(pluginBusy) ||
                            Boolean(detailBusyUid) ||
                            !failure.profileUrl
                          }
                          aria-label={`重采 ${failure.name || "采集失败达人"}`}
                          className="inline-flex items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2 py-1 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60"
                        >
                          {detailBusyUid === failure.uid ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCcw className="h-3.5 w-3.5" />
                          )}
                          重采
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {captureFailures.length > 10 ? (
                  <p className="mt-2 text-xs text-ed-warning">
                    还有 {captureFailures.length - 10} 条失败记录未展开显示。
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        )}

          <section className="rounded-lg border border-ed-danger/30 bg-ed-danger-soft p-3">
            <h2 className="text-sm font-semibold text-ed-danger">数据维护</h2>
            <p className="mt-1 text-xs text-ed-danger">
              清空会删除达人、场景分析和历史采集记录，操作不可撤回。
            </p>
            <div className="mt-3">
            <button
              type="button"
              onClick={clearCompetitorData}
              disabled={clearingData || loading || (!profileCount && !sessionCount)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-ed-danger/30 bg-ed-danger-soft px-3 py-2 text-sm font-semibold text-ed-danger shadow-sm hover:bg-ed-danger-soft/70 disabled:opacity-60"
            >
              {clearingData ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              清空同行数据
            </button>
            </div>
          </section>
        </div>
      </CompetitorTaskDrawer>
    </>
  );
}
