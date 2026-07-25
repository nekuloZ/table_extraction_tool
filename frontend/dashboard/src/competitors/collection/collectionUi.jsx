// 同行采集工作台的共享展示组件与工具（设计 §8 三工作面复用同一套 ed-* 视觉）。
export const COLLECTION_INPUT_CLASS =
  "mt-2 h-10 w-full rounded-lg border border-ed-border bg-ed-background px-3 text-sm text-ed-ink outline-none focus:border-ed-focus";

export function formatCollectionTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function SectionTitle({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col gap-3 border-b border-ed-border pb-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ed-primary-soft text-ed-primary">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-base font-bold text-ed-ink">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-ed-muted">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

export function EmptyPanel({ title, description, action }) {
  return (
    <div className="rounded-xl border border-dashed border-ed-border bg-ed-surface px-5 py-8 text-center">
      <p className="font-semibold text-ed-ink">{title}</p>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-ed-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function SecondaryButton({ children, ...props }) {
  return <button type="button" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-60" {...props}>{children}</button>;
}

export function PrimaryButton({ children, ...props }) {
  return <button type="button" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60" {...props}>{children}</button>;
}

export function FieldLabel({ children, required = false }) {
  return <label className="block text-sm font-semibold text-ed-ink">{children}{required ? <span className="ml-1 text-ed-danger">*</span> : null}</label>;
}

export function FieldHint({ children }) {
  return <p className="mt-1 text-xs leading-5 text-ed-muted">{children}</p>;
}
