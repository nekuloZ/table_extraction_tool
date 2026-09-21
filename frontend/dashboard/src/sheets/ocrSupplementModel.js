export function metricNumber(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value.value : value;
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

export function selectedOcrPatch(fields, recognized, draft, selected) {
  const patch = {};
  for (const field of fields) {
    if (!field.acceptsInput || !selected[field.key]) continue;
    const value = metricNumber(draft[field.key]);
    if (value === null) throw new Error(`${field.label || field.key}：请填写有效数值，缺失不能按 0 提交`);
    const source = recognized[field.key];
    patch[field.key] = source && typeof source === 'object' && !Array.isArray(source)
      ? { ...source, value } : value;
  }
  if (!Object.keys(patch).length) throw new Error('请明确勾选本次要补录或替换的字段');
  return patch;
}

export function ocrSubmissionUncertain(error) {
  return !error?.status || error.status >= 500 || error.code === 'SHEET_OCR_PREVIEW_ALREADY_SUBMITTED';
}

// The original form submits its filled fields; clearing a value omits it, never writes zero.
export function draftOcrPatch(fields, recognized, draft) {
  const selected = Object.fromEntries(fields.filter(field => {
    const value = draft[field.key];
    return value !== null && value !== undefined && String(value).trim() !== '';
  }).map(field => [field.key, true]));
  if (!Object.keys(selected).length) throw new Error('请至少填写一个有效字段，空值不会按 0 保存');
  return selectedOcrPatch(fields, recognized, draft, selected);
}
