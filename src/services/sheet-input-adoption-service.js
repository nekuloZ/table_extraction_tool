const { withTransaction } = require("../db/repositories/transaction");
const { sheetError, sheetRevisionConflict } = require("./sheet-errors");
const {
  loadActualTopologyScope,
  topologyScopeFromRows,
} = require("./actual-chain-topology");

function readField(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function mergePatch(baseMetrics, patch) {
  return {
    ...jsonObject(baseMetrics),
    ...jsonObject(patch),
  };
}

function sourceInputId(version) {
  const value = Number(version?.input_version_id ?? version?.inputVersionId);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function statusOf(row) {
  return String(readField(row, "status") || "pending");
}

function inputOwnerId(input, sheetType) {
  return Number(
    sheetType === "live"
      ? input?.live_data_sheet_id
      : input?.qianchuan_data_sheet_id
  );
}

function serializedInput(input) {
  return {
    id: Number(input.id),
    sheetType: input.sheet_type,
    sheetId: inputOwnerId(input, input.sheet_type),
    sourceType: input.source_type,
    submissionKey: input.submission_key,
    reviewReasonCode: input.review_reason_code || null,
    createdAt: input.created_at || null,
  };
}

async function loadDownstreamClosure(
  repository,
  rootSheetId,
  loadTopologyScope = loadActualTopologyScope
) {
  const topology = await loadTopologyScope(repository, rootSheetId);
  return topology.affectedRows.slice(1);
}

async function loadClosure(
  repository,
  rootSheetId,
  loadTopologyScope = loadActualTopologyScope
) {
  const topology = await loadTopologyScope(repository, rootSheetId);
  return topology.chainRows;
}

function orderActualClosure(
  root,
  lockedSheets,
  orderTopologyScope = topologyScopeFromRows
) {
  return orderTopologyScope({ rows: lockedSheets, root });
}

function extractBaseMetrics(version, fallbackSheet) {
  const candidates = [
    version?.base_metrics,
    version?.baseMetrics,
    version?.version_data?.baseMetrics,
    version?.version_data?.rawMetrics,
    readField(fallbackSheet, "raw_metrics"),
  ];
  return candidates
    .map(jsonObject)
    .find((candidate) => Object.keys(candidate).length > 0) || {};
}

function serializedSheetRevision(sheet) {
  const id = Number(readField(sheet, "id"));
  const revision = Number(readField(sheet, "revision"));
  return Number.isInteger(id) && id > 0 && Number.isInteger(revision) && revision > 0
    ? { id, revision }
    : null;
}

function pendingResponse(input, code, details = {}, idempotent = false, sheet = null) {
  const reviewSheet = serializedSheetRevision(sheet);
  return {
    accepted: false,
    pending: true,
    status: 202,
    code,
    inputVersion: serializedInput(input),
    inputVersionId: Number(input.id),
    idempotent,
    details,
    ...(reviewSheet ? { sheet: reviewSheet } : {}),
  };
}

function createSheetInputAdoptionService({
  pool,
  sheetType,
  repository,
  inputService,
  inputRepository,
  versionRepository,
  getSheet,
  canWriteSheet,
  validatePluginSubmission = null,
  verifyEvidence = null,
  runLifecycle,
  calculate,
  calculationVersion,
  loadTopologyScope = loadActualTopologyScope,
  orderTopologyScope = topologyScopeFromRows,
}) {
  if (!pool?.connect) throw new Error("数据单输入采用服务缺少事务连接池");
  if (!repository || !inputService || !inputRepository || !versionRepository) {
    throw new Error("数据单输入采用服务缺少版本仓库");
  }

  async function currentVersion(client, sheet) {
    return versionRepository.findCurrentVersion({
      sheetType,
      sheetId: sheet.id,
      client,
    });
  }

  async function currentSourceIsHumanInput(client, sheet) {
    const version = await currentVersion(client, sheet);
    const inputVersionId =
      sourceInputId(version) ||
      Number(version?.version_data?.sourceInputVersionId) ||
      null;
    if (!inputVersionId) return false;
    const input = await inputRepository.withClient(client).getInput(inputVersionId);
    return ["ocr_manual", "manual_calculated"].includes(input?.source_type);
  }

  async function appendVersion({
    client,
    sheet,
    input = null,
    origin,
    causedByMetricVersionId = null,
    baseMetricsOverride = null,
    sourceInputVersionId = null,
    sourceType = null,
    predecessorBaseMetrics = null,
    predecessorSheet = null,
    isContinuation = Boolean(predecessorSheet),
    forceNeedsReview = true,
  }) {
    const priorVersion = await currentVersion(client, sheet);
    const baseMetrics = baseMetricsOverride
      ? jsonObject(baseMetricsOverride)
      : input
        ? mergePatch(extractBaseMetrics(priorVersion, sheet), input.base_patch)
        : extractBaseMetrics(priorVersion, sheet);
    const adoptedInputVersionId = Number(input?.id);
    const effectiveInputVersionId =
      Number.isInteger(adoptedInputVersionId) && adoptedInputVersionId > 0
        ? adoptedInputVersionId
        : null;
    const recoveredSourceInputVersionId = Number(sourceInputVersionId);
    const effectiveSourceInputVersionId =
      effectiveInputVersionId ||
      (Number.isInteger(recoveredSourceInputVersionId) && recoveredSourceInputVersionId > 0
        ? recoveredSourceInputVersionId
        : null);
    const effectiveSourceType = input?.source_type || sourceType || null;
    const calculation = await calculate({
      sheet,
      baseMetrics,
      predecessorBaseMetrics,
      predecessorSheet,
      isContinuation,
    });
    const status = calculation.waitingPredecessor
      ? "waiting_predecessor"
      : calculation.needsReview
        ? "needs_review"
      : forceNeedsReview
        ? "needs_review"
        : statusOf(sheet);
    const versionData = {
      baseMetrics,
      calculatedMetrics: jsonObject(calculation.metrics),
      finalMetrics: {},
      calculationWarnings: Array.isArray(calculation.warnings)
        ? calculation.warnings
        : [],
      calculationStates: jsonObject(calculation.calculationStates),
      calculationVersion,
      status,
      ...(effectiveInputVersionId ? { inputVersionId: effectiveInputVersionId } : {}),
      ...(effectiveSourceInputVersionId
        ? {
            sourceInputVersionId: effectiveSourceInputVersionId,
            ...(effectiveSourceType ? { sourceType: effectiveSourceType } : {}),
          }
        : {}),
      ...(causedByMetricVersionId
        ? { causedByMetricVersionId: Number(causedByMetricVersionId) }
        : {}),
    };
    const saved = await versionRepository.appendCurrentVersion({
      client,
      sheetType,
      sheetId: sheet.id,
      snapshotId: null,
      ocrRequestId: "no_ocr",
      origin,
      calculationVersion,
      versionData,
      // input_version_id represents the one-time adoption of an input candidate.
      // A recovery retains the source ID in version_data for audit, but cannot bind it again.
      inputVersionId: effectiveInputVersionId,
      causedByMetricVersionId,
      sheetStatus: status,
      // 仅根数据单实际采用输入时写入保护标记；接播重算没有新的实际输入。
      markActualInput: sheetType === "live" && Boolean(input),
      actualInputAt: input?.created_at || null,
    });
    return {
      version: saved.version,
      sheet: saved.sheet,
      baseMetrics,
      calculation,
    };
  }

  async function appendAdoptionClosure({ client, rootSheet, input, lockedSheets }) {
    const topology = orderActualClosure(rootSheet, lockedSheets, orderTopologyScope);
    const closure = topology.affectedRows;
    const versions = [];
    for (const [index, row] of closure.entries()) {
      const predecessorVersion = index > 0 ? versions[index - 1] : null;
      const lockedPredecessor = index === 0 ? topology.predecessor : null;
      const existingPredecessorVersion =
        !predecessorVersion && lockedPredecessor
          ? await currentVersion(client, lockedPredecessor)
          : null;
      const saved = await appendVersion({
        client,
        sheet: row,
        input: Number(row.id) === Number(rootSheet.id) ? input : null,
        origin:
          Number(row.id) === Number(rootSheet.id)
            ? "input_adoption"
            : "continuation_recompute",
        causedByMetricVersionId:
          Number(row.id) === Number(rootSheet.id)
            ? null
            : predecessorVersion?.version?.id || null,
        predecessorBaseMetrics:
          predecessorVersion?.baseMetrics ||
          extractBaseMetrics(existingPredecessorVersion, lockedPredecessor),
        predecessorSheet: predecessorVersion?.sheet || lockedPredecessor,
        forceNeedsReview: true,
      });
      versions.push(saved);
    }
    return versions;
  }

  async function appendRecoveryClosure({
    client,
    rootSheet,
    restoredVersion,
    lockedSheets,
  }) {
    const topology = orderActualClosure(rootSheet, lockedSheets, orderTopologyScope);
    const closure = topology.affectedRows;
    const restoredBaseMetrics = extractBaseMetrics(restoredVersion, rootSheet);
    const restoredInputVersionId = sourceInputId(restoredVersion) ||
      Number(restoredVersion?.version_data?.sourceInputVersionId) ||
      null;
    const restoredSourceType = restoredVersion?.version_data?.sourceType || null;
    const versions = [];
    for (const [index, row] of closure.entries()) {
      const isRoot = Number(row.id) === Number(rootSheet.id);
      const predecessorVersion = index > 0 ? versions[index - 1] : null;
      const lockedPredecessor = index === 0 ? topology.predecessor : null;
      const existingPredecessorVersion =
        !predecessorVersion && lockedPredecessor
          ? await currentVersion(client, lockedPredecessor)
          : null;
      const saved = await appendVersion({
        client,
        sheet: row,
        origin: isRoot ? "recovery" : "continuation_recompute",
        causedByMetricVersionId: isRoot
          ? Number(restoredVersion.id)
          : predecessorVersion?.version?.id || null,
        baseMetricsOverride: isRoot ? restoredBaseMetrics : null,
        sourceInputVersionId: isRoot ? restoredInputVersionId : null,
        sourceType: isRoot ? restoredSourceType : null,
        predecessorBaseMetrics:
          predecessorVersion?.baseMetrics ||
          extractBaseMetrics(existingPredecessorVersion, lockedPredecessor),
        predecessorSheet: predecessorVersion?.sheet || lockedPredecessor,
        forceNeedsReview: true,
      });
      versions.push(saved);
    }
    return versions;
  }

  async function persistReviewCandidate({
    submission,
    sheetId = null,
    reasonCode,
    repository: candidateRepository,
    sheet = null,
    sheetRepository = null,
  }) {
    const result = await inputService.persistRootCandidate({
      ...submission,
      sheetId,
      reviewReasonCode: reasonCode,
      repository: candidateRepository,
    });
    const code = result.submissionConflict
      ? "SHEET_INPUT_SUBMISSION_CONFLICT"
      : reasonCode || result.input.review_reason_code || "SHEET_INPUT_MANUAL_REVIEW_REQUIRED";
    const updatedSheet =
      sheet && !result.idempotent && sheetRepository?.touchReviewRevision
        ? await sheetRepository.touchReviewRevision(sheet.id)
        : sheet;
    return pendingResponse(
      result.input,
      code,
      submission.details || {},
      result.idempotent,
      updatedSheet
    );
  }

  async function submitPlugin(input, admission = {}) {
    let token;
    try {
      token = inputService.verifyPluginToken(input.operationToken);
    } catch (error) {
      const review = await persistReviewCandidate({
        submission: {
          ...input,
          sheetType,
          sourceType: "plugin_auto",
        },
        reasonCode: "SHEET_INPUT_TARGET_UNRESOLVED",
        repository: inputRepository,
      });
      return {
        ...review,
        code: "SHEET_INPUT_TARGET_UNRESOLVED",
        details: { tokenCode: error.code || "SHEET_INPUT_TOKEN_INVALID" },
      };
    }
    if (
      token.sheetType !== sheetType ||
      token.submissionKey !== String(input.submissionKey || "").trim()
    ) {
      const review = await persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        reasonCode: "SHEET_INPUT_TARGET_UNRESOLVED",
        repository: inputRepository,
      });
      return {
        ...review,
        details: { tokenCode: "SHEET_INPUT_TOKEN_SCOPE_MISMATCH" },
      };
    }
    const sheet = await getSheet(token.sheetId);
    if (!sheet) {
      return persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        reasonCode: "SHEET_INPUT_TARGET_UNRESOLVED",
        repository: inputRepository,
      });
    }
    const captureContext =
      admission.captureContext ||
      input?.sourceMetadata?.executionContext?.captureContext ||
      input?.rawPayload?.capture?.captureContext ||
      null;
    if (!validatePluginSubmission || !captureContext) {
      return persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        sheetId: sheet.id,
        reasonCode: "SHEET_INPUT_SOURCE_UNVERIFIED",
        repository: inputRepository,
        sheet,
        sheetRepository: repository,
      });
    }
    try {
      await validatePluginSubmission({ captureContext, sheet, input });
    } catch (error) {
      const review = await persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        sheetId: sheet.id,
        reasonCode: "SHEET_INPUT_SOURCE_UNVERIFIED",
        repository: inputRepository,
        sheet,
        sheetRepository: repository,
      });
      return {
        ...review,
        details: {
          sourceCode: error?.code || "SHEET_INPUT_SOURCE_UNVERIFIED",
        },
      };
    }
    if (!canWriteSheet(sheet)) {
      return persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        sheetId: sheet.id,
        reasonCode:
          statusOf(sheet) === "completed"
            ? "SHEET_INPUT_COMPLETED_PROTECTED"
            : "SHEET_INPUT_TARGET_READ_ONLY",
        repository: inputRepository,
        sheet,
        sheetRepository: repository,
      });
    }
    if (Number(readField(sheet, "revision")) !== Number(token.baseRevision)) {
      return persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        sheetId: sheet.id,
        reasonCode: "SHEET_INPUT_REVISION_CONFLICT",
        repository: inputRepository,
        sheet,
        sheetRepository: repository,
      });
    }

    try {
      return await runLifecycle(
        sheet.id,
        { expectedRevision: token.baseRevision },
        async ({ client, repository: transactionRepository, sheet: lockedSheet, lockedSheets }) => {
          const scopedInputs = inputRepository.withClient(client);
          const submission = inputService.normalizeSubmission({
            ...input,
            sheetType,
            sourceType: "plugin_auto",
          });
          if (submission.inputSchemaVersion !== token.inputSchemaVersion) {
            return persistReviewCandidate({
              submission,
              sheetId: lockedSheet.id,
              reasonCode: "SHEET_INPUT_SCHEMA_UNSUPPORTED",
              repository: scopedInputs,
              sheet: lockedSheet,
              sheetRepository: transactionRepository,
            });
          }
          if (!submission.schemaSupported) {
            return persistReviewCandidate({
              submission,
              sheetId: lockedSheet.id,
              reasonCode: "SHEET_INPUT_SCHEMA_UNSUPPORTED",
              repository: scopedInputs,
              sheet: lockedSheet,
              sheetRepository: transactionRepository,
            });
          }
          if (statusOf(lockedSheet) === "completed") {
            return persistReviewCandidate({
              submission,
              sheetId: lockedSheet.id,
              reasonCode: "SHEET_INPUT_COMPLETED_PROTECTED",
              repository: scopedInputs,
              sheet: lockedSheet,
              sheetRepository: transactionRepository,
            });
          }
          if (await currentSourceIsHumanInput(client, lockedSheet)) {
            return persistReviewCandidate({
              submission,
              sheetId: lockedSheet.id,
              reasonCode: "SHEET_INPUT_CURRENT_MANUAL_PROTECTED",
              repository: scopedInputs,
              sheet: lockedSheet,
              sheetRepository: transactionRepository,
            });
          }
          const downstreamIds = new Set(
            (await loadDownstreamClosure(repository, lockedSheet.id, loadTopologyScope)).map((row) =>
              Number(row.id)
            )
          );
          const completedDownstream = (lockedSheets || []).filter(
            (row) => downstreamIds.has(Number(row.id)) && statusOf(row) === "completed"
          );
          if (completedDownstream.length) {
            return persistReviewCandidate({
              submission,
              sheetId: lockedSheet.id,
              reasonCode: "SHEET_DOWNSTREAM_COMPLETED_CONFLICT",
              repository: scopedInputs,
              sheet: lockedSheet,
              sheetRepository: transactionRepository,
            });
          }
          let savedInput;
          const prePersistedRootInputId = Number(input.prePersistedRootInputId);
          if (Number.isInteger(prePersistedRootInputId) && prePersistedRootInputId > 0) {
            const root = await scopedInputs.getInputForUpdate(prePersistedRootInputId);
            if (
              !root ||
              root.sheet_type !== sheetType ||
              root.source_type !== "plugin_auto" ||
              root.parent_input_version_id !== null ||
              inputOwnerId(root, sheetType) ||
              root.payload_hash !== submission.payloadHash
            ) {
              throw sheetError("插件采集根输入已失效，请重新匹配", {
                status: 409,
                code: "PLUGIN_CAPTURE_INVALID",
              });
            }
            const assigned = await inputService.assignUnresolvedInput({
              inputVersionId: root.id,
              sheetType,
              sheetId: lockedSheet.id,
              repository: scopedInputs,
            });
            savedInput = {
              input: assigned.input,
              idempotent: assigned.idempotent,
              submissionConflict: false,
            };
          } else {
            savedInput = await inputService.persistRootCandidate({
              ...submission,
              sheetId: lockedSheet.id,
              repository: scopedInputs,
            });
          }
          const adoptedVersionId = await scopedInputs.getAdoptedMetricVersionId(
            savedInput.input.id
          );
          if (adoptedVersionId) {
            return {
              accepted: true,
              idempotent: true,
              status: 200,
              code: "SHEET_INPUT_ADOPTED",
              inputVersion: serializedInput(savedInput.input),
              inputVersionId: Number(savedInput.input.id),
            };
          }
          if (savedInput.idempotent || savedInput.submissionConflict) {
            return pendingResponse(
              savedInput.input,
              savedInput.submissionConflict
                ? "SHEET_INPUT_SUBMISSION_CONFLICT"
                : "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
              {},
              savedInput.idempotent,
              lockedSheet
            );
          }
          const versions = await appendAdoptionClosure({
            client,
            rootSheet: lockedSheet,
            input: savedInput.input,
            lockedSheets,
          });
          return {
            accepted: true,
            pending: false,
            status: 201,
            code: "SHEET_INPUT_ADOPTED",
            inputVersion: serializedInput(savedInput.input),
            inputVersionId: Number(savedInput.input.id),
            sheet: versions[0]?.sheet || null,
            affectedSheetIds: versions.map((entry) => Number(entry.sheet.id)),
          };
        },
        {
          resolveAdditionalSheetIds: async ({ repository, sheetId }) =>
            (await loadClosure(repository, sheetId, loadTopologyScope)).map((row) => Number(row.id)),
        }
      );
    } catch (error) {
      if (error?.code !== "SHEET_REVISION_CONFLICT") throw error;
      return persistReviewCandidate({
        submission: { ...input, sheetType, sourceType: "plugin_auto" },
        sheetId: sheet.id,
        reasonCode: "SHEET_INPUT_REVISION_CONFLICT",
        repository: inputRepository,
        sheet,
        sheetRepository: repository,
      });
    }
  }

  async function createOcrCandidate({ sheetId, expectedRevision, input }) {
    return runLifecycle(
      sheetId,
      { expectedRevision },
      async ({ client, repository: transactionRepository, sheet }) => {
        if (!canWriteSheet(sheet)) {
          throw sheetError("目标数据单不可写入 OCR 补录", {
            status: 409,
            code: "SHEET_INPUT_TARGET_READ_ONLY",
          });
        }
        const saved = await inputService.persistRootCandidate({
          ...input,
          sheetType,
          sheetId: sheet.id,
          sourceType: "ocr_manual",
          reviewReasonCode: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
          repository: inputRepository.withClient(client),
        });
        const updatedSheet =
          !saved.idempotent && transactionRepository?.touchReviewRevision
            ? await transactionRepository.touchReviewRevision(sheet.id)
            : sheet;
        return pendingResponse(
          saved.input,
          saved.submissionConflict
            ? "SHEET_INPUT_SUBMISSION_CONFLICT"
            : "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
          {},
          saved.idempotent,
          updatedSheet
        );
      }
    );
  }

  async function createManualCandidate({ sheetId, expectedRevision, input }) {
    if (!Object.keys(jsonObject(input?.basePatch)).length) {
      throw sheetError("人工核算至少需要填写一个基础字段", {
        status: 400,
        code: "SHEET_INPUT_MANUAL_METRICS_REQUIRED",
      });
    }
    const calculationReason = String(
      input?.sourceMetadata?.calculationReason ||
      input?.rawPayload?.calculationReason ||
      ""
    ).trim();
    if (!calculationReason) {
      throw sheetError("人工核算必须填写原因", {
        status: 400,
        code: "SHEET_INPUT_MANUAL_REASON_REQUIRED",
      });
    }
    return runLifecycle(
      sheetId,
      { expectedRevision },
      async ({ client, repository: transactionRepository, sheet }) => {
        if (!canWriteSheet(sheet)) {
          throw sheetError("目标数据单不可写入人工核算", {
            status: 409,
            code: "SHEET_INPUT_TARGET_READ_ONLY",
          });
        }
        const saved = await inputService.persistRootCandidate({
          ...input,
          sheetType,
          sheetId: sheet.id,
          sourceType: "manual_calculated",
          reviewReasonCode: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
          repository: inputRepository.withClient(client),
        });
        const updatedSheet =
          !saved.idempotent && transactionRepository?.touchReviewRevision
            ? await transactionRepository.touchReviewRevision(sheet.id)
            : sheet;
        return pendingResponse(
          saved.input,
          saved.submissionConflict
            ? "SHEET_INPUT_SUBMISSION_CONFLICT"
            : "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
          {},
          saved.idempotent,
          updatedSheet
        );
      }
    );
  }

  async function adoptCandidate({ sheetId, inputVersionId, expectedRevision, reopen = false, completedRevisions = {} }) {
    return runLifecycle(
      sheetId,
      { expectedRevision },
      async ({ client, sheet, lockedSheets }) => {
        const scopedInputs = inputRepository.withClient(client);
        const input = await scopedInputs.getInputForUpdate(inputVersionId);
        if (!input || input.sheet_type !== sheetType || inputOwnerId(input, sheetType) !== Number(sheet.id)) {
          throw sheetError("候选输入不属于当前数据单", {
            status: 404,
            code: "SHEET_INPUT_NOT_FOUND",
          });
        }
        if (verifyEvidence) await verifyEvidence(input);
        const adoptedVersionId = await scopedInputs.getAdoptedMetricVersionId(input.id);
        if (adoptedVersionId) {
          throw sheetError("该候选输入已被采用", {
            status: 409,
            code: "SHEET_INPUT_ALREADY_ADOPTED",
          });
        }
        if (statusOf(sheet) === "completed" && !reopen) {
          throw sheetError("已完成数据单只能通过重开并采用候选", {
            status: 409,
            code: "SHEET_INPUT_REOPEN_REQUIRED",
          });
        }
        const downstreamIds = new Set(
          (await loadDownstreamClosure(repository, sheet.id)).map((row) => Number(row.id))
        );
        const completed = (lockedSheets || []).filter(
          (row) =>
            (Number(row.id) === Number(sheet.id) || downstreamIds.has(Number(row.id))) &&
            statusOf(row) === "completed"
        );
        if (!reopen && completed.some((row) => Number(row.id) !== Number(sheet.id))) {
          return pendingResponse(input, "SHEET_DOWNSTREAM_COMPLETED_CONFLICT", {
            affectedSheetIds: completed
              .filter((row) => Number(row.id) !== Number(sheet.id))
              .map((row) => Number(row.id)),
          });
        }
        if (reopen) {
          for (const row of completed) {
            if (Number(row.id) === Number(sheet.id)) continue;
            const expected = Number(completedRevisions?.[row.id]);
            if (!Number.isInteger(expected) || expected !== Number(readField(row, "revision"))) {
              throw sheetRevisionConflict({
                sheetId: Number(row.id),
                expectedRevision: expected || null,
                actualRevision: Number(readField(row, "revision")),
              });
            }
          }
        }
        const versions = await appendAdoptionClosure({
          client,
          rootSheet: sheet,
          input,
          lockedSheets,
        });
        return {
          accepted: true,
          pending: false,
          status: 200,
          code: reopen ? "SHEET_INPUT_REOPENED_AND_ADOPTED" : "SHEET_INPUT_ADOPTED",
          inputVersion: serializedInput(input),
          inputVersionId: Number(input.id),
          sheet: versions[0]?.sheet || null,
          affectedSheetIds: versions.map((entry) => Number(entry.sheet.id)),
        };
      },
      {
        resolveAdditionalSheetIds: async ({ repository, sheetId: rootId }) =>
          (await loadClosure(repository, rootId)).map((row) => Number(row.id)),
      }
    );
  }

  async function restoreMetricVersion({
    sheetId,
    metricVersionId,
    expectedRevision,
    reopen = false,
    completedRevisions = {},
  }) {
    return runLifecycle(
      sheetId,
      { expectedRevision },
      async ({ client, sheet, lockedSheets }) => {
        if (!canWriteSheet(sheet)) {
          throw sheetError("目标数据单不可恢复历史版本", {
            status: 409,
            code: "SHEET_METRIC_VERSION_TARGET_READ_ONLY",
          });
        }
        const restoredVersion = await versionRepository.findVersionById({
          client,
          sheetType,
          sheetId: sheet.id,
          metricVersionId,
        });
        if (!restoredVersion) {
          throw sheetError("要恢复的指标版本不存在", {
            status: 404,
            code: "SHEET_METRIC_VERSION_NOT_FOUND",
          });
        }
        const current = await currentVersion(client, sheet);
        if (Number(current?.id) === Number(restoredVersion.id)) {
          throw sheetError("该指标版本已经是当前版本", {
            status: 409,
            code: "SHEET_METRIC_VERSION_ALREADY_CURRENT",
          });
        }
        const downstreamIds = new Set(
          (await loadDownstreamClosure(repository, sheet.id)).map((row) => Number(row.id))
        );
        const completed = (lockedSheets || []).filter(
          (row) =>
            (Number(row.id) === Number(sheet.id) || downstreamIds.has(Number(row.id))) &&
            statusOf(row) === "completed"
        );
        if (completed.length && !reopen) {
          throw sheetError("已完成数据单需整链重开后才能恢复历史版本", {
            status: 409,
            code: "SHEET_METRIC_VERSION_REOPEN_REQUIRED",
          });
        }
        if (reopen) {
          for (const row of completed) {
            if (Number(row.id) === Number(sheet.id)) continue;
            const expected = Number(completedRevisions?.[row.id]);
            if (!Number.isInteger(expected) || expected !== Number(readField(row, "revision"))) {
              throw sheetRevisionConflict({
                sheetId: Number(row.id),
                expectedRevision: expected || null,
                actualRevision: Number(readField(row, "revision")),
              });
            }
          }
        }
        const versions = await appendRecoveryClosure({
          client,
          rootSheet: sheet,
          restoredVersion,
          lockedSheets,
        });
        return {
          accepted: true,
          pending: false,
          status: 200,
          code: reopen
            ? "SHEET_METRIC_VERSION_REOPENED_AND_RESTORED"
            : "SHEET_METRIC_VERSION_RESTORED",
          restoredMetricVersionId: Number(restoredVersion.id),
          sheet: versions[0]?.sheet || null,
          affectedSheetIds: versions.map((entry) => Number(entry.sheet.id)),
        };
      },
      {
        resolveAdditionalSheetIds: async ({ repository, sheetId: rootId }) =>
          (await loadClosure(repository, rootId)).map((row) => Number(row.id)),
      }
    );
  }

  return {
    issuePluginToken({ sheetId, submissionKey, inputSchemaVersion }) {
      return getSheet(sheetId).then((sheet) => {
        if (!sheet) {
          throw sheetError("目标数据单不可签发插件输入 token", {
            status: 404,
            code: "SHEET_INPUT_TARGET_NOT_FOUND",
          });
        }
        if (!canWriteSheet(sheet)) {
          throw sheetError("目标数据单已停用或只读", {
            status: 409, code: "SHEET_INPUT_TARGET_READ_ONLY",
          });
        }
        return inputService.issuePluginToken({
          sheetType,
          sheetId: sheet.id,
          revision: readField(sheet, "revision"),
          submissionKey,
          inputSchemaVersion,
        });
      });
    },
    submitPlugin,
    createOcrCandidate,
    createManualCandidate,
    adoptCandidate: (input) => adoptCandidate({ ...input, reopen: false }),
    reopenAndAdoptCandidate: (input) => adoptCandidate({ ...input, reopen: true }),
    restoreMetricVersion,
    async assignUnresolvedInput({ inputVersionId, sheetId, expectedRevision }) {
      return runLifecycle(
        sheetId,
        { expectedRevision },
        async ({ client, repository: transactionRepository, sheet }) => {
          if (!canWriteSheet(sheet)) {
            throw sheetError("目标数据单不可归属输入", {
              status: 409,
              code: "SHEET_INPUT_TARGET_READ_ONLY",
            });
          }
          const result = await inputService.assignUnresolvedInput({
            inputVersionId,
            sheetType,
            sheetId: sheet.id,
            repository: inputRepository.withClient(client),
          });
          const updatedSheet =
            !result.idempotent && transactionRepository?.touchReviewRevision
              ? await transactionRepository.touchReviewRevision(sheet.id)
              : sheet;
          return pendingResponse(
            result.input,
            "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
            {},
            result.idempotent,
            updatedSheet
          );
        }
      );
    },
    async ignoreCandidate({ inputVersionId, reason, actorId = null, actorName = null }) {
      if (!String(reason || "").trim()) {
        throw sheetError("忽略候选必须填写原因", {
          status: 400,
          code: "SHEET_INPUT_IGNORE_REASON_REQUIRED",
        });
      }
      return withTransaction(pool, async (client) => {
        const scopedInputs = inputRepository.withClient(client);
        const input = await scopedInputs.getInputForUpdate(inputVersionId);
        if (!input || input.sheet_type !== sheetType) {
          throw sheetError("候选输入不存在", { status: 404, code: "SHEET_INPUT_NOT_FOUND" });
        }
        if (await scopedInputs.getAdoptedMetricVersionId(input.id)) {
          throw sheetError("该候选输入已被采用", {
            status: 409,
            code: "SHEET_INPUT_ALREADY_ADOPTED",
          });
        }
        const event = await scopedInputs.appendIgnoredEvent({
          inputVersionId: input.id,
          reason,
          actorId,
          actorName,
        });
        return { inputVersion: serializedInput(input), reviewEvent: event };
      });
    },
  };
}

module.exports = {
  createSheetInputAdoptionService,
  extractBaseMetrics,
  loadClosure,
  mergePatch,
};
