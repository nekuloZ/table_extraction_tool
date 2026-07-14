const TONE_CLASS = {
  success: "bg-ed-success-soft text-ed-success",
  warning: "bg-ed-warning-soft text-ed-warning",
  danger: "bg-ed-danger-soft text-ed-danger",
  info: "bg-ed-info-soft text-ed-info",
  muted: "bg-ed-surface-soft text-ed-muted",
  neutral: "bg-ed-surface-soft text-ed-ink-soft",
};

export function StatusPill({ tone = "neutral", children }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${
        TONE_CLASS[tone] || TONE_CLASS.neutral
      }`}
    >
      {children}
    </span>
  );
}
