import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const NAV_LINKS = [
  { href: "/schedule", label: "排班管理" },
  { href: "/streamers", label: "主播管理" },
  { href: "/live-data", label: "直播数据" },
  { href: "/live-comparison", label: "数据对比" },
];

export default function Sidebar() {
  const pathname = window.location.pathname;

  return (
    <aside className="fixed left-0 top-0 z-40 flex h-screen w-[220px] flex-col border-r border-ed-border bg-ed-surface">
      <div className="flex h-16 items-center border-b border-ed-border px-5">
        <div className="flex flex-col">
          <span className="text-lg font-semibold leading-tight text-ed-ink">
            直播工作台
          </span>
          <span className="text-xs text-ed-muted">运营与数据</span>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {NAV_LINKS.map((link) => {
          const isActive =
            link.href === "/live-comparison"
              ? pathname === "/live-comparison" || pathname.startsWith("/live-comparison/")
              : pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <a
              key={link.href}
              href={link.href}
              className={cn(
                "block rounded-lg border border-transparent px-3 py-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-ed-primary/15 bg-ed-primary/10 text-ed-primary"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
              )}
            >
              {link.label}
            </a>
          );
        })}
      </nav>

      <div className="border-t border-ed-border p-4 text-xs text-ed-muted">
        直播数据对比 v1.0
      </div>
    </aside>
  );
}
