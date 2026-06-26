import { NavLink } from "react-router-dom";
import {
  CalendarDays,
  Users,
  BarChart3,
  ArrowLeftRight,
  Radio,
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
  { to: "/live-comparison", label: "数据对比", icon: ArrowLeftRight },
];

export function Sidebar() {
  return (
    <aside className="w-60 shrink-0 border-r border-ed-border bg-ed-surface h-screen sticky top-0 flex flex-col">
      <a
        to="/live-data"
        className="flex items-center gap-3 px-5 py-4 border-b border-ed-border no-underline text-ed-ink"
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

      <nav className="flex-1 px-3 py-4" aria-label="直播模块导航">
        <span className="block px-3 mb-2 text-xs font-semibold tracking-wide text-ed-muted uppercase">
          直播模块
        </span>
        <ul className="space-y-1">
          {navItems.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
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
    </aside>
  );
}
