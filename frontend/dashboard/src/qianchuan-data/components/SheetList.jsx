import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { sheetStatusPresentation } from "@/components/SheetStatusPresentation";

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
    <div className="space-y-2 px-3 py-3" aria-label="正在加载当天千川数据单">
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
  selectedId,
  setSelectedId,
  initialLoading,
  refreshing,
  loadError,
  onRetry,
  mobileActive,
  selectedItemRef,
  emptyTitle = "当天暂无千川数据单",
  emptyDescription = "对应直播场次生成后，会自动出现在这里。",
}) {
  const displaySheets = sheets;

  return (
    <aside
      aria-busy={initialLoading || refreshing}
      className={`${mobileActive ? "flex" : "hidden"} h-full w-full flex-col border-r border-ed-border bg-ed-surface lg:flex lg:min-w-[260px] lg:w-[280px]`}
    >
      <div className="flex items-center justify-between border-b border-ed-border px-3 py-2.5">
        <h2 className="text-sm font-bold text-ed-ink">当天千川单</h2>
        <span className="text-xs tabular-nums text-ed-muted">按时段 · {displaySheets.length} 场</span>
      </div>

      <div className="flex-1 overflow-auto py-1.5">
        {initialLoading ? (
          <SheetListSkeleton />
        ) : loadError ? (
          <div role="alert" className="p-6 text-center text-sm md:p-8">
            <strong className="mb-1 block text-ed-danger">千川数据单读取失败</strong>
            <p className="text-ed-muted">读取成功前不会把服务异常显示成当天无千川数据。</p>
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
            <p className="text-ed-muted">{emptyDescription}</p>
            <a
              href="/live-data"
              className="mt-4 inline-flex items-center rounded-md bg-ed-primary px-4 py-2 text-sm font-semibold text-ed-surface hover:bg-ed-ink"
            >
              查看直播数据
            </a>
          </div>
        ) : (
          <div className="space-y-1 px-1.5">
            {displaySheets.map((sheet) => {
              const selected = Number(sheet.id) === Number(selectedId);
              const status = sheetStatusPresentation(sheet.status, QIANCHUAN_STATUS_META);
              const isContinuation = Number(sheet.segmentNo ?? sheet.segment_no ?? 1) > 1;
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
                    className="flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-left"
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dotToneClass[status.tone] || dotToneClass.neutral}`} aria-hidden="true" />
                    <span className="shrink-0 whitespace-nowrap font-mono text-xs font-medium tabular-nums text-ed-ink">{timeRange(sheet)}</span>
                    <span className="flex min-w-0 flex-1 items-center gap-1 text-sm text-ed-ink">
                      <span className="truncate">{sheet.hostName}</span>
                      {isContinuation ? <span className="shrink-0 rounded-md bg-ed-info-soft px-1 py-0.5 text-[10px] font-semibold text-ed-info">续</span> : null}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-ed-muted">{status.label}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
