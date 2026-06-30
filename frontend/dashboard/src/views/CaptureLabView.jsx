import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { Button, Card } from "@tremor/react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  RefreshCw,
} from "lucide-react";

export function CaptureLabView() {
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api.get("/api/capture-lab/runs?limit=80");
      setRuns(result.data || []);
    } catch (err) {
      setError(err.message || "加载采集实验记录失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(() => buildSummary(runs), [runs]);

  async function refresh() {
    setNotice("");
    await load();
    setNotice("采集实验记录已刷新。");
  }

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
              直播模块 · 采集实验台
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              采集实验台
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              只验证千川页面定时抓取是否稳定。实验记录不绑定排班，不写入正式素材数据。
            </p>
          </div>
          <Button icon={RefreshCw} loading={loading} onClick={refresh}>
            刷新记录
          </Button>
        </header>

        {error && (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {error}
          </StatusBanner>
        )}
        {notice && (
          <StatusBanner tone="success" icon={CheckCircle2}>
            {notice}
          </StatusBanner>
        )}

        <section className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <SummaryCell label="最近样本" value={summary.totalRuns} />
          <SummaryCell label="成功率" value={formatPercent(summary.successRate)} />
          <SummaryCell label="平均耗时" value={formatDuration(summary.averageDurationMs)} />
          <SummaryCell label="平均字段完整率" value={formatPercent(summary.averageCompleteness)} />
        </section>

        <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <GuideCell
              title="怎么测"
              text="打开千川推广详情页，插件里点击「实验抓一次」或「开始定时实验」。"
            />
            <GuideCell
              title="测什么"
              text="每次抓直播间画面和视频两个 tab，记录成功率、耗时、字段完整度和错误原因。"
            />
            <GuideCell
              title="什么不做"
              text="不领取正式任务，不关联数据单，不写入正式素材批次。"
            />
          </div>
        </Card>

        <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ed-ink">最近实验记录</h2>
              <p className="mt-1 text-xs text-ed-ink-soft">
                先看失败是否可解释，再决定是否接回正式执行器。
              </p>
            </div>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />}
          </div>
          <CaptureLabTable runs={runs} />
        </Card>
      </div>
    </Layout>
  );
}

function CaptureLabTable({ runs }) {
  if (!runs.length) {
    return (
      <div className="px-4 py-12 text-center text-sm text-ed-muted">
        暂无实验记录。请在千川推广详情页打开插件，先执行一次采集实验。
      </div>
    );
  }

  return (
    <div className="overflow-auto">
      <table className="min-w-[1180px] w-full text-left text-sm">
        <thead className="bg-ed-surface-soft text-xs text-ed-muted">
          <tr>
            <th className="px-4 py-3 font-medium">时间</th>
            <th className="px-3 py-3 font-medium">状态</th>
            <th className="px-3 py-3 font-medium">触发</th>
            <th className="px-3 py-3 text-right font-medium">耗时</th>
            <th className="px-3 py-3 text-right font-medium">记录数</th>
            <th className="px-3 py-3 text-right font-medium">字段完整率</th>
            <th className="px-3 py-3 font-medium">tab 结果</th>
            <th className="px-4 py-3 font-medium">页面 / 错误</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ed-border">
          {runs.map((run) => (
            <tr key={run.id} className="hover:bg-ed-surface-soft/60">
              <td className="whitespace-nowrap px-4 py-3 text-ed-ink-soft">
                {formatTime(run.createdAt)}
              </td>
              <td className="px-3 py-3">
                <StatusPill status={run.status} />
              </td>
              <td className="px-3 py-3 text-ed-ink-soft">
                {triggerLabel(run.triggerType)}
              </td>
              <td className="px-3 py-3 text-right">
                {formatDuration(run.durationMs)}
              </td>
              <td className="px-3 py-3 text-right">
                {formatNumber(run.summary?.totalRecords)}
              </td>
              <td className="px-3 py-3 text-right">
                {formatPercent(run.summary?.averageFieldCompleteness)}
              </td>
              <td className="px-3 py-3">
                <div className="flex flex-wrap gap-1">
                  {(run.summary?.tabs || []).map((tab) => (
                    <span
                      key={`${run.id}-${tab.tabType}`}
                      className={[
                        "inline-flex rounded-full px-2 py-1 text-xs",
                        tab.status === "succeeded"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-red-50 text-red-700",
                      ].join(" ")}
                      title={tab.errorMessage || ""}
                    >
                      {tabLabel(tab.tabType)} · {tab.recordCount}
                    </span>
                  ))}
                </div>
              </td>
              <td className="max-w-[360px] px-4 py-3">
                <div className="truncate text-ed-ink-soft" title={run.pageUrl}>
                  {run.pageTitle || run.pageUrl}
                </div>
                {run.errorMessage && (
                  <div className="mt-1 truncate text-xs text-red-600" title={run.errorMessage}>
                    {run.errorMessage}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function buildSummary(runs) {
  const successCount = runs.filter((run) => run.status === "succeeded").length;
  const durations = runs
    .map((run) => Number(run.durationMs))
    .filter((value) => Number.isFinite(value) && value > 0);
  const completeness = runs
    .map((run) => Number(run.summary?.averageFieldCompleteness))
    .filter((value) => Number.isFinite(value));
  return {
    totalRuns: runs.length,
    successRate: runs.length ? successCount / runs.length : null,
    averageDurationMs: durations.length
      ? durations.reduce((sum, value) => sum + value, 0) / durations.length
      : null,
    averageCompleteness: completeness.length
      ? completeness.reduce((sum, value) => sum + value, 0) / completeness.length
      : null,
  };
}

function SummaryCell({ label, value }) {
  return (
    <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm text-ed-muted">{label}</span>
        <FlaskConical className="h-4 w-4 text-ed-primary" />
      </div>
      <div className="mt-2 text-2xl font-bold text-ed-ink">{value ?? "-"}</div>
    </Card>
  );
}

function GuideCell({ title, text }) {
  return (
    <div className="rounded-lg bg-ed-surface-soft px-3 py-3">
      <div className="text-sm font-semibold text-ed-ink">{title}</div>
      <div className="mt-1 text-sm leading-6 text-ed-ink-soft">{text}</div>
    </div>
  );
}

function StatusBanner({ tone, icon: Icon, children }) {
  const className =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-700"
      : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${className}`}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{children}</span>
      </div>
    </div>
  );
}

function StatusPill({ status }) {
  const success = status === "succeeded";
  return (
    <span
      className={[
        "inline-flex rounded-full px-2 py-1 text-xs",
        success ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700",
      ].join(" ")}
    >
      {success ? "成功" : "失败"}
    </span>
  );
}

function triggerLabel(value) {
  const labels = {
    manual: "手动",
    scheduled: "定时",
    initial: "启动即测",
  };
  return labels[value] || value || "-";
}

function tabLabel(value) {
  const labels = {
    live_room: "直播间画面",
    video: "视频",
  };
  return labels[value] || value || "-";
}

function formatTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function formatDuration(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  if (number < 1000) return `${Math.round(number)}ms`;
  return `${(number / 1000).toFixed(1)}s`;
}

function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  return number.toLocaleString("zh-CN");
}

function formatPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  return `${(number * 100).toFixed(1)}%`;
}
