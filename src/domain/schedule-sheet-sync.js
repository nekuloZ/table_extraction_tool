const { normalizePeriods } = require("./account-product-period");
const { createProductResolver } = require("./account-product-scope");
const { toShanghaiDate } = require("../db/time");

// Pure proposals only: no network, persistence, row allocation or write authority.
const COLUMNS = Object.freeze({ left: Object.freeze(["A", "B", "D", "E"]), right: Object.freeze(["I", "J", "L", "M"]) });
const FIELDS = ["date", "accountName", "timeRange", "hostName"];
function fail(code) { throw Object.assign(new Error(code), { code }); }
function id(value) {
  if (!["string", "number"].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) fail("SYNC_ID_INVALID");
  return Number(value);
}
function text(value) {
  if (typeof value !== "string" || !value.trim()) fail("SYNC_TEXT_REQUIRED");
  return value.trim();
}
function businessDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) value = toShanghaiDate(value);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) fail("SYNC_DATE_INVALID");
  const parsed = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail("SYNC_DATE_INVALID");
  return value;
}
function timeRange(start, end) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= 1440 || end <= start || end > 2880) fail("SYNC_TIME_INVALID");
  const format = minute => `${minute >= 1440 ? (minute >= 2880 ? "后日 " : "次日 ") : ""}${String(Math.floor(minute % 1440 / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  return `${format(start)}–${format(end)}`;
}

// Account must come from the current repository, not a client-provided display name.
function createScheduleSheetDraft({ entry, account, periods, targets }) {
  const scheduleId = id(entry.id), accountId = id(entry.accountId), roomId = id(entry.roomId);
  if (id(account.id) !== accountId) fail("SYNC_ACCOUNT_MISMATCH");
  if (!Number.isSafeInteger(entry.revision) || entry.revision < 0) fail("SYNC_REVISION_INVALID");
  const date = businessDate(entry.scheduleDate);
  const ownedPeriods = periods.filter(period => id(period.accountId) === accountId);
  const normalized = normalizePeriods(ownedPeriods).map(period => ({ ...period, accountId }));
  const product = createProductResolver(normalized)({ accountId, businessDate: date });
  if (product.productStatus) fail("SYNC_PRODUCT_UNRESOLVED");
  const matches = targets.filter(target => id(target.roomId) === roomId && id(target.productId) === product.productId && target.month === date.slice(0, 7));
  if (matches.length !== 1) fail("SYNC_TARGET_UNRESOLVED");
  const target = matches[0];
  if (!Object.hasOwn(COLUMNS, target.region)) fail("SYNC_REGION_INVALID");
  if (target.revision != null && (!Number.isSafeInteger(account.productPeriodRevision) || account.productPeriodRevision < 0)) fail("SYNC_REVISION_INVALID");
  const values = { date, accountName: text(account.displayName), timeRange: timeRange(entry.startMinute, entry.endMinute), hostName: text(entry.hostName) };
  return { scheduleId, accountId, roomId, productId: product.productId, revision: entry.revision,
    scheduledStartAt: new Date(Date.parse(`${date}T00:00:00+08:00`) + entry.startMinute * 60000).toISOString(),
    marker: `live-workbench:schedule:${scheduleId}`,
    target: { spreadsheetToken: text(target.spreadsheetToken), sheetId: text(target.sheetId), region: target.region }, values,
    ...(target.revision == null ? {} : { contextRevisions: {
      target: id(target.revision), account: id(account.revision), productPeriods: account.productPeriodRevision
    } }),
    cells: COLUMNS[target.region].map((column, index) => ({ column, value: values[FIELDS[index]] })) };
}

function normalizeSheetSyncTarget(input) {
  if (!input || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) || input.month.startsWith("0000")) fail("SYNC_MONTH_INVALID");
  if (!Object.hasOwn(COLUMNS, input.region)) fail("SYNC_REGION_INVALID");
  return { roomId: id(input.roomId), productId: id(input.productId), month: input.month,
    spreadsheetToken: text(input.spreadsheetToken), sheetId: text(input.sheetId), region: input.region };
}

// Capture baseline transactionally at activation. Imported entries require provenance review.
function classifyNewSchedule(entry, baselineMaxId) {
  if (!Number.isSafeInteger(baselineMaxId) || baselineMaxId < 0) fail("SYNC_BASELINE_INVALID");
  const scheduleId = id(entry.id);
  if (entry.cancelledAt != null) return "cancelled";
  if (scheduleId <= baselineMaxId) return "historical";
  return entry.source === "manual" ? "eligible" : "provenance_review";
}
function classifyUnstartedSchedule(entry, baselineMaxId, now = Date.now()) {
  // Activation remains required; its historical ID snapshot is audit-only.
  if (!Number.isSafeInteger(baselineMaxId) || baselineMaxId < 0) fail("SYNC_BASELINE_INVALID");
  id(entry.id);
  if (entry.cancelledAt != null) return "cancelled";
  if (entry.source !== "manual") return "provenance_review";
  const date = businessDate(entry.scheduleDate);
  if (!Number.isInteger(entry.startMinute) || entry.startMinute < 0 || entry.startMinute >= 1440 || !Number.isFinite(now)) fail("SYNC_TIME_INVALID");
  const start = Date.parse(`${date}T00:00:00+08:00`) + entry.startMinute * 60000;
  return entry.hasBroadcastEvidence === true || now >= start ? "already_started" : "eligible";
}
function sameValues(a, b) {
  return a && b && FIELDS.every(field => typeof a[field] === "string" && a[field] === b[field]);
}
function sameTarget(a, b) {
  return a && b && ["spreadsheetToken", "sheetId", "region"].every(key => a[key] === b[key]);
}

// rows is a COMPLETE normalized marker scan of the target, not cached row positions.
// Candidates require fresh service-side preconditions and concurrency checks before writing.
function reconcileScheduleSheet({ draft, previous = null, rows, scanComplete, eligibility }) {
  const result = (action, reason, row = null) => ({ action, reason, row });
  if (scanComplete !== true) return result("conflict", "scan_incomplete");
  if (!Array.isArray(rows)) fail("SYNC_ROWS_INVALID");
  if (eligibility !== "eligible") return result("skip", eligibility || "eligibility_unknown");
  if (previous && (previous.marker !== draft.marker || !sameTarget(previous.target, draft.target))) return result("conflict", "target_changed");
  if (previous && (!Number.isSafeInteger(previous.revision) || draft.revision < previous.revision)) return result("conflict", "stale_schedule");
  const matches = rows.filter(row => row.marker === draft.marker);
  if (matches.length > 1) return result("conflict", "marker_duplicate");
  if (!matches.length) return previous ? result("conflict", "marker_missing") : result("append_candidate", "new_schedule");
  const current = matches[0];
  if (!Number.isSafeInteger(current.row) || current.row < 2) return result("conflict", "row_invalid");
  if (sameValues(current.values, draft.values)) return result("unchanged", "already_matches", current.row);
  if (!previous || previous.status !== "succeeded") return result("conflict", "write_outcome_unknown", current.row);
  return result("skip", "already_recorded", current.row);
}

// Internal proposal only: fresh, complete evidence for the exact region is required.
function planEmptyScheduleRow({ draft, row, evidence }) {
  const result = (action, reason) => ({ action, reason, row });
  const region = draft.target.region;
  if (!Object.hasOwn(COLUMNS, region)) fail("SYNC_REGION_INVALID");
  if (!Number.isSafeInteger(row) || row < 2) return result("conflict", "row_invalid");
  const range = `${draft.target.sheetId}!${region === "left" ? `A${row}:G${row}` : `I${row}:O${row}`}`;
  const complete = cells => Array.isArray(cells) && cells.length === 7 &&
    Array.from({ length: 7 }, (_, i) => i).every(i => Object.hasOwn(cells, i) && cells[i] !== undefined);
  if (!evidence || !sameTarget(evidence.target, draft.target) || evidence.range !== range ||
      evidence.complete !== true || !complete(evidence.values) || !complete(evidence.formulas) ||
      !Array.isArray(evidence.floatingImages)) return result("conflict", "row_evidence_incomplete");
  const occupied = cells => cells.some(value => value !== null && value !== "");
  if (occupied(evidence.values) || occupied(evidence.formulas) || evidence.floatingImages.length)
    return result("skip", "row_occupied");
  return { ...result("append_candidate", "empty_region_row"),
    cells: COLUMNS[region].map((column, i) => ({ column, row, value: text(draft.values[FIELDS[i]]) })) };
}
module.exports = { createScheduleSheetDraft, classifyNewSchedule, classifyUnstartedSchedule, reconcileScheduleSheet, normalizeSheetSyncTarget, planEmptyScheduleRow };
