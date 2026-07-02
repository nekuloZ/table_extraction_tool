const DEFAULT_END_TIME_TOLERANCE_MINUTES = 5;

function autoUploadError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function scopeText(value) {
  return normalizeText(value).toLowerCase();
}

function dateText(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function formatShanghaiDate(value) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const fields = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function addDays(value, days) {
  const date = new Date(`${dateText(value)}T00:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return formatShanghaiDate(date);
}

function parseUploadTime(value, fallback) {
  const parsed = new Date(value);
  if (Number.isFinite(parsed.getTime())) return parsed;
  return fallback;
}

function endTimeForSheet(sheet) {
  const businessDate = dateText(sheet.businessDate || sheet.business_date);
  const endMinute = Number(sheet.endMinute ?? sheet.end_minute);
  if (!businessDate || !Number.isFinite(endMinute)) return null;
  return new Date(
    new Date(`${businessDate}T00:00:00+08:00`).getTime() +
      endMinute * 60 * 1000
  );
}

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

async function listCandidateSheets(sheetService, uploadedAt) {
  const uploadDate = formatShanghaiDate(uploadedAt);
  const dates = uniqueValues([uploadDate, addDays(uploadDate, -1)]);
  const dayResults = [];
  for (const date of dates) {
    const day = await sheetService.listDay(date);
    dayResults.push(...(Array.isArray(day?.sheets) ? day.sheets : []));
  }
  return dayResults;
}

function findSheetByUploadEndTime({
  sheets = [],
  uploadedAt,
  roomName = "",
  accountName = "",
  toleranceMinutes = DEFAULT_END_TIME_TOLERANCE_MINUTES,
} = {}) {
  const uploadedAtMs = uploadedAt instanceof Date ? uploadedAt.getTime() : NaN;
  if (!Number.isFinite(uploadedAtMs)) {
    return { status: "invalid_upload_time", candidates: [] };
  }
  const room = scopeText(roomName);
  const account = scopeText(accountName);
  const toleranceMs = toleranceMinutes * 60 * 1000;
  const candidates = sheets
    .map((sheet) => {
      const endAt = endTimeForSheet(sheet);
      const endAtMs = endAt?.getTime();
      return {
        sheet,
        endAt,
        deltaMs: Number.isFinite(endAtMs)
          ? Math.abs(uploadedAtMs - endAtMs)
          : Number.POSITIVE_INFINITY,
      };
    })
    .filter(({ sheet, deltaMs }) => {
      if (deltaMs > toleranceMs) return false;
      if (room && scopeText(sheet.roomName || sheet.room_name) !== room) {
        return false;
      }
      if (
        account &&
        scopeText(sheet.accountName || sheet.account_name) !== account
      ) {
        return false;
      }
      return true;
    })
    .sort(
      (left, right) =>
        left.deltaMs - right.deltaMs ||
        Number(left.sheet.id || 0) - Number(right.sheet.id || 0)
    );

  if (!candidates.length) return { status: "no_match", candidates };
  if (
    candidates.length > 1 &&
    candidates[0].deltaMs === candidates[1].deltaMs
  ) {
    return { status: "ambiguous", candidates };
  }
  return { status: "matched", match: candidates[0], candidates };
}

function createSheetAutoUploadService({
  sheetService,
  targetType,
  targetLabel,
  toleranceMinutes = DEFAULT_END_TIME_TOLERANCE_MINUTES,
  now = () => new Date(),
}) {
  if (!sheetService?.listDay || !sheetService?.upload) {
    throw new Error("数据单服务缺少 listDay/upload 能力");
  }

  return {
    async upload(input = {}, { file, sourceIp } = {}) {
      if (!file?.buffer) throw autoUploadError("请上传截图文件");
      const receivedAt = now();
      const uploadedAt = parseUploadTime(
        input.uploadedAt || input.capturedAt || input.finishedAt,
        receivedAt
      );
      const sheets = await listCandidateSheets(sheetService, uploadedAt);
      const matchResult = findSheetByUploadEndTime({
        sheets,
        uploadedAt,
        roomName: input.roomName,
        accountName: input.accountName,
        toleranceMinutes,
      });

      if (matchResult.status !== "matched") {
        return {
          status: "skipped",
          reason: matchResult.status,
          targetType,
          targetLabel,
          toleranceMinutes,
          uploadedAt: uploadedAt.toISOString(),
          receivedAt: receivedAt.toISOString(),
          candidateCount: matchResult.candidates.length,
        };
      }

      const sheet = matchResult.match.sheet;
      try {
        const updatedSheet = await sheetService.upload(sheet.id, {
          file,
          sourceIp,
        });
        return {
          status: "attached",
          targetType,
          targetLabel,
          sheetId: Number(sheet.id),
          scheduleEntryId: sheet.scheduleEntryId ?? sheet.schedule_entry_id ?? null,
          uploadedAt: uploadedAt.toISOString(),
          receivedAt: receivedAt.toISOString(),
          sheetEndAt: matchResult.match.endAt?.toISOString() || null,
          deltaMs: matchResult.match.deltaMs,
          sheet: updatedSheet,
        };
      } catch (error) {
        return {
          status: "failed",
          reason: "ocr_or_sheet_upload_failed",
          targetType,
          targetLabel,
          sheetId: Number(sheet.id),
          uploadedAt: uploadedAt.toISOString(),
          receivedAt: receivedAt.toISOString(),
          errorMessage: error.message || "截图识别失败",
        };
      }
    },
  };
}

module.exports = {
  DEFAULT_END_TIME_TOLERANCE_MINUTES,
  createSheetAutoUploadService,
  findSheetByUploadEndTime,
};
