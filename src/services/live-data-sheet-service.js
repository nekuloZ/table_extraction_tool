const { toShanghaiDate } = require("../db");
const {
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../domain/live-data-sheet-metrics");
const {
  absoluteMinute,
  calculateSheetResult,
  dateText,
  durationMinutes,
  findAutomaticPredecessor,
  isScheduleContextOverridden,
  normalizeDate,
  recalculateDependents: recalculateDependentSheets,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
  sheetError,
} = require("./sheet-workflow");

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

function serializeSheet(row) {
  return {
    id: Number(row.id),
    scheduleEntryId:
      row.schedule_entry_id === null || row.scheduleEntryId === null
        ? null
        : Number(row.schedule_entry_id ?? row.scheduleEntryId),
    businessDate: dateText(row.business_date || row.businessDate),
    roomName: String(row.room_name || row.roomName || ""),
    hostName: String(row.host_name || row.hostName || ""),
    accountName: String(row.account_name || row.accountName || ""),
    operatorName: String(row.operator_name || row.operatorName || ""),
    productName: String(row.product_name || row.productName || ""),
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    status: String(row.status || "pending"),
    predecessorSheetId:
      row.predecessor_sheet_id === null ||
      row.predecessor_sheet_id === undefined
        ? null
        : Number(row.predecessor_sheet_id),
    continuationMode: String(
      row.continuation_mode || row.continuationMode || "auto"
    ),
    currentSnapshotId:
      row.current_snapshot_id === null ||
      row.current_snapshot_id === undefined
        ? null
        : Number(row.current_snapshot_id),
    rawMetrics: row.raw_metrics || row.rawMetrics || {},
    normalizedMetrics:
      row.normalized_metrics || row.normalizedMetrics || {},
    calculatedMetrics:
      row.calculated_metrics || row.calculatedMetrics || {},
    finalMetrics: row.final_metrics || row.finalMetrics || {},
    manualOverrides: row.manual_overrides || row.manualOverrides || {},
    calculationWarnings: Array.isArray(
      row.calculation_warnings || row.calculationWarnings
    )
      ? row.calculation_warnings || row.calculationWarnings
      : [],
    upstreamChanged: Boolean(
      row.upstream_changed ?? row.upstreamChanged
    ),
    contextOverridden: Boolean(
      row.context_overridden ?? row.contextOverridden
    ),
    notStartedReason:
      row.not_started_reason || row.notStartedReason || "",
    notes: row.notes || "",
  };
}

function createLiveDataSheetService({
  repository,
  scheduleRepository,
  snapshotService,
  now = () => new Date(),
}) {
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
      sourceMetricsField: "normalized_metrics",
      predecessorMetricsField: "normalized_metrics",
      saveMetricsField: "calculated_metrics",
      buildOptions: ({ sheet, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(sheet),
        forceContinuation,
      }),
      visited,
    });
  }

  async function recalculateSheet(
    sheet,
    { preserveCompletion = false } = {}
  ) {
    const normalized =
      sheet.normalized_metrics || sheet.normalizedMetrics || {};
    if (!Object.keys(normalized).length) return sheet;
    const calculation = await calculateSheetResult({
      repository,
      sheet,
      sourceMetrics: normalized,
      predecessorMetricsField: "normalized_metrics",
      calculateMetrics,
      buildOptions: ({ sheet, isContinuation, forceContinuation }) => ({
        isContinuation,
        durationMinutes: durationMinutes(sheet),
        forceContinuation,
      }),
    });
    const keepCompleted =
      preserveCompletion && sheet.status === "completed";
    return repository.saveRecalculation(sheet.id, {
      calculated_metrics: calculation.metrics,
      calculation_warnings: calculation.warnings,
      final_metrics: keepCompleted
        ? buildFinalMetrics(
            calculation.metrics,
            sheet.manual_overrides || sheet.manualOverrides || {},
            { durationMinutes: durationMinutes(sheet) }
          )
        : {},
      upstream_changed: false,
      status: calculation.waitingPredecessor
        ? "waiting_predecessor"
        : keepCompleted
          ? "completed"
          : "needs_review",
    });
  }

  async function applyRawMetrics(sheet, { rawMetrics, productName, snapshotId }) {
    const normalizedMetrics = normalizeMetrics(rawMetrics);
    const calculation = await calculateSheetResult({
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
    });
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: snapshotId,
      product_name: productName || null,
      raw_metrics: rawMetrics,
      normalized_metrics: normalizedMetrics,
      calculated_metrics: calculation.metrics,
      final_metrics: {},
      manual_overrides: {},
      calculation_warnings: calculation.warnings,
      upstream_changed: false,
      status: calculation.waitingPredecessor
        ? "waiting_predecessor"
        : "needs_review",
    });
    await recalculateDependents(updated);
    return serializeSheet(updated);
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
        existingRows.map((row) => [Number(row.schedule_entry_id), row])
      );
      const issues = [];
      let scheduleChanged = false;

      // 清理排班已删除且没有上传过截图的孤儿数据单
      for (const row of existingRows) {
        const scheduleEntryId =
          row.schedule_entry_id === null || row.scheduleEntryId === null
            ? null
            : Number(row.schedule_entry_id ?? row.scheduleEntryId);
        const snapshotId = row.current_snapshot_id ?? row.currentSnapshotId;
        const hasSnapshot = snapshotId !== null && snapshotId !== undefined;
        if (
          !hasSnapshot &&
          (scheduleEntryId === null || !scheduleIds.has(scheduleEntryId))
        ) {
          await repository.deleteSheet(row.id);
        }
      }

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
      for (const row of dayRows) {
        const mode = String(row.continuation_mode || "auto");
        if (mode !== "auto") continue;
        const predecessor = findAutomaticPredecessor(row, candidates);
        await repository.updateContinuation(row.id, predecessor?.id || null);
      }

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
      sheets.sort(
        (left, right) =>
          absoluteMinute(left, "start_minute") -
            absoluteMinute(right, "start_minute") ||
          String(left.room_name).localeCompare(String(right.room_name), "zh-CN")
      );
      return {
        businessDate,
        sheets: sheets.map(serializeSheet),
        issues,
      };
    },

    async upload(id, { file, sourceIp }) {
      if (!snapshotService) throw sheetError("截图识别服务不可用", 503);
      const sheet = await getRequiredSheet(id);
      await repository.markProcessing(sheet.id);
      try {
        const result = await snapshotService.uploadSnapshot({
          file,
          sourceIp,
          businessDate: dateText(sheet.business_date || sheet.businessDate),
          liveDataSheetId: Number(sheet.id),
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
      } catch (error) {
        await repository.markFailed(sheet.id, error.message);
        throw error;
      }
    },

    async importMetrics(id, { metrics = {}, productName = "" } = {}) {
      const sheet = await getRequiredSheet(id);
      await repository.markProcessing(sheet.id);
      try {
        return applyRawMetrics(sheet, {
          rawMetrics: metrics,
          productName,
          snapshotId: null,
        });
      } catch (error) {
        await repository.markFailed(sheet.id, error.message);
        throw error;
      }
    },

    async confirm(id, input = {}) {
      const sheet = await getRequiredSheet(id);
      if (sheet.status === "waiting_predecessor") {
        throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存");
      }
      const calculated =
        sheet.calculated_metrics || sheet.calculatedMetrics || {};
      if (!Object.keys(calculated).length) {
        throw sheetError("请先上传并完成截图识别");
      }
      const manualOverrides = {
        ...(sheet.manual_overrides || sheet.manualOverrides || {}),
        ...(input.manualOverrides || {}),
      };
      const updated = await repository.confirmSheet(sheet.id, {
        manual_overrides: manualOverrides,
        final_metrics: buildFinalMetrics(calculated, manualOverrides, {
          durationMinutes: durationMinutes(sheet),
        }),
        notes: String(input.notes || sheet.notes || ""),
        upstream_changed: false,
      });
      await recalculateDependents(updated);
      return serializeSheet(await getRequiredSheet(sheet.id));
    },

    async markNotStarted(id, input = {}) {
      const sheet = await getRequiredSheet(id);
      const reason = String(input.reason || "").trim();
      if (!reason) throw sheetError("请填写未开播原因");
      const updated = await repository.markNotStarted(sheet.id, {
        not_started_reason: reason,
        notes: String(input.notes || ""),
      });
      await recalculateDependents(updated);
      return serializeSheet(await getRequiredSheet(sheet.id));
    },

    async updateContext(id, input = {}) {
      const sheet = await getRequiredSheet(id);
      const context = {
        room_name: String(input.roomName || sheet.room_name || "").trim(),
        host_name: String(input.hostName || sheet.host_name || "").trim(),
        account_name: String(
          input.accountName || sheet.account_name || ""
        ).trim(),
        operator_name: String(
          input.operatorName ?? sheet.operator_name ?? ""
        ).trim(),
        product_name: String(
          input.productName ?? sheet.product_name ?? ""
        ).trim(),
        start_minute: Number(input.startMinute ?? sheet.start_minute),
        end_minute: Number(input.endMinute ?? sheet.end_minute),
        notes: String(input.notes ?? sheet.notes ?? ""),
      };
      if (!context.room_name || !context.host_name || !context.account_name) {
        throw sheetError("直播间、主播和账号不能为空");
      }
      if (
        !Number.isInteger(context.start_minute) ||
        !Number.isInteger(context.end_minute) ||
        context.start_minute < 0 ||
        context.start_minute >= 1440 ||
        context.end_minute <= context.start_minute ||
        context.end_minute > 2880
      ) {
        throw sheetError("数据单时段无效");
      }
      const updated = await repository.updateContext(sheet.id, context);
      await recalculateDependents(updated);
      return serializeSheet(await getRequiredSheet(sheet.id));
    },

    async setContinuation(id, input = {}) {
      const sheet = await getRequiredSheet(id);
      const mode = String(input.mode || "");
      if (!["auto", "manual_yes", "manual_no"].includes(mode)) {
        throw sheetError("接播设置无效");
      }
      let predecessorSheetId = null;
      if (mode === "manual_yes") {
        predecessorSheetId = Number(input.predecessorSheetId);
        if (!Number.isInteger(predecessorSheetId) || predecessorSheetId <= 0) {
          throw sheetError("请选择前序数据单");
        }
      } else if (mode === "auto") {
        const candidates = repository.listContinuationCandidates
          ? await repository.listContinuationCandidates(
              dateText(sheet.business_date)
            )
          : [];
        predecessorSheetId =
          findAutomaticPredecessor(sheet, candidates)?.id || null;
      }
      const updated = await repository.setContinuation(
        sheet.id,
        mode,
        predecessorSheetId
      );
      const recalculated = await recalculateSheet(updated);
      await recalculateDependents(recalculated);
      return serializeSheet(await getRequiredSheet(sheet.id));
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
