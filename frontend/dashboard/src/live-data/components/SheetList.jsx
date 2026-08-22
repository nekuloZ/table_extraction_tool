import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";
import { buildDayProgress, canDeleteActualSegment } from "@/live-data/lib/sheets";
import { SheetListProgressHeader } from "@/components/SheetListProgressHeader";
import { SheetStatusPresentation } from "@/components/SheetStatusPresentation";
import { Trash2 } from "lucide-react";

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
  const progress = buildDayProgress(displaySheets);

  return (
    <aside
      aria-busy={initialLoading || refreshing}
      className={`${mobileActive ? "flex" : "hidden"} h-full w-full flex-col border-r border-ed-border bg-ed-surface lg:flex lg:min-w-[260px] lg:w-[280px]`}
    >
      <SheetListProgressHeader
        title="当天数据单"
        total={progress.total}
        processed={progress.processed}
        summary={progress.listText}
      />

      <div className="flex-1 overflow-auto p-2">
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
          <div className="space-y-1">
            {displaySheets.map((sheet) => {
              const selected = Number(sheet.id) === Number(selectedId);
              const canDelete = canDeleteActualSegment(sheet);
              return (
                <div
                  key={sheet.id}
                  ref={selected ? selectedItemRef : null}
                  aria-current={selected ? "true" : undefined}
                  className={`relative w-full rounded-lg border p-2 text-left transition-colors ${
                    selected
                      ? "border-ed-primary bg-ed-primary/5"
                      : "border-ed-border bg-ed-surface hover:bg-ed-surface-soft"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(sheet.id)}
                    className={`w-full text-left ${canDelete ? "pr-8" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-sm font-medium tabular-nums text-ed-primary">
                        {timeRange(sheet)}
                      </span>
                      <SheetStatusPresentation status={sheet.status} statusMeta={STATUS_META} />
                    </div>
                    <div className="mt-1 min-w-0">
                      <span className="flex min-w-0 items-center gap-1">
                        <strong className="truncate text-sm text-ed-ink">{sheet.hostName}</strong>
                        {canDelete ? (
                          <span className="shrink-0 rounded-md bg-ed-info-soft px-1 py-0.5 text-[10px] font-semibold text-ed-info">
                            续播
                          </span>
                        ) : null}
                      </span>
                      <span
                        className="block truncate text-xs text-ed-muted"
                        title={[sheet.roomName, sheet.accountName].filter(Boolean).join(" · ")}
                      >
                        {[sheet.roomName, sheet.accountName].filter(Boolean).join(" · ")}
                      </span>
                    </div>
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
