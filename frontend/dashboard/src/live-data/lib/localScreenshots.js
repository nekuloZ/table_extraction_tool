const IMAGE_EXT_RE = /\.(png|jpe?g)$/i;
const COMPACT_STAMP_RE = /(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})/;
const DASHED_STAMP_RE = /(\d{4})[-/.](\d{2})[-/.](\d{2})[ T_-](\d{2})[:_-]?(\d{2})/;
const DAY_MINUTES = 1440;

function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function dateAfter(dateText) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText || ""))) return "";
  const date = new Date(`${dateText}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function isImageFile(file) {
  return (
    ["image/png", "image/jpeg"].includes(file?.type) ||
    IMAGE_EXT_RE.test(file?.name || "")
  );
}

export function localScreenshotKey(file) {
  return `${file?.webkitRelativePath || file?.name}-${file?.lastModified}-${file?.size}`;
}

export function screenshotPathSegments(file) {
  const rawPath = String(file?.webkitRelativePath || file?.name || "");
  return rawPath.split(/[\\/]+/).filter(Boolean);
}

export function screenshotMatchPath(file) {
  const segments = screenshotPathSegments(file);
  if (file?.webkitRelativePath && segments.length > 1) {
    return segments.slice(1).join("/");
  }
  return segments.join("/");
}

export function parseScreenshotTimestamp(file) {
  const text = screenshotMatchPath(file) || String(file?.name || "");
  const match = text.match(COMPACT_STAMP_RE) || text.match(DASHED_STAMP_RE);
  if (!match) return null;

  const [, year, month, day, hour, minute] = match;
  return {
    date: `${year}-${month}-${day}`,
    minute: Number(hour) * 60 + Number(minute),
  };
}

export function screenshotTimeLabel(file) {
  const stamp = parseScreenshotTimestamp(file);
  if (stamp) {
    return `${stamp.date.slice(5).replace("-", "/")} ${String(
      Math.floor(stamp.minute / 60)
    ).padStart(2, "0")}:${String(stamp.minute % 60).padStart(2, "0")}`;
  }

  const date = new Date(file?.lastModified || Date.now());
  if (!Number.isFinite(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function localScreenshotLabel(file) {
  const segments = screenshotPathSegments(file);
  const name = segments[segments.length - 1] || file?.name || "截图";
  return `${screenshotTimeLabel(file)}｜${name}`;
}

function sheetBusinessDate(sheet) {
  return String(sheet?.businessDate || sheet?.business_date || "").slice(0, 10);
}

function timestampAbsoluteMinuteForSheet(stamp, sheet) {
  if (!stamp) return null;
  const businessDate = sheetBusinessDate(sheet);
  if (!businessDate) return stamp.minute;
  if (stamp.date === businessDate) return stamp.minute;
  if (stamp.date === dateAfter(businessDate)) return stamp.minute + DAY_MINUTES;
  return null;
}

function isNearSheetWindow(file, sheet) {
  const stamp = parseScreenshotTimestamp(file);
  if (!stamp) return true;
  const start = Number(sheet?.startMinute);
  const end = Number(sheet?.endMinute);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return true;

  const absoluteMinute = timestampAbsoluteMinuteForSheet(stamp, sheet);
  if (!Number.isFinite(absoluteMinute)) return false;

  const beforeStartGrace = 30;
  const afterEndGrace = 120;
  return (
    absoluteMinute >= start - beforeStartGrace &&
    absoluteMinute <= end + afterEndGrace
  );
}

function textMatchesAllContext(text, sheet, keywords = []) {
  const haystack = normalizeText(text);
  const room = normalizeText(sheet?.roomName);
  const account = normalizeText(sheet?.accountName);
  const normalizedKeywords = keywords.map(normalizeText).filter(Boolean);

  if (room && !haystack.includes(room)) return false;
  if (account && !haystack.includes(account)) return false;
  if (
    normalizedKeywords.length &&
    !normalizedKeywords.some((keyword) => haystack.includes(keyword))
  ) {
    return false;
  }
  return true;
}

function screenshotRank(file, sheet) {
  const stamp = parseScreenshotTimestamp(file);
  const absoluteMinute = timestampAbsoluteMinuteForSheet(stamp, sheet);
  const end = Number(sheet?.endMinute);
  if (Number.isFinite(absoluteMinute) && Number.isFinite(end)) {
    return -Math.abs(absoluteMinute - end);
  }
  return Number(file?.lastModified || 0);
}

export function matchLocalScreenshots(files, sheet, keywords = []) {
  return [...(files || [])]
    .filter(isImageFile)
    .filter((file) =>
      textMatchesAllContext(screenshotMatchPath(file), sheet, keywords)
    )
    .filter((file) => isNearSheetWindow(file, sheet))
    .sort(
      (a, b) =>
        screenshotRank(b, sheet) - screenshotRank(a, sheet) ||
        String(b.name || "").localeCompare(String(a.name || ""))
    )
    .slice(0, 200);
}

