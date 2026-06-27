import { ROLE_FILTERS } from "./constants";

export function shanghaiDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

export function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function dateRange(start, end) {
  const dates = [];
  let current = start;
  while (current <= end) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function getDefaultParams(role) {
  const today = shanghaiDate();
  if (role === "boss") {
    return {
      dateRangeType: "single",
      date: addDays(today, -1),
      startDate: "",
      endDate: "",
      roomName: "",
    };
  }
  return {
    dateRangeType: "last7",
    date: today,
    startDate: "",
    endDate: "",
    roomName: "",
    hostName: "",
    accountName: "",
  };
}

export function buildRoleParams(role, raw = new URLSearchParams()) {
  const defaults = getDefaultParams(role);
  const filters = ROLE_FILTERS[role];
  const params = {};
  for (const field of filters) {
    const value = raw.get?.(field.id);
    if (value !== undefined && value !== null && value !== "") {
      params[field.id] = String(value);
    } else {
      params[field.id] = defaults[field.id] ?? "";
    }
  }
  return params;
}
