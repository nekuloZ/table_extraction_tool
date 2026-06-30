import { useCallback, useEffect, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { Button, Card } from "@tremor/react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Loader2,
  PlugZap,
  RefreshCw,
} from "lucide-react";

export function CaptureExecutorsView() {
  const [executors, setExecutors] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [executorResult, taskResult] = await Promise.all([
        api.get("/api/capture/executors"),
        api.get("/api/capture/tasks?targetType=qianchuan_material_sheet"),
      ]);
      setExecutors(executorResult.data || []);
      setTasks(taskResult.data || []);
    } catch (err) {
      setError(err.message || "加载执行器失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function refresh() {
    setNotice("");
    await load();
    setNotice("执行器状态已刷新。");
  }

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
              直播模块 · 采集执行器
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              采集执行器
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              执行器是绑定到某个直播间和账号的浏览器采集端。系统派发任务，执行器只负责在当前千川页面采集并上传。
            </p>
          </div>
          <Button icon={RefreshCw} loading={loading} onClick={refresh}>
            刷新状态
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
          <SummaryCell label="执行器" value={executors.length} />
          <SummaryCell
            label="在线"
            value={executors.filter((item) => isOnline(item)).length}
          />
          <SummaryCell
            label="待采集任务"
            value={tasks.filter((item) => ["pending", "assigned"].includes(item.status)).length}
          />
          <SummaryCell
            label="失败任务"
            value={tasks.filter((item) => item.status === "failed").length}
          />
        </section>

        <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ed-ink">执行器列表</h2>
              <p className="mt-1 text-xs text-ed-ink-soft">
                在浏览器插件里绑定后会出现在这里。每个执行器只处理同直播间、同账号、同页面类型的任务。
              </p>
            </div>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />}
          </div>
          <div className="overflow-auto">
            <table className="min-w-[980px] w-full text-left text-sm">
              <thead className="bg-ed-surface-soft text-xs text-ed-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">执行器</th>
                  <th className="px-3 py-3 font-medium">绑定范围</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">最近心跳</th>
                  <th className="px-3 py-3 font-medium">当前页面</th>
                  <th className="px-4 py-3 font-medium">错误</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ed-border">
                {executors.map((executor) => (
                  <tr key={executor.id} className="hover:bg-ed-surface-soft/60">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ed-ink">{executor.name}</div>
                      <div className="mt-1 text-xs text-ed-muted">
                        #{executor.id} · {typeLabel(executor.executorType)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {executor.roomName} · {executor.accountName}
                    </td>
                    <td className="px-3 py-3">
                      <StatusPill status={executor.status} online={isOnline(executor)} />
                    </td>
                    <td className="px-3 py-3 text-ed-ink-soft">
                      {formatTime(executor.heartbeatAt)}
                    </td>
                    <td className="max-w-[320px] px-3 py-3">
                      <div className="truncate text-ed-ink-soft" title={executor.lastSeenUrl}>
                        {executor.lastSeenTitle || executor.lastSeenUrl || "-"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ed-ink-soft">
                      {executor.lastErrorCode || "-"}
                    </td>
                  </tr>
                ))}
                {!executors.length && (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-ed-muted">
                      暂无执行器。请在千川页面打开浏览器插件，绑定直播间和账号。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="border-b border-ed-border px-4 py-3">
            <h2 className="text-sm font-semibold text-ed-ink">最近采集任务</h2>
            <p className="mt-1 text-xs text-ed-ink-soft">
              这里用于排查任务是否已分配、执行、失败或完成。
            </p>
          </div>
          <div className="overflow-auto">
            <table className="min-w-[1080px] w-full text-left text-sm">
              <thead className="bg-ed-surface-soft text-xs text-ed-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">任务</th>
                  <th className="px-3 py-3 font-medium">直播间 / 账号 / 主播</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">触发</th>
                  <th className="px-3 py-3 font-medium">执行器</th>
                  <th className="px-3 py-3 font-medium">错误</th>
                  <th className="px-4 py-3 font-medium">更新时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ed-border">
                {tasks.map((task) => (
                  <tr key={task.id} className="hover:bg-ed-surface-soft/60">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ed-ink">#{task.id}</div>
                      <div className="mt-1 text-xs text-ed-muted">
                        {targetLabel(task.targetType)} · {task.businessDate}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {task.roomName} · {task.accountName} · {task.hostName || "-"}
                    </td>
                    <td className="px-3 py-3">
                      <TaskStatus status={task.status} />
                    </td>
                    <td className="px-3 py-3 text-ed-ink-soft">
                      {task.triggerType === "manual" ? "手动补采" : "自动生成"}
                    </td>
                    <td className="px-3 py-3 text-ed-ink-soft">
                      {task.executorName || task.executorId || "待领取"}
                    </td>
                    <td className="px-3 py-3 text-ed-ink-soft">
                      {task.errorMessage || task.errorCode || "-"}
                    </td>
                    <td className="px-4 py-3 text-ed-ink-soft">
                      {formatTime(task.updatedAt)}
                    </td>
                  </tr>
                ))}
                {!tasks.length && (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-sm text-ed-muted">
                      暂无采集任务。打开素材数据页会自动按当天数据单生成任务。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </Layout>
  );
}

function SummaryCell({ label, value }) {
  return (
    <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm text-ed-muted">{label}</span>
        <PlugZap className="h-4 w-4 text-ed-primary" />
      </div>
      <div className="mt-2 text-2xl font-bold text-ed-ink">{value}</div>
    </Card>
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

function StatusPill({ status, online }) {
  const tone = online ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs ${tone}`}>
      <Clock3 className="h-3 w-3" />
      {online ? statusLabel(status) : "离线"}
    </span>
  );
}

function TaskStatus({ status }) {
  const color =
    status === "succeeded"
      ? "bg-emerald-50 text-emerald-700"
      : status === "failed"
        ? "bg-red-50 text-red-700"
        : "bg-blue-50 text-blue-700";
  return (
    <span className={`inline-flex rounded-full px-2 py-1 text-xs ${color}`}>
      {taskStatusLabel(status)}
    </span>
  );
}

function isOnline(executor) {
  if (!executor?.heartbeatAt) return false;
  return Date.now() - new Date(executor.heartbeatAt).getTime() < 5 * 60 * 1000;
}

function formatTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function statusLabel(status) {
  const labels = {
    online: "在线",
    idle: "空闲",
    running: "执行中",
    blocked: "受阻",
    offline: "离线",
    error: "异常",
  };
  return labels[status] || status || "-";
}

function taskStatusLabel(status) {
  const labels = {
    pending: "待领取",
    assigned: "已分配",
    running: "执行中",
    succeeded: "已完成",
    failed: "失败",
    expired: "已过期",
    cancelled: "已取消",
  };
  return labels[status] || status || "-";
}

function typeLabel(type) {
  const labels = {
    qianchuan_material: "千川素材",
    qianchuan_detail: "千川数据",
    live_console: "直播中控",
  };
  return labels[type] || type || "-";
}

function targetLabel(type) {
  const labels = {
    qianchuan_material_sheet: "素材数据单",
    qianchuan_data_sheet: "千川数据单",
    live_data_sheet: "直播数据单",
  };
  return labels[type] || type || "-";
}
