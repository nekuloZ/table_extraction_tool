import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  CalendarDays,
  Users,
  BarChart3,
  ArrowLeftRight,
  Megaphone,
  Telescope,
  Monitor,
  MessageSquareText,
  X,
  PanelLeft,
  PanelRight,
  Sun,
  Moon,
  LogOut,
} from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { employeeAuthEnabled } from "../auth/employeeFetch";
import { loginDestination } from "../auth/employeeSession";
import {
  createDrawerInteractionController,
  focusMainAfterNavigation,
  shouldHandleNavigationClick,
  getInitialSidebarCollapsed,
  getViewport,
  getSidebarStorage,
  readSidebarCollapsed,
  saveSidebarCollapsed,
} from "./sidebarState";

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function useSidebarCollapse() {
  const [collapsed, setCollapsed] = useState(() =>
    getInitialSidebarCollapsed({
      width: window.innerWidth,
      storage: getSidebarStorage(window),
    })
  );
  const viewportRef = useRef(getViewport(window.innerWidth));

  useEffect(() => {
    const handleResize = () => {
      const nextViewport = getViewport(window.innerWidth);
      if (nextViewport === viewportRef.current) return;

      viewportRef.current = nextViewport;
      setCollapsed(
        nextViewport === "tablet"
          ? true
          : nextViewport === "desktop"
            ? readSidebarCollapsed(getSidebarStorage(window))
            : false
      );
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const nextCollapsed = !current;
      saveSidebarCollapsed(getSidebarStorage(window), nextCollapsed);
      return nextCollapsed;
    });
  }, []);

  return { collapsed, toggleCollapsed };
}

const navSections = [
  {
    label: "运营",
    items: [
      { to: "/schedule", label: "直播排班", icon: CalendarDays },
      { to: "/streamers", label: "主播管理", icon: Users },
    ],
  },
  {
    label: "数据中心",
    items: [
      { to: "/live-data", label: "直播数据", icon: BarChart3, attentionKey: "live" },
      {
        to: "/qianchuan-plans",
        label: "巨量数据",
        icon: Megaphone,
        activePrefixes: ["/qianchuan-plans", "/qianchuan-materials"],
      },
    ],
  },
  {
    label: "分析",
    items: [
      { to: "/comment-analysis", label: "评论分析", icon: MessageSquareText },
      { to: "/live-comparison", label: "直播对比", icon: ArrowLeftRight },
      { to: "/streamer-comparison", label: "主播表现", icon: Users },
      { to: "/competitors", label: "同行对比", icon: Telescope },
    ],
  },
  {
    label: "系统",
    items: [
      { to: "/browser-sessions", label: "电脑授权", icon: Monitor },
    ],
  },
];

const visibleNavSections = navSections;

