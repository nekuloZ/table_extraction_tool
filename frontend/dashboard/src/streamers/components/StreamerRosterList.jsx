import { Link } from "react-router-dom";
import { FileText, Pencil } from "lucide-react";
import { streamerStatusLabel, streamerStatusTone } from "@/lib/streamer-status";
import {
  attentionReasons,
  isArchivedStreamer,
  productSummary,
  streamerId,
  streamerStage,
} from "@/streamers/lib/roster";
import {
  AttentionBadges,
  RosterStatePill,
  StatusBadge,
} from "@/streamers/components/StreamerStatusBadges";

export function StreamerRosterCard({ streamer, products, onEdit }) {
  const reasons = attentionReasons(streamer, products);

  return (
    <article className="rounded-lg border border-ed-border bg-ed-surface p-3 shadow-sm transition hover:border-ed-primary/30">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <strong className="truncate text-base text-ed-ink" title={streamer.name}>
              {streamer.name}
            </strong>
            <StatusBadge streamer={streamer} />
          </span>
          {streamer.notes ? (
            <span className="mt-1 line-clamp-2 block text-xs text-ed-ink-soft" title={streamer.notes}>
              {streamer.notes}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div className="rounded-lg bg-ed-surface px-2.5 py-2">
          <div className="text-[11px] leading-4 text-ed-muted">归属品</div>
          <div
            className="mt-0.5 truncate font-medium text-ed-ink"
            title={productSummary(streamer, products)}
          >
            {productSummary(streamer, products)}
          </div>
        </div>
        <div className="rounded-lg bg-ed-surface px-2.5 py-2">
          <div className="text-[11px] leading-4 text-ed-muted">录用状态</div>
          <div className="mt-1">
            <RosterStatePill streamer={streamer} />
          </div>
        </div>
        <div className="sm:col-span-2">
          <AttentionBadges reasons={reasons} />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ed-border pt-2">
        <div className="flex flex-wrap gap-1">
          <Link
            to={`/streamers/${encodeURIComponent(streamerId(streamer))}`}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <FileText className="h-4 w-4" />
            详情
          </Link>
          <button
            type="button"
            onClick={() => onEdit(streamer)}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-ed-primary transition hover:bg-ed-primary/10"
          >
            <Pencil className="h-4 w-4" />
            编辑
          </button>
        </div>
      </div>
    </article>
  );
}

export function StreamersTable({ streamers, products, onEdit }) {
  return (
    <div className="overflow-hidden rounded-lg border border-ed-border bg-ed-surface shadow-sm">
      <div
        className="overflow-x-auto"
        role="region"
        aria-label="主播表格"
        tabIndex={0}
      >
        <table className="min-w-[780px] w-full text-left text-sm">
          <thead className="bg-ed-surface-soft text-xs text-ed-muted">
            <tr>
              <th className="px-3 py-2 font-medium">主播</th>
              <th className="w-32 px-3 py-2 font-medium">合作阶段</th>
              <th className="w-44 px-3 py-2 font-medium">归属品</th>
              <th className="w-36 whitespace-nowrap px-3 py-2 font-medium">
                录用状态
              </th>
              <th className="w-40 px-3 py-2 font-medium">需处理</th>
              <th className="w-24 px-3 py-2 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ed-border">
            {streamers.map((streamer) => (
              <StreamerTableRow
                key={streamer.id}
                streamer={streamer}
                products={products}
                onEdit={onEdit}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StreamerSelectionList({
  streamers,
  products,
  selectedId,
  onSelect,
  onOpenSection,
  workbench = false,
}) {
  return (
    <div
      role="list"
      aria-label="主播人员清单"
      className={`overflow-hidden bg-ed-surface ${
        workbench ? "rounded-none border-0 shadow-none" : "rounded-lg border border-ed-border shadow-sm"
      }`}
    >
      {workbench && !onOpenSection ? (
        <div className="hidden grid-cols-[minmax(9rem,1fr)_5rem_minmax(9rem,1fr)_7rem_0.75rem] gap-3 border-b border-ed-border bg-ed-surface-soft px-3 py-2 text-xs font-medium text-ed-muted xl:grid">
          <span>主播</span>
          <span>阶段</span>
          <span>归属品</span>
          <span>提示</span>
          <span className="sr-only">当前选择</span>
        </div>
      ) : null}
      {streamers.map((streamer) => {
        const current = String(streamer.id) === String(selectedId || "");
        const reasons = attentionReasons(streamer, products);
        const dateSummary = [
          streamer.trialStartedOn ? `试播 ${streamer.trialStartedOn}` : "",
          streamer.startedOn ? `合作 ${streamer.startedOn}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        if (onOpenSection) return <div key={streamer.id} role="listitem" className="streamer-hr-person" aria-current={current ? 'true' : undefined}>
          <button type="button" className="streamer-hr-person-main" aria-label={`查看${streamer.name}工作量`} onClick={() => onSelect(streamer)}>
            <span className="flex flex-wrap items-center gap-2"><strong className="break-words text-base text-ed-ink">{streamer.name}</strong><StatusBadge streamer={streamer}/></span>
            <span className="mt-1 block text-sm text-ed-ink-soft">{productSummary(streamer, products)}</span>
            {dateSummary && <span className="mt-1 block text-xs text-ed-muted">{dateSummary}</span>}
          </button>
          {reasons.length > 0 && <AttentionBadges reasons={reasons} compact/>}
          <div className="streamer-hr-person-actions">
            <button type="button" className="streamer-hr-button" onClick={() => onSelect(streamer)}>工作量</button>
            <button type="button" className="streamer-hr-button" onClick={() => onOpenSection(streamer, 'history')}>合作历程</button>
            <button type="button" className="streamer-hr-button" onClick={() => onOpenSection(streamer, 'profile')}>档案</button>
          </div>
        </div>;
        return (
          <div key={streamer.id} role="listitem" className="border-b border-ed-border last:border-b-0">
          <button
            type="button"
            aria-current={current ? "true" : undefined}
            onClick={() => onSelect(streamer)}
            className={`flex w-full items-start gap-3 px-3 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ed-primary ${
              current
                ? "bg-ed-primary/10"
                : "bg-ed-surface hover:bg-ed-surface-soft"
            } ${workbench ? "xl:grid xl:grid-cols-[minmax(9rem,1fr)_5rem_minmax(9rem,1fr)_7rem_0.75rem] xl:items-center xl:gap-3" : ""}`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <strong className="truncate text-sm text-ed-ink">{streamer.name}</strong>
                <span className="xl:hidden"><StatusBadge streamer={streamer} /></span>
                {isArchivedStreamer(streamer) ? (
                  <span className="rounded-full bg-ed-surface-soft px-2 py-0.5 text-[11px] font-medium text-ed-muted">
                    已归档
                  </span>
                ) : null}
              </span>
              <span title={productSummary(streamer, products)} className="mt-1 block truncate text-xs text-ed-ink-soft xl:hidden">
                {productSummary(streamer, products)} · {streamerStatusLabel(streamerStage(streamer))}
              </span>
              <span className="mt-1 hidden truncate text-xs text-ed-ink-soft xl:block">
                {streamer.notes || dateSummary || "暂无备注"}
              </span>
              {dateSummary ? (
                <span className="mt-1 block text-[11px] text-ed-muted xl:hidden">
                  {dateSummary}
                </span>
              ) : null}
              {reasons.length ? (
                <span className="mt-1 block xl:hidden">
                  <AttentionBadges reasons={reasons} compact />
                </span>
              ) : null}
            </span>
            {workbench ? (
              <span className="hidden xl:block"><StatusBadge streamer={streamer} /></span>
            ) : null}
            {workbench ? (
              <span title={productSummary(streamer, products)} className="hidden truncate text-sm text-ed-ink-soft xl:block">
                {productSummary(streamer, products)}
              </span>
            ) : null}
            {workbench ? (
              <span className="hidden min-w-0 xl:block"><AttentionBadges reasons={reasons} compact /></span>
            ) : null}
            <span
              className={`mt-1 h-2 w-2 shrink-0 rounded-full xl:mt-0 ${
                current ? "bg-ed-primary" : "bg-transparent"
              }`}
              aria-hidden="true"
            />
          </button>
          </div>
        );
      })}
    </div>
  );
}

function StreamerTableRow({ streamer, products, onEdit }) {
  const savedStatus = streamerStage(streamer);
  const reasons = attentionReasons(streamer, products);

  return (
    <tr className="bg-ed-surface hover:bg-ed-surface-soft">
      <td className="px-3 py-2 align-top">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <strong className="text-ed-ink" title={streamer.name}>
            {streamer.name}
          </strong>
          {isArchivedStreamer(streamer) ? (
            <span className="rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
              已归档
            </span>
          ) : null}
        </div>
        {streamer.notes ? (
          <div className="mt-1 max-w-[18rem] truncate text-xs text-ed-muted" title={streamer.notes}>
            {streamer.notes}
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2 align-top">
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${streamerStatusTone(savedStatus)}`}>
          {streamerStatusLabel(savedStatus)}
        </span>
      </td>
      <td
        className="px-3 py-2 align-top font-medium text-ed-ink"
        title={productSummary(streamer, products)}
      >
        {productSummary(streamer, products)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 align-top">
        <RosterStatePill streamer={streamer} />
      </td>
      <td className="px-3 py-2 align-top">
        <AttentionBadges reasons={reasons} compact />
      </td>
      <td className="px-3 py-2 align-top">
        <div className="flex flex-nowrap gap-1.5 whitespace-nowrap">
          <Link
            to={`/streamers/${encodeURIComponent(streamerId(streamer))}`}
            title="查看详情"
            aria-label={`查看${streamer.name}详情`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <FileText className="h-4 w-4" />
            <span className="sr-only">详情</span>
          </Link>
          <button
            type="button"
            onClick={() => onEdit(streamer)}
            title="编辑档案"
            aria-label={`编辑${streamer.name}档案`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ed-primary transition hover:bg-ed-primary/10"
          >
            <Pencil className="h-4 w-4" />
            <span className="sr-only">编辑</span>
          </button>
        </div>
      </td>
    </tr>
  );
}
