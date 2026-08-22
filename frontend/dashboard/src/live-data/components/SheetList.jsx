import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";
import { canDeleteActualSegment } from "@/live-data/lib/sheets";
import { sheetStatusPresentation } from "@/components/SheetStatusPresentation";
import { Trash2 } from "lucide-react";

const dotToneClass = {
  success: "bg-ed-success",
  warning: "bg-ed-warning",
  danger: "bg-ed-danger",
  info: "bg-ed-info",
  neutral: "bg-ed-muted",
  muted: "bg-ed-muted",
};

function SheetListSkeleton() {
  return (
    <div className="space-y-2 px-3 py-3" aria-label="正在加载当天数据单">
      {[1, 2, 3].map((key) => (
        <div key={key} className="animate-pulse rounded-lg border border-ed-border p-3">
          <div className="h-3 w-24 rounded bg-ed-surface-soft" />
          <div className="mt-2 h-4 w-32 rounded bg-ed-surface-soft" />
        </div>
      ))}
    </div>
  );
}

export function SheetList({
  sheets,
  issues,
  selectedId,
  setSelectedId,
  initialLoading,
  refreshing,
  loadError,
  onRetry,
  mobileActive,
  selectedItemRef,
  onDelete,
  businessDate,
  emptyTitle = "当天没有排班数据单",
  emptyDescription = "请先在“直播排班”中安排场次。",
}) {
  const displaySheets = sheets;
  const activeIssue = issues[0] || null;

  return (
    <aside
      aria-busy={initialLoading || refreshing}
      className={`${mobileActive ? "flex" : "hidden"} h-full w-full flex-col border-r border-ed-border bg-ed-surface lg:flex lg:min-w-[260px] lg:w-[280px]`}
    >
      <div className="flex items-center justify-between border-b border-ed-border px-3 py-2.5">
        <h2 className="text-sm font-bold text-ed-ink">当天数据单</h2>
        <span className="text-xs tabular-nums text-ed-muted">按时段 · {displaySheets.length} 场</span>
      </div>

      <div className="flex-1 overflow-auto py-1.5">
        {initialLoading ? (
          <SheetListSkeleton />
        ) : loadError ? (
          <div role="alert" className="p-6 text-center text-sm md:p-8">
            <strong className="mb-1 block text-ed-danger">直播数据单读取失败</strong>
            <p className="text-ed-muted">读取成功前不会把服务异常显示成当天无排班。</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 rounded-md border border-ed-danger/35 bg-ed-surface px-3 py-2 font-semibold text-ed-danger"
            >
              重新读取
            </button>
          </div>
        ) : sheets.length === 0 ? (
          <div className="p-4 md:p-6 text-center text-sm">
            <strong className="block text-ed-ink mb-1">{emptyTitle}</strong>
            <p className="text-ed-muted mb-4">{emptyDescription}</p>
            <a
              href="/schedule"
              className="inline-flex items-center px-4 py-2 rounded-md bg-ed-surface-soft text-sm font-medium text-ed-ink hover:bg-ed-border"
            >
              前往排班
            </a>
          </div>
        ) : (
          <div className="space-y-1 px-1.5">
            {displaySheets.map((sheet) => {
              const selected = Number(sheet.id) === Number(selectedId);
              const canDelete = canDeleteActualSegment(sheet);
              const status = sheetStatusPresentation(sheet.status, STATUS_META);
              return (
                <div
                  key={sheet.id}
                  ref={selected ? selectedItemRef : null}
                  aria-current={selected ? "true" : undefined}
                  className={`relative w-full border-l-2 text-left transition-colors ${
                    selected
                      ? "border-ed-primary bg-ed-primary/5"
                      : "border-transparent hover:bg-ed-surface-soft"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(sheet.id)}
                    className={`flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-left ${canDelete ? "pr-10" : ""}`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dotToneClass[status.tone] || dotToneClass.neutral}`} aria-hidden="true" />
                    <span className="shrink-0 whitespace-nowrap font-mono text-xs font-medium tabular-nums text-ed-ink">{timeRange(sheet)}</span>
                    <span className="flex min-w-0 flex-1 items-center gap-1 text-sm text-ed-ink">
                      <span className="truncate">{sheet.hostName}</span>
                      {canDelete ? <span className="shrink-0 rounded-md bg-ed-info-soft px-1 py-0.5 text-[10px] font-semibold text-ed-info">续</span> : null}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-ed-muted">{status.label}</span>
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onDelete?.(sheet);
                      }}
                      className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ed-muted transition-colors hover:bg-ed-danger-soft hover:text-ed-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
                      aria-label={`删除续播数据单 ${timeRange(sheet)} ${sheet.hostName || ""}`}
                      title="删除续播数据单（需确认）"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {activeIssue ? (
        <a
          href={`/schedule?date=${encodeURIComponent(businessDate || "")}`}
          className="flex items-center gap-2 border-t border-ed-warning/30 bg-ed-warning-soft px-3 py-2 text-left text-xs text-ed-warning transition-colors hover:bg-ed-warning-soft/70"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-ed-danger" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{activeIssue.message || `${issues.length} 条排班未生成数据单`}</span>
          <span className="shrink-0 font-semibold underline">处理</span>
        </a>
      ) : null}
    </aside>
  );
}
