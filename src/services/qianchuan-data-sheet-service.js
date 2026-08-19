const crypto = require("node:crypto");
const { toShanghaiDate } = require("../db");
const {
  buildFinalMetrics,
  calculateMetrics,
  RAW_METRIC_KEYS,
  normalizeMetrics,
} = require("../domain/qianchuan-sheet-metrics");
const {
  QIANCHUAN_METRIC_DEFINITIONS,
} = require("../domain/qianchuan-metric-definitions");
const {
  assertSheetCanAcceptUpdates: assertBaseSheetCanAcceptUpdates,
  assertManualContinuationEdge,
  applySheetContextUpdate,
  applySheetContinuationSetting,
  applySheetRecognitionUpdate,
  calculateSheetResult,
  dateText,
  durationMinutes,
  hasMetricValues,
  isScheduleContextOverridden,
  normalizeDate,
  readField,
  recalculateDependents: recalculateDependentSheets,
  recalculateSheetMetrics,
  resetSheetMetrics,
  runSheetProcessing,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  serializeSheetBase,
  sheetError,
  sortSheetsByStartAndRoom,
  statusAfterCalculation,
} = require("./sheet-workflow");
const {
  applySnapshotVersion,
  buildRecoveryVersionPayload,
  buildVersionPayload,
  findSnapshotVersion,
  getSnapshotForVersion,
  nullableSnapshotId,
  persistConfirmedVersion,
  persistCurrentSnapshotVersion,
  persistSystemRecalculationVersion,
} = require("./sheet-snapshot-versions");
const { runSheetLifecycleTransaction } = require("./sheet-lifecycle-transaction");
const { createSheetInputAdoptionService } = require("./sheet-input-adoption-service");
const { buildSheetReviewPresentation } = require("./sheet-review-presentation");
const { metricVersionBaseMetrics } = require("./sheet-metric-version-values");
const { sheetRevisionConflict } = require("./sheet-errors");
const { QIANCHUAN_METRIC_REGISTRY } = require("../domain/qianchuan-metric-registry");
const {
  QIANCHUAN_HOURLY_METRIC_SOURCES,
} = require("../domain/qianchuan-hourly-metrics");
const { createStorageEvidenceVerifier } = require("./sheet-input-evidence");
const { historyClassification, partitionSheetsByHistory } = require("./sheet-history-classifier");
const { buildDayIntegrity } = require("./sheet-day-integrity");

const HOURLY_METRICS_REPAIR_CALCULATION_VERSION = "qianchuan-hourly-metrics-v1";

function serializeSheet(row) {
  const liveDataSheetId = readField(row, "live_data_sheet_id");
  const serialized = {
    ...serializeSheetBase(row),
    liveDataSheetId:
      liveDataSheetId === null ||
      liveDataSheetId === undefined
        ? null
        : Number(liveDataSheetId),
    errorMessage: readField(row, "error_message") || null,
    confirmedAt: readField(row, "confirmed_at") || null,
  };
  const readOnlyReason = readField(row, "read_only_reason");
  if (readOnlyReason) serialized.readOnlyReason = String(readOnlyReason);
  return serialized;
}

function metricMap(row, field) {
  return readField(row, field) || {};
}

function hasMetric(row, field, key) {
  return Object.prototype.hasOwnProperty.call(metricMap(row, field), key);
}

function splitRawMetricOverrides(overrides = {}) {
  const rawOverrides = {};
  const unsupportedKeys = [];
  for (const [key, value] of Object.entries(overrides || {})) {
    // 人工修正只代表 OCR 读到的原始值；最终指标始终由扣减和派生规则统一计算。
    if (RAW_METRIC_KEYS.has(key)) rawOverrides[key] = value;
    else unsupportedKeys.push(key);
  }
  return { rawOverrides, unsupportedKeys };
}

function qianchuanCalculationOptions({
  sheet,
  isContinuation = false,
  forceContinuation = false,
} = {}) {
  return {
    isContinuation,
    forceContinuation,
    durationMinutes: durationMinutes(sheet),
  };
}

function qianchuanFinalMetrics(sheet, metrics) {
  return buildFinalMetrics(metrics, {
    durationMinutes: durationMinutes(sheet),
  });
}

function metricValueForDiff(metric) {
  const value = metric && typeof metric === "object" ? metric.value : metric;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function changedMetricKeys(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].filter((key) => {
    const previous = metricValueForDiff(before[key]);
    const next = metricValueForDiff(after[key]);
    if (previous === null || next === null) return previous !== next;
    return Math.abs(previous - next) > 0.000001;
  });
}

function versionMetricMap(version, field) {
  const direct = readField(version, field);
  if (
    direct &&
    typeof direct === "object" &&
    !Array.isArray(direct) &&
    Object.keys(direct).length
  ) {
    return direct;
  }
  const versionData = readField(version, "version_data") || {};
  const camel = field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  if (Object.keys(versionData[camel] || {}).length) return versionData[camel];
  // 千川旧版快照将计算结果命名为 normalizedMetrics；版本表列已统一为 calculated_metrics。
  return field === "calculated_metrics" ? versionData.normalizedMetrics || {} : {};
}

