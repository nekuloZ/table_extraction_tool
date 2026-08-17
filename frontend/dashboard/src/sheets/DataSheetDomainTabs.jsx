import { NavLink } from "react-router-dom";

const domains = [
  { to: "/live-data", label: "直播数据" },
  { to: "/qianchuan-data", label: "千川数据" },
];

function destination(path, businessDate) {
  return businessDate ? `${path}?date=${encodeURIComponent(businessDate)}` : path;
}

export function DataSheetDomainTabs({ businessDate }) {
  return (
    <nav aria-label="数据单类型" className="mb-2 w-fit rounded-lg border border-ed-border bg-ed-surface-soft p-1">
      <div className="flex items-center gap-1">
        {domains.map((domain) => (
          <NavLink
            key={domain.to}
            to={destination(domain.to, businessDate)}
            end
            className={({ isActive }) => [
              "inline-flex min-h-9 items-center rounded-md px-3.5 text-sm font-bold no-underline transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-background",
              isActive
                ? "bg-ed-ink text-ed-surface shadow-sm"
                : "text-ed-muted hover:bg-ed-surface hover:text-ed-ink",
            ].join(" ")}
          >
            {domain.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
