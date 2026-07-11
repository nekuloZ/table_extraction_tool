const { toShanghaiDate } = require("../db");
const {
  buildFinalMetrics,
  calculateMetrics,
  CUMULATIVE_METRIC_KEYS,
  normalizeMetrics,
} = require("../domain/qianchuan-sheet-metrics");
const {
  QIANCHUAN_METRIC_DEFINITIONS,
} = require("../domain/qianchuan-metric-definitions");
const {
  applySheetConfirmation,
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

function splitCumulativeRawOverrides(overrides = {}) {
  const rawOverrides = {};
  const finalOverrides = {};
  for (const [key, value] of Object.entries(overrides || {})) {
    // 千川累计字段的人工修正代表截图上的累计原值，后续接播要用它作为前序扣减基线。
    if (CUMULATIVE_METRIC_KEYS.has(key)) {
      rawOverrides[key] = value;
    } else {
      finalOverrides[key] = value;
    }
  }
  return { rawOverrides, finalOverrides };
}

function mergeFinalOverrides(sheet, finalOverrides, rawOverrides) {
  const merged = { ...metricMap(sheet, "manual_overrides") };
  for (const key of Object.keys(rawOverrides || {})) {
    delete merged[key];
  }
  return {
    ...merged,
    ...(finalOverrides || {}),
  };
}

function createQianchuanDataSheetService({
  repository,
  scheduleRepository,
  liveDataSheetRepository,
  snapshotService,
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
      buildFinalMetricsForCompleted: ({ metrics, manualOverrides }) =>
        buildFinalMetrics(metrics, manualOverrides),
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
      buildFinalMetricsForCompleted: ({ metrics, manualOverrides }) =>
        buildFinalMetrics(metrics, manualOverrides),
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
    const calculation = predecessorReady
      ? calculateMetrics(
          snapshot.metrics || {},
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
      raw_metrics: snapshot.metrics || {},
      normalized_metrics: calculation.metrics,
      final_metrics: keepCompleted
        ? buildFinalMetrics(
            calculation.metrics,
            metricMap(row, "manual_overrides")
          )
        : {},
      manual_overrides: metricMap(row, "manual_overrides"),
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

  async function confirmWithRawOverrides(sheet, input, rawOverrides, finalOverrides) {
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
        final_metrics: buildFinalMetrics(calculation.metrics, finalOverrides),
        manual_overrides: finalOverrides,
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
        manual_overrides: finalOverrides,
        calculation_warnings: calculation.warnings,
        status: statusAfterCalculation(calculation),
      });
      confirmed = await repository.confirmSheet(sheet.id, {
        manual_overrides: finalOverrides,
        final_metrics: buildFinalMetrics(calculation.metrics, finalOverrides),
        notes: String(input.notes || readField(sheet, "notes") || ""),
        upstream_changed: false,
      });
    }    if (!confirmed) {
      throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
    }
    await recalculateDependents(confirmed);
    return confirmed;
  }

  async function migrateLegacyCumulativeOverrides(sheet) {
    const { rawOverrides, finalOverrides } = splitCumulativeRawOverrides(
      metricMap(sheet, "manual_overrides")
    );
    if (!Object.keys(rawOverrides).length) return sheet;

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
          ? buildFinalMetrics(calculation.metrics, finalOverrides)
          : {},
      manual_overrides: finalOverrides,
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

      const liveSheets = liveDataSheetRepository
        ? await liveDataSheetRepository.listByBusinessDate(businessDate)
        : [];
      const liveSheetByScheduleId = new Map(
        liveSheets.map((row) => [
          Number(row.schedule_entry_id ?? row.scheduleEntryId),
          Number(row.id),
        ])
      );

      const issues = [];
      for (const scheduleRow of scheduleRows) {
        let snapshot;
        try {
          snapshot = createScheduleSnapshot(scheduleRow, {
            liveDataSheetId:
              liveSheetByScheduleId.get(Number(scheduleRow.id)) || null,
          });
        } catch (error) {
          issues.push({
            scheduleEntryId: Number(scheduleRow.id),
            message: error.message,
          });
          continue;
        }
        const existing =
          (await repository.getByScheduleEntryId(snapshot.schedule_entry_id)) ||
          null;
        if (!existing) {
          await repository.createFromSchedule(snapshot);
        } else if (
          !isScheduleContextOverridden(existing) &&
          scheduleContextChanged(existing, snapshot)
        ) {
          await repository.updateFromSchedule(existing.id, snapshot);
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
          await migrateLegacyCumulativeOverrides(withOnlineViewers)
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
      const sheet = await saveCurrentVersion(await getRequiredSheet(id));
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

    async importMetrics(id, { metrics = {} } = {}) {
      const sheet = await getRequiredSheet(id);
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
      const sheet = await getRequiredSheet(id);
      const { rawOverrides, finalOverrides } = splitCumulativeRawOverrides(
        input.manualOverrides || {}
      );
      if (Object.keys(rawOverrides).length) {
        const updated = await confirmWithRawOverrides(
          sheet,
          input,
          rawOverrides,
          mergeFinalOverrides(sheet, finalOverrides, rawOverrides)
        );
        await saveCurrentVersion(updated);
        return serializeSheet(await getRequiredSheet(updated.id));
      }
      const updated = await applySheetConfirmation({
        repository,
        sheet,
        input,
        metricsField: "normalized_metrics",
        buildFinalMetrics: ({ metrics, manualOverrides }) =>
          buildFinalMetrics(metrics, manualOverrides),
        recalculateDependents,
      });
      await saveCurrentVersion(updated);
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async reset(id) {
      const sheet = await saveCurrentVersion(await getRequiredSheet(id));
      const updated = await resetSheetMetrics({
        repository,
        sheet,
        recalculateDependents,
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async updateContext(id, input = {}) {
      const sheet = await getRequiredSheet(id);
      const updated = await applySheetContextUpdate({
        repository,
        sheet,
        input,
        recalculateDependents,
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async setContinuation(id, input = {}) {
      const sheet = await getRequiredSheet(id);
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
      const sheet = await saveCurrentVersion(await getRequiredSheet(id));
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
      const sheet = await saveCurrentVersion(await getRequiredSheet(id));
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
