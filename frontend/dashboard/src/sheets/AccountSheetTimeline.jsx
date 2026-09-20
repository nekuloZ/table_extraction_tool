import { useEffect, useMemo, useState } from "react";
import { sheetStatusPresentation } from "@/components/SheetStatusPresentation";
import { minuteLabel, timeRange } from "@/lib/date";
import { ScreenshotBackupStatus } from './ScreenshotBackupStatus';
import { backupPresentation } from './screenshotBackupModel';
import {
  buildSheetTimelinePlacement,
  buildSheetTimelineAxis,
  buildSheetTimelineTicks,
  currentTimelineMinute,
  sheetTimelineMinWidth,
  timelinePosition,
} from "@/sheets/accountTimeline";

function TimelineLoadingState() {
  return (
    <div className="space-y-px border border-ed-border bg-ed-border" aria-label="正在加载账号直播链">
      {[1, 2, 3].map((key) => (
        <div key={key} className="grid min-w-[900px] grid-cols-[10rem_minmax(720px,1fr)] bg-ed-surface">
          <div className="border-r border-ed-border p-3">
            <div className="h-3 w-16 animate-pulse rounded bg-ed-surface-soft" />
          </div>
          <div className="relative h-14">
            <div className="absolute left-[18%] top-2 h-9 w-40 animate-pulse rounded bg-ed-surface-soft" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TimelineLoadErrorState({ onRetry }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border border-ed-danger/35 bg-ed-danger-soft px-4 py-3 text-sm text-ed-danger"
    >
      <div>
        <strong className="block font-semibold">直播数据读取失败</strong>
        <span className="mt-0.5 block text-xs text-ed-ink-soft">账号直播链暂不可用，请重新读取后再继续操作。</span>
      </div>
      <button
        type="button"
        onClick={() => void onRetry?.().catch(() => {})}
        disabled={!onRetry}
        className="inline-flex min-h-11 items-center justify-center rounded-md border border-ed-danger/35 bg-ed-surface px-3 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft disabled:cursor-not-allowed disabled:text-ed-muted md:min-h-8"
      >
        重新读取
      </button>
    </div>
  );
}

function segmentClassName({ selected, tone }) {
  const toneClass = {
    success: "border-ed-success/55 bg-ed-success-soft text-ed-ink",
    warning: "border-ed-warning/55 bg-ed-warning-soft text-ed-ink",
    danger: "border-ed-danger/55 bg-ed-danger-soft text-ed-ink",
    info: "border-ed-info/55 bg-ed-info-soft text-ed-ink",
  }[tone] || "border-ed-border bg-ed-surface-soft text-ed-ink";
  return `backup-timeline-segment absolute top-0.5 z-10 flex h-14 min-w-11 flex-col items-start justify-center overflow-hidden rounded-md border px-1 text-left text-xs shadow-sm transition-colors hover:z-20 hover:brightness-95 focus-visible:z-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus md:top-1 ${toneClass} ${
    selected ? "ring-2 ring-ed-primary ring-offset-1 ring-offset-ed-surface" : ""
  }`;
}

function timelineTickClassName(index, count) {
  const baseClassName = "absolute top-1.5 whitespace-nowrap font-mono text-[11px] tabular-nums";
  if (index === 0) return `${baseClassName} translate-x-0`;
  if (index === count - 1) return `${baseClassName} -translate-x-full`;
  return `${baseClassName} -translate-x-1/2`;
}

export function AccountSheetTimeline({
  businessDate,
  rows = [],
  selectedId = null,
  onSelectSheet,
  statusMeta,
  backupSummaryFor = sheet => sheet.screenshotBackup,
  initialLoading = false,
  loadError = null,
  onRetry,
  title = "账号直播链",
  showHeader = true,
  scrollableHeightClassName = "",
  selectedItemRef = null,
}) {
  const [now, setNow] = useState(() => new Date());
  const axis = useMemo(() => buildSheetTimelineAxis(rows.flatMap((row) => row.sheets)), [rows]);
  const { ticks, labelTicks } = useMemo(() => buildSheetTimelineTicks(axis), [axis]);
  const gridStyle = { gridTemplateColumns: `10rem minmax(${sheetTimelineMinWidth(axis)}px,1fr)` };
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentMinute = useMemo(
    () => currentTimelineMinute(businessDate, now, axis),
    [businessDate, now, axis]
  );
  const currentPosition = timelinePosition(currentMinute, axis);

  const duplicateAccountNames = useMemo(() => {
    const counts = rows.reduce((result, row) => result.set(row.accountName, (result.get(row.accountName) || 0) + 1), new Map());
    return new Set([...counts].filter(([, count]) => count > 1).map(([accountName]) => accountName));
  }, [rows]);
  return (
    <section className="overflow-hidden rounded-lg border border-ed-border bg-ed-surface" aria-label={title}>
      {showHeader ? (
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ed-border px-3 py-2.5 md:px-4">
        <div>
          <h2 id="live-data-account-timeline-title" className="text-sm font-semibold text-ed-ink">{title}</h2>
          <p className="mt-0.5 text-xs text-ed-muted">按账号展示当天全部直播数据单；纵线每 15 分钟，点击场次定位数据单。</p>
        </div>
        {currentMinute !== null ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ed-danger-soft px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ed-danger">
            <i className="h-2 w-2 rounded-full bg-ed-danger" aria-hidden="true" />
            当前 {minuteLabel(currentMinute)}
          </span>
        ) : null}
      </header>
      ) : null}

      <div className={`overflow-auto ${scrollableHeightClassName}`} tabIndex="0" aria-label="按账号查看直播数据单时间轴">
        {initialLoading ? <TimelineLoadingState /> : loadError ? <TimelineLoadErrorState onRetry={onRetry} /> : rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ed-muted">当天没有可显示的直播数据单。</p>
        ) : (
          <div style={{ minWidth: `calc(10rem + ${sheetTimelineMinWidth(axis)}px)` }}>
            <div style={gridStyle} className="sticky top-0 z-30 grid border-b border-ed-border bg-ed-surface-soft text-xs font-semibold text-ed-muted">
              <div className="sticky left-0 z-20 border-r border-ed-border bg-ed-surface-soft px-3 py-1.5">账号</div>
              <div className="relative h-8">
                {labelTicks.map((tick, index) => (
                  <span
                    key={tick}
                    className={timelineTickClassName(index, labelTicks.length)}
                    style={{ left: `${timelinePosition(tick, axis)}%` }}
                  >
                    {tick === 2880 ? "次日 24:00" : minuteLabel(tick)}
                  </span>
                ))}
              </div>
            </div>

            {rows.map((row, rowIndex) => (
              <div key={row.accountKey} style={gridStyle} className="grid border-b border-ed-border last:border-b-0">
                <div className="sticky left-0 z-20 flex min-h-12 flex-col justify-center border-r border-ed-border bg-ed-surface px-3 py-1.5">
                  <strong className="truncate text-sm text-ed-ink" title={row.accountName}>{row.accountName}</strong>
                  <span className="mt-0.5 text-xs text-ed-muted">{duplicateAccountNames.has(row.accountName) ? `${row.accountId ? `账号 #${row.accountId}` : row.sheets[0]?.roomName || "历史账号"} · ` : ""}{row.sheets.length} 场</span>
                </div>
                <div className="relative min-h-16 bg-ed-surface" style={{ paddingTop: row.sheets.some((sheet) => buildSheetTimelinePlacement(sheet, axis).kind === "proportional") ? 64 : 0 }}>
                  {ticks.map((tick) => (
                    <i
                      key={tick}
                      aria-hidden="true"
                      className={`absolute inset-y-0 z-0 border-l ${
                        tick % 60 === 0 ? "border-ed-border" : "border-ed-border/45"
                      }`}
                      style={{ left: `${timelinePosition(tick, axis)}%` }}
                    />
                  ))}
                  {currentPosition !== null ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 z-30 w-px -translate-x-px bg-ed-danger"
                      style={{ left: `${currentPosition}%` }}
                    />
                  ) : null}
                  {row.sheets.map((sheet) => {
                    const placement = buildSheetTimelinePlacement(sheet, axis);
                    const selected = Number(sheet.id) === Number(selectedId);
                    const status = sheetStatusPresentation(sheet.status, statusMeta);
                    const backupSummary = backupSummaryFor(sheet);
                    const backupLabel = backupPresentation(backupSummary).label;
                    const detail = [sheet.hostName || "主播未确认", placement.kind === "proportional" ? timeRange(sheet) : null, sheet.roomName]
                      .filter(Boolean)
                      .join(" · ");
                    if (placement.kind !== "proportional") {
                      return (
                        <button
                          key={sheet.id}
                          ref={selected ? selectedItemRef : null}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => onSelectSheet?.(sheet)}
                          className={`relative z-10 m-0.5 flex min-h-11 w-[calc(100%-0.25rem)] items-center rounded-md border border-dashed border-ed-border px-2 text-left text-xs text-ed-muted hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus md:m-1 md:min-h-9 md:w-[calc(100%-0.5rem)] ${
                            selected ? "border-ed-primary text-ed-ink" : ""
                          }`}
                          title={`${detail} · ${placement.label} · ${backupLabel}`}
                          aria-label={`${detail} · ${placement.label} · ${backupLabel}`}
                        >
                          <span className="min-w-0 flex-1">{detail} · {placement.label}</span>
                          <ScreenshotBackupStatus summary={backupSummary} />
                        </button>
                      );
                    }
                    return (
                      <button
                        key={sheet.id}
                        ref={selected ? selectedItemRef : null}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onSelectSheet?.(sheet)}
                        className={segmentClassName({ selected, tone: status.tone })}
                        style={{ left: `${placement.left}%`, width: `${placement.width}%` }}
                        title={`${detail} · ${status.label} · ${backupLabel}`}
                        aria-label={`${detail} · ${status.label} · ${backupLabel}`}
                      >
                        <span className="max-w-full truncate whitespace-nowrap">{sheet.hostName || "主播未确认"} · {timeRange(sheet)}</span>
                        <ScreenshotBackupStatus summary={backupSummary} compact />
                      </button>
                    );
                  })}
                  {rowIndex === 0 && currentMinute !== null ? (
                    <span className="sr-only">当前时间 {minuteLabel(currentMinute)}</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
