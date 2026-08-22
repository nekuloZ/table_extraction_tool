import { useEffect, useState } from "react";

const toneClasses = {
  error: "border-ed-danger/35 bg-ed-danger-soft text-ed-danger",
  success: "border-ed-success/35 bg-ed-success-soft text-ed-success",
  info: "border-ed-info/30 bg-ed-info-soft text-ed-info",
  warning: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
};

export function TransientToast({ toast, toastKey = toast }) {
  const [visible, setVisible] = useState(Boolean(toast));
  const tone = toast?.tone || toast?.mode || "info";

  useEffect(() => {
    if (!toast) {
      setVisible(false);
      return undefined;
    }
    setVisible(true);
    const timeout = window.setTimeout(
      () => setVisible(false),
      toast.timeoutMs || (tone === "error" ? 5000 : 3500)
    );
    return () => window.clearTimeout(timeout);
  }, [toastKey]);

  if (!toast || !visible) return null;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live="polite"
      className={`fixed right-4 top-20 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border px-4 py-3 text-sm shadow-lg shadow-ed-ink/10 ${
        toneClasses[tone] || toneClasses.info
      }`}
    >
      {toast.message}
    </div>
  );
}
