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
  assertSheetCanAcceptUpdates,
  applySheetContextUpdate,
  applySheetContinuationSetting,
  applySheetRecognitionUpdate,
  calculateSheetResult,
  dateText,
  deleteUnsnapshottedOrphanSheets,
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
  syncAutomaticContinuationLinks,
} = require("./sheet-workflow");
const {
  applySnapshotVersion,
  findSnapshotVersion,
  persistCurrentSnapshotVersion,
} = require("./sheet-snapshot-versions");

function serializeSheet(row) {
  const liveDataSheetId = readField(row, "live_data_sheet_id");
  return {
    ...serializeSheetBase(row),
    liveDataSheetId:
      liveDataSheetId === null ||
      liveDataSheetId === undefined
        ? null
        : Number(liveDataSheetId),
    errorMessage: readField(row, "error_message") || null,
    confirmedAt: readField(row, "confirmed_at") || null,
  };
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

function createQianchuanDataSheetService({
  repository,
  scheduleRepository,
  liveDataSheetRepository,
  snapshotService,
  dashboardCaptureRepository,
  now = () => new Date(),
}) {
  const snapshotProfileType = "qianchuan_dashboard";

  async function getRequiredSheet(id) {
    const row = await repository.getSheet(id);
    if (!row) throw sheetError("数据单不存在", 404);
    return row;
  }

  async function recalculateDependents(predecessor, visited = new Set()) {
    await recalculateDependentSheets({
      repository,
      predecessor,
      calculateMetrics,
      sourceMetricsField: "raw_metrics",
      predecessorMetricsField: "raw_metrics",
      saveMetricsField: "normalized_metrics",
      buildOptions: ({ isContinuation, forceContinuation }) => ({
        isContinuation,
        forceContinuation,
      }),
      buildFinalMetricsForCompleted: ({ metrics }) => buildFinalMetrics(metrics),
      visited,
    });
  }

  async function recalculateSheet(
    sheet,
    { preserveCompletion = false } = {}
  ) {
    return recalculateSheetMetrics({
      repository,
      sheet,
      calculateMetrics,
      sourceMetricsField: "raw_metrics",
      predecessorMetricsField: "raw_metrics",
      saveMetricsField: "normalized_metrics",
      buildOptions: ({ isContinuation, forceContinuation }) => ({
        isContinuation,
        forceContinuation,
      }),
      preserveCompletion,
      buildFinalMetricsForCompleted: ({ metrics }) => buildFinalMetrics(metrics),
    });
  }

  async function applyRawMetrics(sheet, { rawMetrics, snapshotId }) {
    const updated = await applySheetRecognitionUpdate({
      repository,
      sheet,
      sourceMetrics: rawMetrics,
      predecessorMetricsField: "raw_metrics",
      calculateMetrics,
      buildOptions: ({ isContinuation, forceContinuation }) => ({
        isContinuation,
        forceContinuation,
      }),
      buildSaveInput: (calculation) => ({
        current_snapshot_id: snapshotId,
        raw_metrics: rawMetrics,
        normalized_metrics: calculation.metrics,
      }),
      recalculateDependents,
    });
    return serializeSheet(updated);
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
    return serializeSheet(updated);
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
          { isContinuation, forceContinuation }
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
        ? buildFinalMetrics(calculation.metrics)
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
      snapshotService,
      sheet,
    });
  }

  async function getScopedSnapshot(sheet, snapshotId) {
    const details = await snapshotService.getSnapshotDetails(snapshotId);
    const snapshot = details.snapshot;
    const sameScope =
      snapshot.roomName === String(sheet.room_name || sheet.roomName || "") &&
      snapshot.accountName === String(sheet.account_name || sheet.accountName || "") &&
      snapshot.profileType === snapshotProfileType;
    if (!sameScope) {
      throw sheetError("截图不属于当前数据单的直播间、账号或页面类型");
    }
    return snapshot;
  }

  async function confirmWithRawOverrides(sheet, input, rawOverrides) {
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
      buildOptions: ({ isContinuation, forceContinuation }) => ({
        isContinuation,
        forceContinuation,
      }),
    });
    if (calculation.waitingPredecessor) {
      throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存");
    }
    if (!hasMetricValues(calculation.metrics)) {
      throw sheetError("请先上传并完成截图识别");
    }
    let confirmed;
    if (typeof repository.confirmWithRawMetrics === "function") {
      confirmed = await repository.confirmWithRawMetrics(sheet.id, {
        raw_metrics: rawMetrics,
        normalized_metrics: calculation.metrics,
        final_metrics: buildFinalMetrics(calculation.metrics),
        manual_overrides: {},
        calculation_warnings: calculation.warnings,
        expected_revision: input.expectedRevision,
      });
    } else {
      // 保持旧仓库适配，正式 PostgreSQL 仓库会走上方的一次性版本化写入。
      await repository.saveRecognition(sheet.id, {
        current_snapshot_id: readField(sheet, "current_snapshot_id"),
        raw_metrics: rawMetrics,
        normalized_metrics: calculation.metrics,
        final_metrics: {},
        manual_overrides: {},
        calculation_warnings: calculation.warnings,
        status: statusAfterCalculation(calculation),
      });
      confirmed = await repository.confirmSheet(sheet.id, {
        manual_overrides: {},
        final_metrics: buildFinalMetrics(calculation.metrics),
        notes: String(input.notes || readField(sheet, "notes") || ""),
        upstream_changed: false,
      });
    }
    if (!confirmed) {
      throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
    }
    await recalculateDependents(confirmed);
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
      buildOptions: ({ isContinuation, forceContinuation }) => ({
        isContinuation,
        forceContinuation,
      }),
    });
    const keepCompleted = String(readField(sheet, "status")) === "completed";
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: readField(sheet, "current_snapshot_id"),
      raw_metrics: rawMetrics,
      normalized_metrics: calculation.metrics,
      final_metrics:
        keepCompleted && !calculation.waitingPredecessor
          ? buildFinalMetrics(calculation.metrics)
          : {},
      manual_overrides: {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: statusAfterCalculation(calculation, keepCompleted),
    });
    await recalculateDependents(updated);
    return updated;
  }

  function hasRecognizedMetrics(snapshot) {
    return snapshot.status === "success" &&
      Object.keys(snapshot.metrics || {}).length > 0;
  }

  return {
    async listDay(value = toShanghaiDate(now())) {
      return this.ensureDay(value);
    },

    async get(id) {
      return serializeSheet(await getRequiredSheet(id));
    },

    async ensureDay(value = toShanghaiDate(now())) {
      const businessDate = normalizeDate(value);
      const scheduleRows = await scheduleRepository.listEntries(businessDate);
      const scheduleIds = new Set(
        scheduleRows.map((row) => Number(row.id))
      );
      const existingRows = await repository.listByBusinessDate(businessDate);

      await deleteUnsnapshottedOrphanSheets({
        repository,
        existingRows,
        scheduleIds,
      });

      const issues = [];
      const liveSheets = liveDataSheetRepository
        ? await liveDataSheetRepository.listByBusinessDate(businessDate)
        : null;
      const existingByLiveDataSheetId = new Map(
        liveSheets?.length && repository.listByLiveDataSheetIds
          ? (
              await repository.listByLiveDataSheetIds(
                liveSheets.map((sheet) => Number(sheet.id))
              )
            ).map((sheet) => [Number(sheet.live_data_sheet_id), sheet])
          : []
      );
      const scheduleById = new Map(
        scheduleRows.map((row) => [Number(row.id), row])
      );
      const sourceRows = liveSheets || scheduleRows;
      for (const sourceRow of sourceRows) {
        const scheduleEntryId = Number(
          sourceRow.schedule_entry_id ?? sourceRow.scheduleEntryId ?? sourceRow.id
        );
        const scheduleRow = scheduleById.get(scheduleEntryId) || sourceRow;
        let snapshot;
        try {
          snapshot = createScheduleSnapshot(scheduleRow, {
            liveDataSheetId: liveSheets ? Number(sourceRow.id) : null,
          });
          if (liveSheets) {
            snapshot = {
              ...snapshot,
              business_date: dateText(
                sourceRow.business_date || sourceRow.businessDate
              ),
              room_name: String(sourceRow.room_name || sourceRow.roomName || ""),
              host_name: String(sourceRow.host_name || sourceRow.hostName || ""),
              account_name: String(sourceRow.account_name || sourceRow.accountName || ""),
              operator_name: String(sourceRow.operator_name || sourceRow.operatorName || ""),
              start_minute: Number(sourceRow.start_minute ?? sourceRow.startMinute),
              end_minute: Number(sourceRow.end_minute ?? sourceRow.endMinute),
            };
          }
        } catch (error) {
          issues.push({
            scheduleEntryId,
            message: error.message,
          });
          continue;
        }
        const liveDataSheetId = snapshot.live_data_sheet_id;
        const existing =
          (liveDataSheetId
            ? existingByLiveDataSheetId.get(Number(liveDataSheetId)) ||
              (!repository.listByLiveDataSheetIds && repository.getByLiveDataSheetId
                ? await repository.getByLiveDataSheetId(liveDataSheetId)
                : null)
            : null) ||
          (!liveDataSheetId
            ? await repository.getByScheduleEntryId(snapshot.schedule_entry_id)
            : null) ||
          null;
        if (!existing) {
          const created = await repository.createFromSchedule(snapshot);
          if (liveDataSheetId && created) {
            existingByLiveDataSheetId.set(Number(liveDataSheetId), created);
          }
        } else if (
          !isScheduleContextOverridden(existing) &&
          scheduleContextChanged(existing, snapshot)
        ) {
          const updated = await repository.updateFromSchedule(existing.id, snapshot);
          if (liveDataSheetId && updated) {
            existingByLiveDataSheetId.set(Number(liveDataSheetId), updated);
          }
        }
      }

      const dayRows = await repository.listByBusinessDate(businessDate);
      const candidates = repository.listContinuationCandidates
        ? await repository.listContinuationCandidates(businessDate)
        : dayRows;
      await syncAutomaticContinuationLinks({
        repository,
        rows: dayRows,
        candidates,
        onChanged: async ({ row }) => {
          const hasRawMetrics = Object.keys(
            row.raw_metrics || row.rawMetrics || {}
          ).length > 0;
          if (!hasRawMetrics) return;
          const latest = await repository.getSheet(row.id);
          const recalculated = await recalculateSheet(latest, {
            preserveCompletion: latest.status === "completed",
          });
          await recalculateDependents(recalculated);
        },
      });

      const sheets = await repository.listByBusinessDate(businessDate);
      const refreshedSheets = [];
      for (const sheet of sheets) {
        const withOnlineViewers = await refreshLegacyCurrentSnapshotMetrics(sheet);
        refreshedSheets.push(
          await migrateLegacyRawOverrides(withOnlineViewers)
        );
      }
      sortSheetsByStartAndRoom(refreshedSheets);
      return {
        businessDate,
        sheets: refreshedSheets.map(serializeSheet),
        issues,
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
            businessDate: dateText(
              sheet.business_date || sheet.businessDate
            ),
            qianchuanDataSheetId: Number(sheet.id),
            capturedAt,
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
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      const { rawOverrides, unsupportedKeys } = splitRawMetricOverrides(
        input.manualOverrides || {}
      );
      if (unsupportedKeys.length) {
        throw sheetError("派生指标不能人工修正，请修改对应的 OCR 原值");
      }
      const updated = await confirmWithRawOverrides(sheet, input, rawOverrides);
      await saveCurrentVersion(updated);
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async reset(id) {
      const sheet = await saveCurrentVersion(
        assertSheetCanAcceptUpdates(await getRequiredSheet(id))
      );
      const updated = await resetSheetMetrics({
        repository,
        sheet,
        recalculateDependents,
      });
      if (dashboardCaptureRepository?.invalidateBySheetId) {
        await dashboardCaptureRepository.invalidateBySheetId(updated.id);
      }
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async updateContext(id, input = {}) {
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      if (sheet.live_data_sheet_id ?? sheet.liveDataSheetId) {
        throw sheetError("关联直播数据单的实际时间请在直播数据单中修改", 409);
      }
      const updated = await applySheetContextUpdate({
        repository,
        sheet,
        input,
        recalculateDependents,
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async setContinuation(id, input = {}) {
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      await applySheetContinuationSetting({
        repository,
        sheet,
        input,
        listContinuationCandidates: async (businessDate) =>
          repository.listContinuationCandidates
            ? repository.listContinuationCandidates(businessDate)
            : [],
        recalculateSheet,
        recalculateDependents,
      });
      return serializeSheet(await getRequiredSheet(sheet.id));
    },

    async listSnapshots(id, { includeAdjacentDays = false } = {}) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const sheet = await getRequiredSheet(id);
      const snapshots = await snapshotService.listCandidates({
        businessDate: dateText(sheet.business_date || sheet.businessDate),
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

    async setCurrentSnapshot(id, { snapshotId }) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const sheet = await saveCurrentVersion(
        assertSheetCanAcceptUpdates(await getRequiredSheet(id))
      );
      const snapshot = await getScopedSnapshot(sheet, snapshotId);
      const version = findSnapshotVersion(sheet, snapshot);
      if (version) {
        const restored = await applySnapshotVersion({
          repository,
          sheet,
          version,
          recalculateDependents,
        });
        return serializeSheet(restored);
      }
      if (!hasRecognizedMetrics(snapshot)) {
        return applyEmptySnapshot(sheet, Number(snapshot.id));
      }
      return applyRawMetrics(sheet, {
        rawMetrics: snapshot.metrics || {},
        snapshotId: Number(snapshot.id),
      });
    },

    async rerunSnapshotOcr(id, snapshotId) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const sheet = await saveCurrentVersion(
        assertSheetCanAcceptUpdates(await getRequiredSheet(id))
      );
      await getScopedSnapshot(sheet, snapshotId);
      await snapshotService.rerunOcr(snapshotId, {
        definitions: QIANCHUAN_METRIC_DEFINITIONS,
      });
      return this.setCurrentSnapshot(id, { snapshotId });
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
