import { ROLES } from "../constants";

export default function RoleTabs({ currentRole, onSelect }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-ed-border bg-ed-surface p-1 shadow-sm">
      {ROLES.map((role) => {
        const isActive = role.id === currentRole;
        return (
          <button
            key={role.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(role.id)}
            className={[
              "relative px-3 py-2 text-sm font-medium transition-colors rounded-lg",
              isActive
                ? "bg-ed-primary text-white shadow-sm"
                : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink",
            ].join(" ")}
          >
            {role.label}
            <span
              className={[
                "ml-1 text-xs hidden sm:inline",
                isActive ? "text-white/80" : "text-ed-muted",
              ].join(" ")}
            >
              {role.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
