function normalizeAccountName(value) {
  return String(value || "").trim();
}

export function orderComparisonAccountNames(values = []) {
  return [...new Set(values.map(normalizeAccountName).filter(Boolean))];
}

export function resolveComparisonAccountNames(metadata, roomName, fallbackRows = []) {
  const scopedNames = roomName
    ? metadata?.accountNamesByRoom?.[roomName] || []
    : metadata?.accountNames || [];
  const fallbackNames = fallbackRows.map(
    (row) => row?.accountName ?? row?.account_name
  );
  return orderComparisonAccountNames([...scopedNames, ...fallbackNames]);
}
