const crypto = require("node:crypto");
const { toShanghaiDate } = require("../db");
const {
  applyManualOverrides,
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../domain/live-data-sheet-metrics");
const {
  applySheetActualInfoUpdate,
  applySheetContextUpdate,
  assertSheetCanAcceptUpdates,
  assertManualContinuationEdge,
  applySheetContinuationSetting,
  applySheetRecognitionUpdate,
  calculateSheetResult,
  dateText,
  durationMinutes,
  findAutomaticPredecessor,
  isScheduleContextOverridden,
  metricMap,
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
  normalizeSheetContextInput,
  resolveContinuationSetting,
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
const {
  assertActualSegmentDoesNotOverlap,
  normalizeActualSegmentRange,
} = require("../domain/actual-live-segments");
const { normalizeExportRange } = require("./schedule-export");
const {
  buildActualDataExportWorkbook,
  formatActualDataExportFilename,
} = require("./live-data-sheet-export");
const { runSheetLifecycleTransaction } = require("./sheet-lifecycle-transaction");
const { historyClassification, partitionSheetsByHistory } = require("./sheet-history-classifier");
const { createSheetInputAdoptionService } = require("./sheet-input-adoption-service");
const { buildSheetReviewPresentation } = require("./sheet-review-presentation");
const { metricVersionBaseMetrics } = require("./sheet-metric-version-values");
const { sheetRevisionConflict } = require("./sheet-errors");
const { LIVE_METRIC_REGISTRY } = require("../domain/live-metric-registry");
const { createStorageEvidenceVerifier } = require("./sheet-input-evidence");
const { buildDayIntegrity } = require("./sheet-day-integrity");

function serializeSheet(row, { scheduleEntry = null } = {}) {
  const serialized = {
    ...serializeSheetBase(row),
    plannedStartMinute:
      scheduleEntry === null
        ? null
        : Number(scheduleEntry.start_minute ?? scheduleEntry.startMinute),
    plannedEndMinute:
      scheduleEntry === null
        ? null
        : Number(scheduleEntry.end_minute ?? scheduleEntry.endMinute),
    productName: String(readField(row, "product_name") || ""),
    calculatedMetrics:
      readField(row, "calculated_metrics") || {},
    notStartedReason:
      readField(row, "not_started_reason") || "",
  };
  const readOnlyReason = readField(row, "read_only_reason");
  if (readOnlyReason) serialized.readOnlyReason = String(readOnlyReason);
  return serialized;
}

function liveSourceMetricsForCalculation({ sheet, metrics }) {
  return applyManualOverrides(
    metrics,
    readField(sheet, "manual_overrides") || {}
  );
}

const LIVE_METRIC_SOURCE_FIELDS = ["normalized_metrics", "raw_metrics"];
const CONTINUATION_REPAIR_CALCULATION_VERSION = "live-continuation-repair-v1";

function liveSheetInputPatch(metrics = {}) {
  return Object.fromEntries(
    Object.entries(metrics || {}).filter(([key]) =>
      LIVE_METRIC_REGISTRY.fieldByKey[key]?.acceptsInput
    )
  );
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

function createLiveDataSheetService({
  pool,
  repository,
  scheduleRepository,
  snapshotService,
  browserSessionContainerService,
  actualSegmentRepository = null,
  versionRepository = null,
  inputVersionRepository = null,
  ocrPreviewRepository = null,
  inputVersioningService = null,
  storage = null,
  now = () => new Date(),
}) {
  const snapshotProfileType = "compass_live_dashboard";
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
      domain: "live",
      additionalSheetIds: options.additionalSheetIds || [],
      resolveAdditionalSheetIds: options.resolveAdditionalSheetIds || null,
      resolveAdditionalPartitions: options.resolveAdditionalPartitions || null,
      operation,
    });
  }

  function manualPredecessorLock(input = {}) {
    return String(input?.mode || "") === "manual_yes"
      ? [Number(input.predecessorSheetId)]
      : [];
  }

  function resolveActualContextPartitions(contextInput) {
    if (!actualSegmentRepository?.resolveActualContext) return null;
    return async ({ client, sheet, partitionForSheet }) => {
      const context = normalizeSheetContextInput(sheet, contextInput, {
        includeProductName: true,
      });
      const actualContext = await actualSegmentRepository.resolveActualContext({
        client,
        context,
        fallbackRoomId: readField(sheet, "room_id"),
      });
      return [
        partitionForSheet({
          room_id: actualContext.room_id ?? readField(sheet, "room_id"),
          account_name: context.account_name,
        }),
      ];
    };
  }

  async function getRequiredSheet(id) {
    const row = await repository.getSheet(id);
    if (!row) throw sheetError("数据单不存在", 404);
    return row;
  }

  function canReceiveInput(sheet) {
    try {
      assertSheetCanAcceptUpdates(sheet);
      return true;
    } catch {
      return false;
    }
  }

  const inputAdoption =
    pool && inputVersionRepository && inputVersioningService && versionRepository
      ? createSheetInputAdoptionService({
          pool,
          sheetType: "live",
          repository,
          inputService: inputVersioningService,
          inputRepository: inputVersionRepository,
           versionRepository,
           getSheet: getRequiredSheet,
           canWriteSheet: canReceiveInput,
           validatePluginSubmission: async ({ captureContext, sheet }) => {
             if (!browserSessionContainerService) {
               throw sheetError("直播大屏自动上传缺少浏览器会话校验服务", {
                 status: 503,
                 code: "SHEET_INPUT_SOURCE_UNVERIFIED",
               });
             }
             await browserSessionContainerService.assertCompassSubmission({
               captureContext,
               sheet,
             });
           },
           verifyEvidence,
           runLifecycle,
          calculationVersion: "live-input-v1",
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
              normalizeMetrics(baseMetrics),
              appliesContinuation ? normalizeMetrics(predecessorBaseMetrics) : null,
              {
                isContinuation: appliesContinuation,
                durationMinutes: durationMinutes(sheet),
                forceContinuation:
                  String(readField(sheet, "continuation_mode") || "auto") ===
                  "manual_yes",
              }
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
      liveDataSheetId: Number(sheet.id),
      capturedAt: input.capturedAt,
      ...(Number.isInteger(Number(sheet.room_id ?? sheet.roomId)) &&
      Number(sheet.room_id ?? sheet.roomId) > 0
        ? { roomId: Number(sheet.room_id ?? sheet.roomId) }
        : {}),
      roomName: String(sheet.room_name || sheet.roomName || ""),
      accountName: String(sheet.account_name || sheet.accountName || ""),
      profileType: snapshotProfileType,
      compare: false,
      retainOnOcrFailure: true,
    });
    const snapshot = uploaded.snapshot;
    const details = await snapshotService.getSnapshotDetails(snapshot.id);
    const preview = await requireOcrPreviewRepository().createPreview({
      sheetType: "live",
      sheetId: sheet.id,
      snapshotId: snapshot.id,
      contentSha256,
      basePatch: liveSheetInputPatch(snapshot.metrics),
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
      sheetType: "live",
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
          input.inputSchemaVersion || LIVE_METRIC_REGISTRY.schemaVersion,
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

  async function importMetricsInternal(
    id,
    { metrics = {}, productName = "", captureContext = null, rejectCompleted = false } = {}
  ) {
    const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
    if (rejectCompleted && sheet.status === "completed") {
      throw sheetError("数据单已确认，自动上传不会覆盖人工修正", 409);
    }
    if (captureContext && browserSessionContainerService) {
      await browserSessionContainerService.assertCompassSubmission({
        captureContext,
        sheet,
      });
    }
    return runSheetProcessing({
      repository,
      sheet,
      action: async () =>
        applyRawMetrics(sheet, {
          rawMetrics: metrics,
          productName,
          snapshotId: null,
        }),
    });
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
      sourceMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      predecessorMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      saveMetricsField: "calculated_metrics",
      buildOptions: ({ sheet, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(sheet),
        forceContinuation,
      }),
      prepareSourceMetrics: liveSourceMetricsForCalculation,
      preparePredecessorMetrics: liveSourceMetricsForCalculation,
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
      sourceMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      predecessorMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      saveMetricsField: "calculated_metrics",
      buildOptions: ({ sheet, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(sheet),
        forceContinuation,
      }),
      prepareSourceMetrics: liveSourceMetricsForCalculation,
      preparePredecessorMetrics: liveSourceMetricsForCalculation,
      preserveCompletion,
      buildFinalMetricsForCompleted: ({ metrics, sheet }) =>
        buildFinalMetrics(metrics, {}, {
          durationMinutes: durationMinutes(sheet),
        }),
    });
  }

  async function recalculateAndPersistCurrentVersion(
    sheet,
    client,
    activeRepository = repository
  ) {
    const recalculated = await recalculateSheet(sheet, {}, activeRepository);
    return persistSystemRecalculationVersion({
      versionRepository,
      sheetType: "live",
      sheet: recalculated,
      client,
    });
  }

  function normalizeContinuationRepairRange(input = {}) {
    const startDate = String(input.startDate || "").trim();
    const endDate = String(input.endDate || startDate).trim();
    if (!startDate || !endDate) {
      throw sheetError("历史接播重算必须指定开始和结束日期", {
        status: 400,
        code: "SHEET_RECALCULATION_RANGE_REQUIRED",
      });
    }
    const normalizedStart = normalizeDate(startDate);
    const normalizedEnd = normalizeDate(endDate);
    if (normalizedStart > normalizedEnd) {
      throw sheetError("历史接播重算的开始日期不能晚于结束日期", {
        status: 400,
        code: "SHEET_RECALCULATION_RANGE_INVALID",
      });
    }
    return { startDate: normalizedStart, endDate: normalizedEnd };
  }

  async function previewCompletedContinuationRepair(
    sheet,
    activeRepository = repository,
    client = null
  ) {
    const predecessorSheetId = Number(readField(sheet, "predecessor_sheet_id"));
    if (String(readField(sheet, "status") || "") !== "completed") {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "not_completed" };
    }
    if (!Number.isInteger(predecessorSheetId) || predecessorSheetId <= 0) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "not_continuation" };
    }
    if (!versionRepository?.findCurrentVersion) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "versioning_unavailable" };
    }
    const currentVersion = await versionRepository.findCurrentVersion({
      client,
      sheetType: "live",
      sheetId: sheet.id,
    });
    if (!currentVersion) {
      // 没有指标版本时不修改已完成历史；先保留原始记录，避免制造无法还原的修复。
      return { sheetId: Number(sheet.id), status: "skipped", reason: "current_version_missing" };
    }
    if (!Object.keys(metricVersionBaseMetrics(currentVersion)).length) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "current_version_metrics_missing" };
    }
    const sourceMetrics = metricMap(sheet, LIVE_METRIC_SOURCE_FIELDS);
    if (!Object.keys(sourceMetrics).length) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "source_metrics_missing" };
    }
    const calculation = await calculateSheetResult({
      repository: activeRepository,
      sheet,
      sourceMetrics,
      predecessorMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      calculateMetrics,
      buildOptions: ({ sheet: target, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(target),
        forceContinuation,
      }),
      prepareSourceMetrics: liveSourceMetricsForCalculation,
      preparePredecessorMetrics: liveSourceMetricsForCalculation,
    });
    if (calculation.waitingPredecessor) {
      return { sheetId: Number(sheet.id), status: "skipped", reason: "predecessor_pending" };
    }
    const finalMetrics = buildFinalMetrics(calculation.metrics, {}, {
      durationMinutes: durationMinutes(sheet),
    });
    const changedCalculatedKeys = changedMetricKeys(
      readField(sheet, "calculated_metrics") || {},
      calculation.metrics
    );
    const changedFinalKeys = changedMetricKeys(
      readField(sheet, "final_metrics") || {},
      finalMetrics
    );
    const changedKeys = [...new Set([...changedCalculatedKeys, ...changedFinalKeys])];
    return {
      sheetId: Number(sheet.id),
      predecessorSheetId,
      status: changedKeys.length ? "candidate" : "unchanged",
      changedMetricKeys: changedKeys,
      calculation,
      finalMetrics,
    };
  }

  async function inspectHistoricalContinuationRepairs(input = {}) {
    const range = normalizeContinuationRepairRange(input);
    if (!repository.listByDateRange) {
      throw sheetError("当前数据单仓库不支持按日期检查历史接播", {
        status: 503,
        code: "SHEET_RECALCULATION_UNAVAILABLE",
      });
    }
    const rows = await repository.listByDateRange(range.startDate, range.endDate);
    const items = [];
    for (const sheet of rows) {
      const result = await previewCompletedContinuationRepair(sheet);
      if (result.status !== "skipped" || result.reason !== "not_continuation") {
        items.push(result);
      }
    }
    return {
      ...range,
      inspected: rows.length,
      candidates: items.filter((item) => item.status === "candidate"),
      unchanged: items.filter((item) => item.status === "unchanged"),
      skipped: items.filter((item) => item.status === "skipped"),
    };
  }

  async function repairHistoricalContinuationMetrics(input = {}) {
    const inspection = await inspectHistoricalContinuationRepairs(input);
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
            const lockedPreview = await previewCompletedContinuationRepair(
              sheet,
              transactionRepository,
              client
            );
            if (lockedPreview.status !== "candidate") return lockedPreview;
            const recalculated = await recalculateSheet(
              sheet,
              { preserveCompletion: true },
              transactionRepository
            );
            await persistSystemRecalculationVersion({
              versionRepository,
              sheetType: "live",
              sheet: recalculated,
              client,
              calculationVersion: CONTINUATION_REPAIR_CALCULATION_VERSION,
              recalculationReason: "reapply_continuation_delta",
            });
            return {
              ...lockedPreview,
              status: "repaired",
            };
          },
          { additionalSheetIds: [candidate.predecessorSheetId] }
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

  async function applyRawMetrics(sheet, { rawMetrics, productName, snapshotId }) {
    const normalizedMetrics = normalizeMetrics(rawMetrics);
    const updated = await applySheetRecognitionUpdate({
      repository,
      sheet,
      sourceMetrics: normalizedMetrics,
      predecessorMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      calculateMetrics,
      buildOptions: ({ sheet, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(sheet),
        forceContinuation,
      }),
      prepareSourceMetrics: liveSourceMetricsForCalculation,
      preparePredecessorMetrics: liveSourceMetricsForCalculation,
      buildSaveInput: (calculation) => ({
        current_snapshot_id: snapshotId,
        product_name: productName || null,
        raw_metrics: rawMetrics,
        normalized_metrics: normalizedMetrics,
        calculated_metrics: calculation.metrics,
      }),
      recalculateDependents,
    });
    return serializeSheet(await saveCurrentVersion(updated));
  }

  async function applyEmptySnapshot(sheet, snapshotId) {
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: snapshotId,
      product_name: null,
      raw_metrics: {},
      normalized_metrics: {},
      calculated_metrics: {},
      final_metrics: {},
      manual_overrides: {},
      calculation_warnings: [],
      upstream_changed: false,
      status: "pending",
    });
    await recalculateDependents(updated);
    return serializeSheet(await saveCurrentVersion(updated));
  }

  async function calculateFinalMetricsForConfirmation(
    sheet,
    manualOverrides,
    sourceMetricsOverride = null,
    predecessorMetricsOverride = null
  ) {
    const sourceMetrics =
      sourceMetricsOverride ||
      metricMap(sheet, LIVE_METRIC_SOURCE_FIELDS);
    if (!Object.keys(sourceMetrics).length) {
      throw sheetError("请先上传并完成截图识别");
    }
    const result = await calculateSheetResult({
      repository,
      sheet: {
        ...sheet,
        manual_overrides: manualOverrides,
      },
      sourceMetrics,
      predecessorMetricsField: LIVE_METRIC_SOURCE_FIELDS,
      predecessorMetricsOverride,
      calculateMetrics,
      buildOptions: ({ sheet, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(sheet),
        forceContinuation,
      }),
      prepareSourceMetrics: liveSourceMetricsForCalculation,
      preparePredecessorMetrics: liveSourceMetricsForCalculation,
    });
    if (result.waitingPredecessor) {
      throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存", {
        status: 409,
        code: "SHEET_PREDECESSOR_PENDING",
      }, {
        resolveAdditionalPartitions: resolveActualContextPartitions(input),
      });
    }
    return result;
  }

  async function saveCurrentVersion(sheet) {
    return persistCurrentSnapshotVersion({
      repository,
      versionRepository,
      sheetType: "live",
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

  function hasRecognizedMetrics(snapshot) {
    return snapshot.status === "success" &&
      Object.keys(snapshot.metrics || {}).length > 0;
  }

  return {
    async listDay(value = toShanghaiDate(now())) {
      const businessDate = normalizeDate(value);
      const partitioned = partitionSheetsByHistory(
        await repository.listByBusinessDate(businessDate)
      );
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
          sheetType: "live",
          sheets,
          inputVersionRepository,
        }),
      };
    },

    async get(id) {
      const sheet = await getRequiredSheet(id);
      const history = historyClassification(sheet);
      return serializeSheet({ ...sheet, read_only_reason: history.readOnlyReason });
    },

    async getReview(id) {
      const sheet = await getRequiredSheet(id);
      const history = historyClassification(sheet);
      return buildSheetReviewPresentation({
        sheetType: "live",
        sheet: serializeSheet({ ...sheet, read_only_reason: history.readOnlyReason }),
        versionRepository,
        inputVersionRepository,
        metricRegistry: LIVE_METRIC_REGISTRY,
        readOnlyReason: history.readOnlyReason,
        repository,
      });
    },

    // 仅供受控维护脚本调用：先 dry-run，再显式 apply；不会覆盖任何来源或人工版本。
    inspectHistoricalContinuationRepairs,
    repairHistoricalContinuationMetrics,

    async listInputEvidence(id) {
      const review = await this.getReview(id);
      return review.inputVersions;
    },

    async listPluginInputTargets(value = toShanghaiDate(now())) {
      const day = await this.listDay(value);
      const inputSchemaVersion = "live-v1";
      const targets = await Promise.all(
        day.sheets.map(async (sheet) => {
          const submissionKey = `plugin:live:${sheet.id}:${crypto.randomUUID()}`;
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
        sheetType: "live",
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
            input.submissionKey || `manual:live:${id}:${crypto.randomUUID()}`,
          inputSchemaVersion:
            input.inputSchemaVersion || LIVE_METRIC_REGISTRY.schemaVersion,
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

    async listByHostName(hostName, options = {}) {
      const normalizedHostName = String(hostName || "").trim();
      if (!normalizedHostName) throw sheetError("缺少主播名称", 400);
      if (!repository.listByHostName) {
        throw sheetError("主播场次查询不可用", 503);
      }
      const hasStart = Boolean(options.startDate);
      const hasEnd = Boolean(options.endDate);
      if (hasStart !== hasEnd) {
        throw sheetError("日期范围不完整", 400);
      }
      const range =
        hasStart && hasEnd
          ? {
              startDate: normalizeDate(options.startDate),
              endDate: normalizeDate(options.endDate),
            }
          : {};
      const rows = await repository.listByHostName(normalizedHostName, range);
      return {
        hostName: normalizedHostName,
        ...range,
        sheets: rows.map(serializeSheet),
      };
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
            businessDate: dateText(sheet.business_date || sheet.businessDate),
            liveDataSheetId: Number(sheet.id),
            capturedAt,
            ...(Number.isInteger(Number(sheet.room_id ?? sheet.roomId)) &&
            Number(sheet.room_id ?? sheet.roomId) > 0
              ? { roomId: Number(sheet.room_id ?? sheet.roomId) }
              : {}),
            roomName: String(sheet.room_name || sheet.roomName || ""),
            accountName: String(sheet.account_name || sheet.accountName || ""),
            profileType: snapshotProfileType,
            compare: false,
          });
          const rawMetrics = result.snapshot.metrics || {};
          const productName = String(
            result.snapshot.modules?.products?.card?.title || ""
          ).trim();
          return applyRawMetrics(sheet, {
            rawMetrics,
            productName,
            snapshotId: result.snapshot.id,
          });
        },
      });
    },

    async importMetrics(id, input = {}) {
      return importMetricsInternal(id, input);
    },

    async importDashboardMetrics(id, input = {}) {
      const submissionKey = String(input.submissionKey || "").trim();
      if (!submissionKey) {
        throw sheetError("直播大屏自动上传缺少场次防重键", 400);
      }
      if (!browserSessionContainerService) {
        throw sheetError("直播大屏自动上传缺少浏览器会话校验服务", 503);
      }
      if (!input.captureContext || typeof input.captureContext !== "object") {
        throw sheetError("直播大屏自动上传缺少浏览器会话上下文", 409);
      }
      if (!repository.claimDashboardImport) {
        throw new Error("直播大屏导入状态存储未启用，请先完成数据库迁移");
      }
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      if (sheet.status === "completed") {
        return {
          sheet: serializeSheet(sheet),
          idempotent: true,
          protected: true,
        };
      }
      if (input.forceOverwrite === true) {
        const importedSheet = await importMetricsInternal(sheet.id, {
          ...input,
          rejectCompleted: true,
        });
        await repository.markDashboardImportImported(sheet.id);
        return {
          sheet: importedSheet,
          idempotent: false,
          overwritten: true,
        };
      }
      const claimed = await repository.claimDashboardImport(sheet.id, submissionKey);
      if (!claimed) {
        const latest = await getRequiredSheet(sheet.id);
        return {
          sheet: serializeSheet(latest),
          idempotent:
            latest.status === "completed" || latest.dashboard_import_status === "imported",
          pending: latest.dashboard_import_status === "processing",
          protected: latest.status === "completed",
        };
      }
      try {
        const importedSheet = await importMetricsInternal(sheet.id, {
          ...input,
          rejectCompleted: true,
        });
        await repository.markDashboardImportImported(sheet.id);
        return { sheet: importedSheet, idempotent: false };
      } catch (error) {
        await repository.markDashboardImportFailed(
          sheet.id,
          error.message || "直播大屏自动上传失败"
        );
        throw error;
      }
    },
    async confirm(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        const currentVersion = versionRepository?.findCurrentVersion
          ? await versionRepository.findCurrentVersion({
              client,
              sheetType: "live",
              sheetId: sheet.id,
            })
          : null;
        const baseMetrics = metricVersionBaseMetrics(currentVersion);
        const predecessorSheetId = Number(
          readField(sheet, "predecessor_sheet_id")
        );
        const predecessorVersion =
          Number.isInteger(predecessorSheetId) && predecessorSheetId > 0 &&
          versionRepository?.findCurrentVersion
            ? await versionRepository.findCurrentVersion({
                client,
                sheetType: "live",
                sheetId: predecessorSheetId,
              })
            : null;
        const predecessorBaseMetrics = metricVersionBaseMetrics(predecessorVersion);
        await assertCurrentVersionEvidence(currentVersion, client);
        const completionBlockers = currentVersion
          ? LIVE_METRIC_REGISTRY.completionBlockers(
              Object.keys(baseMetrics).length
                ? baseMetrics
                : readField(sheet, "raw_metrics") || {}
            )
          : [];
        if (completionBlockers.length) {
          throw sheetError("基础指标不完整，暂不能确认完成", {
            status: 409,
            code: "SHEET_COMPLETION_BLOCKED",
            details: { blockers: completionBlockers },
          });
        }
        const manualOverrides = {
          ...(readField(sheet, "manual_overrides") || {}),
          ...(input.manualOverrides || {}),
        };
        const calculation = await calculateFinalMetricsForConfirmation(
          sheet,
          manualOverrides,
          Object.keys(baseMetrics).length ? baseMetrics : null,
          Object.keys(predecessorBaseMetrics).length
            ? predecessorBaseMetrics
            : null
        );
        const next = await transactionRepository.confirmSheet(sheet.id, {
          manual_overrides: manualOverrides,
          raw_metrics: Object.keys(baseMetrics).length
            ? baseMetrics
            : readField(sheet, "raw_metrics") || {},
          calculated_metrics: calculation.metrics,
          final_metrics: buildFinalMetrics(calculation.metrics, {}, {
            durationMinutes: durationMinutes(sheet),
          }),
          notes: String(input.notes || readField(sheet, "notes") || ""),
          upstream_changed: false,
          expected_revision: input.expectedRevision,
        });
        if (!next) throw sheetRevisionConflict();
        await recalculateDependents(next, new Set(), transactionRepository);
        return persistConfirmedVersion({
          versionRepository,
          sheetType: "live",
          sheet: next,
          client,
          sourceInputVersionId:
            currentVersion?.input_version_id ||
            currentVersion?.version_data?.sourceInputVersionId ||
            null,
        });
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async markNotStarted(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        const reason = String(input.reason || "").trim();
        if (!reason) throw sheetError("请填写未开播原因");
        const next = await transactionRepository.markNotStarted(sheet.id, {
          not_started_reason: reason,
          notes: String(input.notes || ""),
          expected_revision: input.expectedRevision,
        });
        if (!next) throw sheetRevisionConflict();
        await recalculateDependents(next, new Set(), transactionRepository);
        return next;
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async reset(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
        lockSheets,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (versionRepository?.appendRecoveryRecord) {
          await versionRepository.appendRecoveryRecord({
            client,
            sheetType: "live",
            sheetId: sheet.id,
            versionData: buildRecoveryVersionPayload(sheet),
          });
        }
        const next = await transactionRepository.resetSheet(sheet.id, {
          expected_revision: input.expectedRevision,
        });
        if (!next) throw sheetRevisionConflict();
        await recalculateDependents(next, new Set(), transactionRepository);
        return next;
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async updateContext(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
        lockSheets,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (actualSegmentRepository?.updateLiveContext) {
          const context = {
            ...normalizeSheetContextInput(sheet, input, {
              includeProductName: true,
            }),
            expected_revision: input.expectedRevision,
          };
          const synchronized = await actualSegmentRepository.updateLiveContext({
            client,
            liveDataSheetId: sheet.id,
            context,
          });
          if (!synchronized?.liveSheet) throw sheetRevisionConflict();
          const versionSynced = await recalculateAndPersistCurrentVersion(
            synchronized.liveSheet,
            client,
            transactionRepository
          );
          await recalculateDependents(
            versionSynced,
            new Set(),
            transactionRepository
          );
          return versionSynced;
        }
        return applySheetContextUpdate({
          repository: transactionRepository,
          sheet,
          input,
          includeProductName: true,
          recalculateDependents: (next) =>
            recalculateDependents(next, new Set(), transactionRepository),
        });
      }, {
        resolveAdditionalPartitions: resolveActualContextPartitions(input),
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async createActualSegment(id, input = {}) {
      if (!actualSegmentRepository?.createActualSegment) {
        throw sheetError("实际数据单分段能力不可用，请先完成数据库迁移", 503);
      }
      const created = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
      }) => {
        const sourceSheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (!sourceSheet.context_overridden && !sourceSheet.contextOverridden) {
          throw sheetError("请先保存当前数据单的实际结束时间，再新增续播", {
            status: 409,
            code: "SHEET_PREDECESSOR_INVALID",
          });
        }
        const scheduleEntryId =
          sourceSheet.schedule_entry_id ?? sourceSheet.scheduleEntryId;
        if (scheduleEntryId === null || scheduleEntryId === undefined) {
          throw sheetError("对应排班已删除，不能新增实际直播数据单", {
            status: 409,
            code: "SHEET_PREDECESSOR_INVALID",
          });
        }
        const range = normalizeActualSegmentRange(input);
        const segments = transactionRepository.listByScheduleEntryId
          ? await transactionRepository.listByScheduleEntryId(scheduleEntryId)
          : [];
        assertActualSegmentDoesNotOverlap(range, segments);
        const next = await actualSegmentRepository.createActualSegment({
          ...(client ? { client } : {}),
          sourceSheetId: sourceSheet.id,
          range: {
            start_minute: range.startMinute,
            end_minute: range.endMinute,
          },
        });
        if (!next?.liveSheet) throw sheetRevisionConflict();
        return next;
      });
      return serializeSheet(await getRequiredSheet(created.liveSheet.id));
    },

    async deleteActualSegment(id, input = {}) {
      if (!actualSegmentRepository?.deleteActualSegment) {
        throw sheetError("实际数据单分段能力不可用，请先完成数据库迁移", 503);
      }
      const deleted = await runLifecycle(id, input, async ({
        client,
        sheet: lockedSheet,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        if (Number(sheet.segment_no ?? sheet.segmentNo ?? 1) <= 1) {
          throw sheetError("排班生成的主数据单不能删除", {
            status: 409,
            code: "SHEET_SEGMENT_HAS_FACTS",
          });
        }
        return actualSegmentRepository.deleteActualSegment({
          ...(client ? { client } : {}),
          liveDataSheetId: sheet.id,
        });
      });
      if (!deleted) {
        throw sheetRevisionConflict();
      }
      return {
        id: Number(deleted.id),
        segmentNo: Number(deleted.segment_no ?? deleted.segmentNo ?? 1),
        deleted: true,
      };
    },

    async exportActual(input = {}) {
      const range = normalizeExportRange(input, now());
      const rows = await repository.listByDateRange(range.startDate, range.endDate);
      const sheets = rows
        .map(serializeSheet)
        .filter(
          (sheet) =>
            sheet.contextOverridden &&
            sheet.status !== "not_started" &&
            (!range.roomName || sheet.roomName === range.roomName)
        );
      return {
        buffer: await buildActualDataExportWorkbook(sheets, range, {
          generatedAt: now().toISOString(),
        }),
        filename: formatActualDataExportFilename(range),
      };
    },

    async saveActualInfo(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
        repository: transactionRepository,
        sheet: lockedSheet,
        lockSheets,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        const candidates = transactionRepository.listContinuationCandidates
          ? await transactionRepository.listContinuationCandidates(
              dateText(sheet.business_date || sheet.businessDate)
            )
          : [];
        if (actualSegmentRepository?.updateLiveContext) {
          const context = {
            ...normalizeSheetContextInput(sheet, input.context || {}, {
              includeProductName: true,
            }),
            expected_revision: input.expectedRevision,
          };
          const continuation = await resolveContinuationSetting({
            sheet: { ...sheet, ...context },
            input: input.continuation || {},
            listContinuationCandidates: async () => candidates,
          });
          if (continuation.mode === "manual_yes") {
            await lockSheets([sheet.id, continuation.predecessorSheetId]);
            await assertManualContinuationEdge({
              repository: transactionRepository,
              sheet: { ...sheet, ...context },
              predecessorSheetId: continuation.predecessorSheetId,
            });
          }
          const synchronized = await actualSegmentRepository.updateLiveContext({
            client,
            liveDataSheetId: sheet.id,
            context,
            continuation,
          });
          if (!synchronized?.liveSheet) throw sheetRevisionConflict();
          const versionSynced = await recalculateAndPersistCurrentVersion(
            synchronized.liveSheet,
            client,
            transactionRepository
          );
          await recalculateDependents(
            versionSynced,
            new Set(),
            transactionRepository
          );
          return versionSynced;
        }
        return applySheetActualInfoUpdate({
          repository: transactionRepository,
          sheet,
          input,
          includeProductName: true,
          listContinuationCandidates: async () => candidates,
          recalculateSheet: (next) =>
            recalculateAndPersistCurrentVersion(next, client, transactionRepository),
          recalculateDependents: (next) =>
            recalculateDependents(next, new Set(), transactionRepository),
        });
      }, {
        additionalSheetIds: manualPredecessorLock(input.continuation),
        resolveAdditionalPartitions: resolveActualContextPartitions(input.context || {}),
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
        const mode = String(input.mode || "");
        if (mode === "manual_yes") {
          await lockSheets([sheet.id, Number(input.predecessorSheetId)]);
        }
        return applySheetContinuationSetting({
          repository: transactionRepository,
          sheet,
          input,
          listContinuationCandidates: async (businessDate) =>
            transactionRepository.listContinuationCandidates
              ? transactionRepository.listContinuationCandidates(businessDate)
              : [],
          recalculateSheet: (next) =>
            recalculateAndPersistCurrentVersion(next, client, transactionRepository),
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
        sheetType: "live",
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
            sheetType: "live",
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
            product_name: null,
            raw_metrics: {},
            normalized_metrics: {},
            calculated_metrics: {},
            final_metrics: {},
            manual_overrides: {},
            calculation_warnings: [],
            upstream_changed: false,
            status: "pending",
          });
          await recalculateDependents(next, new Set(), transactionRepository);
        } else {
          const rawMetrics = snapshot.metrics || {};
          const normalizedMetrics = normalizeMetrics(rawMetrics);
          next = await applySheetRecognitionUpdate({
            repository: transactionRepository,
            sheet,
            sourceMetrics: normalizedMetrics,
            predecessorMetricsField: LIVE_METRIC_SOURCE_FIELDS,
            calculateMetrics,
            buildOptions: ({ sheet: current, isContinuation, forceContinuation }) => ({
              isContinuation,
              durationMinutes: durationMinutes(current),
              forceContinuation,
            }),
            prepareSourceMetrics: liveSourceMetricsForCalculation,
            preparePredecessorMetrics: liveSourceMetricsForCalculation,
            buildSaveInput: (calculation) => ({
              current_snapshot_id: Number(snapshot.id),
              product_name: String(
                snapshot.modules?.products?.card?.title || ""
              ).trim() || null,
              raw_metrics: rawMetrics,
              normalized_metrics: normalizedMetrics,
              calculated_metrics: calculation.metrics,
            }),
            recalculateDependents: (dependent) =>
              recalculateDependents(
                dependent,
                new Set(),
                transactionRepository
              ),
          });
        }
        if (versionRepository?.appendCurrentVersion) {
          const persisted = await versionRepository.appendCurrentVersion({
            client,
            sheetType: "live",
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
      await snapshotService.rerunOcr(snapshotId);
      return this.setCurrentSnapshot(id, { snapshotId, expectedRevision });
    },
  };
}

module.exports = {
  createLiveDataSheetService,
  findAutomaticPredecessor,
  isScheduleContextOverridden,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  serializeSheet,
  sheetError,
};
