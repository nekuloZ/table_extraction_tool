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
  applySheetContextUpdate,
  dateText,
  durationMinutes,
  hasMetricValues,
  isScheduleContextOverridden,
  normalizeDate,
  readField,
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
  buildRecoveryVersionPayload,
  persistConfirmedVersion,
  persistCurrentSnapshotVersion,
  persistSystemRecalculationVersion,
} = require("./sheet-snapshot-versions");
const { runSheetLifecycleTransaction } = require("./sheet-lifecycle-transaction");
const { createSheetInputAdoptionService } = require("./sheet-input-adoption-service");
const { buildSheetReviewPresentation } = require("./sheet-review-presentation");
const { metricVersionBaseMetrics } = require("./sheet-metric-version-values");
const {
  requiredExpectedRevision,
  sheetRevisionConflict,
} = require("./sheet-errors");
const { QIANCHUAN_METRIC_REGISTRY } = require("../domain/qianchuan-metric-registry");
const {
  QIANCHUAN_HOURLY_METRIC_SOURCES,
} = require("../domain/qianchuan-hourly-metrics");
const { createStorageEvidenceVerifier } = require("./sheet-input-evidence");
const { historyClassification, partitionSheetsByHistory } = require("./sheet-history-classifier");
const { buildDayIntegrity } = require("./sheet-day-integrity");
const { withTransaction } = require("../db/repositories/transaction");

const HOURLY_METRICS_REPAIR_CALCULATION_VERSION = "qianchuan-hourly-metrics-v1";
const LIVE_CONTEXT_SYNC_CALCULATION_VERSION = "qianchuan-live-context-sync-v1";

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

function liveContextForQianchuan(liveSheet) {
  const roomId = Number(readField(liveSheet, "room_id"));
  const context = {
    room_id: Number.isInteger(roomId) && roomId > 0 ? roomId : null,
    room_name: String(readField(liveSheet, "room_name") || "").trim(),
    host_name: String(readField(liveSheet, "host_name") || "").trim(),
    account_name: String(readField(liveSheet, "account_name") || "").trim(),
    operator_name: String(readField(liveSheet, "operator_name") || "").trim(),
    start_minute: Number(readField(liveSheet, "start_minute")),
    end_minute: Number(readField(liveSheet, "end_minute")),
  };
  return {
    business_date: dateText(readField(liveSheet, "business_date")),
    ...context,
    // 直播实际信息是场次上下文的唯一来源；千川的原始指标、证据和备注不在这里写入。
    actual_context: context,
  };
}

