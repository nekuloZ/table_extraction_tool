import { readComparisonScrollTop } from "../comparisonState";

export default function SessionDetailLink({ row, value, onOpenSession, navigationContext }) {
  if (!row?.isDetailRow) {
    return <span className="font-semibold text-ed-ink">{value || "—"}</span>;
  }

  const sheetId = row.sheetId;
  if (!sheetId) return <span className="text-ed-muted">单场详情缺少数据单 ID</span>;

  const title = [row.businessDate, row.timeRange, row.hostName, row.accountName]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        const container = event.currentTarget?.closest?.(
          "[data-comparison-scroll-container]"
        );
        onOpenSession?.(sheetId, {
          ...navigationContext,
          scrollTop: readComparisonScrollTop(container),
        });
      }}
      className="font-medium text-ed-primary hover:underline"
      title={title || `数据单 ${sheetId}`}
      aria-label={`查看单场直播详情：${title || sheetId}`}
    >
      查看单场详情
    </button>
  );
}
