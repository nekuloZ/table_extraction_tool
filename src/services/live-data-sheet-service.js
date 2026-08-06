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
  applySheetContinuationSetting,
  applySheetRecognitionUpdate,
  calculateSheetResult,
  dateText,
  deleteUnsnapshottedOrphanSheets,
  durationMinutes,
  findAutomaticPredecessor,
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
  syncAutomaticContinuationLinks,
  normalizeSheetContextInput,
  resolveContinuationSetting,
} = require("./sheet-workflow");
const {
  applySnapshotVersion,
  findSnapshotVersion,
  persistCurrentSnapshotVersion,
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

function hasLegacyCalculatedMetrics(row) {
  const calculated =
    row.calculated_metrics || row.calculatedMetrics || {};
  const hasRemovedMetric = [
    "clickConversionRate",
    "exposureViewRate",
    "viewInteractionRate",
  ].some((key) => Boolean(calculated[key]));
  const hasOcrDerivedMetric = [
    "viewConversionRate",
    "revenuePerThousandViews",
  ].some(
    (key) =>
      calculated[key] &&
      Object.prototype.hasOwnProperty.call(calculated[key], "raw")
  );
  return hasRemovedMetric || hasOcrDerivedMetric;
}

function serializeSheet(row, { scheduleEntry = null } = {}) {
  return {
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
}

function liveSourceMetricsForCalculation({ sheet, metrics }) {
  return applyManualOverrides(
    metrics,
    readField(sheet, "manual_overrides") || {}
  );
}

function createLiveDataSheetService({
  repository,
  scheduleRepository,
  snapshotService,
  browserSessionContainerService,
  actualSegmentRepository = null,
  now = () => new Date(),
}) {
  const snapshotProfileType = "compass_live_dashboard";

  async function getRequiredSheet(id) {
    const row = await repository.getSheet(id);
    if (!row) throw sheetError("数据单不存在", 404);
    return row;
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
  async function recalculateDependents(predecessor, visited = new Set()) {
    await recalculateDependentSheets({
      repository,
      predecessor,
      calculateMetrics,
      sourceMetricsField: "normalized_metrics",
      predecessorMetricsField: "normalized_metrics",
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
    { preserveCompletion = false } = {}
  ) {
    return recalculateSheetMetrics({
      repository,
      sheet,
      calculateMetrics,
      sourceMetricsField: "normalized_metrics",
      predecessorMetricsField: "normalized_metrics",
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

  async function applyRawMetrics(sheet, { rawMetrics, productName, snapshotId }) {
    const normalizedMetrics = normalizeMetrics(rawMetrics);
    const updated = await applySheetRecognitionUpdate({
      repository,
      sheet,
      sourceMetrics: normalizedMetrics,
      predecessorMetricsField: "normalized_metrics",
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
    return serializeSheet(updated);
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
    return serializeSheet(updated);
  }

  async function calculateFinalMetricsForConfirmation(sheet, manualOverrides) {
    const sourceMetrics = readField(sheet, "normalized_metrics") || {};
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
      predecessorMetricsField: "normalized_metrics",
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
      throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存");
    }
    return result;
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

    async ensureDay(value = toShanghaiDate(now())) {
      const businessDate = normalizeDate(value);
      const scheduleRows = await scheduleRepository.listEntries(businessDate);
      const scheduleIds = new Set(
        scheduleRows.map((row) => Number(row.id))
      );
      const existingRows = await repository.listByBusinessDate(businessDate);
      const existingByScheduleId = new Map(
        existingRows
          .filter((row) => Number(row.segment_no ?? row.segmentNo ?? 1) === 1)
          .map((row) => [Number(row.schedule_entry_id), row])
      );
      const issues = [];
      let scheduleChanged = false;

      await deleteUnsnapshottedOrphanSheets({
        repository,
        existingRows,
        scheduleIds,
      });

      for (const scheduleRow of scheduleRows) {
        let snapshot;
        try {
          snapshot = createScheduleSnapshot(scheduleRow, {
            includeScheduleNotes: true,
          });
        } catch (error) {
          issues.push({
            scheduleEntryId: Number(scheduleRow.id),
            message: error.message,
          });
          continue;
        }
        const existing =
          existingByScheduleId.get(snapshot.schedule_entry_id) ||
          (repository.getByScheduleEntryId
            ? await repository.getByScheduleEntryId(
                snapshot.schedule_entry_id
              )
            : null);
        if (!existing) {
          await repository.createFromSchedule(snapshot);
        } else if (
          !isScheduleContextOverridden(existing) &&
          scheduleContextChanged(existing, snapshot, {
            compareScheduleNotes: true,
          })
        ) {
          const updated = await repository.updateFromSchedule(
            existing.id,
            snapshot
          );
          scheduleChanged = scheduleChanged || Boolean(updated);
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
      });

      const rowsToRefresh = await repository.listByBusinessDate(businessDate);
      for (const row of rowsToRefresh) {
        const hasNormalizedMetrics = Object.keys(
          row.normalized_metrics || row.normalizedMetrics || {}
        ).length > 0;
        const refreshAfterScheduleSync =
          scheduleChanged &&
          hasNormalizedMetrics &&
          !["not_started", "processing"].includes(
            String(row.status || "")
          );
        if (
          !refreshAfterScheduleSync &&
          (
            ["completed", "not_started", "processing"].includes(
              String(row.status || "")
            ) ||
            !hasLegacyCalculatedMetrics(row)
          )
        ) {
          continue;
        }
        await recalculateSheet(row, {
          preserveCompletion: refreshAfterScheduleSync,
        });
      }

      const sheets = await repository.listByBusinessDate(businessDate);
      sortSheetsByStartAndRoom(sheets);
      const scheduleById = new Map(
        scheduleRows.map((entry) => [Number(entry.id), entry])
      );
      return {
        businessDate,
        sheets: sheets.map((sheet) =>
          serializeSheet(sheet, {
            scheduleEntry: scheduleById.get(
              Number(sheet.schedule_entry_id ?? sheet.scheduleEntryId)
            ) || null,
          })
        ),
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
            businessDate: dateText(sheet.business_date || sheet.businessDate),
            liveDataSheetId: Number(sheet.id),
            capturedAt,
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
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      const manualOverrides = {
        ...(readField(sheet, "manual_overrides") || {}),
        ...(input.manualOverrides || {}),
      };
      const calculation = await calculateFinalMetricsForConfirmation(
        sheet,
        manualOverrides
      );
      const updated = await repository.confirmSheet(sheet.id, {
        manual_overrides: manualOverrides,
        calculated_metrics: calculation.metrics,
        final_metrics: buildFinalMetrics(calculation.metrics, {}, {
          durationMinutes: durationMinutes(sheet),
        }),
        notes: String(input.notes || readField(sheet, "notes") || ""),
        upstream_changed: false,
      });
      await recalculateDependents(updated);
      await saveCurrentVersion(updated);
      return serializeSheet(await getRequiredSheet(sheet.id));
    },

    async markNotStarted(id, input = {}) {
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      const reason = String(input.reason || "").trim();
      if (!reason) throw sheetError("请填写未开播原因");
      const updated = await repository.markNotStarted(sheet.id, {
        not_started_reason: reason,
        notes: String(input.notes || ""),
      });
      await recalculateDependents(updated);
      return serializeSheet(await getRequiredSheet(sheet.id));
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
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async updateContext(id, input = {}) {
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      if (actualSegmentRepository?.updateLiveContextAndSyncQianchuan) {
        const context = normalizeSheetContextInput(sheet, input, {
          includeProductName: true,
        });
        if (Number.isInteger(input.expectedRevision)) {
          context.expected_revision = input.expectedRevision;
        }
        const synchronized =
          await actualSegmentRepository.updateLiveContextAndSyncQianchuan({
            liveDataSheetId: sheet.id,
            context,
          });
        if (!synchronized?.liveSheet) {
          throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
        }
        await recalculateDependents(synchronized.liveSheet);
        return serializeSheet(await getRequiredSheet(synchronized.liveSheet.id));
      }
      const updated = await applySheetContextUpdate({
        repository,
        sheet,
        input,
        includeProductName: true,
        recalculateDependents,
      });
      return serializeSheet(await getRequiredSheet(updated.id));
    },

    async createActualSegment(id, input = {}) {
      if (!actualSegmentRepository?.createActualSegment) {
        throw sheetError("实际数据单分段能力不可用，请先完成数据库迁移", 503);
      }
      const sourceSheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      if (!sourceSheet.context_overridden && !sourceSheet.contextOverridden) {
        throw sheetError("请先保存当前数据单的实际结束时间，再新增续播", 409);
      }
      const scheduleEntryId =
        sourceSheet.schedule_entry_id ?? sourceSheet.scheduleEntryId;
      if (scheduleEntryId === null || scheduleEntryId === undefined) {
        throw sheetError("对应排班已删除，不能新增实际直播数据单", 409);
      }
      const range = normalizeActualSegmentRange(input);
      const segments = repository.listByScheduleEntryId
          ? await repository.listByScheduleEntryId(
            scheduleEntryId
          )
        : [];
      assertActualSegmentDoesNotOverlap(range, segments);
      const created = await actualSegmentRepository.createActualSegment({
        sourceSheetId: sourceSheet.id,
        range: {
          start_minute: range.startMinute,
          end_minute: range.endMinute,
        },
      });
      if (!created?.liveSheet) {
        throw sheetError("此数据单已被其他人更新，请先同步后再新增续播", 409);
      }
      return serializeSheet(await getRequiredSheet(created.liveSheet.id));
    },

    async deleteActualSegment(id) {
      if (!actualSegmentRepository?.deleteActualSegment) {
        throw sheetError("实际数据单分段能力不可用，请先完成数据库迁移", 503);
      }
      const sheet = await getRequiredSheet(id);
      if (Number(sheet.segment_no ?? sheet.segmentNo ?? 1) <= 1) {
        throw sheetError("排班生成的主数据单不能删除", 409);
      }
      const deleted = await actualSegmentRepository.deleteActualSegment({
        liveDataSheetId: sheet.id,
      });
      if (!deleted) {
        throw sheetError("此数据单已被其他人删除，请先同步", 409);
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
      const sheet = assertSheetCanAcceptUpdates(await getRequiredSheet(id));
      if (actualSegmentRepository?.updateLiveContextAndSyncQianchuan) {
        const context = normalizeSheetContextInput(sheet, input.context || {}, {
          includeProductName: true,
        });
        const continuation = await resolveContinuationSetting({
          sheet: { ...sheet, ...context },
          input: input.continuation || {},
          listContinuationCandidates: async (businessDate) =>
            repository.listContinuationCandidates
              ? repository.listContinuationCandidates(businessDate)
              : [],
        });
        if (Number.isInteger(input.expectedRevision)) {
          context.expected_revision = input.expectedRevision;
        }
        const synchronized =
          await actualSegmentRepository.updateLiveContextAndSyncQianchuan({
            liveDataSheetId: sheet.id,
            context,
            continuation,
          });
        if (!synchronized?.liveSheet) {
          throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
        }
        const recalculated = await recalculateSheet(synchronized.liveSheet);
        await recalculateDependents(recalculated);
        return serializeSheet(await getRequiredSheet(recalculated.id));
      }
      const updated = await applySheetActualInfoUpdate({
        repository,
        sheet,
        input,
        includeProductName: true,
        listContinuationCandidates: async (businessDate) =>
          repository.listContinuationCandidates
            ? repository.listContinuationCandidates(businessDate)
            : [],
        recalculateSheet,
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
      const productName = String(
        snapshot.modules?.products?.card?.title || ""
      ).trim();
      return applyRawMetrics(sheet, {
        rawMetrics: snapshot.metrics || {},
        productName,
        snapshotId: Number(snapshot.id),
      });
    },

    async rerunSnapshotOcr(id, snapshotId) {
      if (!snapshotService) throw sheetError("截图服务不可用", 503);
      const sheet = await saveCurrentVersion(
        assertSheetCanAcceptUpdates(await getRequiredSheet(id))
      );
      await getScopedSnapshot(sheet, snapshotId);
      await snapshotService.rerunOcr(snapshotId);
      return this.setCurrentSnapshot(id, { snapshotId });
    },
  };
}

module.exports = {
  createLiveDataSheetService,
  findAutomaticPredecessor,
  hasLegacyCalculatedMetrics,
  isScheduleContextOverridden,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  serializeSheet,
  sheetError,
};
