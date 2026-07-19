import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, RotateCw } from "lucide-react";
import { api } from "@/api";

const metricLabels = {
  online: "在线人数",
  viewersDelta: "观看增量",
  spendDelta: "消耗增量",
  gmvDelta: "GMV 增量",
  roi: "ROI",
};

function formatNumber(value, { digits = 0 } = {}) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    day: "2-digit",
  });
}

function signalFacts(window = {}) {
  const { baseline = {}, signals = {} } = window;
  const facts = [];
  if (signals.onlineLow) {
    facts.push(`在线 ${formatNumber(window.online)} < P25 ${formatNumber(baseline.online?.p25)}（中位 ${formatNumber(baseline.online?.p50)}）`);
  }
  if (signals.viewersDeltaLow) {
    facts.push(`观看增量 ${formatNumber(window.viewersDelta)} < P25 ${formatNumber(baseline.viewersDelta?.p25)}（中位 ${formatNumber(baseline.viewersDelta?.p50)}）`);
  }
  if (signals.spendDeltaHigh) {
    facts.push(`消耗增量 ${formatNumber(window.spendDelta)} > P75 ${formatNumber(baseline.spendDelta?.p75)}（中位 ${formatNumber(baseline.spendDelta?.p50)}）`);
  }
  if (signals.roiLow) {
    facts.push(`ROI ${formatNumber(window.roi, { digits: 2 })} < P25 ${formatNumber(baseline.roi?.p25, { digits: 2 })}（中位 ${formatNumber(baseline.roi?.p50, { digits: 2 })}）`);
  }
  if (signals.gmvDeltaLow) {
    facts.push(`GMV 增量 ${formatNumber(window.gmvDelta)} < P25 ${formatNumber(baseline.gmvDelta?.p25)}（中位 ${formatNumber(baseline.gmvDelta?.p50)}）`);
  }
  return facts;
}

function buildingText(session) {
  const labels = (session?.baselineBuildingMetrics || [])
    .map((key) => metricLabels[key])
    .filter(Boolean);
  return labels.length ? `基线建设中：${labels.join("、")}` : "基线建设中";
}

function stateMeta(session) {
  if (!session) {
    return {
      label: "暂无实时千川采集",
      detail: "当前直播间尚未收到可用于监控的千川大屏快照。",
      className: "border-ed-border bg-ed-surface-soft text-ed-ink-soft",
      Icon: Clock3,
    };
  }
  if (!session.isActive) {
    return {
      label: "数据已过期",
      detail: `最近快照 ${formatTime(session.lastCapturedAt)}；超过 ${session.freshness?.maximumAgeSeconds || "—"} 秒不再新增异常。`,
      className: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
      Icon: Clock3,
    };
  }
  if (session.severity === "critical") {
    return {
      label: "红标：流量与效率连续异常",
      detail: "相邻两个 10 分钟窗口内，流量与效率信号均持续成立。",
      className: "border-ed-danger/35 bg-ed-danger-soft text-ed-danger",
      Icon: AlertTriangle,
    };
  }
  if (session.severity === "warning") {
    return {
      label: "黄标：连续异常",
      detail: "同类信号在相邻两个 10 分钟窗口内持续成立。",
      className: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
      Icon: AlertTriangle,
    };
  }
  if (!session.baselineReady || session.baselineBuildingMetrics?.length) {
    return {
      label: buildingText(session),
      detail: "已有可用指标会继续独立判断，其余指标不会参与异常标记。",
      className: "border-ed-info/30 bg-ed-info-soft text-ed-info",
      Icon: Clock3,
    };
  }
  return {
    label: "当前未形成连续异常",
    detail: "当前窗口未满足黄/红标的连续规则。",
    className: "border-ed-success/35 bg-ed-success-soft text-ed-success",
    Icon: CheckCircle2,
  };
}

