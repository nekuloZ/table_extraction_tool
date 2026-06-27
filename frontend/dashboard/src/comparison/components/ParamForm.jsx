import { ROLE_FILTERS } from "../constants";
import { addDays } from "../utils";

export default function ParamForm({ role, params, scheduleOptions, onChange }) {
  const fields = ROLE_FILTERS[role] || [];

  const buildSelectOptions = (field) => {
    const options = [];
    if (!field.required && field.id !== "accountName") {
      options.push({ value: "", label: `全部${field.label}` });
    }
    if (field.id === "roomName") {
      for (const name of scheduleOptions.rooms || []) {
        options.push({ value: name, label: name });
      }
    } else if (field.id === "hostName") {
      for (const name of scheduleOptions.streamers || []) {
        options.push({ value: name, label: name });
      }
    } else if (field.id === "accountName") {
      options.push(
        { value: "", label: "全部账号" },
        { value: "大号", label: "大号" },
        { value: "小号", label: "小号" }
      );
    }
    return options;
  };

  return (
    <div className="flex flex-nowrap items-end gap-3 overflow-x-auto pb-1">
      {fields.map((field) => {
        const value = params[field.id] ?? "";
        if (field.type === "date") {
          return (
            <div key={field.id} className="flex flex-col gap-1 min-w-[10.5rem]">
              <label
                htmlFor={`param-${field.id}`}
                className="text-xs font-medium text-ed-muted"
              >
                {field.label}
              </label>
              <div className="flex items-center rounded-lg border border-ed-border bg-ed-surface shadow-sm">
                <button
                  type="button"
                  aria-label="前一天"
                  onClick={() => onChange(field.id, addDays(value, -1))}
                  className="px-2 py-1.5 text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft rounded-l-lg transition-colors"
                >
                  ‹
                </button>
                <input
                  id={`param-${field.id}`}
                  type="date"
                  required={field.required}
                  value={value}
                  onChange={(e) => onChange(field.id, e.target.value)}
                  className="border-x border-ed-border bg-transparent px-2 py-1.5 text-sm outline-none w-[7.5rem]"
                />
                <button
                  type="button"
                  aria-label="后一天"
                  onClick={() => onChange(field.id, addDays(value, 1))}
                  className="px-2 py-1.5 text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft rounded-r-lg transition-colors"
                >
                  ›
                </button>
              </div>
            </div>
          );
        }

        if (field.type === "select") {
          const options = buildSelectOptions(field);
          return (
            <div key={field.id} className="flex flex-col gap-1 min-w-[8.5rem]">
              <label
                htmlFor={`param-${field.id}`}
                className="text-xs font-medium text-ed-muted"
              >
                {field.label}
              </label>
              <select
                id={`param-${field.id}`}
                value={value}
                onChange={(e) => onChange(field.id, e.target.value)}
                className="rounded-lg border border-ed-border bg-ed-surface px-2.5 py-1.5 text-sm shadow-sm outline-none focus:border-ed-primary focus:ring-1 focus:ring-ed-primary w-full"
              >
                {options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
