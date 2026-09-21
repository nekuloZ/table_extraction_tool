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
const {
  isMetricRecalculationNoop,
  metricVersionBaseMetrics,
} = require("./sheet-metric-version-values");
const {
  requiredExpectedRevision,
  sheetRevisionConflict,
} = require("./sheet-errors");
const { QIANCHUAN_METRIC_REGISTRY } = require("../domain/qianchuan-metric-registry");
const {
  QIANCHUAN_HOURLY_METRIC_SOURCES,
} = require("../domain/qianchuan-hourly-metrics");
const { createStorageEvidenceVerifier } = require("./sheet-input-evidence");
const { isNotStartedSheet, historyClassification, partitionSheetsByHistory } = require("./sheet-history-classifier");
const { buildDayIntegrity } = require("./sheet-day-integrity");
const { withTransaction } = require("../db/repositories/transaction");
const {
  loadQianchuanTopologyScope,
  qianchuanTopologyFromRows,
} = require("./qianchuan-chain-topology");

const HOURLY_METRICS_REPAIR_CALCULATION_VERSION = "qianchuan-hourly-metrics-v1";
const LIVE_CONTEXT_SYNC_CALCULATION_VERSION = "qianchuan-live-context-sync-v1";

function classifyQianchuanHistory(sheet) {
  return historyClassification(sheet);
}

