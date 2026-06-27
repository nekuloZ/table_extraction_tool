import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";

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
  loading,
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

  const total = sheets.length;
  const processed = sheets.filter((sheet) =>
    ["completed", "not_started"].includes(sheet.status)
  ).length;
  const percent = total ? Math.round((processed / total) * 100) : 0;

  return (
    <aside className="flex flex-col h-full border-r border-ed-border bg-ed-surface w-full lg:min-w-[320px] lg:w-[360px]">
      <div className="p-3 md:p-4 border-b border-ed-border">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
              按时段排序
            </p>
            <h2 className="text-lg font-bold text-ed-ink">当天数据单</h2>
          </div>
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-ed-primary/10 text-sm font-semibold text-ed-primary">
            {filtered.length}
          </span>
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
              ? "当天没有可生成的数据单"
              : processed === total
                ? "当天有排班的数据单已全部收口"
                : `还有 ${total - processed} 条数据单需要处理`}
          </p>
        </div>
      </div>

      <div className="p-3 md:p-4 border-b border-ed-border grid grid-cols-2 gap-3">
        <label className="block text-sm min-w-0">
          <span className="block text-xs text-ed-muted mb-1">主播</span>
          <select
            value={hostFilter}
            onChange={(e) => setHostFilter(e.target.value)}
            className="w-full rounded-md border border-ed-border bg-white px-2.5 py-2 text-sm outline-none focus:border-ed-primary"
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
            className="w-full rounded-md border border-ed-border bg-white px-2.5 py-2 text-sm outline-none focus:border-ed-primary"
          >
            <option value="">全部状态</option>
            <option value="pending">待上传</option>
            <option value="needs_review">待确认</option>
            <option value="waiting_predecessor">等待前序</option>
            <option value="completed">已完成</option>
            <option value="not_started">未开播</option>
            <option value="failed">识别失败</option>
          </select>
        </label>
      </div>

      {issues.length > 0 && (
        <div className="p-3 md:p-4 border-b border-ed-border bg-orange-50 text-sm">
          <strong className="block text-orange-800 mb-1">
            {issues.length} 条排班未生成数据单
          </strong>
          {issues.map((issue, idx) => (
            <p key={idx} className="text-orange-700">
              {issue.message}
            </p>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-auto p-2">
        {loading ? (
          <div className="p-6 md:p-8 text-center text-sm text-ed-muted">
            正在生成当天数据单…
          </div>
        ) : sheets.length === 0 ? (
          <div className="p-4 md:p-6 text-center text-sm">
            <strong className="block text-ed-ink mb-1">
              当天没有排班数据单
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
          <div className="p-6 md:p-8 text-center text-sm text-ed-muted">
            没有符合当前筛选条件的数据单
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map((sheet) => {
              const status = STATUS_META[sheet.status] || STATUS_META.pending;
              const selected = Number(sheet.id) === Number(selectedId);
              return (
                <button
                  key={sheet.id}
                  type="button"
                  onClick={() => setSelectedId(sheet.id)}
                  className={`w-full text-left p-2.5 md:p-3 rounded-lg border transition-colors ${
                    selected
                      ? "bg-ed-primary/5 border-ed-primary"
                      : "bg-white border-ed-border hover:bg-ed-surface-soft"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium text-ed-primary">
                      {timeRange(sheet)}
                    </span>
                    <span
                      className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        status.tone === "success"
                          ? "bg-green-100 text-green-800"
                          : status.tone === "warning"
                            ? "bg-yellow-100 text-yellow-800"
                            : status.tone === "danger"
                              ? "bg-red-100 text-red-800"
                              : status.tone === "muted"
                                ? "bg-gray-100 text-gray-600"
                                : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {status.label}
                    </span>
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
                    {sheet.productName || "产品待识别"} ·{" "}
                    {sheet.operatorName || "运营未填写"}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
