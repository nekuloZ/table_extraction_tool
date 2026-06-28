const { toShanghaiDate } = require("../db");
const {
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../domain/live-data-sheet-metrics");

function sheetError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeDate(value) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw sheetError("数据单日期格式应为 YYYY-MM-DD");
  }
  return date;
}

function dateText(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value || "").slice(0, 10);
}

function scheduleSnapshot(row) {
  const hostNames = Array.isArray(row.host_names || row.hostNames)
    ? row.host_names || row.hostNames
    : [];
  if (hostNames.length !== 1) {
    throw sheetError("一条排班只能对应一位主播");
  }
  const accountName = String(row.account_name || row.accountName || "").trim();
  if (!accountName) throw sheetError("排班缺少直播账号");
  return {
    schedule_entry_id: Number(row.id),
    business_date: dateText(row.schedule_date || row.scheduleDate),
    room_name: String(row.room_name || row.roomName || ""),
    host_name: String(hostNames[0] || "").trim(),
    account_name: accountName,
    operator_name: String(row.operator_name || row.operatorName || ""),
    start_minute: Number(row.start_minute ?? row.startMinute),
    end_minute: Number(row.end_minute ?? row.endMinute),
    schedule_notes: String(row.notes || ""),
  };
}

function isScheduleContextOverridden(row) {
  return Boolean(
    row.context_overridden ?? row.contextOverridden
  );
}

function scheduleContextChanged(row, snapshot) {
  return (
    dateText(row.business_date || row.businessDate) !==
      snapshot.business_date ||
    String(row.room_name || row.roomName || "") !== snapshot.room_name ||
    String(row.host_name || row.hostName || "") !== snapshot.host_name ||
    String(row.account_name || row.accountName || "") !==
      snapshot.account_name ||
    String(row.operator_name || row.operatorName || "") !==
      snapshot.operator_name ||
    Number(row.start_minute ?? row.startMinute) !== snapshot.start_minute ||
    Number(row.end_minute ?? row.endMinute) !== snapshot.end_minute ||
    String(row.schedule_notes || row.scheduleNotes || "") !==
      snapshot.schedule_notes
  );
}

function absoluteMinute(row, field) {
  const date = dateText(row.business_date || row.businessDate);
  const value = Number(row[field] ?? row[field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())]);
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 60_000) + value;
}

function durationMinutes(row) {
  return Number(row.end_minute ?? row.endMinute) -
    Number(row.start_minute ?? row.startMinute);
}

function predecessorMetricsForCalculation(predecessor) {
  if (!predecessor || predecessor.status === "not_started") return null;
  return (
    predecessor.normalized_metrics || predecessor.normalizedMetrics || {}
  );
}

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

function findAutomaticPredecessor(current, candidates) {
  const currentStart = absoluteMinute(current, "start_minute");
  return (
    candidates
      .filter(
        (candidate) =>
          Number(candidate.id) !== Number(current.id) &&
          String(candidate.room_name || candidate.roomName) ===
            String(current.room_name || current.roomName) &&
          String(candidate.account_name || candidate.accountName) ===
            String(current.account_name || current.accountName) &&
          String(candidate.host_name || candidate.hostName) !==
            String(current.host_name || current.hostName) &&
          absoluteMinute(candidate, "end_minute") === currentStart
      )
      .sort(
        (left, right) =>
          absoluteMinute(right, "end_minute") -
          absoluteMinute(left, "end_minute")
      )[0] || null
  );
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
    if (!repository.listDependents || visited.has(Number(predecessor.id))) {
      return;
    }
    visited.add(Number(predecessor.id));
    const dependents = await repository.listDependents(predecessor.id);
    for (const dependent of dependents) {
      const manualOverrides =
        dependent.manual_overrides || dependent.manualOverrides || {};
      if (Object.keys(manualOverrides).length) {
        await repository.markUpstreamChanged(dependent.id);
        continue;
      }
      const predecessorCompleted =
        predecessor.status === "completed" ||
        predecessor.status === "not_started";
      const isContinuation = predecessor.status !== "not_started";
      const forceContinuation =
        (dependent.continuation_mode || dependent.continuationMode) ===
        "manual_yes";
      const result = predecessorCompleted
        ? calculateMetrics(
            dependent.normalized_metrics || dependent.normalizedMetrics || {},
            isContinuation ? predecessorMetricsForCalculation(predecessor) : null,
            {
              isContinuation,
              durationMinutes: durationMinutes(dependent),
              forceContinuation,
            }
          )
        : {
            metrics: {},
            warnings: [],
            waitingPredecessor: true,
          };
      const keepCompleted = dependent.status === "completed";
      const status = result.waitingPredecessor
        ? "waiting_predecessor"
        : keepCompleted
          ? "completed"
          : "needs_review";
      const updated = await repository.saveRecalculation(dependent.id, {
        calculated_metrics: result.metrics,
        calculation_warnings: result.warnings,
        final_metrics: keepCompleted ? result.metrics : {},
        upstream_changed: false,
        status,
      });
      if (updated?.status === "completed") {
        await recalculateDependents(updated, visited);
      }
    }
  }

  async function recalculateSheet(
    sheet,
    { preserveCompletion = false } = {}
  ) {
    const normalized =
      sheet.normalized_metrics || sheet.normalizedMetrics || {};
    if (!Object.keys(normalized).length) return sheet;
    const predecessorId =
      sheet.predecessor_sheet_id || sheet.predecessorSheetId || null;
    const predecessor = predecessorId
      ? await repository.getSheet(predecessorId)
      : null;
    const isContinuation =
      Boolean(predecessorId) && predecessor?.status !== "not_started";
    const forceContinuation =
      (sheet.continuation_mode || sheet.continuationMode) === "manual_yes";
    const predecessorReady =
      !isContinuation || predecessor?.status === "completed";
    const calculation = predecessorReady
      ? calculateMetrics(
          normalized,
          isContinuation ? predecessorMetricsForCalculation(predecessor) : null,
          {
            isContinuation,
            durationMinutes: durationMinutes(sheet),
            forceContinuation,
          }
        )
      : {
          metrics: {},
          warnings: [],
          waitingPredecessor: true,
        };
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
    const predecessorId =
      sheet.predecessor_sheet_id || sheet.predecessorSheetId || null;
    const predecessor = predecessorId
      ? await repository.getSheet(predecessorId)
      : null;
    const isContinuation =
      Boolean(predecessorId) && predecessor?.status !== "not_started";
    const forceContinuation =
      (sheet.continuation_mode || sheet.continuationMode) === "manual_yes";
    const predecessorReady =
      !isContinuation || predecessor?.status === "completed";
    const calculation = predecessorReady
      ? calculateMetrics(
          normalizedMetrics,
          isContinuation ? predecessorMetricsForCalculation(predecessor) : null,
          {
            isContinuation,
            durationMinutes: durationMinutes(sheet),
            forceContinuation,
          }
        )
      : {
          metrics: {},
          warnings: [],
          waitingPredecessor: true,
        };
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
          snapshot = scheduleSnapshot(scheduleRow);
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
          scheduleContextChanged(existing, snapshot)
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
  scheduleSnapshot,
  serializeSheet,
  sheetError,
};
