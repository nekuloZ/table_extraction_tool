import { ChevronDown } from "lucide-react";

export function FilterSelect({ label, value, onChange, options }) {
  const normalizedOptions = Array.isArray(options) ? options : [];
  const hasOptions = normalizedOptions.length > 0;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-ed-muted">{label}</span>
      <select
        value={hasOptions ? value : ""}
        disabled={!hasOptions}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 rounded-lg border border-ed-border bg-white px-3 text-sm text-ed-ink outline-none focus:border-ed-primary"
      >
        {hasOptions ? (
          normalizedOptions.map((option) => {
            const optionValue =
              typeof option === "string" ? option : option.value || "";
            const optionLabel =
              typeof option === "string" ? option : option.label || option.value;
            return (
              <option key={optionValue} value={optionValue}>
                {optionLabel}
              </option>
            );
          })
        ) : (
          <option value="">暂无可选项</option>
        )}
      </select>
    </label>
  );
}

export function SegmentedControl({ label, value, onChange, options }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-xs font-medium text-ed-muted">{label}</legend>
      <div className="inline-flex h-10 rounded-lg border border-ed-border bg-white p-1">
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              className={`min-w-0 flex-1 rounded-md px-3 text-sm font-medium transition ${
                active
                  ? "bg-ed-ink text-white shadow-sm"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
              }`}
              onClick={() => onChange(option.value)}
            >
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function GranularitySelect({ value, onChange, options }) {
  return (
    <label className="relative inline-flex h-9 items-center rounded-lg bg-ed-ink pl-3 pr-8 text-xs font-medium text-white shadow-sm">
      <span className="sr-only">趋势时间粒度</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="appearance-none bg-transparent pr-1 text-xs font-semibold text-white outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="text-ed-ink">
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-white/80" />
    </label>
  );
}

export function MetricSelect({ value, onChange, options, colorClass, ariaLabel }) {
  const selected = options.find((option) => option.value === value) || options[0];
  return (
    <label className="inline-flex items-center gap-2 rounded-lg border border-ed-border bg-white px-2 py-1.5 text-xs text-ed-ink-soft shadow-sm">
      <span className={`h-2.5 w-2.5 rounded-sm ${colorClass}`} />
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="max-w-[170px] bg-transparent text-xs font-medium text-ed-ink outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="sr-only">{selected.label}</span>
    </label>
  );
}

export function MetricCell({ label, value, subValue, accent }) {
  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface px-3 py-2 shadow-sm">
      <div className="flex items-center gap-1.5 text-xs text-ed-muted">
        {accent && <span className="h-5 w-1 rounded-full bg-ed-primary" />}
        {label}
      </div>
      <div className="mt-1 truncate text-lg font-semibold text-ed-ink">
        {value ?? "-"}
      </div>
      {subValue && (
        <div className="mt-1 truncate text-xs text-ed-ink-soft" title={subValue}>
          {subValue}
        </div>
      )}
    </div>
  );
}

export function StatusBanner({ tone, icon: Icon, children }) {
  const className =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-700"
      : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${className}`}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{children}</span>
      </div>
    </div>
  );
}