function qianchuanSnapshotForLiveActualSegment(liveSheet) {
  const liveDataSheetId = Number(readField(liveSheet, "id"));
  const liveContext = liveContextForQianchuan(liveSheet);
  return {
    // 同一原排班可以产生多个实际直播段，但千川表的 schedule_entry_id 是唯一的。
    // 续播千川单因此只绑定其对应的实际直播数据单，避免排班投影覆盖或误绑主场。
    schedule_entry_id: null,
    live_data_sheet_id: liveDataSheetId,
    room_id: liveContext.room_id,
    room_name_snapshot: String(
      readField(liveSheet, "room_name_snapshot") || liveContext.room_name || ""
    ),
    business_date: liveContext.business_date,
    room_name: liveContext.room_name,
    host_name: liveContext.host_name,
    account_name: liveContext.account_name,
    operator_name: liveContext.operator_name,
    start_minute: liveContext.start_minute,
    end_minute: liveContext.end_minute,
    schedule_context: readField(liveSheet, "schedule_context") || {},
    actual_context: liveContext.actual_context,
    schedule_revision: Number(readField(liveSheet, "source_schedule_revision") || 0),
    schedule_fingerprint: readField(liveSheet, "source_schedule_fingerprint") || "",
  };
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

  // 千川候选输入只影响自身；它与实际直播数据单的关联仅用于比较范围和身份口径，
  // 绝不能把直播接播链误当作千川的累计值扣减链。
  async function loadStandaloneQianTopology(activeRepository, sheetId) {
    const sheet = await activeRepository.getSheet(sheetId);
    if (!sheet) throw sheetError("数据单不存在", 404);
    return {
      topologyConfirmed: true,
      topologyUnconfirmed: false,
      predecessor: null,
      chainRows: [sheet],
      affectedRows: [sheet],
    };
  }

  function standaloneQianTopologyFromRows({ rows, root }) {
    const rootId = Number(readField(root, "id"));
    const lockedRoot = (rows || []).find(
      (row) => Number(readField(row, "id")) === rootId
    ) || root;
    return {
      topologyConfirmed: true,
      topologyUnconfirmed: false,
      predecessor: null,
      chainRows: [lockedRoot],
      affectedRows: [lockedRoot],
    };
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
           calculate: async ({ sheet, baseMetrics }) =>
             calculateMetrics(
               baseMetrics,
               null,
               qianchuanCalculationOptions({ sheet })
             ),
           loadTopologyScope: loadStandaloneQianTopology,
           orderTopologyScope: standaloneQianTopologyFromRows,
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

  async function recalculateDependents() {
    // 千川单据不沿直播接播链扣减；关联仅用于比较，所以没有下游重算。
  }

  async function recalculateSheet(
    sheet,
    { preserveCompletion = false } = {},
    activeRepository = repository
  ) {
    const rawMetrics = metricMap(sheet, "raw_metrics");
    if (!hasMetricValues(rawMetrics)) return sheet;
    const calculation = calculateMetrics(
      rawMetrics,
      null,
      qianchuanCalculationOptions({ sheet })
    );
    const keepCompleted = preserveCompletion && String(readField(sheet, "status")) === "completed";
    return activeRepository.saveRecalculation(sheet.id, {
      normalized_metrics: calculation.metrics,
      final_metrics: keepCompleted
        ? qianchuanFinalMetrics(sheet, calculation.metrics)
        : {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation, keepCompleted),
    });
  }

  async function applyRawMetrics(sheet, { rawMetrics, snapshotId }) {
    const calculation = calculateMetrics(
      rawMetrics,
      null,
      qianchuanCalculationOptions({ sheet })
    );
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: snapshotId,
      raw_metrics: rawMetrics,
      normalized_metrics: calculation.metrics,
      final_metrics: {},
      manual_overrides: {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation),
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

    const { rawOverrides } = splitRawMetricOverrides(
      metricMap(row, "manual_overrides")
    );
    // 补齐旧 OCR 缓存时保留已人工修正的原始字段，派生值始终重新计算。
    const refreshedRawMetrics = {
      ...(snapshot.metrics || {}),
      ...rawMetrics,
      ...normalizeMetrics(rawOverrides),
    };
    const calculation = calculateMetrics(
      refreshedRawMetrics,
      null,
      qianchuanCalculationOptions({ sheet: row })
    );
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
    const calculation = calculateMetrics(
      rawMetrics,
      null,
      qianchuanCalculationOptions({ sheet })
    );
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
    const calculation = calculateMetrics(
      rawMetrics,
      null,
      qianchuanCalculationOptions({ sheet })
    );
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

    const calculation = calculateMetrics(
      baseMetrics,
      null,
      qianchuanCalculationOptions({ sheet })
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

  async function recalculateAfterLiveContextSync(
    sheet,
    activeRepository = repository,
    client = null
  ) {
    const currentVersion = versionRepository?.findCurrentVersion
      ? await versionRepository.findCurrentVersion({
          client,
          sheetType: "qianchuan",
          sheetId: sheet.id,
        })
      : null;
    const versionBaseMetrics = metricVersionBaseMetrics(currentVersion);
    const rawMetrics = Object.keys(versionBaseMetrics).length
      ? versionBaseMetrics
      : metricMap(sheet, "raw_metrics");
    if (!hasMetricValues(rawMetrics)) return sheet;

    const calculation = calculateMetrics(
      rawMetrics,
      null,
      qianchuanCalculationOptions({ sheet })
    );
    const keepCompleted = String(readField(sheet, "status")) === "completed";
    const recalculated = await activeRepository.saveRecalculation(sheet.id, {
      normalized_metrics: calculation.metrics,
      final_metrics: keepCompleted
        ? qianchuanFinalMetrics(sheet, calculation.metrics)
        : {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation, keepCompleted),
    });
    if (!recalculated) throw sheetRevisionConflict();
    return persistSystemRecalculationVersion({
      versionRepository,
      sheetType: "qianchuan",
      sheet: recalculated,
      client,
      currentVersion,
      calculationVersion: LIVE_CONTEXT_SYNC_CALCULATION_VERSION,
      recalculationReason: "sync_live_actual_context",
    });
  }

  async function synchronizeFromLiveDataSheet({
    client = null,
    liveSheet,
    linkedSheet = null,
    activeRepository = null,
  } = {}) {
    const liveDataSheetId = Number(readField(liveSheet, "id"));
    if (!Number.isInteger(liveDataSheetId) || liveDataSheetId <= 0) {
      throw sheetError("直播数据单同步缺少有效场次", {
        status: 400,
        code: "QIANCHUAN_LIVE_SHEET_REQUIRED",
      });
    }
    const transactionRepository =
      activeRepository ||
      (client && repository?.withClient ? repository.withClient(client) : repository);
    let qianchuanSheet =
      linkedSheet ||
      (transactionRepository?.getByLiveDataSheetIdForUpdate
        ? await transactionRepository.getByLiveDataSheetIdForUpdate(liveDataSheetId)
        : transactionRepository?.getByLiveDataSheetId
          ? await transactionRepository.getByLiveDataSheetId(liveDataSheetId)
          : null);
    if (!qianchuanSheet) {
      const scheduleEntryId = Number(readField(liveSheet, "schedule_entry_id"));
      const segmentNo = Number(readField(liveSheet, "segment_no") || 1);
      const hasActualInput =
        readField(liveSheet, "has_actual_input") === true ||
        String(readField(liveSheet, "occurrence_state")) === "recorded";
      // 主场千川单与直播主段共享稳定 scheduleEntryId。仅在实际已发生、两侧都未绑定时
      // 自动补齐这一对一关联；续播和任何已有映射绝不按名称或时间猜测/改绑。
      if (
        segmentNo === 1 &&
        Number.isInteger(scheduleEntryId) &&
        scheduleEntryId > 0 &&
        hasActualInput &&
        typeof transactionRepository?.getByScheduleEntryIdForUpdate === "function" &&
        typeof transactionRepository?.bindLiveDataSheet === "function"
      ) {
        const scheduledQianchuanSheet = await transactionRepository.getByScheduleEntryIdForUpdate(
          scheduleEntryId
        );
        const scheduledLiveDataSheetId = Number(
          readField(scheduledQianchuanSheet, "live_data_sheet_id")
        );
        if (
          scheduledQianchuanSheet &&
          !Number.isInteger(scheduledLiveDataSheetId)
        ) {
          const linked = await transactionRepository.bindLiveDataSheet({
            qianchuanDataSheetId: scheduledQianchuanSheet.id,
            liveDataSheetId,
            reason: "系统补齐排班主场与实际直播数据单关联",
          });
          if (linked.status === "bound") {
            qianchuanSheet = linked.sheet;
          } else if (linked.status === "live_sheet_already_bound") {
            qianchuanSheet = transactionRepository.getByLiveDataSheetIdForUpdate
              ? await transactionRepository.getByLiveDataSheetIdForUpdate(liveDataSheetId)
              : await transactionRepository.getByLiveDataSheetId(liveDataSheetId);
          }
        }
      }
    }
    if (!qianchuanSheet) return null;
    if (typeof transactionRepository?.syncLiveDataSheetContext !== "function") {
      throw sheetError("千川数据单上下文同步不可用", {
        status: 503,
        code: "QIANCHUAN_LIVE_CONTEXT_SYNC_UNAVAILABLE",
      });
    }
    const synchronized = await transactionRepository.syncLiveDataSheetContext(
      qianchuanSheet.id,
      liveContextForQianchuan(liveSheet)
    );
    if (!synchronized) throw sheetRevisionConflict();
    return recalculateAfterLiveContextSync(
      synchronized,
      transactionRepository,
      client
    );
  }

  async function getLinkableLiveSheet({ client, liveDataSheetId, input }) {
    const liveRepository = liveDataSheetRepository?.withClient
      ? liveDataSheetRepository.withClient(client)
      : liveDataSheetRepository;
    const liveSheet = liveRepository?.getSheetForUpdate
      ? await liveRepository.getSheetForUpdate(liveDataSheetId)
      : liveRepository?.getSheet
        ? await liveRepository.getSheet(liveDataSheetId)
        : null;
    if (!liveSheet) {
      throw sheetError("要关联的实际直播数据单不存在", {
        status: 404,
        code: "QIANCHUAN_LIVE_SHEET_NOT_FOUND",
      });
    }
    const occurrenceState = String(
      readField(liveSheet, "occurrence_state") ||
        (readField(liveSheet, "status") === "completed" ? "recorded" : "waiting")
    );
    const hasActualInput =
      readField(liveSheet, "has_actual_input") === true || occurrenceState === "recorded";
    if (occurrenceState === "not_started" || !hasActualInput) {
      throw sheetError("只能关联已有实际录入的直播数据单", {
        status: 409,
        code: "QIANCHUAN_LIVE_SHEET_NOT_ACTUAL",
      });
    }
    const expectedLiveRevision = Number(input.liveExpectedRevision);
    if (
      Number.isInteger(expectedLiveRevision) &&
      expectedLiveRevision !== Number(readField(liveSheet, "revision"))
    ) {
      throw sheetRevisionConflict({
        sheetId: liveDataSheetId,
        expectedRevision: expectedLiveRevision,
        actualRevision: Number(readField(liveSheet, "revision")),
      });
    }
    return liveSheet;
  }

  async function bindLiveDataSheetWithinTransaction({
    id,
    input,
    liveDataSheetId,
    reason,
    client,
    transactionRepository,
    liveSheet,
  }) {
    if (typeof transactionRepository.bindLiveDataSheet !== "function") {
      throw sheetError("千川关联版本审计不可用", {
        status: 503,
        code: "QIANCHUAN_LIVE_SHEET_LINK_UNAVAILABLE",
      });
    }
    const result = await transactionRepository.bindLiveDataSheet({
      qianchuanDataSheetId: id,
      liveDataSheetId,
      expectedRevision: input.expectedRevision,
      reason,
      actorId: input.actorId || null,
      actorName: input.actorName || null,
    });
    if (result.status === "revision_conflict") {
      throw sheetRevisionConflict({
        sheetId: id,
        expectedRevision: input.expectedRevision,
        actualRevision: result.actualRevision,
      });
    }
    if (result.status === "live_sheet_already_bound") {
      throw sheetError("该实际直播数据单已关联另一张千川数据单", {
        status: 409,
        code: "QIANCHUAN_LIVE_SHEET_ALREADY_BOUND",
      });
    }
    if (result.status !== "bound" || !result.sheet) {
      throw sheetError("千川数据单关联失败", {
        status: 409,
        code: "QIANCHUAN_LIVE_SHEET_LINK_FAILED",
      });
    }
    const synchronized = await synchronizeFromLiveDataSheet({
      client,
      liveSheet,
      linkedSheet: result.sheet,
      activeRepository: transactionRepository,
    });
    return synchronized || result.sheet;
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

    async listLiveDataSheetLinkCandidates(id) {
      const qianchuanSheet = await getRequiredSheet(id);
      if (!liveDataSheetRepository?.listActualTopologyCandidates) {
        throw sheetError("实际直播数据单候选服务不可用", {
          status: 503,
          code: "QIANCHUAN_LIVE_SHEET_CANDIDATES_UNAVAILABLE",
        });
      }
      const rows = await liveDataSheetRepository.listActualTopologyCandidates(
        dateText(readField(qianchuanSheet, "business_date"))
      );
      // 只提供真实发生或已有实际输入的直播数据单；不按计划、姓名或时段替用户猜测。
      return rows
        .filter((row) => {
          const occurrenceState = String(readField(row, "occurrence_state") || "waiting");
          return occurrenceState !== "not_started" && (
            occurrenceState === "recorded" || Boolean(readField(row, "has_actual_input"))
          );
        })
        .map((row) => ({
          id: Number(row.id),
          revision: Number(readField(row, "revision") || 0),
          businessDate: dateText(readField(row, "business_date")),
          roomName: String(readField(row, "room_name") || ""),
          accountName: String(readField(row, "account_name") || ""),
          hostName: String(readField(row, "host_name") || ""),
          startMinute: Number(readField(row, "start_minute") || 0),
          endMinute: Number(readField(row, "end_minute") || 0),
          occurrenceState: String(readField(row, "occurrence_state") || "waiting"),
        }));
    },

    // 仅供直播实际信息事务调用：按已确认关联同步场次上下文，绝不写入千川来源指标。
    async syncFromLiveDataSheet(input = {}) {
      return synchronizeFromLiveDataSheet(input);
    },

    // 仅供“新增续播”事务调用：创建独立千川单并绑定新实际直播段；不复制千川指标或证据。
    async createForLiveActualSegment({ client = null, liveSheet } = {}) {
      const liveDataSheetId = Number(readField(liveSheet, "id"));
      if (!Number.isInteger(liveDataSheetId) || liveDataSheetId <= 0) {
        throw sheetError("新增续播缺少有效实际直播数据单", {
          status: 400,
          code: "QIANCHUAN_LIVE_SHEET_REQUIRED",
        });
      }
      const transactionRepository =
        client && repository?.withClient ? repository.withClient(client) : repository;
      if (typeof transactionRepository?.createFromSchedule !== "function") {
        throw sheetError("千川数据单创建能力不可用", {
          status: 503,
          code: "QIANCHUAN_LIVE_SEGMENT_CREATE_UNAVAILABLE",
        });
      }
      const existing = transactionRepository?.getByLiveDataSheetIdForUpdate
        ? await transactionRepository.getByLiveDataSheetIdForUpdate(liveDataSheetId)
        : transactionRepository?.getByLiveDataSheetId
          ? await transactionRepository.getByLiveDataSheetId(liveDataSheetId)
          : null;
      if (existing) return existing;
      const created = await transactionRepository.createFromSchedule(
        qianchuanSnapshotForLiveActualSegment(liveSheet)
      );
      if (!created) throw sheetRevisionConflict();
      return created;
    },

    // 千川来源独立录入；关联哪一场直播只能由运营显式确认，绝不从排班、姓名或时间猜测。
    async bindLiveDataSheet(id, input = {}) {
      const liveDataSheetId = Number(input.liveDataSheetId);
      const reason = String(input.reason || "").trim();
      if (!Number.isInteger(liveDataSheetId) || liveDataSheetId <= 0) {
        throw sheetError("请选择要关联的实际直播数据单", {
          status: 400,
          code: "QIANCHUAN_LIVE_SHEET_REQUIRED",
        });
      }
      if (!reason) {
        throw sheetError("请填写关联原因", {
          status: 400,
          code: "QIANCHUAN_LIVE_SHEET_LINK_REASON_REQUIRED",
        });
      }

      const updated = !pool
        ? await runLifecycle(id, input, async ({ client, repository: transactionRepository }) => {
            const liveSheet = await getLinkableLiveSheet({
              client,
              liveDataSheetId,
              input,
            });
            return bindLiveDataSheetWithinTransaction({
              id,
              input,
              liveDataSheetId,
              reason,
              client,
              transactionRepository,
              liveSheet,
            });
          })
        : await withTransaction(pool, async (client) => {
            if (!repository?.withClient || !repository?.getSheetForUpdate) {
              throw sheetError("千川数据单事务能力不可用", {
                status: 503,
                code: "SHEET_TRANSACTION_UNAVAILABLE",
              });
            }
            // 与直播实际信息更新保持一致的锁顺序：先直播、后千川，避免相互等待。
            const liveSheet = await getLinkableLiveSheet({
              client,
              liveDataSheetId,
              input,
            });
            const transactionRepository = repository.withClient(client);
            const qianchuanSheet = await transactionRepository.getSheetForUpdate(id);
            if (!qianchuanSheet) throw sheetError("数据单不存在", 404);
            const expectedRevision = requiredExpectedRevision(input.expectedRevision);
            const actualRevision = Number(readField(qianchuanSheet, "revision"));
            if (actualRevision !== expectedRevision) {
              throw sheetRevisionConflict({
                sheetId: Number(id),
                expectedRevision,
                actualRevision,
              });
            }
            return bindLiveDataSheetWithinTransaction({
              id,
              input,
              liveDataSheetId,
              reason,
              client,
              transactionRepository,
              liveSheet,
            });
          });

      return serializeSheet(await getRequiredSheet(updated.id));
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

    async setContinuation() {
      throw sheetError("千川数据单不支持接播扣减设置；请关联实际直播数据单后独立录入", {
        status: 410,
        code: "SHEET_CONTINUATION_SETTING_REMOVED",
      });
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
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      const snapshot = await getScopedSnapshot(sheet, snapshotId);
      // 旧的“选图即覆盖当前版本”绕过候选与审计；统一降为 OCR 候选，仍保留原截图路径。
      return requireInputAdoption().createOcrCandidate({
        sheetId: sheet.id,
        expectedRevision,
        input: {
          submissionKey: `snapshot:qianchuan:${sheet.id}:${snapshot.id}`,
          inputSchemaVersion: QIANCHUAN_METRIC_REGISTRY.schemaVersion,
          basePatch: hasRecognizedMetrics(snapshot) ? snapshot.metrics || {} : {},
          rawPayload: {
            snapshotId: Number(snapshot.id),
            ocrMetrics: snapshot.metrics || {},
            ocrFailed: !hasRecognizedMetrics(snapshot),
          },
          evidence: [{ snapshotId: Number(snapshot.id) }],
          sourceMetadata: {
            snapshotId: Number(snapshot.id),
            ocrRequestId: snapshot.ocrRequestId || snapshot.ocr_request_id || null,
          },
          capturedAt: snapshot.capturedAt || snapshot.captured_at || null,
        },
      });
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
