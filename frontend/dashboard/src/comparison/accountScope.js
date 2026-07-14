export const PREFERRED_COMPARISON_ACCOUNT_ORDER = ["大号", "小号"];

function normalizeAccountName(value) {
  return String(value || "").trim();
}

export function orderComparisonAccountNames(values = []) {
  const names = [...new Set(values.map(normalizeAccountName).filter(Boolean))];
  return names.sort((left, right) => {
    const leftIndex = PREFERRED_COMPARISON_ACCOUNT_ORDER.indexOf(left);
    const rightIndex = PREFERRED_COMPARISON_ACCOUNT_ORDER.indexOf(right);
    const leftOrder = leftIndex === -1
      ? PREFERRED_COMPARISON_ACCOUNT_ORDER.length
      : leftIndex;
    const rightOrder = rightIndex === -1
      ? PREFERRED_COMPARISON_ACCOUNT_ORDER.length
      : rightIndex;
    return leftOrder - rightOrder || left.localeCompare(right, "zh-CN");
  });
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
