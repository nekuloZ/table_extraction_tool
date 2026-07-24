export const DAY_MINUTES = 1440;

export function shanghaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

export function shanghaiMinuteOfDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return (Number(values.hour) % 24) * 60 + Number(values.minute);
}

export function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthStart(value) {
  const date = new Date(`${value}T12:00:00Z`);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export function addMonths(value, months) {
  const date = new Date(`${monthStart(value)}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

export function tomorrowShanghaiDate(date = new Date()) {
  return addDays(shanghaiDate(date), 1);
}

export function daysBetween(startDate, endDate) {
  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function minuteLabel(value, { compact = false } = {}) {
  const minute = Number(value);
  const day = Math.floor(minute / DAY_MINUTES);
  const withinDay = minute % DAY_MINUTES;
  const hour = Math.floor(withinDay / 60);
  const minutes = withinDay % 60;
  const time = `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  if (!day) return time;
  return compact ? `次日 ${time}` : `次日 ${time}`;
}

export function timeRange(sheet) {
  return `${minuteLabel(sheet.startMinute)}–${minuteLabel(sheet.endMinute)}`;
}

export function minuteToInput(value) {
  const minute = Number(value) % DAY_MINUTES;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(
    minute % 60
  ).padStart(2, "0")}`;
}

export function inputToMinute(value) {
  const [hour, minute] = String(value || "").split(":").map(Number);
  return hour * 60 + minute;
}

export function snapMinute(minute, step = 5) {
  return Math.round(minute / step) * step;
}

export function weekStart(dateText) {
  const date = new Date(`${dateText}T12:00:00Z`);
  const day = date.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + diff);
  return date.toISOString().slice(0, 10);
}
