import { RefreshCw } from "lucide-react";
import { projectionRecovery } from "@/lib/api-recovery";

const modeClassName = {
  warning: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
  error: "border-ed-danger/35 bg-ed-danger-soft text-ed-danger",
  info: "border-ed-info/30 bg-ed-info-soft text-ed-info",
};

export function ScheduleProjectionRecovery({
  tasks,
  retryingKey,
  onRetry,
}) {
  const recoveries = tasks
    .map((task) => ({ task, recovery: projectionRecovery(task) }))
    .filter(({ recovery }) => recovery);

  if (!recoveries.length) return null;

  return (
    <section
      aria-label="数据单同步恢复"
      className="mb-3 space-y-2 md:mb-4"
    >
      {recoveries.map(({ task, recovery }) => {
        const key = `${task.businessDate}:${task.projectionType}`;
        const retrying = retryingKey === key;
        return (
          <div
            key={key}
            role={recovery.mode === "error" ? "alert" : "status"}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              modeClassName[recovery.mode]
            }`}
          >
            <span>
              {task.businessDate} · {recovery.message}
              {task.attemptCount > 0 ? ` 已尝试 ${task.attemptCount} 次。` : ""}
            </span>
            {recovery.retryable ? (
              <button
                type="button"
                onClick={() => onRetry(task)}
                disabled={retrying}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-current/35 bg-ed-surface px-2.5 font-semibold hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
                {retrying
                  ? recovery.pendingLabel || "重试中…"
                  : recovery.actionLabel || "手动重试"}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
