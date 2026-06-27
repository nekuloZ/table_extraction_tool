import { ROLE_FILTERS } from "../constants";
import { addDays } from "../utils";

const DATE_RANGE_TYPE_OPTIONS = [
  { value: "single", label: "单日" },
  { value: "last7", label: "近7天" },
  { value: "last30", label: "近30天" },
  { value: "custom", label: "自定义" },
];

export default function ParamForm({ role, params, scheduleOptions, onChange }) {
  const fields = ROLE_FILTERS[role] || [];
  const dateRangeType = params.dateRangeType || "single";
  const hasDateRangeType = fields.some((f) => f.id === "dateRangeType");
  const showCustomRange = hasDateRangeType && dateRangeType === "custom";

  const buildSelectOptions = (field) => {
    const options = [];
    if (field.id === "dateRangeType") {
      return DATE_RANGE_TYPE_OPTIONS;
    }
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

  const isDateFieldVisible = (field) => {
    if (field.type !== "date") return true;
    if (!hasDateRangeType) return true;
    if (field.id === "date") return dateRangeType !== "custom";
    return showCustomRange;
  };

  const getDateLabel = (field) => {
    if (hasDateRangeType && field.id === "date" && dateRangeType !== "single") {
      return "结束日期";
    }
    return field.label;
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-end gap-4">
      {fields.map((field) => {
        const value = params[field.id] ?? "";
        if (!isDateFieldVisible(field)) return null;

        if (field.type === "date") {
          return (
            <div key={field.id} className="flex flex-col gap-1.5 min-w-0 lg:min-w-[200px]">
              <label
                htmlFor={`param-${field.id}`}
                className="text-xs font-medium text-ed-muted"
              >
                {getDateLabel(field)}
              </label>
              <div className="flex items-center rounded-lg border border-ed-border bg-ed-surface shadow-sm">
                <button
                  type="button"
                  aria-label="前一天"
                  onClick={() => onChange(field.id, addDays(value, -1))}
                  className="px-2.5 py-2 text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft rounded-l-lg transition-colors"
                >
                  ‹
                </button>
                <input
                  id={`param-${field.id}`}
                  type="date"
                  required={field.required || (field.id !== "date" && showCustomRange)}
                  value={value}
                  onChange={(e) => onChange(field.id, e.target.value)}
                  className="flex-1 min-w-0 border-x border-ed-border bg-transparent px-2.5 py-2 text-sm outline-none"
                />
                <button
                  type="button"
                  aria-label="后一天"
                  onClick={() => onChange(field.id, addDays(value, 1))}
                  className="px-2.5 py-2 text-ed-muted hover:text-ed-ink hover:bg-ed-surface-soft rounded-r-lg transition-colors"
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
            <div key={field.id} className="flex flex-col gap-1.5 min-w-0 lg:min-w-[160px]">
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
                className="w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm shadow-sm outline-none focus:border-ed-primary focus:ring-1 focus:ring-ed-primary"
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
