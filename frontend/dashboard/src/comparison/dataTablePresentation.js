const OPERATING_LEDGER_ID = "operating-ledger";

// Presentation stays separate from DataTable mechanics. A page must opt in;
// callers that omit `presentation` retain the established generic table UI.
export const OPERATING_LEDGER_PRESENTATION = Object.freeze({
  id: OPERATING_LEDGER_ID,
  container:
    "relative rounded-b-lg border border-ed-border bg-ed-surface shadow-none",
  empty:
    "rounded-lg border border-ed-border bg-ed-surface p-8 text-center text-sm text-ed-muted",
  scrollArea: "overflow-x-auto border-0",
  table: "w-full table-fixed border-collapse text-sm",
  header: "bg-ed-surface-soft",
  headerCell:
    "box-border h-10 border-b border-r border-ed-border px-3 py-0 align-middle whitespace-nowrap text-[11px] font-semibold leading-tight text-ed-ink-soft last:border-r-0",
  headerContent: "flex h-full min-h-10 w-full items-center gap-1 whitespace-nowrap leading-none",
  sortIcon: "h-3 w-3",
  row:
    "group border-b border-ed-border bg-ed-surface hover:bg-ed-surface-soft/50",
  cell:
    "border-r border-ed-border px-3 py-2 text-[13px] leading-tight text-ed-ink last:border-r-0",
  expandedRow: "border-b border-ed-border bg-ed-surface-soft/40 last:border-b-0",
  evidence: Object.freeze({
    section: "border-t border-ed-border bg-ed-surface-soft/45 px-3 py-2",
    scrollArea: "overflow-x-auto rounded-md border border-ed-border bg-ed-surface",
    table: "w-full min-w-[1285px] table-fixed border-collapse text-xs",
    header: "bg-ed-surface-soft",
    headerCell:
      "box-border h-10 border-b border-r border-ed-border px-3 py-0 align-middle text-[11px] font-semibold leading-tight text-ed-ink-soft last:border-r-0",
    row:
      "border-b border-ed-border bg-ed-surface hover:bg-ed-surface-soft/60",
    cell: "border-r border-ed-border px-3 py-2 last:border-r-0",
  }),
});

const PRESENTATIONS = Object.freeze({
  [OPERATING_LEDGER_ID]: OPERATING_LEDGER_PRESENTATION,
});

export function resolveDataTablePresentation(presentation) {
  if (typeof presentation !== "string") return null;
  return PRESENTATIONS[presentation] || null;
}
