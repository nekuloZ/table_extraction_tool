function scheduleError(message, status = 400, code = undefined, details = undefined) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  if (code) error.code = code;
  if (details !== undefined) error.details = details;
  return error;
}

function normalizeDate(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw scheduleError("排班日期格式应为 YYYY-MM-DD");
  }
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== text) {
    throw scheduleError("排班日期无效");
  }
  return text;
}

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addMonths(value, months) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

module.exports = {
  addDays,
  addMonths,
  normalizeDate,
  scheduleError,
};
