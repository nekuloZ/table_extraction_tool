const crypto = require("node:crypto");
const { toShanghaiDate } = require("../db");
const {
  applyManualOverrides,
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../domain/live-data-sheet-metrics");
const {
  applySheetContextUpdate,
  assertSheetCanAcceptUpdates,
  dateText,
  durationMinutes,
  isScheduleContextOverridden,
  metricMap,
  normalizeDate,
  readField,
  runSheetProcessing,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  serializeSheetBase,
  sheetError,
  sortSheetsByStartAndRoom,
  normalizeSheetContextInput,
} = require("./sheet-workflow");
const {
  buildRecoveryVersionPayload,
  persistConfirmedVersion,
  persistCurrentSnapshotVersion,
  persistSystemRecalculationVersion,
} = require("./sheet-snapshot-versions");
const { normalizeActualSegmentRange } = require("../domain/actual-live-segments");
const { normalizeExportRange } = require("./schedule-export");
const {
  buildActualDataExportWorkbook,
  formatActualDataExportFilename,
} = require("./live-data-sheet-export");
const { runSheetLifecycleTransaction } = require("./sheet-lifecycle-transaction");
const { historyClassification, partitionSheetsByHistory } = require("./sheet-history-classifier");
const { createSheetInputAdoptionService } = require("./sheet-input-adoption-service");
const { buildSheetReviewPresentation } = require("./sheet-review-presentation");
const {
  isMetricRecalculationNoop,
  metricVersionBaseMetrics,
} = require("./sheet-metric-version-values");
const { sheetRevisionConflict } = require("./sheet-errors");
const { LIVE_METRIC_REGISTRY } = require("../domain/live-metric-registry");
const { createStorageEvidenceVerifier } = require("./sheet-input-evidence");
const { buildDayIntegrity } = require("./sheet-day-integrity");
const { withTransaction } = require("../db/repositories/transaction");
const {
  loadActualTopologyScope,
  topologyScopeFromRows,
} = require("./actual-chain-topology");
const { buildActualChainRebuildPlan } = require("./actual-chain-rebuild-plan");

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

function liveSheetInputPatch(metrics = {}) {
  return Object.fromEntries(
    Object.entries(metrics || {}).filter(([key]) =>
      LIVE_METRIC_REGISTRY.fieldByKey[key]?.acceptsInput
    )
  );
}

// accountTarget 是账号级路由的短期签名，不属于采集原文。将它放在顶层可让
// capture 的输入摘要在“解析目标前 / 提交时”保持完全一致；旧插件仍可从
// sourceMetadata 读取，兼容既有请求。
function pluginAccountTargetFromInput(input = {}) {
  return (
    input?.accountTarget ||
    input?.sourceMetadata?.accountTarget ||
    input?.sourceMetadata?.executionContext?.accountTarget ||
    null
  );
}

function pluginCaptureContextFromInput(input = {}) {
  return (
    input?.sourceMetadata?.executionContext?.captureContext ||
    input?.rawPayload?.capture?.captureContext ||
    null
  );
}

function createLiveDataSheetService({
  pool,
  repository,
  scheduleRepository,
  snapshotService,
  browserSessionContainerService,
  pluginAccountTargetService = null,
  actualSegmentRepository = null,
  qianchuanDataSheetService = null,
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
        lockedSheets: [sheet],
        lockSheets: async (ids = []) =>
          (await Promise.all(ids.map((candidateId) => repository.getSheet(candidateId))))
            .filter(Boolean),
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

  async function resolveActualStreamerIdentity({ client, context }) {
    if (!Object.prototype.hasOwnProperty.call(context, "actual_streamer_id")) {
      return context;
    }
    if (context.actual_streamer_id === null) {
      return {
        ...context,
        actual_streamer_name_snapshot: null,
      };
    }
    if (!client) {
      throw sheetError("实际主播档案校验服务未启用", {
        status: 503,
        code: "ACTUAL_STREAMER_LOOKUP_UNAVAILABLE",
      });
    }
    const result = await client.query(
      `
        SELECT id, name
        FROM schedule_streamers
        WHERE id = $1
        LIMIT 1
        FOR KEY SHARE
      `,
      [context.actual_streamer_id]
    );
    const streamer = result.rows[0] || null;
    if (!streamer) {
      throw sheetError("实际主播档案不存在，请从主播名册重新选择", {
        status: 409,
        code: "ACTUAL_STREAMER_NOT_FOUND",
      });
    }
    return {
      ...context,
      actual_streamer_id: Number(streamer.id),
      actual_streamer_name_snapshot: String(streamer.name || "").trim(),
    };
  }

  async function getRequiredSheet(id) {
    const row = await repository.getSheet(id);
    if (!row) throw sheetError("数据单不存在", 404);
    return row;
  }

  async function syncMappedQianchuanSheet({ client, liveSheet }) {
    if (!qianchuanDataSheetService?.syncFromLiveDataSheet) return null;
    return qianchuanDataSheetService.syncFromLiveDataSheet({ client, liveSheet });
  }

  async function createMappedQianchuanSheet({ client, liveSheet }) {
    if (!qianchuanDataSheetService?.createForLiveActualSegment) {
      throw sheetError("千川续播数据单创建能力不可用", {
        status: 503,
        code: "QIANCHUAN_LIVE_SEGMENT_CREATE_UNAVAILABLE",
      });
    }
    return qianchuanDataSheetService.createForLiveActualSegment({ client, liveSheet });
  }

  function canReceiveInput(sheet) {
    try {
      assertSheetCanAcceptUpdates(sheet);
      return true;
    } catch {
      return false;
    }
  }

  async function immutableBaseMetricsForCalculation(sheet, client = null) {
    if (!versionRepository?.findCurrentVersion) {
      return metricMap(sheet, LIVE_METRIC_SOURCE_FIELDS);
    }
    const currentVersion = await versionRepository.findCurrentVersion({
      client,
      sheetType: "live",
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
           validatePluginSubmission: async ({ captureContext, sheet, input }) => {
             if (!browserSessionContainerService) {
               throw sheetError("直播大屏自动上传缺少浏览器会话校验服务", {
                 status: 503,
                 code: "SHEET_INPUT_SOURCE_UNVERIFIED",
               });
             }
             const accountTarget = pluginAccountTargetFromInput(input);
              if (accountTarget?.selectionToken && pluginAccountTargetService) {
                await pluginAccountTargetService.validateSubmission({
                  captureContext,
                  sheet,
                  selectionToken: accountTarget.selectionToken,
                  capturedAt: accountTarget.capturedAt,
                  captureId: accountTarget.captureId,
                  input,
                });
                return;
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
    const savedImage = Object.hasOwn(input, 'snapshotId');
    if (!canReceiveInput(sheet) || (savedImage && historyClassification(sheet).isHistory)) {
      throw sheetError("目标数据单不可写入 OCR 补录", {
        status: 409,
        code: "SHEET_INPUT_TARGET_READ_ONLY",
      });
    }
    if (savedImage && input.file) throw sheetError('已存截图与新图片不能同时提交');
    let snapshot, recognition, contentSha256;
    if (savedImage) {
      ({ snapshot, recognition, contentSha256 } = await snapshotService.recognizeSheetSnapshot({
        sheetType: 'live', sheetId: sheet.id, snapshotId: input.snapshotId,
      }));
      const latest = await getRequiredSheet(id);
      if (!canReceiveInput(latest) || historyClassification(latest).isHistory) {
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
      snapshot = uploaded.snapshot;
      const details = await snapshotService.getSnapshotDetails(snapshot.id);
      recognition = { ...snapshot, ocrRaw: details.snapshot?.ocrRaw ?? null };
    }
    const preview = await requireOcrPreviewRepository().createPreview({
      sheetType: "live",
      sheetId: sheet.id,
      snapshotId: snapshot.id,
      contentSha256,
      basePatch: liveSheetInputPatch(recognition.metrics),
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
    activeRepository = repository,
    client = null
  ) {
    const scope = await loadActualTopologyScope(activeRepository, predecessor.id);
    if (scope.topologyStatus !== "confirmed") return;
    let current =
      String(readField(predecessor, "occurrence_state") || "") === "not_started" ||
      String(readField(predecessor, "status") || "") === "not_started"
        ? null
        : predecessor;
    for (const dependent of scope.affectedRows.slice(1)) {
      const sourceMetrics = await immutableBaseMetricsForCalculation(dependent, client);
      if (!Object.keys(sourceMetrics).length) {
        current = dependent;
        continue;
      }
      const manualOverrides = readField(dependent, "manual_overrides") || {};
      const needsManualReview = Object.keys(manualOverrides).length > 0;
      const predecessorCompleted = !current || String(readField(current, "status")) === "completed";
      const calculation = predecessorCompleted
        ? calculateMetrics(
            liveSourceMetricsForCalculation({ sheet: dependent, metrics: sourceMetrics }),
            current
              ? liveSourceMetricsForCalculation({
                  sheet: current,
                metrics: await immutableBaseMetricsForCalculation(current, client),
                })
              : null,
            {
              isContinuation: Boolean(current),
              durationMinutes: durationMinutes(dependent),
            }
          )
        : { metrics: {}, warnings: [], waitingPredecessor: true };
      const keepCompleted = !needsManualReview && String(readField(dependent, "status")) === "completed";
      const updated = await activeRepository.saveRecalculation(dependent.id, {
        calculated_metrics: calculation.metrics,
        calculation_warnings: calculation.warnings,
        final_metrics: keepCompleted && !calculation.needsReview
          ? buildFinalMetrics(calculation.metrics, manualOverrides, {
              durationMinutes: durationMinutes(dependent),
            })
          : {},
        upstream_changed:
          (needsManualReview || calculation.needsReview) && !calculation.waitingPredecessor,
        status: calculation.waitingPredecessor
          ? "waiting_predecessor"
          : calculation.needsReview
            ? "needs_review"
          : keepCompleted
            ? "completed"
            : "needs_review",
      });
      const versioned = updated
        ? await persistSystemRecalculationVersion({
            versionRepository,
            sheetType: "live",
            sheet: updated,
            client,
            calculationStates: calculation.calculationStates,
            recalculationReason: "continuation_recompute",
          })
        : null;
      current = versioned || updated || dependent;
    }
  }

  async function resolveActualContext({ client, sheet, context }) {
    if (actualSegmentRepository?.resolveActualContext) {
      return actualSegmentRepository.resolveActualContext({
        client,
        context,
        fallbackRoomId: readField(sheet, "room_id"),
      });
    }
    return { room_id: readField(sheet, "room_id") };
  }

  async function recalculateSheet(
    sheet,
    {
      preserveCompletion = false,
      sourceMetrics = null,
      persistVersion = true,
    } = {},
    activeRepository = repository,
    client = null
  ) {
    const baseMetrics = sourceMetrics || await immutableBaseMetricsForCalculation(sheet, client);
    if (!Object.keys(baseMetrics).length) return sheet;
    const scope = await loadActualTopologyScope(activeRepository, sheet.id);
    topologyBlocked(scope);
    const predecessor = scope.predecessor;
    const predecessorCompleted = !predecessor || String(readField(predecessor, "status")) === "completed";
    const calculation = predecessorCompleted
      ? calculateMetrics(
          liveSourceMetricsForCalculation({ sheet, metrics: baseMetrics }),
          predecessor
            ? liveSourceMetricsForCalculation({
                sheet: predecessor,
                metrics: await immutableBaseMetricsForCalculation(predecessor, client),
              })
            : null,
          {
            isContinuation: Boolean(predecessor),
            durationMinutes: durationMinutes(sheet),
          }
        )
      : { metrics: {}, warnings: [], waitingPredecessor: true };
    const manualOverrides = readField(sheet, "manual_overrides") || {};
    const keepCompleted = preserveCompletion && String(readField(sheet, "status")) === "completed";
    const recalculated = await activeRepository.saveRecalculation(sheet.id, {
      calculated_metrics: calculation.metrics,
      calculation_warnings: calculation.warnings,
      final_metrics: keepCompleted && !calculation.needsReview
        ? buildFinalMetrics(calculation.metrics, manualOverrides, {
            durationMinutes: durationMinutes(sheet),
          })
        : {},
      upstream_changed: false,
      status: calculation.waitingPredecessor
        ? "waiting_predecessor"
        : calculation.needsReview
          ? "needs_review"
        : keepCompleted
          ? "completed"
          : "needs_review",
    });
    if (!recalculated) return recalculated;
    const projected = {
      ...recalculated,
      calculation_states: calculation.calculationStates,
    };
    if (!persistVersion) return projected;
    return persistSystemRecalculationVersion({
      versionRepository,
      sheetType: "live",
      sheet: projected,
      client,
      calculationStates: calculation.calculationStates,
      recalculationReason: "recalculate_sheet",
    });
  }

  async function recalculateAndPersistCurrentVersion(
    sheet,
    client,
    activeRepository = repository
  ) {
    return recalculateSheet(sheet, {}, activeRepository, client);
  }

  function topologyBlocked(scope) {
    if (scope.topologyStatus === "confirmed") return;
    throw sheetError("实际直播链存在分叉、歧义或无效时间，暂不能确认或重算", {
      status: 409,
      code: "SHEET_TOPOLOGY_UNCONFIRMED",
    });
  }

  async function lockActualTopology({
    activeRepository,
    sheet,
    lockSheets,
    override = null,
  }) {
    const initial = await loadActualTopologyScope(activeRepository, sheet.id, { override });
    const ids = initial.chainRows
      .map((row) => Number(readField(row, "id")))
      .filter(Number.isInteger);
    const lockedRows = lockSheets && ids.length ? await lockSheets(ids) : initial.chainRows;
    const lockedSheet =
      lockedRows.find((row) => Number(readField(row, "id")) === Number(sheet.id)) || sheet;
    return topologyScopeFromRows({ rows: lockedRows, root: lockedSheet, override });
  }

  function resolveActualChainLocks(contextInput = null) {
    return async ({ client, repository: transactionRepository, sheetId }) => {
      const root = await transactionRepository.getSheet(sheetId);
      if (!root) return [];
      const candidates = transactionRepository.listActualTopologyCandidates
        ? await transactionRepository.listActualTopologyCandidates(
            dateText(readField(root, "business_date"))
          )
        : [root];
      const current = topologyScopeFromRows({ rows: candidates, root });
      let proposed = current;
      if (contextInput) {
        const context = normalizeSheetContextInput(root, contextInput, {
          includeProductName: true,
        });
        const actualContext = await resolveActualContext({ client, sheet: root, context });
        proposed = topologyScopeFromRows({
          rows: candidates,
          root,
          override: {
            room_id: actualContext.room_id ?? readField(root, "room_id"),
            room_name: context.room_name,
            account_name: context.account_name,
            start_minute: context.start_minute,
            end_minute: context.end_minute,
          },
        });
      }
      return [...new Set(
        [...current.chainRows, ...proposed.chainRows]
          .map((row) => Number(readField(row, "id")))
          .filter(Number.isInteger)
      )];
    };
  }

  function normalizeActualChainRebuildRange(input = {}) {
    const startDate = String(input.startDate || "").trim();
    const endDate = String(input.endDate || startDate).trim();
    if (!startDate || !endDate) {
      throw sheetError("实际直播链重算必须指定开始和结束日期", {
        status: 400,
        code: "SHEET_RECALCULATION_RANGE_REQUIRED",
      });
    }
    const normalizedStart = normalizeDate(startDate);
    const normalizedEnd = normalizeDate(endDate);
    if (normalizedStart > normalizedEnd) {
      throw sheetError("实际直播链重算的开始日期不能晚于结束日期", {
        status: 400,
        code: "SHEET_RECALCULATION_RANGE_INVALID",
      });
    }
    return { startDate: normalizedStart, endDate: normalizedEnd };
  }

  function sameSheetIds(left = [], right = []) {
    const normalize = (values) =>
      [...new Set(values.map(Number).filter(Number.isInteger))].sort((a, b) => a - b);
    const first = normalize(left);
    const second = normalize(right);
    return first.length === second.length && first.every((id, index) => id === second[index]);
  }

  function actualChainPartitions(rows) {
    return [...new Set(
      rows.map((row) => {
        const roomId = Number(readField(row, "room_id"));
        const accountName = String(readField(row, "account_name") || "").trim().toLowerCase();
        if (!Number.isInteger(roomId) || roomId <= 0 || !accountName) {
          throw sheetError("实际直播链缺少稳定直播间或账号，不能重算", {
            status: 409,
            code: "SHEET_REBUILD_TOPOLOGY_UNCONFIRMED",
          });
        }
        return `live:${roomId}:${accountName}`;
      })
    )].sort();
  }

  async function lockActualChainPartitions(client, partitions) {
    for (const partition of partitions) {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [partition]
      );
    }
  }

  async function inspectActualChainMetricRebuild(input = {}) {
    const range = normalizeActualChainRebuildRange(input);
    if (!repository.listByDateRange) {
      throw sheetError("当前数据单仓库不支持按日期检查实际直播链", {
        status: 503,
        code: "SHEET_RECALCULATION_UNAVAILABLE",
      });
    }
    const boundaryStart = new Date(`${range.startDate}T00:00:00Z`);
    const boundaryEnd = new Date(`${range.endDate}T00:00:00Z`);
    boundaryStart.setUTCDate(boundaryStart.getUTCDate() - 1);
    boundaryEnd.setUTCDate(boundaryEnd.getUTCDate() + 1);
    const rows = await repository.listByDateRange(
      boundaryStart.toISOString().slice(0, 10),
      boundaryEnd.toISOString().slice(0, 10)
    );
    const plan = buildActualChainRebuildPlan({
      rows,
      startDate: range.startDate,
      endDate: range.endDate,
    });
    // 干跑必须在写入前把“当前版本缺失”暴露出来。否则 release gate 会显示
    // ready，真正 apply 时才发现审计链不完整，既不利于修复也不利于复核。
    if (!versionRepository?.findCurrentVersion || !plan.ready.length) return plan;
    const versionGaps = new Map();
    for (const chain of plan.ready) {
      const missingCurrentVersionSheetIds = [];
      for (const sheetId of chain.sheetIds) {
        const currentVersion = await versionRepository.findCurrentVersion({
          sheetType: "live",
          sheetId,
        });
        if (!currentVersion || !Object.keys(metricVersionBaseMetrics(currentVersion)).length) {
          missingCurrentVersionSheetIds.push(Number(sheetId));
        }
      }
      if (missingCurrentVersionSheetIds.length) {
        versionGaps.set(chain.chainId, missingCurrentVersionSheetIds);
      }
    }
    if (!versionGaps.size) return plan;
    const chains = plan.chains.map((chain) => {
      const missingCurrentVersionSheetIds = versionGaps.get(chain.chainId);
      if (!missingCurrentVersionSheetIds) return chain;
      return {
        ...chain,
        status: "skipped",
        reason: "current_version_missing",
        reasons: ["current_version_missing"],
        missingCurrentVersionSheetIds,
      };
    });
    const ready = chains.filter((chain) => chain.status === "ready");
    const skipped = chains.filter((chain) => chain.status === "skipped");
    return {
      ...plan,
      chains,
      ready,
      skipped,
      readyChainCount: ready.length,
      skippedChainCount: skipped.length,
    };
  }

  async function rebuildOneActualChain({ chain, topologyRange }) {
    return withTransaction(pool, async (client) => {
      const transactionRepository = repository.withClient(client);
      const originalRows = await transactionRepository.listByIds(chain.sheetIds);
      if (originalRows.length !== chain.sheetIds.length) {
        throw sheetError("实际直播链已变化，请重新干跑", {
          status: 409,
          code: "SHEET_REBUILD_TOPOLOGY_CHANGED",
        });
      }
      const lockedPartitions = new Set();
      const lockNewPartitions = async (rows) => {
        const additions = actualChainPartitions(rows).filter(
          (partition) => !lockedPartitions.has(partition)
        );
        await lockActualChainPartitions(client, additions);
        additions.forEach((partition) => lockedPartitions.add(partition));
        return additions.length;
      };
      await lockNewPartitions(originalRows);

      // 实际信息可能把一段移入新账号/直播间分区。锁定原分区后重新读，
      // 再把新分区纳入同一事务，直至不再扩展；链形状变化则要求重新干跑。
      let currentChain = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const candidates = await transactionRepository.listByDateRange(
          topologyRange.startDate,
          topologyRange.endDate
        );
        const currentPlan = buildActualChainRebuildPlan({
          rows: candidates,
          startDate: topologyRange.startDate,
          endDate: topologyRange.endDate,
        });
        currentChain = currentPlan.chains.find((candidate) =>
          sameSheetIds(candidate.sheetIds, chain.sheetIds)
        );
        if (!currentChain || currentChain.status !== "ready") {
          throw sheetError("实际直播链拓扑或来源已变化，请重新干跑", {
            status: 409,
            code: "SHEET_REBUILD_TOPOLOGY_CHANGED",
            details: { chainId: chain.chainId },
          });
        }
        const currentRows = candidates.filter((row) =>
          currentChain.sheetIds.includes(Number(readField(row, "id")))
        );
        if (!(await lockNewPartitions(currentRows))) break;
        currentChain = null;
      }
      if (!currentChain) {
        throw sheetError("实际直播链分区持续变化，请稍后重新干跑", {
          status: 409,
          code: "SHEET_REBUILD_TOPOLOGY_CHANGED",
          details: { chainId: chain.chainId },
        });
      }

      const lockedById = new Map();
      for (const id of [...chain.sheetIds].sort((left, right) => left - right)) {
        const row = await transactionRepository.getSheetForUpdate(id);
        if (!row) throw sheetError("实际数据单不存在", { status: 404, code: "SHEET_NOT_FOUND" });
        lockedById.set(Number(id), row);
      }

      const rebuilt = [];
      let predecessor = null;
      for (const id of chain.sheetIds) {
        const sheet = lockedById.get(Number(id));
        const sourceMetrics = metricMap(sheet, LIVE_METRIC_SOURCE_FIELDS);
        const currentVersion = await versionRepository.findCurrentVersion({
          client,
          sheetType: "live",
          sheetId: sheet.id,
        });
        if (!currentVersion || !Object.keys(metricVersionBaseMetrics(currentVersion)).length) {
          throw sheetError("实际数据单缺少可追溯的当前指标版本，不能重算", {
            status: 409,
            code: "SHEET_REBUILD_VERSION_MISSING",
            details: { sheetId: Number(sheet.id) },
          });
        }
        if (!Object.keys(sourceMetrics).length) {
          throw sheetError("实际数据单缺少来源指标，不能重算", {
            status: 409,
            code: "SHEET_REBUILD_SOURCE_MISSING",
            details: { sheetId: Number(sheet.id) },
          });
        }
        const manualOverrides = readField(sheet, "manual_overrides") || {};
        const calculation = calculateMetrics(
          liveSourceMetricsForCalculation({ sheet, metrics: sourceMetrics }),
          predecessor
            ? liveSourceMetricsForCalculation({
                sheet: predecessor,
                metrics: metricMap(predecessor, LIVE_METRIC_SOURCE_FIELDS),
              })
            : null,
          {
            isContinuation: Boolean(predecessor),
            durationMinutes: durationMinutes(sheet),
          }
        );
        if (calculation.waitingPredecessor) {
          throw sheetError("实际直播链接播前序缺失，不能重算", {
            status: 409,
            code: "SHEET_REBUILD_TOPOLOGY_UNCONFIRMED",
            details: { sheetId: Number(sheet.id) },
          });
        }
        const recalculated = await transactionRepository.saveRecalculation(sheet.id, {
          calculated_metrics: calculation.metrics,
          calculation_warnings: calculation.warnings,
          final_metrics: buildFinalMetrics(calculation.metrics, manualOverrides, {
            durationMinutes: durationMinutes(sheet),
          }),
          upstream_changed: false,
          status: String(readField(sheet, "status") || "completed"),
        });
        const versioned = await persistSystemRecalculationVersion({
          versionRepository,
          sheetType: "live",
          sheet: recalculated,
          client,
          currentVersion,
          calculationVersion: "actual-chain-rebuild-v1",
          recalculationReason: "rebuild_actual_time_chain",
          calculationStates: calculation.calculationStates,
        });
        predecessor = versioned;
        rebuilt.push(Number(sheet.id));
      }
      return { chainId: chain.chainId, sheetIds: rebuilt };
    });
  }

  async function rebuildActualChainMetrics(input = {}) {
    if (!pool || !repository?.withClient || !repository?.getSheetForUpdate) {
      throw sheetError("实际链重算需要数据库事务仓库", {
        status: 503,
        code: "SHEET_TRANSACTION_UNAVAILABLE",
      });
    }
    if (!versionRepository?.findCurrentVersion || !versionRepository?.appendCurrentVersion) {
      throw sheetError("实际链重算需要指标版本仓库", {
        status: 503,
        code: "SHEET_VERSIONING_UNAVAILABLE",
      });
    }
    const inspection = await inspectActualChainMetricRebuild(input);
    if (inspection.skippedChainCount) {
      throw sheetError("实际链干跑存在不能安全重算的链，未开始写入", {
        status: 409,
        code: "SHEET_REBUILD_DRY_RUN_BLOCKED",
        details: { skipped: inspection.skipped },
      });
    }
    const rebuilt = [];
    for (const chain of inspection.ready) {
      // 每条实际链独立事务。任一链失败会整体回滚并立即停止后续切换。
      rebuilt.push(await rebuildOneActualChain({
        chain,
        topologyRange: inspection.topologyRange,
      }));
    }
    return {
      ...inspection,
      rebuilt,
      rebuiltChainCount: rebuilt.length,
    };
  }

  async function applyRawMetrics(sheet, { rawMetrics, productName, snapshotId }) {
    const normalizedMetrics = normalizeMetrics(rawMetrics);
    const saved = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: snapshotId,
      product_name: productName || null,
      raw_metrics: rawMetrics,
      normalized_metrics: normalizedMetrics,
      calculated_metrics: {},
      final_metrics: {},
      manual_overrides: readField(sheet, "manual_overrides") || {},
      calculation_warnings: [],
      upstream_changed: false,
      status: "needs_review",
    });
    const recalculated = await recalculateSheet(
      saved,
      { sourceMetrics: rawMetrics, persistVersion: false },
      repository
    );
    const versioned = await saveCurrentVersion(recalculated);
    await recalculateDependents(versioned, repository);
    return serializeSheet(versioned);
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
    predecessorMetricsOverride = null,
    predecessorSheet = null
  ) {
    const sourceMetrics =
      sourceMetricsOverride ||
      metricMap(sheet, LIVE_METRIC_SOURCE_FIELDS);
    if (!Object.keys(sourceMetrics).length) {
      throw sheetError("请先上传并完成截图识别");
    }
    const predecessorStatus = String(readField(predecessorSheet, "status") || "");
    if (predecessorSheet && predecessorStatus !== "completed") {
      throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存", {
        status: 409,
        code: "SHEET_PREDECESSOR_PENDING",
      });
    }
    return calculateMetrics(
      liveSourceMetricsForCalculation({
        sheet: { ...sheet, manual_overrides: manualOverrides },
        metrics: sourceMetrics,
      }),
      predecessorSheet
        ? liveSourceMetricsForCalculation({
            sheet: predecessorSheet,
            metrics:
              predecessorMetricsOverride ||
              metricMap(predecessorSheet, LIVE_METRIC_SOURCE_FIELDS),
          })
        : null,
      {
        isContinuation: Boolean(predecessorSheet),
        durationMinutes: durationMinutes(sheet),
      }
    );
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
      const visibleRows = (await repository.listByBusinessDate(businessDate)).filter(
        (sheet) => String(readField(sheet, "status") || "") !== "not_started" &&
          String(readField(sheet, "occurrence_state") || "") !== "not_started"
      );
      const partitioned = partitionSheetsByHistory(visibleRows);
      sortSheetsByStartAndRoom(partitioned.current);
      sortSheetsByStartAndRoom(partitioned.history);
      const backupSummaries = snapshotService?.sheetBackupSummaries
        ? await snapshotService.sheetBackupSummaries('live', partitioned.current.map(row => Number(row.id))).catch(() => null)
        : null;
      const sheets = partitioned.current.map(row => ({ ...serializeSheet(row),
        screenshotBackup: backupSummaries?.get(Number(row.id)) || { state: 'unknown', count: null } }));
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

    deleteScreenshotBackup(id, snapshotId) {
      return snapshotService.deleteSheetBackup({ sheetType: 'live', sheetId: id, snapshotId });
    },

    saveScreenshotBackup(id, input) {
      return snapshotService.saveSheetBackup({ ...input, sheetType: 'live', sheetId: id });
    },

    listScreenshotBackups(id, input) {
      return snapshotService.listSheetBackups({ ...input, sheetType: 'live', sheetId: id });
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
    inspectActualChainMetricRebuild,
    rebuildActualChainMetrics,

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

    async issuePluginInputTarget(sheet) {
      const inputSchemaVersion = "live-v1";
      const submissionKey = `plugin:live:${sheet.id}:${crypto.randomUUID()}`;
      const token = await requireInputAdoption().issuePluginToken({
        sheetId: sheet.id, submissionKey, inputSchemaVersion,
      });
      return { sheetId: Number(sheet.id), baseRevision: Number(sheet.revision),
        submissionKey, inputSchemaVersion, token };
    },

    async resolvePluginTarget(input = {}) {
      if (!pluginAccountTargetService) {
        throw sheetError("插件账号目标服务尚未启用", 503);
      }
      return pluginAccountTargetService.resolve(input);
    },

    async recordPluginTargetSmoke(input = {}) {
      if (!pluginAccountTargetService) {
        throw sheetError("插件账号目标服务尚未启用", 503);
      }
      return pluginAccountTargetService.markSmoke(input);
    },

    async listPluginTargetManualCandidates(input = {}) {
      if (!pluginAccountTargetService) {
        throw sheetError("插件账号目标服务尚未启用", 503);
      }
      return pluginAccountTargetService.manualCandidates(input);
    },

    async selectPluginTargetManually(input = {}) {
      if (!pluginAccountTargetService) {
        throw sheetError("插件账号目标服务尚未启用", 503);
      }
      return pluginAccountTargetService.manualSelect(input);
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

    async submitPluginInput(input = {}, admission = {}) {
      const result = await requireInputAdoption().submitPlugin(input, admission);
      const accountTarget = pluginAccountTargetFromInput(input);
      const captureContext = admission.captureContext || pluginCaptureContextFromInput(input);
      if (pluginAccountTargetService && accountTarget?.captureId && captureContext) {
        await pluginAccountTargetService.recordSubmissionResult({
          captureContext,
          captureId: accountTarget.captureId,
          result,
        });
      }
      return result;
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
        lockedSheets,
        lockSheets,
      }) => {
        const sheet = assertSheetCanAcceptUpdates(lockedSheet);
        const topology = await lockActualTopology({
          activeRepository: transactionRepository,
          sheet,
          lockSheets,
        });
        topologyBlocked(topology);
        const predecessorSheet = topology.predecessor;
        const currentVersion = versionRepository?.findCurrentVersion
          ? await versionRepository.findCurrentVersion({
              client,
              sheetType: "live",
              sheetId: sheet.id,
            })
          : null;
        const baseMetrics = metricVersionBaseMetrics(currentVersion);
        const predecessorVersion =
          predecessorSheet &&
          versionRepository?.findCurrentVersion
            ? await versionRepository.findCurrentVersion({
                client,
                sheetType: "live",
                sheetId: predecessorSheet.id,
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
            : null,
          predecessorSheet
        );
        if (calculation.continuationBlocked) {
          throw sheetError("接播累计指标不完整或小于前序值，暂不能确认完成", {
            status: 409,
            code: "SHEET_CONTINUATION_METRICS_INVALID",
            details: { warnings: calculation.warnings },
          });
        }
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
        await recalculateDependents(next, transactionRepository, client);
        return persistConfirmedVersion({
          versionRepository,
          sheetType: "live",
          sheet: next,
          client,
          sourceInputVersionId:
            currentVersion?.input_version_id ||
            currentVersion?.version_data?.sourceInputVersionId ||
            null,
          calculationStates: calculation.calculationStates,
        });
      }, {
        resolveAdditionalSheetIds: resolveActualChainLocks(),
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async markNotStarted(id, input = {}) {
      const updated = await runLifecycle(id, input, async ({
        client,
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
        await syncMappedQianchuanSheet({ client, liveSheet: next });
        await recalculateDependents(next, transactionRepository, client);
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
        await recalculateDependents(next, transactionRepository, client);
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
          const context = await resolveActualStreamerIdentity({
            client,
            context: {
              ...normalizeSheetContextInput(sheet, input, {
                includeProductName: true,
              }),
              expected_revision: input.expectedRevision,
            },
          });
          const actualContext = await resolveActualContext({ client, sheet, context });
          topologyBlocked(await lockActualTopology({
            activeRepository: transactionRepository,
            sheet,
            lockSheets,
            override: {
              room_id: actualContext.room_id,
              room_name: context.room_name,
              account_name: context.account_name,
              start_minute: context.start_minute,
              end_minute: context.end_minute,
            },
          }));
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
          await recalculateDependents(versionSynced, transactionRepository, client);
          await syncMappedQianchuanSheet({ client, liveSheet: versionSynced });
          return versionSynced;
        }
        return applySheetContextUpdate({
          repository: transactionRepository,
          sheet,
          input,
          includeProductName: true,
          recalculateDependents: (next) =>
            recalculateDependents(next, transactionRepository, client),
        });
      }, {
        resolveAdditionalSheetIds: resolveActualChainLocks(input),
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
        const range = normalizeActualSegmentRange(input);
        const next = await actualSegmentRepository.createActualSegment({
          ...(client ? { client } : {}),
          sourceSheetId: sourceSheet.id,
          range: {
            start_minute: range.startMinute,
            end_minute: range.endMinute,
          },
        });
        if (!next?.liveSheet) throw sheetRevisionConflict();
        const qianchuanSheet = await createMappedQianchuanSheet({
          client,
          liveSheet: next.liveSheet,
        });
        return { ...next, qianchuanSheet };
      });
      return {
        ...serializeSheet(await getRequiredSheet(created.liveSheet.id)),
        qianchuanDataSheetId: Number(created.qianchuanSheet.id),
      };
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
        if (actualSegmentRepository?.updateLiveContext) {
          const context = await resolveActualStreamerIdentity({
            client,
            context: {
              ...normalizeSheetContextInput(sheet, input.context || {}, {
                includeProductName: true,
              }),
              expected_revision: input.expectedRevision,
            },
          });
          const actualContext = await resolveActualContext({ client, sheet, context });
          topologyBlocked(await lockActualTopology({
            activeRepository: transactionRepository,
            sheet,
            lockSheets,
            override: {
              room_id: actualContext.room_id,
              room_name: context.room_name,
              account_name: context.account_name,
              start_minute: context.start_minute,
              end_minute: context.end_minute,
            },
          }));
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
          await recalculateDependents(versionSynced, transactionRepository, client);
          await syncMappedQianchuanSheet({ client, liveSheet: versionSynced });
          return versionSynced;
        }
        throw sheetError("实际数据单上下文服务未启用，请先完成数据库迁移", {
          status: 503,
          code: "SHEET_ACTUAL_CONTEXT_UNAVAILABLE",
        });
      }, {
        resolveAdditionalSheetIds: resolveActualChainLocks(input.context || {}),
        resolveAdditionalPartitions: resolveActualContextPartitions(input.context || {}),
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },
    async setContinuation() {
      throw sheetError("接播关系由实际直播间、账号与首尾时间自动判定，不能手动设置", {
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
      // 旧的“选图即覆盖当前版本”会绕过候选、审计与整链重算，改为同一条 OCR 候选路径。
      return requireInputAdoption().createOcrCandidate({
        sheetId: sheet.id,
        expectedRevision,
        input: {
          submissionKey: `snapshot:live:${sheet.id}:${snapshot.id}`,
          inputSchemaVersion: LIVE_METRIC_REGISTRY.schemaVersion,
          basePatch: hasRecognizedMetrics(snapshot)
            ? liveSheetInputPatch(snapshot.metrics)
            : {},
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
      await snapshotService.rerunOcr(snapshotId);
      return this.setCurrentSnapshot(id, { snapshotId, expectedRevision });
    },
  };
}

module.exports = {
  createLiveDataSheetService,
  isScheduleContextOverridden,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  serializeSheet,
  sheetError,
};
