import { NavLink } from "react-router-dom";

const tabs = [
  { to: "/qianchuan-plans", label: "计划" },
  { to: "/qianchuan-materials", label: "素材数据" },
];

export function QianchuanModuleTabs() {
  return (
    <nav
      aria-label="巨量数据视图"
      className="border-b border-ed-border"
      role="tablist"
    >
      <div className="flex items-center gap-5">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.to === "/qianchuan-plans"}
            role="tab"
            className={({ isActive }) =>
              [
                "relative px-1 pb-2.5 text-sm font-semibold no-underline transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2",
                isActive
                  ? "text-ed-primary after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-ed-primary"
                  : "text-ed-muted hover:text-ed-ink",
              ].join(" ")
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
