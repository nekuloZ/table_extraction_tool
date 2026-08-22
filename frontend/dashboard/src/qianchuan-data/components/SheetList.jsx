import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { SheetStatusPresentation } from "@/components/SheetStatusPresentation";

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
  const total = displaySheets.length;
  const processed = displaySheets.filter((sheet) => sheet.status === "completed").length;
  const percent = total ? Math.round((processed / total) * 100) : 0;

  return (
    <aside
      aria-busy={initialLoading || refreshing}
      className={`${mobileActive ? "flex" : "hidden"} h-full w-full flex-col border-r border-ed-border bg-ed-surface lg:flex lg:min-w-[260px] lg:w-[280px]`}
    >
      <div className="border-b border-ed-border p-3">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-ed-muted">按时段排序</p>
            <h2 className="text-lg font-bold text-ed-ink">当天千川单</h2>
          </div>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ed-primary/10 text-sm font-semibold tabular-nums text-ed-primary">
            {total}
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-ed-muted">当天进度</span>
            <strong className="tabular-nums text-ed-ink">
              {processed} / {total}
            </strong>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-ed-border"
            aria-label={`当天进度 ${processed} / ${total}`}
          >
            <div
              className="h-full bg-ed-primary transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-xs text-ed-muted">
            {total === 0
              ? "当天暂无千川数据单"
              : processed === total
                ? "当天千川单已全部完成"
                : `待处理 ${total - processed} 张千川单`}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-2">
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
          <div className="space-y-1">
            {displaySheets.map((sheet) => {
              const selected = Number(sheet.id) === Number(selectedId);
              const isContinuation = Number(sheet.segmentNo ?? sheet.segment_no ?? 1) > 1;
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
                    className="w-full text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-sm font-medium tabular-nums text-ed-primary">
                        {timeRange(sheet)}
                      </span>
                      <SheetStatusPresentation
                        status={sheet.status}
                        statusMeta={QIANCHUAN_STATUS_META}
                      />
                    </div>
                    <div className="mt-1 min-w-0">
                      <span className="flex min-w-0 items-center gap-1">
                        <strong className="truncate text-sm text-ed-ink">{sheet.hostName}</strong>
                        {isContinuation ? (
                          <span className="shrink-0 rounded-md bg-ed-info-soft px-1 py-0.5 text-[10px] font-semibold text-ed-info">
                            续播
                          </span>
                        ) : null}
                      </span>
                      <span
                        className="block truncate text-xs text-ed-muted"
                        title={[sheet.roomName, sheet.accountName, sheet.operatorName]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        {[sheet.roomName, sheet.accountName, sheet.operatorName || "运营未填写"]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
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
