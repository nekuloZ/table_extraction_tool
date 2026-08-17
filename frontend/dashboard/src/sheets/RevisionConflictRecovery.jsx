import { useState } from "react";
import { RefreshCw } from "lucide-react";

export function RevisionConflictRecovery({ conflict, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false);
  if (!conflict) return null;

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div role="alert" className="mx-4 mt-3 rounded-lg border border-ed-warning/35 bg-ed-warning-soft p-3 text-sm text-ed-warning md:mx-6 md:mt-4">
      <strong>版本已更新，请重新核对。</strong>
      <p className="mt-1 text-xs">
        已保留当前 OCR 或人工核算草稿；刷新只重新读取来源、候选和确认状态，不会自动重放刚才的操作。
      </p>
      <button
        type="button"
        onClick={() => void refresh()}
        disabled={refreshing}
        className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-warning/45 bg-ed-surface px-3 text-sm font-semibold text-ed-ink disabled:opacity-50"
      >
        <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
        {refreshing ? "正在刷新" : "刷新后核对"}
      </button>
    </div>
  );
}
