import { lifecyclePayload, lifecycleId, lifecycleDate } from "./lifecycle-client.js";

const fields = isStage => ["startDate", "endDate", "state", "legacyUnverified", isStage ? "stage" : "endType"];
const record = value => value && typeof value === "object" && !Array.isArray(value);
const invalid = () => { throw new Error("历史更正基准或目标不完整，请重新读取合作历程；不能猜测归属或日期。"); };

function sourceFields(row, isStage) {
  if (!record(row) || !["open", "closed"].includes(row.state) || typeof row.legacyUnverified !== "boolean") invalid();
  for (const key of ["startDate", "endDate"]) {
    if (row[key] !== null) lifecycleDate(row[key]);
    else if (key === "startDate" || row.state === "closed") { if (!row.legacyUnverified) invalid(); }
  }
  if (row.state === "open" && row.endDate !== null) invalid();
  const choices = isStage ? ["trialing", "part_time", "full_time"] : [null, "trial_abandoned", "cooperation_ended"];
  if (!choices.includes(row[isStage ? "stage" : "endType"]) && !(isStage && row.legacyUnverified && row.stage === null)) invalid();
  return Object.fromEntries(fields(isStage).map(key => [key, row[key]]));
}

// Detached and frozen: the caller clones this to edit; refresh cannot relabel old values with a new revision.
export function createHistoryCorrectionBase(detail, cooperationId) {
  const streamerId = lifecycleId(detail?.streamer?.id, "主播标识");
  const expectedRevision = lifecycleId(detail.streamer.revision, "档案版本");
  const target = lifecycleId(cooperationId, "合作段");
  if (!Array.isArray(detail.cooperationPeriods) || !Array.isArray(detail.stagePeriods)) invalid();
  const parents = detail.cooperationPeriods.filter(row => Number(row?.id) === target);
  if (parents.length !== 1 || Number(parents[0].streamerId) !== streamerId) invalid();
  const rows = detail.stagePeriods.filter(row => Number(row?.cooperationId) === target);
  if (!rows.length) invalid();
  const stages = rows.map(row => {
    if (Number(row.streamerId) !== streamerId) invalid();
    return Object.freeze({ stagePeriodId: lifecycleId(row.id, "阶段段"), ...sourceFields(row, true) });
  }).sort((a, b) => a.stagePeriodId - b.stagePeriodId);
  if (new Set(stages.map(row => row.stagePeriodId)).size !== stages.length) invalid();
  return Object.freeze({ streamerId, expectedRevision, cooperationId: target,
    cooperation: Object.freeze(sourceFields(parents[0], false)), stages: Object.freeze(stages) });
}

function changedFields(base, edited, isStage) {
  const allowed = fields(isStage);
  if (!record(edited) || Object.keys(edited).some(key => ![...allowed, ...(isStage ? ["stagePeriodId"] : [])].includes(key)) ||
      allowed.some(key => !Object.hasOwn(edited, key))) invalid();
  return Object.fromEntries(allowed.filter(key => edited[key] !== base[key]).map(key => [key, edited[key]]));
}

// Adjacent boundaries must be changed explicitly by the caller; never auto-correct another period.
export function buildHistoryCorrectionCommand(base, edited, reason) {
  if (!record(base) || !record(edited) ||
      Object.keys(edited).some(key => !["streamerId", "expectedRevision", "cooperationId", "cooperation", "stages"].includes(key)) ||
      ["streamerId", "expectedRevision", "cooperationId"].some(key => edited[key] !== base[key]) ||
      !Array.isArray(edited.stages) || edited.stages.length !== base.stages.length) invalid();
  const current = new Map(edited.stages.map(row => [row?.stagePeriodId, row]));
  if (current.size !== base.stages.length || base.stages.some(row => !current.has(row.stagePeriodId))) invalid();
  const cooperationChanges = changedFields(base.cooperation, edited.cooperation, false);
  const stageChanges = base.stages.map(row => ({
    stagePeriodId: row.stagePeriodId, changes: changedFields(row, current.get(row.stagePeriodId), true),
  })).filter(row => Object.keys(row.changes).length);
  return lifecyclePayload({ streamerId: base.streamerId, action: "correct_history",
    expectedRevision: base.expectedRevision, reason, cooperationId: base.cooperationId,
    ...(Object.keys(cooperationChanges).length ? { cooperationChanges } : {}), stageChanges });
}

// Presentation and conflict review use the same exact field/identity list as the command.
export function historyCorrectionChanges(base, edited) {
  if (!base || !edited) return [];
  const rows = [];
  const collect = (before, after, stagePeriodId) => {
    for (const [field, value] of Object.entries(changedFields(before, after, Boolean(stagePeriodId)))) {
      rows.push({ key: (stagePeriodId ? "stage:" + stagePeriodId : "cooperation") + ":" + field,
        stagePeriodId, field, before: before[field], value });
    }
  };
  collect(base.cooperation, edited.cooperation, null);
  for (const stage of base.stages) collect(stage, edited.stages.find(row => row.stagePeriodId === stage.stagePeriodId), stage.stagePeriodId);
  return rows;
}

export function prepareHistoryCorrectionReview(base, edited, detail) {
  const latest = createHistoryCorrectionBase(detail, base.cooperationId);
  if (latest.streamerId !== base.streamerId || latest.expectedRevision < base.expectedRevision) invalid();
  const changes = historyCorrectionChanges(base, edited).map(change => {
    const row = change.stagePeriodId
      ? latest.stages.find(row => row.stagePeriodId === change.stagePeriodId) : latest.cooperation;
    if (!row) throw new Error("拟更正的阶段已不存在，请保留草稿并核对合作历程。");
    return { ...change, latest: row[change.field] };
  });
  return { base: latest, changes };
}

export function resolveHistoryCorrectionReview(review, choices) {
  const edited = structuredClone(review.base);
  for (const change of review.changes) {
    if (!["mine", "latest"].includes(choices[change.key])) throw new Error("请逐项选择保留我的修改或采用最新值。");
    const row = change.stagePeriodId
      ? edited.stages.find(row => row.stagePeriodId === change.stagePeriodId) : edited.cooperation;
    row[change.field] = choices[change.key] === "mine" ? change.value : change.latest;
  }
  return edited;
}
