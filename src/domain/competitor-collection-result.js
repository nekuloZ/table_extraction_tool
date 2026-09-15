const { parsePersistentProfileUrl } = require('../../extensions/qianchuan-material-capture/competitor-profile-url');

const RESULT_SNAPSHOT_SCHEMA_VERSION = 1;
const RESULT_SNAPSHOT_MAX_BYTES = 512 * 1024;
const COLLECTION_SOURCE_TYPES = new Set(["buyin", "compass"]);
const COMPLETION_SNAPSHOT_STATES = new Set(["records", "no_data"]);

function normalizeText(value) {
  return String(value || "").trim();
}

function rowValue(row, snakeCase, camelCase = "") {
  return row?.[snakeCase] ?? row?.[camelCase];
}

function rowText(row, snakeCase, camelCase = "") {
  return normalizeText(rowValue(row, snakeCase, camelCase));
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function contractViolation(reason) {
  return {
    ok: false,
    code: "PARSE_CONTRACT_VIOLATION",
    message: `采集结果不符合 v${RESULT_SNAPSHOT_SCHEMA_VERSION} 契约：${reason}`,
  };
}

function expectedPageRoute(run = {}) {
  const target = run.target_snapshot || run.targetSnapshot || {};
  // Match terminal navigation: a frozen final profile overrides the legacy search route.
  // Only the trusted run snapshot selects this route, never the submitted result.
  if (target.confirmedProfile) {
    return parsePersistentProfileUrl(target.confirmedProfile.profileUrl) ? "buyin" : "";
  }
  const explicitRoute = rowText(run, "page_route", "pageRoute").toLowerCase();
  if (COLLECTION_SOURCE_TYPES.has(explicitRoute)) return explicitRoute;
  const targetKind = rowText(target, "target_kind", "targetKind").toLowerCase();
  if (targetKind === "creator") return "buyin";
  if (targetKind === "enterprise") return "compass";
  return "";
}

function snapshotByteLength(snapshot) {
  try {
    return Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  } catch (_error) {
    return Number.POSITIVE_INFINITY;
  }
}

// 终端和服务端共同使用的最小结果契约。它只校验跨端必须一致的结构与身份，
// 页面字段仍由各 adapter 自己演进，避免把 DOM 细节耦合进状态机。
function validateCollectionResultSnapshot({ run = {}, resultSnapshot, snapshotState } = {}) {
  if (!isRecord(resultSnapshot)) return contractViolation("结果快照必须是对象");
  if (snapshotByteLength(resultSnapshot) > RESULT_SNAPSHOT_MAX_BYTES) {
    return contractViolation("结果快照超过 512 KiB 上限");
  }
  if (Number(resultSnapshot.schemaVersion) !== RESULT_SNAPSHOT_SCHEMA_VERSION) {
    return contractViolation("schemaVersion 必须为 1");
  }

  const state = normalizeText(
    snapshotState || resultSnapshot.snapshotState || resultSnapshot.snapshot_state || "records"
  ).toLowerCase();
  if (!COMPLETION_SNAPSHOT_STATES.has(state)) {
    return contractViolation("snapshotState 只能是 records 或 no_data");
  }

  const sourceType = normalizeText(resultSnapshot.sourceType || resultSnapshot.source_type).toLowerCase();
  if (!COLLECTION_SOURCE_TYPES.has(sourceType)) {
    return contractViolation("sourceType 必须是 buyin 或 compass");
  }
  const route = expectedPageRoute(run);
  if (!route) return contractViolation("任务未固化可校验的页面路由");
  if (sourceType !== route) {
    return contractViolation(`sourceType ${sourceType} 与任务页面路由 ${route} 不一致`);
  }

  const target = resultSnapshot.target;
  if (!isRecord(target)) return contractViolation("缺少 target 身份快照");
  const frozenTarget = run.target_snapshot || run.targetSnapshot || {};
  const expectedDouyinAccountId = rowText(frozenTarget, "douyin_account_id", "douyinAccountId");
  if (!expectedDouyinAccountId) return contractViolation("任务未固化抖音号");
  if (normalizeText(target.douyinAccountId || target.douyin_account_id) !== expectedDouyinAccountId) {
    return contractViolation("结果 target.douyinAccountId 与任务抖音号不一致");
  }
  const expectedTargetKind = rowText(frozenTarget, "target_kind", "targetKind");
  const actualTargetKind = normalizeText(target.targetKind || target.target_kind);
  if (expectedTargetKind && actualTargetKind !== expectedTargetKind) {
    return contractViolation("结果 target.targetKind 与任务目标类型不一致");
  }

  const profile = resultSnapshot.profile;
  const history = resultSnapshot.history;
  if (!isRecord(profile)) return contractViolation("profile 必须是对象");
  if (!isRecord(history) || !Array.isArray(history.headers) || !Array.isArray(history.rows)) {
    return contractViolation("history 必须包含 headers 与 rows 数组");
  }
  if (normalizeText(history.completeness).toLowerCase() !== "complete") {
    return contractViolation("history.completeness 必须为 complete");
  }
  const recordCount = Number(resultSnapshot.recordCount ?? resultSnapshot.record_count);
  if (!Number.isInteger(recordCount) || recordCount < 0 || recordCount !== history.rows.length) {
    return contractViolation("recordCount 必须等于 history.rows 的数量");
  }

  if (state === "records" && !Object.keys(profile).length) {
    return contractViolation("records 结果必须包含 profile");
  }
  if (state === "no_data" && (Object.keys(profile).length || recordCount !== 0)) {
    return contractViolation("no_data 结果不能包含 profile 或历史记录");
  }

  return { ok: true, snapshotState: state };
}

module.exports = {
  COLLECTION_SOURCE_TYPES,
  RESULT_SNAPSHOT_MAX_BYTES,
  RESULT_SNAPSHOT_SCHEMA_VERSION,
  validateCollectionResultSnapshot,
};
