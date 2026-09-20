import { StatusPill } from "@/components/StatusPill";

export function SheetDetailHeader({
  timeLabel,
  status,
  readOnlyStatus = null,
  title,
  context,
  navigation = null,
  actions = null,
  evidenceStatus = null,
}) {
  return (
    <header className="flex min-w-0 flex-col gap-3 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-ed-primary">{timeLabel}</span>
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
          {readOnlyStatus ? <StatusPill tone="warning">{readOnlyStatus}</StatusPill> : null}
          {evidenceStatus}
        </div>
        <h2 className="text-xl font-bold text-ed-ink md:text-2xl">{title}</h2>
        <p className="mt-1 text-sm text-ed-muted">{context}</p>
      </div>

      {navigation || actions ? (
        <div className="flex w-full flex-col gap-2 border-t border-ed-border pt-2.5 md:w-auto md:flex-row md:items-center md:border-0 md:pt-0">
          {navigation ? <div className="w-full md:w-auto">{navigation}</div> : null}
          {actions ? <div className="w-full md:w-auto">{actions}</div> : null}
        </div>
      ) : null}
    </header>
  );
}
