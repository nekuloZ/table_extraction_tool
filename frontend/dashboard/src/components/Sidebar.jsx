import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  CalendarDays,
  Users,
  BarChart3,
  TrendingUp,
  ArrowLeftRight,
  Film,
  Telescope,
  Monitor,
  X,
  PanelLeft,
  PanelRight,
  Sun,
  Moon,
} from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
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
    items: [
      { to: "/schedule", label: "直播排班", icon: CalendarDays },
      { to: "/streamers", label: "主播管理", icon: Users },
    ],
  },
  {
    label: "数据中心",
    items: [
      { to: "/live-data", label: "直播数据", icon: BarChart3 },
      { to: "/qianchuan-data", label: "千川数据", icon: TrendingUp },
      { to: "/qianchuan-materials", label: "素材数据", icon: Film },
      { to: "/competitors", label: "同行对比", icon: Telescope },
      { to: "/browser-sessions", label: "设备授权", icon: Monitor },
    ],
  },
  {
    items: [{ to: "/live-comparison", label: "数据对比", icon: ArrowLeftRight }],
  },
];

export function Sidebar({
  open,
  onClose,
  collapsed,
  onToggleCollapse,
  theme,
  toggleTheme,
  menuButtonRef,
}) {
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
        ref={drawerRef} id="workbench-sidebar" role={open ? "dialog" : undefined} aria-modal={open ? "true" : undefined} aria-label="导航菜单"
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
            "flex border-b border-ed-border",
            collapsed
              ? "flex-col items-center px-2 py-3"
              : "items-center justify-between px-5 py-4"
          )}
        >
          <a
            href="/live-data" aria-label="直播工作台"
            className={cn(
              "flex items-center no-underline text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface",
              collapsed ? "justify-center" : "gap-3"
            )}
          >
            <span
              className="flex shrink-0 items-center justify-center w-10 h-10 rounded-lg bg-ed-primary text-ed-background font-bold text-xl"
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
          </a>

          {collapsed ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden md:flex mt-2 p-1.5 rounded-md text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface"
              aria-label="展开导航"
            >
              <PanelRight className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden md:block p-1.5 rounded-md text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface"
              aria-label="收起导航"
            >
              <PanelLeft className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            className="md:hidden p-1.5 rounded-md text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface"
            aria-label="关闭导航"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4" aria-label="直播模块导航">
          <span
            className={cn(
              "block px-3 mb-2 text-xs font-semibold tracking-wide text-ed-muted uppercase",
              collapsed && "sr-only"
            )}
          >
            直播模块
          </span>
          <ul className="space-y-2">
            {navSections.map((section, sectionIndex) => (
              <li key={section.label || `section-${sectionIndex}`}>
                {section.label && (
                  <span
                    className={cn(
                      "block px-3 pb-1 pt-2 text-[11px] font-semibold text-ed-muted",
                      collapsed && "sr-only"
                    )}
                  >
                    {section.label}
                  </span>
                )}
                <ul
                  className={cn(
                    "space-y-1",
                    section.label && !collapsed && "border-l border-ed-border/80 pl-2"
                  )}
                >
                  {section.items.map((item) => (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        onClick={handleNavigate}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            "flex items-center rounded-md border border-transparent text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface",
                            collapsed
                              ? "justify-center px-2 py-2.5"
                              : cn("gap-3 px-3 py-2.5", section.label && "text-[13px]"),
                            isActive
                              ? "border border-ed-primary/15 bg-ed-primary/10 text-ed-primary"
                              : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
                          )
                        }
                      >
                        <item.icon className="w-4 h-4" aria-hidden="true" />
                        {!collapsed && <span>{item.label}</span>}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </nav>

        <div
          className={cn(
            "border-t border-ed-border p-4 text-xs text-ed-muted",
            collapsed && "sr-only"
          )}
        >
          直播数据对比 v1.0
        </div>

        <div
          className={cn(
            "border-t border-ed-border p-3",
            collapsed ? "flex justify-center" : "flex justify-end"
          )}
        >
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-surface"
            aria-label={theme === "dark" ? "切换为浅色主题" : "切换为深色主题"}
            title={theme === "dark" ? "切换为浅色主题" : "切换为深色主题"}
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