export function Sidebar({
  open,
  onClose,
  collapsed,
  onToggleCollapse,
  theme,
  toggleTheme,
  menuButtonRef,
  dailyDataAttention,
}) {
  const location = useLocation();
  const drawerRef = useRef(null);
  const returnFocus = useCallback(
    () => menuButtonRef.current?.focus(),
    [menuButtonRef]
  );
  const handleClose = useCallback(() => {
    onClose();
    if (open) returnFocus();
  }, [onClose, open, returnFocus]);

  const handleNavigate = useCallback((event) => {
    if (!shouldHandleNavigationClick(event)) return;
    onClose();
    focusMainAfterNavigation({ window, document });
  }, [onClose]);

  useEffect(() => {
    if (!open || !drawerRef.current) return undefined;

    const controller = createDrawerInteractionController({
      window,
      document,
      drawer: drawerRef.current,
      onClose,
      returnFocus,
    });
    controller.setup();
    return controller.cleanup;
  }, [onClose, open, returnFocus]);

  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={handleClose}
          aria-hidden="true"
        />
      )}

      <aside
        ref={drawerRef}
        id="workbench-sidebar"
        role={open ? "dialog" : undefined}
        aria-modal={open ? "true" : undefined}
        aria-label="导航菜单"
        className={cn(
          "fixed left-0 top-0 z-50 h-[100dvh] shrink-0 border-r border-ed-border bg-ed-surface flex flex-col",
          "transition-all duration-200 ease-out",
          collapsed ? "w-60 md:w-16" : "w-60",
          open ? "visible pointer-events-auto translate-x-0" : "invisible pointer-events-none -translate-x-full",
          "md:visible md:pointer-events-auto md:translate-x-0 md:flex",
          "md:sticky md:top-0"
        )}
      >
        <div
          className={cn(
            "flex min-h-16 shrink-0 items-center border-b border-ed-border",
            collapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <NavLink
            to="/schedule"
            onClick={handleNavigate}
            aria-label="直播工作台"
            className={cn(
              "flex items-center no-underline text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface",
              collapsed ? "justify-center" : "gap-3"
            )}
          >
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ed-primary text-ed-background text-xl font-bold"
              aria-hidden="true"
            >
              播
            </span>
            {!collapsed && (
              <span className="leading-tight">
                <strong className="block text-sm">直播工作台</strong>
                <small className="text-xs text-ed-muted">运营与数据</small>
              </span>
            )}
          </NavLink>

          <button
            type="button"
            onClick={handleClose}
            className="flex h-11 w-11 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface md:hidden"
            aria-label="关闭导航"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav
          className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3"
          aria-label="直播模块导航"
        >
          <ul className="space-y-4">
            {visibleNavSections.map((section) => (
              <li key={section.label}>
                <span
                  className={cn(
                    "block px-2.5 pb-1 text-[11px] font-semibold text-ed-muted",
                    collapsed && "sr-only"
                  )}
                >
                  {section.label}
                </span>
                <ul
                  className="space-y-1"
                  aria-label={collapsed ? section.label : undefined}
                >
                  {section.items.map((item) => {
                    const itemAttention = item.attentionKey
                      ? dailyDataAttention?.[item.attentionKey]
                      : null;

                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          onClick={handleNavigate}
                          aria-label={collapsed ? item.label : undefined}
                          title={collapsed ? item.label : undefined}
                          className={({ isActive }) => {
                            const active =
                              isActive ||
                              item.activePrefixes?.some((prefix) =>
                                location.pathname.startsWith(prefix)
                              );
                            return cn(
                              "relative flex min-h-10 items-center rounded-md border border-transparent text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface",
                              collapsed
                                ? "justify-center px-2"
                                : "gap-3 px-2.5",
                              active
                                ? "border-ed-primary/20 bg-ed-primary/10 text-ed-primary before:absolute before:bottom-2 before:left-0 before:top-2 before:w-0.5 before:rounded-full before:bg-ed-primary"
                                : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
                            );
                          }}
                        >
                          <item.icon
                            className="h-[18px] w-[18px] shrink-0"
                            aria-hidden="true"
                          />
                          {!collapsed && <span>{item.label}</span>}
                          {itemAttention?.needsAttention ? (
                            <span
                              role="status"
                              aria-label={itemAttention.label}
                              title={itemAttention.label}
                              className={cn(
                                "absolute rounded-full bg-ed-danger ring-2 ring-ed-surface",
                                collapsed
                                  ? "right-1 top-1 h-2.5 w-2.5"
                                  : "right-2 top-2 h-2.5 w-2.5"
                              )}
                            />
                          ) : null}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </nav>

        <div
          className={cn(
            "flex shrink-0 border-t border-ed-border p-2",
            collapsed
              ? "flex-col items-center gap-1"
              : "items-center justify-end gap-1"
          )}
        >
          {employeeAuthEnabled() && (
            <a
              href={'/login?' + new URLSearchParams({ returnPath: loginDestination(location.pathname + location.search + location.hash) })}
              className="flex h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
              aria-label="登录与退出"
              title="登录与退出"
            >
              <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="whitespace-nowrap">登录与退出</span>}
            </a>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface md:flex"
            aria-label={collapsed ? "展开导航" : "收起导航"}
            title={collapsed ? "展开导航" : "收起导航"}
          >
            {collapsed ? (
              <PanelRight className="h-5 w-5" aria-hidden="true" />
            ) : (
              <PanelLeft className="h-5 w-5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface"
            aria-label={
              theme === "dark" ? "切换为浅色主题" : "切换为深色主题"
            }
            title={
              theme === "dark" ? "切换为浅色主题" : "切换为深色主题"
            }
          >
            {theme === "dark" ? (
              <Sun className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Moon className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
