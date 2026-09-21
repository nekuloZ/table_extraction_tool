export const BACKUP_MAX_BYTES = 8 * 1024 * 1024;
export const BACKUP_QUEUE_LIMIT = 10;

export function backupPresentation(summary) {
  const known = summary?.state === 'known' && Number.isSafeInteger(summary.count) && summary.count >= 0;
  const count = known ? summary.count : null;
  const label = summary?.stale
    ? (summary.deletionStale ? '备份数量待刷新' : count > 0 ? `已备份 · ${count} 张 · 数量待刷新` : '已保存新图 · 数量待刷新')
    : !known ? '备份未知' : count === 0 ? '未备份' : `已备份 · ${count} 张`;
  return { label, compact: summary?.stale ? '↻' : count === null ? '?' : count > 99 ? '99+' : String(count),
    tone: summary?.stale || count === 0 ? 'warning' : known ? 'success' : 'muted' };
}

export function backupScopeKey(apiBase, sheetId) { return `${apiBase}/${sheetId}`; }

export function backupFileError(file) {
  if (!['image/png', 'image/jpeg'].includes(file?.type)) return '仅支持 PNG 或 JPEG 截图';
  if (!file.size || file.size > BACKUP_MAX_BYTES) return '每张截图须大于 0 且不超过 8MB';
  return null;
}

export function backupRequestId() {
  // crypto.randomUUID is unavailable on the temporarily supported HTTP + IP origin.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
