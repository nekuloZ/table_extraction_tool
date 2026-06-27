import { NavLink } from "react-router-dom";
import {
  CalendarDays,
  Users,
  BarChart3,
  TrendingUp,
  ArrowLeftRight,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const navItems = [
  { to: "/schedule", label: "直播排班", icon: CalendarDays },
  { to: "/streamers", label: "主播管理", icon: Users },
  { to: "/live-data", label: "直播数据", icon: BarChart3 },
  { to: "/qianchuan-data", label: "千川数据", icon: TrendingUp },
  { to: "/live-comparison", label: "数据对比", icon: ArrowLeftRight },
];

export function Sidebar({ open, onClose }) {
  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed left-0 top-0 z-50 h-screen w-60 shrink-0 border-r border-ed-border bg-ed-surface flex flex-col",
          "transition-transform duration-200 ease-out",
          open ? "translate-x-0" : "-translate-x-full",
          "md:translate-x-0 md:static md:block"
        )}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-ed-border">
          <a
            href="/live-data"
            className="flex items-center gap-3 no-underline text-ed-ink"
          >
            <span
              className="flex items-center justify-center w-10 h-10 rounded-lg text-white font-bold text-xl"
              style={{ background: "linear-gradient(135deg, #c45c26, #1f4e79)" }}
              aria-hidden="true"
            >
              播
            </span>
            <span className="leading-tight">
              <strong className="block text-sm">直播工作台</strong>
              <small className="text-xs text-ed-muted">运营与数据</small>
            </span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1.5 rounded-md text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft"
            aria-label="关闭导航"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4" aria-label="直播模块导航">
          <span className="block px-3 mb-2 text-xs font-semibold tracking-wide text-ed-muted uppercase">
            直播模块
          </span>
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={onClose}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors",
                      isActive
                        ? "bg-ed-primary/10 text-ed-primary"
                        : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
                    )
                  }
                >
                  <item.icon className="w-4 h-4" aria-hidden="true" />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="border-t border-ed-border p-4 text-xs text-ed-muted">
          直播数据对比 v1.0
        </div>
      </aside>
    </>
  );
}
