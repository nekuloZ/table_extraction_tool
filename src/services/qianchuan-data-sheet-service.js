const { toShanghaiDate } = require("../db");
const {
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../domain/qianchuan-sheet-metrics");
const {
  QIANCHUAN_METRIC_DEFINITIONS,
} = require("../domain/qianchuan-metric-definitions");

function sheetError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function durationMinutes(row) {
  return Number(row.end_minute ?? row.endMinute) -
    Number(row.start_minute ?? row.startMinute);
}

function predecessorMetricsForCalculation(predecessor) {
  if (!predecessor || predecessor.status === "not_started") return null;
  return predecessor.raw_metrics || predecessor.rawMetrics || {};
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

function scheduleSnapshot(row, liveDataSheetId) {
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
    live_data_sheet_id: liveDataSheetId || null,
    business_date: dateText(row.schedule_date || row.scheduleDate),
    room_name: String(row.room_name || row.roomName || ""),
    host_name: String(hostNames[0] || "").trim(),
    account_name: accountName,
    operator_name: String(row.operator_name || row.operatorName || ""),
    start_minute: Number(row.start_minute ?? row.startMinute),
    end_minute: Number(row.end_minute ?? row.endMinute),
  };
}

function isScheduleContextOverridden(row) {
  return Boolean(row.context_overridden ?? row.contextOverridden);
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
    Number(row.end_minute ?? row.endMinute) !== snapshot.end_minute
  );
}

function absoluteMinute(row, field) {
  const date = dateText(row.business_date || row.businessDate);
  const value = Number(
    row[field] ??
      row[field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())]
  );
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 60_000) + value;
}

function serializeSheet(row) {
  return {
    id: Number(row.id),
    scheduleEntryId:
      row.schedule_entry_id === null || row.scheduleEntryId === null
        ? null
        : Number(row.schedule_entry_id ?? row.scheduleEntryId),
    liveDataSheetId:
      row.live_data_sheet_id === null || row.liveDataSheetId === null
        ? null
        : Number(row.live_data_sheet_id ?? row.liveDataSheetId),
    businessDate: dateText(row.business_date || row.businessDate),
    roomName: String(row.room_name || row.roomName || ""),
    hostName: String(row.host_name || row.hostName || ""),
    accountName: String(row.account_name || row.accountName || ""),
    operatorName: String(row.operator_name || row.operatorName || ""),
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
    errorMessage: row.error_message || row.errorMessage || null,
    contextOverridden: Boolean(
      row.context_overridden ?? row.contextOverridden
    ),
    notes: row.notes || "",
    confirmedAt: row.confirmed_at || row.confirmedAt || null,
  };
}

