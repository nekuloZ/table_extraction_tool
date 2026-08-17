import { useCallback, useMemo, useRef, useState } from "react";
import { Menu } from "lucide-react";
import useTheme from "../hooks/useTheme";
import useDailyDataAttention from "../hooks/useDailyDataAttention";
import { useDataSheetPendingMessages } from "../hooks/useDataSheetPendingMessages";
import { Sidebar, useSidebarCollapse } from "./Sidebar";
import { PendingMessageBubble } from "./PendingMessageBubble";

export function Layout({ children, pendingMessages = [] }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { collapsed: sidebarCollapsed, toggleCollapsed } = useSidebarCollapse();
  const { theme, toggleTheme } = useTheme();
  const dailyDataAttention = useDailyDataAttention();
  const { messages: dataSheetPendingMessages } = useDataSheetPendingMessages();
  const allPendingMessages = useMemo(
    () => [...pendingMessages, ...dataSheetPendingMessages],
    [dataSheetPendingMessages, pendingMessages]
  );
  const menuButtonRef = useRef(null);

  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const openSidebar = useCallback(() => setSidebarOpen(true), []);

  return (
    <>
      <a href="#main-content" className="skip-link">
        跳转到主要内容
      </a>
      <div className="min-h-screen flex bg-ed-background text-ed-ink">
      <Sidebar
        open={sidebarOpen}
        onClose={closeSidebar}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleCollapsed}
        theme={theme}
        toggleTheme={toggleTheme}
        menuButtonRef={menuButtonRef}
        dailyDataAttention={dailyDataAttention}
      />

      <main
        id="main-content"
        tabIndex="-1"
        className="flex-1 min-w-0 w-full p-3 md:p-5 overflow-auto"
      >
        {/* Mobile header */}
        <div className="md:hidden flex items-center justify-between mb-4 pb-3 border-b border-ed-border">
          <div className="flex items-center gap-2.5">
            <span
              className="flex items-center justify-center w-8 h-8 rounded-lg bg-ed-primary text-ed-background font-bold text-base"
              aria-hidden="true"
            >
              播
            </span>
            <span className="font-serif text-base font-semibold text-ed-ink">
              直播工作台
            </span>
          </div>
          <button
            type="button"
            ref={menuButtonRef}
            onClick={openSidebar}
            className="p-2 rounded-md text-ed-ink-soft hover:text-ed-ink hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-background"
            aria-label="打开导航" aria-expanded={sidebarOpen} aria-controls="workbench-sidebar"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {import.meta.env.VITE_DEMO_MODE ? (
          <div className="mb-4 rounded-lg border border-ed-warning/40 bg-ed-warning-soft px-4 py-2 text-sm text-ed-warning">
            演示环境 · 数据为模拟 · 不连接真实后端
          </div>
        ) : null}

        {children}
      </main>
      </div>
      <PendingMessageBubble messages={allPendingMessages} />
    </>
  );
}