function serializeSheet(row) {
  const liveDataSheetId = readField(row, "live_data_sheet_id");
  const classification = classifyQianchuanHistory(row);
  const readOnlyReason =
    readField(row, "read_only_reason") || classification.readOnlyReason || null;
  // 千川单自身不再保存排班号。是否已转历史只能由父直播场次判定，
  // 不能把“尚未收到千川输入”误当成“排班已删除”。
  const isScheduleOrphaned = ["SCHEDULE_DELETED", "SOURCE_SCHEDULE_DELETED"].includes(
    readOnlyReason
  );
  const serialized = {
    ...serializeSheetBase(row),
    isScheduleOrphaned,
    liveDataSheetId:
      liveDataSheetId === null ||
      liveDataSheetId === undefined
        ? null
        : Number(liveDataSheetId),
    errorMessage: readField(row, "error_message") || null,
    confirmedAt: readField(row, "confirmed_at") || null,
  };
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

function qianchuanCalculationOptions({ sheet, isContinuation = false } = {}) {
  return {
    isContinuation,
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
    // 同一来源排班可以产生多个实际直播段；每段千川单只绑定自身父直播单，
    // 不保留排班外键，避免投影覆盖或误绑主场。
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

  function assertQianchuanSheetCanAcceptUpdates(sheet) {
    const classification = classifyQianchuanHistory(sheet);
    if (classification.isHistory) {
      throw sheetError(
        "绑定直播场次已转为历史记录，千川数据单不能继续写入。请使用新的直播场次。",
        {
          status: 409,
          code: "SHEET_HISTORICAL_READ_ONLY",
          details: { readOnlyReason: classification.readOnlyReason },
        }
      );
    }
    return sheet;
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

  async function immutableBaseMetricsForCalculation(sheet, client = null) {
    if (!versionRepository?.findCurrentVersion) {
      return metricMap(sheet, "raw_metrics");
    }
    const currentVersion = await versionRepository.findCurrentVersion({
      client,
      sheetType: "qianchuan",
      sheetId: sheet.id,
    });
    const baseMetrics = metricVersionBaseMetrics(currentVersion);
    if (!Object.keys(baseMetrics).length) {
      if (isMetricRecalculationNoop({ sheet, version: currentVersion })) {
        return {};
      }
      throw sheetError("当前指标版本缺少不可变来源值，不能重算", {
        status: 409,
        code: "SHEET_RECALCULATION_VERSION_MISSING",
        details: { sheetId: Number(sheet.id) },
      });
    }
    return baseMetrics;
  }

  function calculateQianchuanWithPredecessor({
    sheet,
    baseMetrics,
    predecessorBaseMetrics = null,
    predecessorSheet = null,
  }) {
    const predecessorStatus = String(readField(predecessorSheet, "status") || "");
    const isContinuation = Boolean(predecessorSheet);
    if (isContinuation && predecessorStatus !== "completed") {
      return { metrics: {}, warnings: [], waitingPredecessor: true };
    }
    return calculateMetrics(
      baseMetrics,
      isContinuation ? predecessorBaseMetrics : null,
      qianchuanCalculationOptions({ sheet, isContinuation })
    );
  }

  async function predecessorBaseMetricsFor({ client = null, predecessorSheet }) {
    if (!predecessorSheet) return null;
    const currentVersion = versionRepository?.findCurrentVersion
      ? await versionRepository.findCurrentVersion({
          client,
          sheetType: "qianchuan",
          sheetId: predecessorSheet.id,
        })
      : null;
    const versionBaseMetrics = metricVersionBaseMetrics(currentVersion);
    return Object.keys(versionBaseMetrics).length
      ? versionBaseMetrics
      : metricMap(predecessorSheet, "raw_metrics");
  }

  async function calculateQianchuanTopology({
    sheet,
    baseMetrics,
    activeRepository = repository,
    client = null,
  }) {
    const topology = await loadQianchuanTopologyScope(activeRepository, sheet.id);
    if (topology.topologyStatus !== "confirmed") {
      return {
        metrics: {},
        warnings: [
          {
            code: "qianchuan_topology_unconfirmed",
            message: "千川实际直播链存在分叉、歧义或无效时间，暂不能按首场计算",
          },
        ],
        waitingPredecessor: false,
        needsReview: true,
        topologyBlocked: true,
        calculationStates: {},
      };
    }
    const predecessor = topology.predecessor;
    return calculateQianchuanWithPredecessor({
      sheet,
      baseMetrics,
      predecessorSheet: predecessor,
      predecessorBaseMetrics: await predecessorBaseMetricsFor({
        client,
        predecessorSheet: predecessor,
      }),
    });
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
            }) =>
              calculateQianchuanWithPredecessor({
                sheet,
                baseMetrics,
                predecessorBaseMetrics,
                predecessorSheet,
              }),
            loadTopologyScope: loadQianchuanTopologyScope,
            orderTopologyScope: qianchuanTopologyFromRows,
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
    const savedImage = Object.hasOwn(input, 'snapshotId');
    if (savedImage && input.file) throw sheetError('已存截图与新图片不能同时提交');
    let snapshot, recognition, contentSha256;
    if (savedImage) {
      ({ snapshot, recognition, contentSha256 } = await snapshotService.recognizeSheetSnapshot({
        sheetType: 'qianchuan', sheetId: sheet.id, snapshotId: input.snapshotId,
        definitions: QIANCHUAN_METRIC_DEFINITIONS,
      }));
      if (!canReceiveInput(await getRequiredSheet(id))) {
        throw sheetError('目标数据单不可写入 OCR 补录', { status: 409, code: 'SHEET_INPUT_TARGET_READ_ONLY' });
      }
    } else {
      if (!input.file?.buffer) throw sheetError("请选择 OCR 补录截图");
      contentSha256 = crypto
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
      snapshot = uploaded.snapshot;
      const details = await snapshotService.getSnapshotDetails(snapshot.id);
      recognition = { ...snapshot, ocrRaw: details.snapshot?.ocrRaw ?? null };
    }
    const preview = await requireOcrPreviewRepository().createPreview({
      sheetType: "qianchuan",
      sheetId: sheet.id,
      snapshotId: snapshot.id,
      contentSha256,
      basePatch: recognition.metrics || {},
      sourceMetadata: {
        ocrRaw: recognition.ocrRaw ?? null,
        ocrStatus: recognition.status,
        ocrRequestId: recognition.ocrRequestId || null,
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
    activeRepository = repository,
    client = null
  ) {
    const scope = await loadQianchuanTopologyScope(activeRepository, predecessor.id);
    if (scope.topologyStatus !== "confirmed") return [];
    const updated = [];
    let current = predecessor;
    for (const dependent of scope.affectedRows.slice(1)) {
      const baseMetrics = await immutableBaseMetricsForCalculation(dependent, client);
      if (!hasMetricValues(baseMetrics)) {
        current = dependent;
        continue;
      }
      const calculation = calculateQianchuanWithPredecessor({
        sheet: dependent,
        baseMetrics,
        predecessorSheet: current,
        predecessorBaseMetrics: await predecessorBaseMetricsFor({
          client,
          predecessorSheet: current,
        }),
      });
      const recalculated = await activeRepository.saveRecalculation(dependent.id, {
        normalized_metrics: calculation.metrics,
        final_metrics: {},
        calculation_warnings: calculation.warnings,
        upstream_changed: Boolean(calculation.needsReview),
        status: statusAfterCalculation(calculation),
      });
      const versioned = recalculated
        ? await persistSystemRecalculationVersion({
            versionRepository,
            sheetType: "qianchuan",
            sheet: recalculated,
            client,
            calculationStates: calculation.calculationStates,
            recalculationReason: "continuation_recompute",
          })
        : null;
      if (versioned || recalculated) updated.push(versioned || recalculated);
      current = versioned || recalculated || dependent;
    }
    return updated;
  }

  async function recalculateSheet(
    sheet,
    { preserveCompletion = false } = {},
    activeRepository = repository,
    client = null
  ) {
    const rawMetrics = await immutableBaseMetricsForCalculation(sheet, client);
    if (!hasMetricValues(rawMetrics)) return sheet;
    const calculation = await calculateQianchuanTopology({
      sheet,
      baseMetrics: rawMetrics,
      activeRepository,
      client,
    });
    const keepCompleted = preserveCompletion && String(readField(sheet, "status")) === "completed";
    const recalculated = await activeRepository.saveRecalculation(sheet.id, {
      normalized_metrics: calculation.metrics,
      final_metrics: keepCompleted
        ? qianchuanFinalMetrics(sheet, calculation.metrics)
        : {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation, keepCompleted),
    });
    if (!recalculated) return recalculated;
    return persistSystemRecalculationVersion({
      versionRepository,
      sheetType: "qianchuan",
      sheet: recalculated,
      client,
      calculationStates: calculation.calculationStates,
      recalculationReason: "recalculate_sheet",
    });
  }

  async function applyRawMetrics(sheet, { rawMetrics, snapshotId }) {
    const calculation = await calculateQianchuanTopology({
      sheet,
      baseMetrics: rawMetrics,
    });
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
    return serializeSheet(await saveCurrentVersion({
      ...updated,
      calculation_states: calculation.calculationStates,
    }));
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
    const calculation = await calculateQianchuanTopology({
      sheet: row,
      baseMetrics: refreshedRawMetrics,
    });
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
    const calculation = await calculateQianchuanTopology({
      sheet,
      baseMetrics: rawMetrics,
      activeRepository,
    });
    if (calculation.continuationBlocked || calculation.topologyBlocked) {
      throw sheetError("实际直播链或接播累计指标尚不可核算，暂不能确认完成", {
        status: 409,
        code: calculation.topologyBlocked
          ? "SHEET_TOPOLOGY_UNCONFIRMED"
          : "SHEET_CONTINUATION_METRICS_INVALID",
        details: { warnings: calculation.warnings },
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
    return {
      ...confirmed,
      calculationStates: calculation.calculationStates,
    };
  }

  async function migrateLegacyRawOverrides(sheet) {
    const manualOverrides = metricMap(sheet, "manual_overrides");
    const { rawOverrides } = splitRawMetricOverrides(manualOverrides);
    if (!Object.keys(manualOverrides).length) return sheet;

    const rawMetrics = {
      ...metricMap(sheet, "raw_metrics"),
      ...normalizeMetrics(rawOverrides),
    };
    const calculation = await calculateQianchuanTopology({
      sheet,
      baseMetrics: rawMetrics,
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

    const calculation = await calculateQianchuanTopology({
      sheet,
      baseMetrics,
      activeRepository,
      client,
    });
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
              calculationStates: lockedPreview.calculation.calculationStates,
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

    const calculation = await calculateQianchuanTopology({
      sheet,
      baseMetrics: rawMetrics,
      activeRepository,
      client,
    });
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
      calculationStates: calculation.calculationStates,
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
    if (isNotStartedSheet(liveSheet)) {
      if (!qianchuanSheet) return null;
      if (isNotStartedSheet(qianchuanSheet)) return qianchuanSheet;
      if (!transactionRepository?.markNotStartedFromLive) {
        throw sheetError("千川场次状态同步不可用", {
          status: 503, code: "QIANCHUAN_LIVE_STATE_SYNC_UNAVAILABLE",
        });
      }
      const stopped = await transactionRepository.markNotStartedFromLive(
        qianchuanSheet.id, String(readField(liveSheet, "not_started_reason") || "父直播场次已停用")
      );
      if (!stopped) throw sheetRevisionConflict();
      return stopped;
    }
    if (!qianchuanSheet) {
      // 千川的稳定身份只来自父直播实际场次。旧版按排班号补绑会把历史单
      // 重新接回业务链，且让插件在主场/续播之间取错目标，因此只创建新子单。
      if (typeof transactionRepository?.createFromSchedule !== "function") {
        throw sheetError("千川数据单创建能力不可用", {
          status: 503,
          code: "QIANCHUAN_LIVE_CHILD_CREATE_UNAVAILABLE",
        });
      }
      qianchuanSheet = await transactionRepository.createFromSchedule(
        qianchuanSnapshotForLiveActualSegment(liveSheet)
      );
      if (!qianchuanSheet) throw sheetRevisionConflict();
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

  function hasRecognizedMetrics(snapshot) {
    return snapshot.status === "success" &&
      Object.keys(snapshot.metrics || {}).length > 0;
  }

  return {
    async listDay(value = toShanghaiDate(now())) {
      const businessDate = normalizeDate(value);
      const rows = (await repository.listByBusinessDate(businessDate)).filter(
        (sheet) => {
          const liveDataSheetId = readField(sheet, "live_data_sheet_id");
          return String(readField(sheet, "status") || "") !== "not_started" &&
            liveDataSheetId !== null && liveDataSheetId !== undefined;
        }
      );
      const liveSheetIds = rows
        .map((row) => Number(row.live_data_sheet_id ?? row.liveDataSheetId))
        .filter(Number.isSafeInteger);
      const liveRows =
        liveDataSheetRepository?.listByIds && liveSheetIds.length
          ? await liveDataSheetRepository.listByIds(liveSheetIds)
          : [];
      const liveById = new Map(liveRows.map((row) => [Number(row.id), row]));
      const visibleRows = rows.filter((sheet) => {
        const parent = liveById.get(Number(sheet.live_data_sheet_id ?? sheet.liveDataSheetId));
        return !isNotStartedSheet(parent) &&
          !isNotStartedSheet({
            status: readField(sheet, "live_source_status"),
            occurrence_state: readField(sheet, "live_source_occurrence_state"),
          });
      });
      const partitioned = partitionSheetsByHistory(visibleRows, (sheet) => ({
        liveSheet: liveById.get(Number(sheet.live_data_sheet_id ?? sheet.liveDataSheetId)) || null,
      }));
      sortSheetsByStartAndRoom(partitioned.current);
      sortSheetsByStartAndRoom(partitioned.history);
      const backupSummaries = snapshotService?.sheetBackupSummaries
        ? await snapshotService.sheetBackupSummaries('qianchuan', partitioned.current.map(row => Number(row.id))).catch(() => null)
        : null;
      const sheets = partitioned.current.map(row => ({ ...serializeSheet(row),
        screenshotBackup: backupSummaries?.get(Number(row.id)) || { state: 'unknown', count: null } }));
      return {
        businessDate,
        sheets,
        historicalSheets: partitioned.history.map(serializeSheet),
        historyCount: partitioned.history.length,
        integrity: await buildDayIntegrity({
          sheetType: "qianchuan",
          sheets,
          inputVersionRepository,
        }),
      };
    },

    deleteScreenshotBackup(id, snapshotId) {
      return snapshotService.deleteSheetBackup({ sheetType: 'qianchuan', sheetId: id, snapshotId });
    },

    saveScreenshotBackup(id, input) {
      return snapshotService.saveSheetBackup({ ...input, sheetType: 'qianchuan', sheetId: id });
    },

    listScreenshotBackups(id, input) {
      return snapshotService.listSheetBackups({ ...input, sheetType: 'qianchuan', sheetId: id });
    },

    async get(id) {
      const sheet = await getRequiredSheet(id);
      const history = classifyQianchuanHistory(sheet);
      return serializeSheet({ ...sheet, read_only_reason: history.readOnlyReason });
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
      const inputSchemaVersion = QIANCHUAN_METRIC_REGISTRY.schemaVersion;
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

    async issuePluginInputTarget(sheet) {
      const inputSchemaVersion = QIANCHUAN_METRIC_REGISTRY.schemaVersion;
      const submissionKey = `plugin:qianchuan:${sheet.id}:${crypto.randomUUID()}`;
      const token = await requireInputAdoption().issuePluginToken({
        sheetId: sheet.id, submissionKey, inputSchemaVersion,
      });
      return { sheetId: Number(sheet.id), baseRevision: Number(sheet.revision),
        submissionKey, inputSchemaVersion, token };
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

    async submitPluginInput(input = {}, admission = {}) {
      return requireInputAdoption().submitPlugin(input, admission);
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
        const versionSynced = await persistConfirmedVersion({
          versionRepository,
          sheetType: "qianchuan",
          sheet: confirmed,
          client,
          sourceInputVersionId:
            currentVersion?.input_version_id ||
            currentVersion?.version_data?.sourceInputVersionId ||
            null,
          calculationStates: confirmed?.calculationStates || null,
        });
        await recalculateDependents(versionSynced, transactionRepository, client);
        return versionSynced;
      }, {
        resolveAdditionalSheetIds: async ({ repository: transactionRepository, sheetId }) => {
          const topology = await loadQianchuanTopologyScope(transactionRepository, sheetId);
          return (topology.chainRows || [])
            .map((row) => Number(readField(row, "id")))
            .filter(Number.isInteger);
        },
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
        await recalculateDependents(next, transactionRepository, client);
        if (dashboardCaptureRepository?.invalidateBySheetId) {
          await dashboardCaptureRepository.invalidateBySheetId(next.id, { client });
        }
        return next;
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
