function daysBetween(startDate, endDate) {
  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

function minuteText(value) {
  const minute = Number(value);
  const day = Math.floor(minute / 1440);
  const withinDay = ((minute % 1440) + 1440) % 1440;
  const hour = Math.floor(withinDay / 60);
  const rest = withinDay % 60;
  const time = `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  return day > 0 ? `次日${time}` : time;
}

function formatOperatorText(entry) {
  const operatorName = String(entry.operatorName || "").trim();
  const handoffOperatorName = String(entry.handoffOperatorName || "").trim();
  const handoffMinute = Number(entry.operatorHandoffMinute);
  if (
    operatorName &&
    handoffOperatorName &&
    Number.isFinite(handoffMinute) &&
    handoffMinute > Number(entry.startMinute) &&
    handoffMinute < Number(entry.endMinute)
  ) {
    return [
      `${operatorName} ${minuteText(entry.startMinute)}-${minuteText(handoffMinute)}`,
      `${handoffOperatorName} ${minuteText(handoffMinute)}-${minuteText(entry.endMinute)}`,
    ].join(" / ");
  }
  return operatorName;
}

function weekdayText(dateText) {
  const day = new Date(`${dateText}T12:00:00Z`).getUTCDay();
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][day];
}

function sourceText(value) {
  return value === "import" ? "导入" : "手工";
}

module.exports = {
  daysBetween,
  formatOperatorText,
  minuteText,
  sourceText,
  weekdayText,
};