function createQianchuanDataSheetService({
  pool,
  repository,
  scheduleRepository,
  liveDataSheetRepository,
  snapshotService,
  dashboardCaptureRepository,
  browserSessionContainerService = null,
  versionRepository = null,
  inputVersionRepository = null,
  ocrPreviewRepository = null,
  inputVersioningService = null,
  storage = null,
  now = () => new Date(),
}) {
  const snapshotProfileType = "qianchuan_dashboard";
  const verifyEvidence = storage
    ? createStorageEvidenceVerifier({ storage, snapshotService })
    : null;

  async function assertCurrentVersionEvidence(currentVersion, client) {
    const inputVersionId = Number(
      currentVersion?.input_version_id ||
        currentVersion?.version_data?.inputVersionId ||
        currentVersion?.version_data?.sourceInputVersionId
    );
    if (!verifyEvidence || !Number.isInteger(inputVersionId) || inputVersionId <= 0) return;
    const input = await inputVersionRepository.withClient(client).getInput(inputVersionId);
    if (!input) {
      throw sheetError("当前版本的候选输入不存在，不能确认", {
        status: 409,
        code: "EVIDENCE_UNAVAILABLE",
      });
    }
    await verifyEvidence(input);
  }

  async function runLifecycle(id, input, operation, options = {}) {
    // 内存仓库仅用于服务单测；正式实例始终从 server 注入 pool。
    if (!pool) {
      const sheet = await getRequiredSheet(id);
      return operation({
        client: null,
        repository,
        sheet,
        expectedRevision: null,
        lockSheets: async () => [],
        lockPartitions: async () => {},
      });
    }
    return runSheetLifecycleTransaction({
      pool,
      repository,
      sheetId: id,
      expectedRevision: input?.expectedRevision,
      domain: "qianchuan",
      additionalSheetIds: options.additionalSheetIds || [],
      resolveAdditionalSheetIds: options.resolveAdditionalSheetIds || null,
      operation,
    });
  }

  function manualPredecessorLock(input = {}) {
    return String(input?.mode || "") === "manual_yes"
      ? [Number(input.predecessorSheetId)]
      : [];
  }

  async function getRequiredSheet(id) {
    const row = await repository.getSheet(id);
    if (!row) throw sheetError("数据单不存在", 404);
    return row;
  }

  function classifyQianchuanHistory(sheet) {
    const sourceMissing =
      sheet.live_source_missing === true || sheet.liveSourceMissing === true;
    const hasSourceSchedule =
      Object.prototype.hasOwnProperty.call(sheet, "live_source_schedule_entry_id") ||
      Object.prototype.hasOwnProperty.call(sheet, "liveSourceScheduleEntryId");
    const sourceScheduleEntryId = Object.prototype.hasOwnProperty.call(
      sheet,
      "live_source_schedule_entry_id"
    )
      ? sheet.live_source_schedule_entry_id
      : sheet.liveSourceScheduleEntryId;
    return historyClassification(sheet, {
      liveSheet: sourceMissing
        ? null
        : !hasSourceSchedule
          ? undefined
          : { schedule_entry_id: sourceScheduleEntryId },
    });
  }

  function assertQianchuanSheetCanAcceptUpdates(sheet) {
    const classification = classifyQianchuanHistory(sheet);
    if (classification.isHistory) {
      throw sheetError(
        "对应直播数据单已进入历史记录，千川数据单不能继续写入。请重新排班后使用新数据单。",
        {
          status: 409,
          code: "SHEET_HISTORICAL_READ_ONLY",
          details: { readOnlyReason: classification.readOnlyReason },
        }
      );
    }
    return assertBaseSheetCanAcceptUpdates(sheet);
  }

  // 千川写入口统一经此函数检查其直播源是否已被转入历史。
  function assertSheetCanAcceptUpdates(sheet) {
    return assertQianchuanSheetCanAcceptUpdates(sheet);
  }

  function canReceiveInput(sheet) {
    try {
      assertQianchuanSheetCanAcceptUpdates(sheet);
      return true;
    } catch {
      return false;
    }
  }

  const inputAdoption =
    pool && inputVersionRepository && inputVersioningService && versionRepository
      ? createSheetInputAdoptionService({
          pool,
          sheetType: "qianchuan",
          repository,
          inputService: inputVersioningService,
          inputRepository: inputVersionRepository,
           versionRepository,
           getSheet: getRequiredSheet,
           canWriteSheet: canReceiveInput,
           validatePluginSubmission: async ({ captureContext, sheet }) => {
             if (!browserSessionContainerService) {
               throw sheetError("千川自动上传缺少浏览器会话校验服务", {
                 status: 503,
                 code: "SHEET_INPUT_SOURCE_UNVERIFIED",
               });
             }
             await browserSessionContainerService.assertQianchuanSubmission({
               captureContext,
               sheet,
             });
           },
           verifyEvidence,
           runLifecycle,
          calculationVersion: "qianchuan-input-v1",
          calculate: async ({
            sheet,
            baseMetrics,
            predecessorBaseMetrics,
            predecessorSheet,
            isContinuation,
          }) => {
            const predecessorStatus = String(predecessorSheet?.status || "");
            const appliesContinuation =
              isContinuation && predecessorStatus !== "not_started";
            if (appliesContinuation && predecessorStatus !== "completed") {
              return { metrics: {}, warnings: [], waitingPredecessor: true };
            }
            return calculateMetrics(
              baseMetrics,
              appliesContinuation ? predecessorBaseMetrics : null,
              qianchuanCalculationOptions({
                sheet,
                isContinuation: appliesContinuation,
                forceContinuation:
                  String(readField(sheet, "continuation_mode") || "auto") ===
                  "manual_yes",
              })
            );
          },
        })
      : null;

  function requireInputAdoption() {
    if (!inputAdoption) {
      throw sheetError("数据单输入版本服务未启用", {
        status: 503,
        code: "SHEET_INPUT_VERSIONING_UNAVAILABLE",
      });
    }
    return inputAdoption;
  }

  function requireOcrPreviewRepository() {
    if (!ocrPreviewRepository) {
      throw sheetError("OCR 预览服务未启用", {
        status: 503,
        code: "SHEET_OCR_PREVIEW_UNAVAILABLE",
      });
    }
    return ocrPreviewRepository;
  }

  async function prepareOcrInput(id, input = {}) {
    if (!snapshotService) throw sheetError("截图识别服务不可用", 503);
    const sheet = await getRequiredSheet(id);
    if (!canReceiveInput(sheet)) {
      throw sheetError("目标数据单不可写入 OCR 补录", {
        status: 409,
        code: "SHEET_INPUT_TARGET_READ_ONLY",
      });
    }
    if (!input.file?.buffer) throw sheetError("请选择 OCR 补录截图");
    const contentSha256 = crypto
      .createHash("sha256")
      .update(input.file.buffer)
      .digest("hex");
    const uploaded = await snapshotService.uploadSnapshot({
      file: input.file,
      sourceIp: input.sourceIp,
      businessDate: dateText(sheet.business_date || sheet.businessDate),
      qianchuanDataSheetId: Number(sheet.id),
      capturedAt: input.capturedAt,
      ...(Number.isInteger(Number(sheet.room_id ?? sheet.roomId)) &&
      Number(sheet.room_id ?? sheet.roomId) > 0
        ? { roomId: Number(sheet.room_id ?? sheet.roomId) }
        : {}),
      roomName: String(sheet.room_name || sheet.roomName || ""),
      accountName: String(sheet.account_name || sheet.accountName || ""),
      profileType: snapshotProfileType,
      compare: false,
      definitions: QIANCHUAN_METRIC_DEFINITIONS,
      retainOnOcrFailure: true,
    });
    const snapshot = uploaded.snapshot;
    const details = await snapshotService.getSnapshotDetails(snapshot.id);
    const preview = await requireOcrPreviewRepository().createPreview({
      sheetType: "qianchuan",
      sheetId: sheet.id,
      snapshotId: snapshot.id,
      contentSha256,
      basePatch: snapshot.metrics || {},
      sourceMetadata: {
        ocrRaw: details.snapshot?.ocrRaw ?? null,
        ocrStatus: snapshot.status,
        ocrRequestId: snapshot.ocrRequestId || null,
        evidence: {
          objectKey: snapshot.imageObjectKey,
          mimeType: snapshot.mimeType,
          originalFilename: snapshot.originalFilename,
        },
      },
      capturedAt: snapshot.capturedAt || null,
    });
    return {
      id: preview.id,
      snapshotId: preview.snapshot_id,
      basePatch: preview.base_patch,
      sourceMetadata: preview.source_metadata,
      capturedAt: preview.captured_at || null,
    };
  }

  async function submitOcrInput(id, input = {}) {
    const sheet = await getRequiredSheet(id);
    if (!canReceiveInput(sheet)) {
      throw sheetError("目标数据单不可写入 OCR 补录", {
        status: 409,
        code: "SHEET_INPUT_TARGET_READ_ONLY",
      });
    }
    const preview = await requireOcrPreviewRepository().getPreviewForUpdate({
      sheetType: "qianchuan",
      sheetId: sheet.id,
      previewId: input.previewId,
    });
    if (!preview) {
      throw sheetError("OCR 预览不存在或不属于当前数据单", {
        status: 404,
        code: "SHEET_OCR_PREVIEW_NOT_FOUND",
      });
    }
    if (preview.submitted_input_version_id) {
      throw sheetError("该 OCR 预览已提交为候选，请刷新后查看", {
        status: 409,
        code: "SHEET_OCR_PREVIEW_ALREADY_SUBMITTED",
      });
    }
    const metadata = preview.source_metadata || {};
    const result = await requireInputAdoption().createOcrCandidate({
      sheetId: sheet.id,
      expectedRevision: input.expectedRevision,
      input: {
        submissionKey:
          input.submissionKey || `ocr-preview:${preview.id}:${preview.content_sha256}`,
        inputSchemaVersion:
          input.inputSchemaVersion || QIANCHUAN_METRIC_REGISTRY.schemaVersion,
        basePatch: Object.prototype.hasOwnProperty.call(input, "basePatch")
          ? input.basePatch
          : preview.base_patch || {},
        rawPayload: {
          snapshotId: preview.snapshot_id,
          ocrMetrics: preview.base_patch || {},
          ocrFailed: metadata.ocrStatus === "failed",
        },
        evidence: [
          {
            snapshotId: preview.snapshot_id,
            objectKey: metadata.evidence?.objectKey,
            contentSha256: preview.content_sha256,
            mimeType: metadata.evidence?.mimeType,
            originalFilename: metadata.evidence?.originalFilename,
          },
        ],
        sourceMetadata: metadata,
        actorId: input.actorId || null,
        actorName: input.actorName || null,
        capturedAt: preview.captured_at || null,
      },
    });
    await requireOcrPreviewRepository().markSubmitted({
      previewId: preview.id,
      inputVersionId: result.inputVersionId,
    });
    return result;
  }

  async function recalculateDependents(
    predecessor,
    visited = new Set(),
    activeRepository = repository
  ) {
    await recalculateDependentSheets({
      repository: activeRepository,
      predecessor,
      calculateMetrics,
      sourceMetricsField: "raw_metrics",
      predecessorMetricsField: "raw_metrics",
      saveMetricsField: "normalized_metrics",
      buildOptions: qianchuanCalculationOptions,
      buildFinalMetricsForCompleted: ({ sheet, metrics }) =>
        qianchuanFinalMetrics(sheet, metrics),
      visited,
    });
  }

  async function recalculateSheet(
    sheet,
    { preserveCompletion = false } = {},
    activeRepository = repository
  ) {
    return recalculateSheetMetrics({
      repository: activeRepository,
      sheet,
      calculateMetrics,
      sourceMetricsField: "raw_metrics",
      predecessorMetricsField: "raw_metrics",
      saveMetricsField: "normalized_metrics",
      buildOptions: qianchuanCalculationOptions,
      preserveCompletion,
      buildFinalMetricsForCompleted: ({ sheet, metrics }) =>
        qianchuanFinalMetrics(sheet, metrics),
    });
  }

  async function applyRawMetrics(sheet, { rawMetrics, snapshotId }) {
    const updated = await applySheetRecognitionUpdate({
      repository,
      sheet,
      sourceMetrics: rawMetrics,
      predecessorMetricsField: "raw_metrics",
      calculateMetrics,
      buildOptions: qianchuanCalculationOptions,
      buildSaveInput: (calculation) => ({
        current_snapshot_id: snapshotId,
        raw_metrics: rawMetrics,
        normalized_metrics: calculation.metrics,
      }),
      recalculateDependents,
    });
    return serializeSheet(await saveCurrentVersion(updated));
  }

  async function applyEmptySnapshot(sheet, snapshotId) {
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: snapshotId,
      raw_metrics: {},
      normalized_metrics: {},
      final_metrics: {},
      manual_overrides: {},
      calculation_warnings: [],
      status: "pending",
    });
    await recalculateDependents(updated);
    return serializeSheet(await saveCurrentVersion(updated));
  }

  async function refreshLegacyCurrentSnapshotMetrics(row) {
    const snapshotId = readField(row, "current_snapshot_id");
    const rawMetrics = metricMap(row, "raw_metrics");
    if (
      !snapshotId ||
      !snapshotService?.reprocessSnapshotMetrics ||
      String(readField(row, "status")) === "processing" ||
      !Object.keys(rawMetrics).length ||
      hasMetric(row, "raw_metrics", "qianchuanOnlineViewers")
    ) {
      return row;
    }

    let snapshot;
    try {
      snapshot = await snapshotService.reprocessSnapshotMetrics(snapshotId, {
        definitions: QIANCHUAN_METRIC_DEFINITIONS,
      });
    } catch {
      return row;
    }
    if (!snapshot.metrics?.qianchuanOnlineViewers) return row;

    const predecessorId = readField(row, "predecessor_sheet_id");
    const predecessor = predecessorId
      ? await repository.getSheet(predecessorId)
      : null;
    const isContinuation =
      Boolean(predecessorId) && predecessor?.status !== "not_started";
    const forceContinuation =
      String(readField(row, "continuation_mode") || "auto") === "manual_yes";
    const predecessorReady =
      !isContinuation || predecessor?.status === "completed";
    const { rawOverrides } = splitRawMetricOverrides(
      metricMap(row, "manual_overrides")
    );
    // 补齐旧 OCR 缓存时保留已人工修正的原始字段，派生值始终重新计算。
    const refreshedRawMetrics = {
      ...(snapshot.metrics || {}),
      ...rawMetrics,
      ...normalizeMetrics(rawOverrides),
    };
    const calculation = predecessorReady
      ? calculateMetrics(
          refreshedRawMetrics,
          isContinuation ? metricMap(predecessor, "raw_metrics") : null,
          qianchuanCalculationOptions({
            sheet: row,
            isContinuation,
            forceContinuation,
          })
        )
      : {
          metrics: {},
          warnings: [],
          waitingPredecessor: true,
        };
    const keepCompleted = String(readField(row, "status")) === "completed";
    const updated = await repository.saveRecognition(row.id, {
      current_snapshot_id: Number(snapshotId),
      raw_metrics: refreshedRawMetrics,
      normalized_metrics: calculation.metrics,
      final_metrics: keepCompleted
        ? qianchuanFinalMetrics(row, calculation.metrics)
        : {},
      manual_overrides: {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation, keepCompleted),
    });
    await recalculateDependents(updated);
    return updated;
  }

  async function saveCurrentVersion(sheet) {
    return persistCurrentSnapshotVersion({
      repository,
      versionRepository,
      sheetType: "qianchuan",
      snapshotService,
      sheet,
    });
  }

  async function getScopedSnapshot(sheet, snapshotId) {
    const details = await snapshotService.getSnapshotDetails(snapshotId);
    const snapshot = details.snapshot;
    const sameScope =
      (snapshot.roomId === null ||
        snapshot.roomId === undefined ||
        Number(snapshot.roomId) === Number(sheet.room_id ?? sheet.roomId)) &&
      snapshot.roomName === String(sheet.room_name || sheet.roomName || "") &&
      snapshot.accountName === String(sheet.account_name || sheet.accountName || "") &&
      snapshot.profileType === snapshotProfileType;
    if (!sameScope) {
      throw sheetError("截图不属于当前数据单的直播间、账号或页面类型");
    }
    return snapshot;
  }

  async function confirmWithRawOverrides(
    sheet,
    input,
    rawOverrides,
    activeRepository = repository,
    sourceMetricsOverride = null
  ) {
    const rawMetrics = {
      ...(sourceMetricsOverride || metricMap(sheet, "raw_metrics")),
      ...normalizeMetrics(rawOverrides),
    };
    const calculation = await calculateSheetResult({
      repository: activeRepository,
      sheet,
      sourceMetrics: rawMetrics,
      predecessorMetricsField: "raw_metrics",
      calculateMetrics,
      buildOptions: qianchuanCalculationOptions,
    });
    if (calculation.waitingPredecessor) {
      throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存", {
        status: 409,
        code: "SHEET_PREDECESSOR_PENDING",
      }, {
        additionalSheetIds: manualPredecessorLock(input),
      });
    }
    if (!hasMetricValues(calculation.metrics)) {
      throw sheetError("请先上传并完成截图识别");
    }
    let confirmed;
    if (typeof activeRepository.confirmWithRawMetrics === "function") {
      confirmed = await activeRepository.confirmWithRawMetrics(sheet.id, {
        raw_metrics: rawMetrics,
        normalized_metrics: calculation.metrics,
        final_metrics: qianchuanFinalMetrics(sheet, calculation.metrics),
        manual_overrides: {},
        calculation_warnings: calculation.warnings,
        expected_revision: input.expectedRevision,
      });
    } else {
      await activeRepository.saveRecognition(sheet.id, {
        current_snapshot_id: readField(sheet, "current_snapshot_id"),
        raw_metrics: rawMetrics,
        normalized_metrics: calculation.metrics,
        final_metrics: {},
        manual_overrides: {},
        calculation_warnings: calculation.warnings,
        status: statusAfterCalculation(calculation),
      });
      confirmed = await activeRepository.confirmSheet(sheet.id, {
        manual_overrides: {},
        final_metrics: qianchuanFinalMetrics(sheet, calculation.metrics),
        notes: String(input.notes || readField(sheet, "notes") || ""),
        upstream_changed: false,
        expected_revision: input.expectedRevision,
      });
    }
    if (!confirmed) {
      throw sheetRevisionConflict();
    }
    await recalculateDependents(confirmed, new Set(), activeRepository);
    return confirmed;
  }

  async function migrateLegacyRawOverrides(sheet) {
    const manualOverrides = metricMap(sheet, "manual_overrides");
    const { rawOverrides } = splitRawMetricOverrides(manualOverrides);
    if (!Object.keys(manualOverrides).length) return sheet;

    const rawMetrics = {
      ...metricMap(sheet, "raw_metrics"),
      ...normalizeMetrics(rawOverrides),
    };
    const calculation = await calculateSheetResult({
      repository,
      sheet,
      sourceMetrics: rawMetrics,
      predecessorMetricsField: "raw_metrics",
      calculateMetrics,
      buildOptions: qianchuanCalculationOptions,
    });
    const keepCompleted = String(readField(sheet, "status")) === "completed";
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: readField(sheet, "current_snapshot_id"),
      raw_metrics: rawMetrics,
      normalized_metrics: calculation.metrics,
      final_metrics:
        keepCompleted && !calculation.waitingPredecessor
          ? qianchuanFinalMetrics(sheet, calculation.metrics)
          : {},
      manual_overrides: {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation, keepCompleted),
    });
    await recalculateDependents(updated);
    return updated;
  }

  function normalizeHourlyMetricRepairRange(input = {}) {
    const startDate = String(input.startDate || "").trim();
    const endDate = String(input.endDate || startDate).trim();
    if (!startDate || !endDate) {
      throw sheetError("千川小时指标重算必须指定开始和结束日期", {
        status: 400,
        code: "SHEET_RECALCULATION_RANGE_REQUIRED",
      });
    }
    const normalizedStart = normalizeDate(startDate);
    const normalizedEnd = normalizeDate(endDate);
    if (normalizedStart > normalizedEnd) {
      throw sheetError("千川小时指标重算的开始日期不能晚于结束日期", {
        status: 400,
        code: "SHEET_RECALCULATION_RANGE_INVALID",
      });
    }
    return { startDate: normalizedStart, endDate: normalizedEnd };
  }

  async function previewHistoricalHourlyMetricRepair(
    sheet,
    activeRepository = repository,
    client = null
  ) {
    const status = String(readField(sheet, "status") || "");
    if (!["needs_review", "completed"].includes(status)) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "status_not_repairable" };
    }
    if (!versionRepository?.findCurrentVersion) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "versioning_unavailable" };
    }
    const currentVersion = await versionRepository.findCurrentVersion({
      client,
      sheetType: "qianchuan",
      sheetId: sheet.id,
    });
    if (!currentVersion) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "current_version_missing" };
    }
    const baseMetrics = metricVersionBaseMetrics(currentVersion);
    if (!Object.keys(baseMetrics).length) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "current_version_metrics_missing" };
    }

    const predecessorSheetId = Number(readField(sheet, "predecessor_sheet_id"));
    const predecessor =
      Number.isInteger(predecessorSheetId) && predecessorSheetId > 0
        ? await activeRepository.getSheet(predecessorSheetId)
        : null;
    const isContinuation = Boolean(predecessor) && predecessor.status !== "not_started";
    if (isContinuation && predecessor.status !== "completed") {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "predecessor_pending" };
    }
    const predecessorVersion = isContinuation
      ? await versionRepository.findCurrentVersion({
          client,
          sheetType: "qianchuan",
          sheetId: predecessorSheetId,
        })
      : null;
    const predecessorBaseMetrics = metricVersionBaseMetrics(predecessorVersion);
    if (isContinuation && !Object.keys(predecessorBaseMetrics).length) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "predecessor_version_metrics_missing" };
    }

    const calculation = calculateMetrics(
      baseMetrics,
      isContinuation ? predecessorBaseMetrics : null,
      qianchuanCalculationOptions({
        sheet,
        isContinuation,
        forceContinuation: String(readField(sheet, "continuation_mode") || "auto") === "manual_yes",
      })
    );
    const finalMetrics = status === "completed"
      ? qianchuanFinalMetrics(sheet, calculation.metrics)
      : {};
    const changedCalculatedKeys = changedMetricKeys(
      versionMetricMap(currentVersion, "calculated_metrics"),
      calculation.metrics
    );
    const changedFinalKeys = status === "completed"
      ? changedMetricKeys(versionMetricMap(currentVersion, "final_metrics"), finalMetrics)
      : [];
    const changedMetricKeysForHourlyRepair = [...new Set([
      ...changedCalculatedKeys,
      ...changedFinalKeys,
    ])].filter((key) => Object.hasOwn(QIANCHUAN_HOURLY_METRIC_SOURCES, key));
    return {
      sheetId: Number(sheet.id),
      predecessorSheetId: isContinuation ? predecessorSheetId : null,
      status: changedMetricKeysForHourlyRepair.length ? "candidate" : "unchanged",
      changedMetricKeys: changedMetricKeysForHourlyRepair,
      calculation,
      finalMetrics,
    };
  }

  async function inspectHistoricalHourlyMetricRepairs(input = {}) {
    const range = normalizeHourlyMetricRepairRange(input);
    if (!repository.listByDateRange) {
      throw sheetError("当前数据单仓库不支持按日期检查千川小时指标", {
        status: 503,
        code: "SHEET_RECALCULATION_UNAVAILABLE",
      });
    }
    const rows = await repository.listByDateRange(range.startDate, range.endDate);
    const items = [];
    for (const sheet of rows) {
      items.push(await previewHistoricalHourlyMetricRepair(sheet));
    }
    return {
      ...range,
      inspected: rows.length,
      candidates: items.filter((item) => item.status === "candidate"),
      unchanged: items.filter((item) => item.status === "unchanged"),
      skipped: items.filter((item) => item.status === "skipped"),
    };
  }

  async function repairHistoricalHourlyMetrics(input = {}) {
    const inspection = await inspectHistoricalHourlyMetricRepairs(input);
    const repaired = [];
    const skipped = [...inspection.skipped];
    for (const candidate of inspection.candidates) {
      const current = await getRequiredSheet(candidate.sheetId);
      const expectedRevision = Number(readField(current, "revision"));
      try {
        const result = await runLifecycle(
          candidate.sheetId,
          { expectedRevision },
          async ({ client, repository: transactionRepository, sheet }) => {
            const lockedPreview = await previewHistoricalHourlyMetricRepair(
              sheet,
              transactionRepository,
              client
            );
            if (lockedPreview.status !== "candidate") return lockedPreview;
            const recalculated = await transactionRepository.saveRecalculation(sheet.id, {
              normalized_metrics: lockedPreview.calculation.metrics,
              final_metrics: lockedPreview.finalMetrics,
              calculation_warnings: lockedPreview.calculation.warnings,
              upstream_changed: false,
              status: String(readField(sheet, "status")),
            });
            await persistSystemRecalculationVersion({
              versionRepository,
              sheetType: "qianchuan",
              sheet: recalculated,
              client,
              calculationVersion: HOURLY_METRICS_REPAIR_CALCULATION_VERSION,
              recalculationReason: "derive_hourly_metrics",
            });
            return {
              ...lockedPreview,
              status: "repaired",
            };
          },
          {
            additionalSheetIds: candidate.predecessorSheetId
              ? [candidate.predecessorSheetId]
              : [],
          }
        );
        if (result.status === "repaired") repaired.push(result);
        else skipped.push(result);
      } catch (error) {
        skipped.push({
          sheetId: candidate.sheetId,
          status: "skipped",
          reason: error?.code || error?.message || "recalculation_failed",
        });
      }
    }
    return {
      startDate: inspection.startDate,
      endDate: inspection.endDate,
      inspected: inspection.inspected,
      repaired,
      unchanged: inspection.unchanged,
      skipped,
    };
  }

  function hasRecognizedMetrics(snapshot) {
    return snapshot.status === "success" &&
      Object.keys(snapshot.metrics || {}).length > 0;
  }

  return {
    async listDay(value = toShanghaiDate(now())) {
      const businessDate = normalizeDate(value);
      const rows = await repository.listByBusinessDate(businessDate);
      const liveSheetIds = rows
        .map((row) => Number(row.live_data_sheet_id ?? row.liveDataSheetId))
        .filter(Number.isSafeInteger);
      const liveRows =
        liveDataSheetRepository?.listByIds && liveSheetIds.length
          ? await liveDataSheetRepository.listByIds(liveSheetIds)
          : [];
      const liveById = new Map(liveRows.map((row) => [Number(row.id), row]));
      const partitioned = partitionSheetsByHistory(rows, (sheet) => ({
        liveSheet: liveById.get(Number(sheet.live_data_sheet_id ?? sheet.liveDataSheetId)) || null,
      }));
      sortSheetsByStartAndRoom(partitioned.current);
      sortSheetsByStartAndRoom(partitioned.history);
      const sheets = partitioned.current.map(serializeSheet);
      return {
        businessDate,
        sheets,
        historicalSheets: partitioned.history.map(serializeSheet),
        historyCount: partitioned.history.length,
        issues: [],
        integrity: await buildDayIntegrity({
          sheetType: "qianchuan",
          sheets,
          inputVersionRepository,
        }),
      };
    },

    async get(id) {
      const sheet = await getRequiredSheet(id);
      const history = classifyQianchuanHistory(sheet);
      return serializeSheet({ ...sheet, read_only_reason: history.readOnlyReason });
    },

    async getReview(id) {
      const sheet = await getRequiredSheet(id);
      const history = classifyQianchuanHistory(sheet);
      return buildSheetReviewPresentation({
        sheetType: "qianchuan",
        sheet: serializeSheet({ ...sheet, read_only_reason: history.readOnlyReason }),
        versionRepository,
        inputVersionRepository,
        metricRegistry: QIANCHUAN_METRIC_REGISTRY,
        readOnlyReason: history.readOnlyReason,
        repository,
      });
    },

    // 仅供受控维护脚本调用：先 dry-run，再显式 apply；只追加系统重算版本。
    inspectHistoricalHourlyMetricRepairs,
    repairHistoricalHourlyMetrics,

    async listInputEvidence(id) {
      const review = await this.getReview(id);
      return review.inputVersions.map((input) => ({
        ...input,
        metricsCount: Object.keys(input.basePatch || {}).length,
      }));
    },

    async listPluginInputTargets(value = toShanghaiDate(now())) {
      const day = await this.listDay(value);
      const inputSchemaVersion = "qianchuan-v1";
      const targets = await Promise.all(
        day.sheets.map(async (sheet) => {
          const submissionKey = `plugin:qianchuan:${sheet.id}:${crypto.randomUUID()}`;
          const token = await requireInputAdoption().issuePluginToken({
            sheetId: sheet.id,
            submissionKey,
            inputSchemaVersion,
          });
          return {
            sheetId: Number(sheet.id),
            baseRevision: Number(sheet.revision),
            submissionKey,
            inputSchemaVersion,
            token,
          };
        })
      );
      return { businessDate: day.businessDate, targets };
    },

    async listUnresolvedPluginInputs() {
      requireInputAdoption();
      const inputs = await inputVersionRepository.listUnresolvedPluginInputs({
        sheetType: "qianchuan",
      });
      return inputs.map((input) => ({
        id: Number(input.id),
        submissionKey: input.submission_key,
        capturedAt: input.captured_at || null,
        createdAt: input.created_at || null,
        reviewReasonCode: input.review_reason_code || "SHEET_INPUT_TARGET_UNRESOLVED",
        evidenceCount: Array.isArray(input.evidence) ? input.evidence.length : 0,
      }));
    },

    async submitPluginInput(input = {}) {
      return requireInputAdoption().submitPlugin(input);
    },

    async createOcrInput(id, input = {}) {
      return requireInputAdoption().createOcrCandidate({ sheetId: id, input });
    },

    async prepareOcrInput(id, input = {}) {
      return prepareOcrInput(id, input);
    },

    async submitOcrInput(id, input = {}) {
      return submitOcrInput(id, input);
    },

    async submitManualInput(id, input = {}) {
      return requireInputAdoption().createManualCandidate({
        sheetId: id,
        expectedRevision: input.expectedRevision,
        input: {
          submissionKey:
            input.submissionKey || `manual:qianchuan:${id}:${crypto.randomUUID()}`,
          inputSchemaVersion:
            input.inputSchemaVersion || QIANCHUAN_METRIC_REGISTRY.schemaVersion,
          basePatch: input.basePatch || {},
          rawPayload: {
            inputMethod: "manual_calculated",
            calculationReason: input.reason || null,
          },
          evidence: [],
          sourceMetadata: {
            calculationReason: input.reason,
          },
          actorId: input.actorId || null,
          actorName: input.actorName || null,
          capturedAt: input.capturedAt || null,
        },
      });
    },

    async adoptInputCandidate(id, inputVersionId, input = {}) {
      return requireInputAdoption().adoptCandidate({
        sheetId: id,
        inputVersionId,
        expectedRevision: input.expectedRevision,
      });
    },

    async reopenAndAdoptInputCandidate(id, inputVersionId, input = {}) {
      return requireInputAdoption().reopenAndAdoptCandidate({
        sheetId: id,
        inputVersionId,
        expectedRevision: input.expectedRevision,
        completedRevisions: input.completedRevisions || {},
      });
    },

    async restoreMetricVersion(id, metricVersionId, input = {}) {
      return requireInputAdoption().restoreMetricVersion({
        sheetId: id,
        metricVersionId,
        expectedRevision: input.expectedRevision,
        reopen: Boolean(input.reopen),
        completedRevisions: input.completedRevisions || {},
      });
    },

    async assignUnresolvedInput(inputVersionId, input = {}) {
      return requireInputAdoption().assignUnresolvedInput({
        inputVersionId,
        sheetId: input.sheetId,
        expectedRevision: input.expectedRevision,
      });
    },

    async ignoreInputCandidate(inputVersionId, input = {}) {
      return requireInputAdoption().ignoreCandidate({
        inputVersionId,
        reason: input.reason,
        actorId: input.actorId,
        actorName: input.actorName,
      });
    },

    async upload(id, { file, sourceIp, capturedAt } = {}) {
      if (!snapshotService) throw sheetError("截图识别服务不可用", 503);
      const sheet = await saveCurrentVersion(
        assertSheetCanAcceptUpdates(await getRequiredSheet(id))
      );
      return runSheetProcessing({
        repository,
        sheet,
        action: async () => {
          const result = await snapshotService.uploadSnapshot({
            file,
            sourceIp,
            businessDate: dateText(
              sheet.business_date || sheet.businessDate
            ),
            qianchuanDataSheetId: Number(sheet.id),
            capturedAt,
            ...(Number.isInteger(Number(sheet.room_id ?? sheet.roomId)) &&
            Number(sheet.room_id ?? sheet.roomId) > 0
              ? { roomId: Number(sheet.room_id ?? sheet.roomId) }
              : {}),
            roomName: String(sheet.room_name || sheet.roomName || ""),
            accountName: String(sheet.account_name || sheet.accountName || ""),
            profileType: snapshotProfileType,
            compare: false,
            definitions: QIANCHUAN_METRIC_DEFINITIONS,
          });
          return applyRawMetrics(sheet, {
            rawMetrics: result.snapshot.metrics || {},
            snapshotId: result.snapshot.id,
          });
        },
      });
    },

    async importMetrics(id, { metrics = {}, rejectCompleted = false } = {}) {
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      if (rejectCompleted && sheet.status === "completed") {
        throw sheetError("数据单已确认，自动上传不会覆盖人工修正", 409);
      }
      return runSheetProcessing({
        repository,
        sheet,
        action: async () =>
          applyRawMetrics(sheet, {
            rawMetrics: metrics,
            snapshotId: null,
          }),
      });
    },
    async confirm(id, input = {}) {
      const { rawOverrides, unsupportedKeys } = splitRawMetricOverrides(
        input.manualOverrides || {}
      );
      if (unsupportedKeys.length) {
        throw sheetError("派生指标不能人工修正，请修改对应的 OCR 原值");
      }
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const currentVersion = versionRepository?.findCurrentVersion
          ? await versionRepository.findCurrentVersion({
              client,
              sheetType: "qianchuan",
              sheetId: lockedSheet.id,
            })
          : null;
        const currentBaseMetrics = metricVersionBaseMetrics(currentVersion);
        await assertCurrentVersionEvidence(currentVersion, client);
        const completionBlockers = currentVersion
          ? QIANCHUAN_METRIC_REGISTRY.completionBlockers(
              Object.keys(currentBaseMetrics).length
                ? currentBaseMetrics
                : metricMap(lockedSheet, "raw_metrics")
            )
          : [];
        if (completionBlockers.length) {
          throw sheetError("基础指标不完整，暂不能确认完成", {
            status: 409,
            code: "SHEET_COMPLETION_BLOCKED",
            details: { blockers: completionBlockers },
          });
        }
        const confirmed = await confirmWithRawOverrides(
          assertSheetCanAcceptUpdates(lockedSheet),
          input,
          rawOverrides,
          transactionRepository,
          Object.keys(currentBaseMetrics).length ? currentBaseMetrics : null
        );
        return persistConfirmedVersion({
          versionRepository,
          sheetType: "qianchuan",
          sheet: confirmed,
          client,
          sourceInputVersionId:
            currentVersion?.input_version_id ||
            currentVersion?.version_data?.sourceInputVersionId ||
            null,
        });
      }
      );
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async reset(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (versionRepository?.appendRecoveryRecord) {
          await versionRepository.appendRecoveryRecord({
            client,
            sheetType: "qianchuan",
            sheetId: sheet.id,
            versionData: buildRecoveryVersionPayload(sheet),
          });
        }
        const next = await transactionRepository.resetSheet(sheet.id, {
          expected_revision: input.expectedRevision,
        });
        if (!next) throw sheetRevisionConflict();
        await recalculateDependents(next, new Set(), transactionRepository);
        if (dashboardCaptureRepository?.invalidateBySheetId) {
          await dashboardCaptureRepository.invalidateBySheetId(next.id, { client });
        }
        return next;
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async updateContext(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (sheet.live_data_sheet_id ?? sheet.liveDataSheetId) {
          throw sheetError("关联直播数据单的实际时间请在直播数据单中修改", {
            status: 409,
            code: "SHEET_PREDECESSOR_INVALID",
          });
        }
        return applySheetContextUpdate({
          repository: transactionRepository,
          sheet,
          input,
          recalculateDependents: (next) =>
            recalculateDependents(next, new Set(), transactionRepository),
        });
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async setContinuation(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
        lockSheets,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (String(input.mode || "") === "manual_yes") {
          await lockSheets([sheet.id, Number(input.predecessorSheetId)]);
          await assertManualContinuationEdge({
            repository: transactionRepository,
            sheet,
            predecessorSheetId: Number(input.predecessorSheetId),
          });
        }
        return applySheetContinuationSetting({
          repository: transactionRepository,
          sheet,
          input,
          listContinuationCandidates: async (businessDate) =>
            transactionRepository.listContinuationCandidates
              ? transactionRepository.listContinuationCandidates(businessDate)
              : [],
          recalculateSheet: async (next) => {
            const recalculated = await recalculateSheet(
              next,
              {},
              transactionRepository
            );
            return persistSystemRecalculationVersion({
              versionRepository,
              sheetType: "qianchuan",
              sheet: recalculated,
              client,
            });
          },
          recalculateDependents: (next) =>
            recalculateDependents(next, new Set(), transactionRepository),
        });
      }, {
        additionalSheetIds: manualPredecessorLock(input),
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async listSnapshots(id, { includeAdjacentDays = false } = {}) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const sheet = await getRequiredSheet(id);
      const snapshots = await snapshotService.listCandidates({
        businessDate: dateText(sheet.business_date || sheet.businessDate),
        ...(Number.isInteger(Number(sheet.room_id ?? sheet.roomId)) &&
        Number(sheet.room_id ?? sheet.roomId) > 0
          ? { roomId: Number(sheet.room_id ?? sheet.roomId) }
          : {}),
        roomName: String(sheet.room_name || sheet.roomName || ""),
        accountName: String(sheet.account_name || sheet.accountName || ""),
        profileType: snapshotProfileType,
        includeAdjacentDays,
      });
      return {
        sheetId: Number(sheet.id),
        currentSnapshotId:
          sheet.current_snapshot_id === null ||
          sheet.current_snapshot_id === undefined
            ? null
            : Number(sheet.current_snapshot_id),
        snapshots,
      };
    },

    async setCurrentSnapshot(id, { snapshotId, expectedRevision } = {}) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const initialSheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      const snapshot = await getScopedSnapshot(initialSheet, snapshotId);
      const currentSnapshot = await getSnapshotForVersion(
        snapshotService,
        nullableSnapshotId(initialSheet)
      );
      const version = await findSnapshotVersion({
        sheet: initialSheet,
        snapshot,
        versionRepository,
        sheetType: "qianchuan",
      });
      const updated = await runLifecycle(id, { expectedRevision }, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(
          await persistCurrentSnapshotVersion({
            repository: transactionRepository,
            versionRepository,
            sheetType: "qianchuan",
            snapshotService,
            sheet: lockedSheet,
            client,
            snapshot: currentSnapshot,
          })
        );
        let next;
        if (version) {
          next = await applySnapshotVersion({
            repository: transactionRepository,
            sheet,
            version,
            recalculateDependents: (dependent) =>
              recalculateDependents(
                dependent,
                new Set(),
                transactionRepository
              ),
          });
        } else if (!hasRecognizedMetrics(snapshot)) {
          next = await transactionRepository.saveRecognition(sheet.id, {
            current_snapshot_id: Number(snapshot.id),
            raw_metrics: {},
            normalized_metrics: {},
            final_metrics: {},
            manual_overrides: {},
            calculation_warnings: [],
            upstream_changed: false,
            status: "pending",
          });
          await recalculateDependents(next, new Set(), transactionRepository);
        } else {
          const rawMetrics = snapshot.metrics || {};
          const calculation = await calculateSheetResult({
            repository: transactionRepository,
            sheet,
            sourceMetrics: rawMetrics,
            predecessorMetricsField: "raw_metrics",
            calculateMetrics,
            buildOptions: qianchuanCalculationOptions,
          });
          next = await transactionRepository.saveRecognition(sheet.id, {
            current_snapshot_id: Number(snapshot.id),
            raw_metrics: rawMetrics,
            normalized_metrics: calculation.metrics,
            final_metrics: {},
            manual_overrides: {},
            calculation_warnings: calculation.warnings,
            upstream_changed: false,
            status: statusAfterCalculation(calculation),
          });
          await recalculateDependents(next, new Set(), transactionRepository);
        }
        if (versionRepository?.appendCurrentVersion) {
          const persisted = await versionRepository.appendCurrentVersion({
            client,
            sheetType: "qianchuan",
            sheetId: next.id,
            snapshotId: Number(snapshot.id),
            ocrRequestId: snapshot.ocrRequestId || snapshot.ocr_request_id,
            versionData: buildVersionPayload(next, snapshot),
          });
          return persisted.sheet || next;
        }
        return next;
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async rerunSnapshotOcr(id, snapshotId, { expectedRevision } = {}) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      await getScopedSnapshot(sheet, snapshotId);
      await snapshotService.rerunOcr(snapshotId, {
        definitions: QIANCHUAN_METRIC_DEFINITIONS,
      });
      return this.setCurrentSnapshot(id, { snapshotId, expectedRevision });
    },
  };
}

module.exports = {
  createQianchuanDataSheetService,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  serializeSheet,
  sheetError,
};
