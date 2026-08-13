import { LayoutGrid, Table2 } from "lucide-react";

export function SummaryTile({ icon: Icon, label, value, detail }) {
  return (
    <div className="rounded-lg border border-ed-border bg-ed-surface p-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-ed-muted">{label}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ed-ink">
            {value}
          </p>
          <p className="mt-1 text-xs text-ed-ink-soft">{detail}</p>
        </div>
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-ed-surface-soft text-ed-primary">
          <Icon className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

export function FilterGroup({ label, children, verticalAtWide = false }) {
  return (
    <div
      className={`flex flex-col gap-2 md:flex-row md:items-center ${
        verticalAtWide ? "xl:flex-col xl:items-stretch" : ""
      }`}
    >
      <span
        className={`w-20 shrink-0 text-xs font-medium text-ed-muted ${
          verticalAtWide ? "xl:w-auto" : ""
        }`}
      >
        {label}
      </span>
      <div
        className={`flex min-w-0 flex-wrap gap-2 ${
          verticalAtWide ? "xl:flex-col xl:items-start" : ""
        }`}
      >
        {children}
      </div>
    </div>
  );
}

export function FilterButton({ active, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-8 rounded-full border px-3 text-sm transition ${
        active
          ? "border-ed-primary bg-ed-primary text-ed-surface"
          : "border-ed-border bg-ed-surface text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
      }`}
    >
      {label}
    </button>
  );
}

export function FilterSelect({ value, onChange, options, ariaLabel }) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={ariaLabel}
      className="h-8 min-w-36 rounded-full border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink-soft outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function ViewModeToggle({ viewMode, onChange }) {
  return (
    <div className="flex w-full items-center gap-1 rounded-lg border border-ed-border bg-ed-surface p-1 2xl:w-auto">
      <ViewModeButton
        active={viewMode === "gallery"}
        icon={LayoutGrid}
        label="花名册"
        onClick={() => onChange("gallery")}
      />
      <ViewModeButton
        active={viewMode === "table"}
        icon={Table2}
        label="表格"
        onClick={() => onChange("table")}
      />
    </div>
  );
}

function ViewModeButton({ active, icon: Icon, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium transition 2xl:flex-none ${
        active
          ? "bg-ed-primary text-ed-surface shadow-sm"
          : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}