function TimelineItem({ window }) {
  const facts = signalFacts(window);
  const severityLabel = window.severity === "critical" ? "红标" : "黄标";
  const severityClass =
    window.severity === "critical"
      ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
      : "border-ed-warning/35 bg-ed-warning-soft text-ed-warning";
  return (
    <li className={`rounded-md border px-3 py-2.5 text-sm ${severityClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          {severityLabel} · 开播第 {window.phaseIndex + 1} 个 10 分钟
        </span>
        <span className="text-xs">快照 {formatTime(window.capturedAt)}</span>
      </div>
      <p className="mt-1 text-xs leading-5">
        {facts.length ? facts.join("；") : "连续规则已满足。"}
      </p>
      <p className="mt-1 text-xs opacity-80">
        {window.continuity?.traffic ? "流量信号连续" : ""}
        {window.continuity?.traffic && window.continuity?.efficiency ? "；" : ""}
        {window.continuity?.efficiency ? "效率信号连续" : ""}
      </p>
    </li>
  );
}

export function LiveMonitorBand({ sheet, enabled = true }) {
  const roomName = String(sheet?.roomName || "").trim();
  const accountName = String(sheet?.accountName || "").trim();
  const [state, setState] = useState({ loading: Boolean(roomName && accountName), data: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled || !roomName || !accountName) {
      setState({ loading: false, data: null, error: null });
      return undefined;
    }

    let cancelled = false;
    const load = async () => {
      try {
        const result = await api.get(
          `/api/live-monitor/status?roomName=${encodeURIComponent(roomName)}&accountName=${encodeURIComponent(accountName)}`
        );
        if (!cancelled) setState({ loading: false, data: result.data, error: null });
      } catch (error) {
        if (!cancelled) setState({ loading: false, data: null, error });
      }
    };
    setState((current) => ({ ...current, loading: true, error: null }));
    load();
    const timer = window.setInterval(load, 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, roomName, accountName, reloadKey]);

  const session = state.data?.currentSession || null;
  const meta = useMemo(() => stateMeta(session), [session]);
  const anomalyWindows = (session?.timeline || []).filter((window) => window.severity !== "normal");

  if (!enabled) {
    return (
      <section className="mb-3 flex items-center gap-2 rounded-lg border border-ed-border bg-ed-surface-soft px-4 py-2.5 text-sm text-ed-ink-soft" role="status">
        <Clock3 className="h-4 w-4" aria-hidden="true" />
        直播异常监控仅展示今天的直播间；历史日期保留原始数据单记录。
      </section>
    );
  }

  if (state.loading && !state.data) {
    return (
      <section className="mb-3 flex items-center gap-2 rounded-lg border border-ed-info/30 bg-ed-info-soft px-4 py-2.5 text-sm text-ed-info" aria-live="polite">
        <RotateCw className="h-4 w-4 animate-spin" />
        正在读取直播异常监控
      </section>
    );
  }

  if (state.error) {
    return (
      <section className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft px-4 py-2.5 text-sm text-ed-warning" role="status">
        <span>直播异常监控暂时不可用：{state.error.message || "读取失败"}</span>
        <button type="button" className="shrink-0 font-medium underline" onClick={() => setReloadKey((key) => key + 1)}>
          重试
        </button>
      </section>
    );
  }

  const Icon = meta.Icon;
  return (
    <section className={`mb-3 rounded-lg border px-4 py-3 ${meta.className}`} aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">直播异常监控 · {meta.label}</p>
            <p className="mt-0.5 text-xs leading-5 opacity-90">{meta.detail}</p>
          </div>
        </div>
        {session ? (
          <span className="text-xs opacity-80">
            新鲜度 {session.freshness?.ageSeconds ?? "—"}/{session.freshness?.maximumAgeSeconds ?? "—"} 秒
          </span>
        ) : null}
      </div>

      {session && anomalyWindows.length ? (
        <details className="mt-3 border-t border-current/20 pt-2.5" open={session.severity !== "normal"}>
          <summary className="cursor-pointer text-sm font-medium">
            异常时间线（{anomalyWindows.length} 个窗口）
          </summary>
          <ol className="mt-2 space-y-2">
            {anomalyWindows.map((window) => <TimelineItem key={`${window.phaseIndex}-${window.capturedAt}`} window={window} />)}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
