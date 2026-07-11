import { useState } from "react";
import { Menu } from "lucide-react";
import { Sidebar } from "./Sidebar";

export function Layout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen flex">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      />

      <main className="flex-1 min-w-0 w-full p-4 md:p-6 overflow-auto">
        {/* Mobile header */}
        <div className="md:hidden flex items-center justify-between mb-4 pb-3 border-b border-ed-border">
          <div className="flex items-center gap-2.5">
            <span
              className="flex items-center justify-center w-8 h-8 rounded-lg text-white font-bold text-base"
              style={{ background: "linear-gradient(135deg, #c45c26, #1f4e79)" }}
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
            onClick={() => setSidebarOpen(true)}
            className="p-2 rounded-md text-ed-ink-soft hover:text-ed-ink hover:bg-ed-surface-soft"
            aria-label="打开导航"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        {import.meta.env.VITE_DEMO_MODE ? (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            演示环境 · 数据为模拟 · 不连接真实后端
          </div>
        ) : null}

        {children}
      </main>
    </div>
  );
}
