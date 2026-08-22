const toneClasses = {
  error: "border-ed-danger/35 bg-ed-danger-soft text-ed-danger",
  success: "border-ed-success/35 bg-ed-success-soft text-ed-success",
  info: "border-ed-info/30 bg-ed-info-soft text-ed-info",
  warning: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
};

export function StatusBanner({ tone, icon: Icon, children, role, className }) {
  return (
    <div
      role={role || (tone === "error" ? "alert" : "status")}
      className={`rounded-lg border px-4 py-3 text-sm ${toneClasses[tone] || toneClasses.info}${className ? ` ${className}` : ""}`}
    >
      <div className="flex items-start gap-2">
        {Icon ? <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : null}
        <span>{children}</span>
      </div>
    </div>
  );
}
