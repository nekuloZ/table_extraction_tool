import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { StatusPill } from "@/components/StatusPill";
import { Plus, Pencil, Trash2 } from "lucide-react";

export function SheetList({
  sheets,
  issues,
  selectedRoom,
  setSelectedRoom,
  selectedId,
  setSelectedId,
  hostFilter,
  setHostFilter,
  statusFilter,
  setStatusFilter,
  initialLoading,
  refreshing,
  loadError,
  onRetry,
  mobileActive,
  selectedItemRef,
  onCreate,
  onEdit,
  onDelete,
}) {
  const rooms = [
    ...new Set(sheets.map((sheet) => sheet.roomName).filter(Boolean)),
  ];
  const roomSheets = selectedRoom
    ? sheets.filter((sheet) => sheet.roomName === selectedRoom)
    : sheets;
  const hosts = [
    ...new Set(roomSheets.map((sheet) => sheet.hostName).filter(Boolean)),
  ];

  const filtered = roomSheets.filter(
    (sheet) =>
      (!hostFilter || sheet.hostName === hostFilter) &&
      (!statusFilter || sheet.status === statusFilter)
  );

  const activeSheets = roomSheets.filter((sheet) => !sheet.isScheduleOrphaned);
  const total = activeSheets.length;
  const processed = activeSheets.filter((sheet) =>
    ["completed"].includes(sheet.status)
  ).length;
  const percent = total ? Math.round((processed / total) * 100) : 0;

  return (
    <aside
      aria-busy={initialLoading || refreshing}
      className={`${mobileActive ? "flex" : "hidden"} h-full w-full flex-col border-r border-ed-border bg-ed-surface lg:flex lg:min-w-[320px] lg:w-[360px]`}
    >
      <div className="p-3 md:p-4 border-b border-ed-border">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              按时段排序
            </p>
            <h2 className="text-lg font-bold text-ed-ink">当天千川单</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCreate}
              className="inline-flex items-center gap-1 rounded-md bg-ed-primary px-2 py-1.5 text-xs font-medium text-ed-background hover:bg-ed-primary/90"
            >
              <Plus className="w-3.5 h-3.5" />
              新建
            </button>
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-ed-primary/10 text-sm font-semibold text-ed-primary">
              {filtered.length}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-ed-muted">当天进度</span>
            <strong className="text-ed-ink">
              {processed} / {total}
            </strong>
          </div>
          <div className="h-2 rounded-full bg-ed-border overflow-hidden">
            <div
              className="h-full bg-ed-primary transition-all"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-xs text-ed-muted">
            {total === 0
              ? "当天没有可生成的千川数据单"
              : processed === total
                ? "当天千川数据单已全部收口"
                : `还有 ${total - processed} 条千川数据单需要处理`}
          </p>
        </div>
      </div>

      <div className="p-3 md:p-4 border-b border-ed-border grid grid-cols-2 gap-3">
        <label className="block text-sm min-w-0">
          <span className="block text-xs text-ed-muted mb-1">主播</span>
          <select
            value={hostFilter}
            onChange={(e) => setHostFilter(e.target.value)}
            className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          >
            <option value="">全部主播</option>
            {hosts.map((host) => (
              <option key={host} value={host}>
                {host}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm min-w-0">
          <span className="block text-xs text-ed-muted mb-1">状态</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          >
            <option value="">全部状态</option>
            <option value="pending">待上传</option>
            <option value="needs_review">待确认</option>
            <option value="completed">已完成</option>
            <option value="failed">识别失败</option>
          </select>
        </label>
      </div>

      {issues.length > 0 && (
        <div className="border-b border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning md:p-4">
          <strong className="mb-1 block">
            {issues.length} 条排班未生成千川数据单
          </strong>
          {issues.map((issue, idx) => (
            <p key={idx}>
              {issue.message}
            </p>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-auto p-2">
        {initialLoading ? (
          <div className="p-6 md:p-8 text-center text-sm text-ed-muted">
            正在生成当天千川数据单…
          </div>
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
            <strong className="block text-ed-ink mb-1">
              当天没有千川数据单
            </strong>
            <p className="text-ed-muted mb-4">
              请先在“直播排班”中安排场次。
            </p>
            <a
              href="/schedule"
              className="inline-flex items-center px-4 py-2 rounded-md bg-ed-surface-soft text-sm font-medium text-ed-ink hover:bg-ed-border"
            >
              前往排班
            </a>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center text-sm text-ed-muted md:p-8">
            <p>没有符合当前筛选条件的千川数据单</p>
            <button
              type="button"
              onClick={() => {
                setHostFilter("");
                setStatusFilter("");
              }}
              className="mt-3 rounded-md border border-ed-border bg-ed-surface px-3 py-2 font-medium text-ed-ink"
            >
              清除筛选
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map((sheet) => {
              const status =
                QIANCHUAN_STATUS_META[sheet.status] || QIANCHUAN_STATUS_META.pending;
              const selected = Number(sheet.id) === Number(selectedId);
              return (
                <div
                  key={sheet.id}
                  ref={selected ? selectedItemRef : null}
                  aria-current={selected ? "true" : undefined}
                  className={`group relative w-full text-left p-2.5 md:p-3 rounded-lg border transition-colors ${
                    selected
                      ? "bg-ed-primary/5 border-ed-primary"
                      : "bg-ed-surface border-ed-border hover:bg-ed-surface-soft"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(sheet.id)}
                    className="w-full text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-ed-primary">
                        {timeRange(sheet)}
                      </span>
                      <StatusPill tone={status.tone}>
                        {status.label}
                      </StatusPill>
                      {sheet.isScheduleOrphaned && (
                        <StatusPill tone="warning">排班已删除</StatusPill>
                      )}
                    </div>
                    <div className="mt-1">
                      <strong className="block text-sm text-ed-ink">
                        {sheet.hostName}
                      </strong>
                      <span className="text-xs text-ed-muted">
                        {sheet.roomName} · {sheet.accountName}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-ed-muted">
                      {sheet.operatorName || "运营未填写"}
                    </div>
                  </button>
                  <div className="absolute top-2 right-2 hidden items-center gap-1 group-hover:flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit?.(sheet);
                      }}
                      className="rounded p-1 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-primary"
                      aria-label="编辑"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete?.(sheet);
                      }}
                      className="rounded p-1 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-danger"
                      aria-label="删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