function createQianchuanDataSheetService({
  repository,
  scheduleRepository,
  liveDataSheetRepository,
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
            dependent.raw_metrics || dependent.rawMetrics || {},
            isContinuation
              ? predecessorMetricsForCalculation(predecessor)
              : null,
            { isContinuation, forceContinuation }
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
        normalized_metrics: result.metrics,
        calculation_warnings: result.warnings,
        final_metrics: keepCompleted
          ? buildFinalMetrics(result.metrics, manualOverrides)
          : {},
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
    const rawMetrics = sheet.raw_metrics || sheet.rawMetrics || {};
    if (!Object.keys(rawMetrics).length) return sheet;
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
          rawMetrics,
          isContinuation ? predecessorMetricsForCalculation(predecessor) : null,
          { isContinuation, forceContinuation }
        )
      : {
          metrics: {},
          warnings: [],
          waitingPredecessor: true,
        };
    const keepCompleted =
      preserveCompletion && sheet.status === "completed";
    return repository.saveRecalculation(sheet.id, {
      normalized_metrics: calculation.metrics,
      calculation_warnings: calculation.warnings,
      final_metrics: keepCompleted
        ? buildFinalMetrics(
            calculation.metrics,
            sheet.manual_overrides || sheet.manualOverrides || {}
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

  async function applyRawMetrics(sheet, { rawMetrics, snapshotId }) {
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
          rawMetrics,
          isContinuation ? predecessorMetricsForCalculation(predecessor) : null,
          { isContinuation, forceContinuation }
        )
      : {
          metrics: {},
          warnings: [],
          waitingPredecessor: true,
        };
    const updated = await repository.saveRecognition(sheet.id, {
      current_snapshot_id: snapshotId,
      raw_metrics: rawMetrics,
      normalized_metrics: calculation.metrics,
      calculation_warnings: calculation.warnings,
      final_metrics: {},
      manual_overrides: {},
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

      // 清理排班已删除且没有上传过截图的孤儿数据单
      for (const row of existingRows) {
        const scheduleEntryId =
          row.schedule_entry_id === null || row.scheduleEntryId === null
            ? null
            : Number(row.schedule_entry_id ?? row.scheduleEntryId);
        const hasSnapshot =
          (row.current_snapshot_id || row.currentSnapshotId) !== null &&
          (row.current_snapshot_id || row.currentSnapshotId) !== undefined;
        if (
          scheduleEntryId !== null &&
          !scheduleIds.has(scheduleEntryId) &&
          !hasSnapshot
        ) {
          await repository.deleteSheet(row.id);
        }
      }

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
          snapshot = scheduleSnapshot(
            scheduleRow,
            liveSheetByScheduleId.get(Number(scheduleRow.id)) || null
          );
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
      for (const row of dayRows) {
        const mode = String(row.continuation_mode || "auto");
        if (mode !== "auto") continue;
        const previousPredecessorId =
          row.predecessor_sheet_id ?? row.predecessorSheetId ?? null;
        const predecessor = findAutomaticPredecessor(row, candidates);
        const updated = await repository.updateContinuation(
          row.id,
          predecessor?.id || null
        );
        const newPredecessorId =
          updated?.predecessor_sheet_id ??
          updated?.predecessorSheetId ??
          predecessor?.id ??
          null;
        const hasRawMetrics = Object.keys(
          row.raw_metrics || row.rawMetrics || {}
        ).length > 0;
        if (
          hasRawMetrics &&
          Number(previousPredecessorId || 0) !== Number(newPredecessorId || 0)
        ) {
          const latest = await repository.getSheet(row.id);
          const recalculated = await recalculateSheet(latest, {
            preserveCompletion: latest.status === "completed",
          });
          await recalculateDependents(recalculated);
        }
      }

      const sheets = await repository.listByBusinessDate(businessDate);
      sheets.sort(
        (left, right) =>
          absoluteMinute(left, "start_minute") -
            absoluteMinute(right, "start_minute") ||
          String(left.room_name).localeCompare(
            String(right.room_name),
            "zh-CN"
          )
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
          businessDate: dateText(
            sheet.business_date || sheet.businessDate
          ),
          qianchuanDataSheetId: Number(sheet.id),
          compare: false,
          definitions: QIANCHUAN_METRIC_DEFINITIONS,
        });
        return applyRawMetrics(sheet, {
          rawMetrics: result.snapshot.metrics || {},
          snapshotId: result.snapshot.id,
        });
      } catch (error) {
        await repository.markFailed(sheet.id, error.message);
        throw error;
      }
    },

    async importMetrics(id, { metrics = {} } = {}) {
      const sheet = await getRequiredSheet(id);
      await repository.markProcessing(sheet.id);
      try {
        return applyRawMetrics(sheet, {
          rawMetrics: metrics,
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
      const normalized =
        sheet.normalized_metrics || sheet.normalizedMetrics || {};
      if (!Object.keys(normalized).length) {
        throw sheetError("请先上传并完成截图识别");
      }
      const manualOverrides = {
        ...(sheet.manual_overrides || sheet.manualOverrides || {}),
        ...(input.manualOverrides || {}),
      };
      const updated = await repository.confirmSheet(sheet.id, {
        manual_overrides: manualOverrides,
        final_metrics: buildFinalMetrics(normalized, manualOverrides),
        notes: String(input.notes || sheet.notes || ""),
        upstream_changed: false,
      });
      await recalculateDependents(updated);
      return serializeSheet(await getRequiredSheet(updated.id));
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
      return serializeSheet(await getRequiredSheet(updated.id));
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
  createQianchuanDataSheetService,
  scheduleContextChanged,
  scheduleSnapshot,
  serializeSheet,
  sheetError,
};
