export function formatOperatorSummary(entry = {}) {
  const operatorName = String(entry.operatorName || "").trim();
  const handoffOperatorName = String(entry.handoffOperatorName || "").trim();
  const handoffMinute = Number(entry.operatorHandoffMinute);
  const startMinute = Number(entry.originalStartMinute ?? entry.startMinute);
  const endMinute = Number(entry.originalEndMinute ?? entry.endMinute);

  if (
    operatorName &&
    handoffOperatorName &&
    Number.isFinite(handoffMinute) &&
    handoffMinute > startMinute &&
    handoffMinute < endMinute
  ) {
    return `${operatorName} -> ${handoffOperatorName}`;
  }

  return operatorName;
}
