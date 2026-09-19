const {
  hasImportableTab,
  normalizeMaterialImportBatch,
  payloadTabs,
} = require("./qianchuan-material-import");
const {
  buildMaterialImportFingerprint,
} = require("./qianchuan-material-idempotency");
const {
  buildMaterialAssetsResponse,
  normalizeAssetScope,
  serializeBatch,
  serializeItem,
} = require("./qianchuan-material-query");
const {
  assertCaptureTaskUploadable,
  assertMaterialLinkConfigured,
  buildCaptureTaskDraft,
  buildCaptureTaskResponse,
  hashCaptureToken,
  normalizeBusinessDate,
  normalizeMaterialLinkInput,
  serializeCaptureTask,
  serializeMaterialLink,
  serializeMaterialTask,
} = require("./qianchuan-material-tasks");
const {
  selectSheetForMaterialUpload,
  uploadMinuteInShanghai,
} = require("./qianchuan-material-window");

function materialError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function dateText(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function formatShanghaiDate(value) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const fields = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function normalizeDateOnly(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!match) return "";
  return [
    match[1],
    match[2].padStart(2, "0"),
    match[3].padStart(2, "0"),
  ].join("-");
}

function shanghaiDateFrom(value, fallback) {
  const dateOnly = normalizeDateOnly(value);
  if (dateOnly) return dateOnly;
  const parsed = new Date(value);
  if (Number.isFinite(parsed.getTime())) return formatShanghaiDate(parsed);
  return formatShanghaiDate(fallback);
}

function normalizeKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function extractAdId(value) {
  try {
    return new URL(String(value || "")).searchParams.get("adId") || "";
  } catch {
    return "";
  }
}

function materialContextFromRow(row, matchedWindow = null) {
  return {
    qianchuanDataSheetId: null,
    liveDataSheetId: null,
    businessDate: dateText(row.business_date || row.schedule_date),
    roomName: row.room_name || "",
    hostName: null,
    accountName: row.account_name || "",
    operatorName: row.operator_name || null,
    rawMatch: {
      scheduleEntryId:
        row.schedule_entry_id === null || row.schedule_entry_id === undefined
          ? null
          : Number(row.schedule_entry_id),
      sourceQianchuanDataSheetId:
        row.id === null || row.id === undefined ? null : Number(row.id),
      accountWindow: matchedWindow
        ? {
            startMinute: matchedWindow.startMinute,
            endMinute: matchedWindow.endMinute,
          }
        : null,
    },
  };
}

function capturedAtFromInput(input = {}, fallback) {
  const rawPayload = input.rawPayload || {};
  const value =
    input.capturedAt ||
    input.uploadedAt ||
    input.finishedAt ||
    rawPayload.capturedAt ||
    rawPayload.uploadedAt ||
    rawPayload.finishedAt;
  const parsed = new Date(value);
  if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
  return fallback.toISOString();
}

function tabLabel(tabType) {
  if (tabType === "live_room") return "直播间画面";
  if (tabType === "aigc") return "AIGC素材";
  if (tabType === "video") return "视频素材";
  return "未知素材层";
}

function tabSnapshotFromPayload(payload = {}) {
  const summary = payload.summary || {};
  const normalizedSummary = {
    tabType: payload.tabType,
    title:
      payload.tabSummary?.title ||
      payload.tabSummary?.label ||
      tabLabel(payload.tabType),
    totalItems: Number(summary.totalItems || 0),
    impressions: summary.totalImpressions ?? null,
    clicks: summary.totalClicks ?? null,
    orders: summary.totalOrders ?? null,
    revenue: summary.totalRevenue ?? null,
    spend: summary.totalSpend ?? null,
    payRoi: summary.payRoi ?? null,
    rawSummary: payload.tabSummary || summary,
    rawRow: payload.tabSummary || {},
  };
  return {
    ...normalizedSummary,
    clickRate:
      Number(normalizedSummary.impressions) > 0
        ? Number(summary.totalClicks || 0) / Number(summary.totalImpressions) * 100
        : null,
    conversionRate:
      Number(normalizedSummary.clicks) > 0
        ? Number(summary.totalOrders || 0) / Number(summary.totalClicks) * 100
        : null,
  };
}

function assetSnapshotFromItem(item = {}) {
  return {
    ...item,
    assetType: item.tabType === "aigc" ? "aigc" : "video",
  };
}

function materialBatchTabType(tabs = []) {
  if (tabs.length === 1) return tabs[0].tabType || "unknown";
  return "unknown";
}

function createQianchuanMaterialService({
  repository,
  ensureDataSheets = async () => {},
  now = () => new Date(),
}) {
  async function getRequiredSheet(id) {
    const sheetId = Number(id);
    if (!Number.isInteger(sheetId) || sheetId <= 0) {
      throw materialError("请选择有效的千川数据单");
    }
    const sheet = await repository.getQianchuanSheet(sheetId);
    if (!sheet) throw materialError("千川数据单不存在", 404);
    return sheet;
  }

  async function resolveImportContext(input = {}, scope = null) {
    if (!scope && input.materialContext) return input.materialContext;

    const explicitId = Number(
      input.qianchuanDataSheetId || input.qianchuan_data_sheet_id
    );
    if (!scope && Number.isInteger(explicitId) && explicitId > 0) {
      const sheet = await getRequiredSheet(explicitId);
      return materialContextFromRow(sheet);
    }

    const rawPayload = input.rawPayload || {};
    const capturedAt =
      input.capturedAt ||
      input.uploadedAt ||
      input.finishedAt ||
      rawPayload.capturedAt ||
      rawPayload.uploadedAt ||
      rawPayload.finishedAt;
    const current = now();
    const businessDate = shanghaiDateFrom(
      input.businessDate || input.date || capturedAt,
      current
    );

    const roomName = normalizeKey(
      input.roomName || rawPayload.roomName || rawPayload.executorRoomName
    );
    const accountName = normalizeKey(
      input.accountName ||
        rawPayload.accountName ||
        rawPayload.executorAccountName
    );
    const pageAdId = extractAdId(
      input.pageUrl || rawPayload.pageUrl || rawPayload.configuredPageUrl
    );
    if (!roomName && !accountName && !pageAdId) {
      throw materialError("缺少直播间、账号或千川链接，无法匹配素材账号");
    }
    if (scope && !repository.listMaterialContextsByBusinessDate)
      throw materialError("素材账号范围查询未配置", 503);
    const rows = repository.listMaterialContextsByBusinessDate
      ? await repository.listMaterialContextsByBusinessDate(businessDate, scope)
      : await (async () => {
          await ensureDataSheets(businessDate);
          return repository.listCaptureTasksByBusinessDate(businessDate);
        })();
    const candidates = rows.filter((row) => {
      if (roomName && normalizeKey(row.room_name) !== roomName) return false;
      if (accountName && normalizeKey(row.account_name) !== accountName) {
        return false;
      }
      if (pageAdId && extractAdId(row.qianchuan_url) !== pageAdId) return false;
      return true;
    });
    if (!candidates.length) {
      throw materialError("未匹配到可保存素材数据的账号开播记录", 404);
    }

    const uploadMinute = uploadMinuteInShanghai(capturedAt, current);
    const { matched, matchedWindow } = selectSheetForMaterialUpload(
      candidates,
      uploadMinute
    );
    return materialContextFromRow(matched, matchedWindow);
  }

  async function findExistingImportBatch({ input, tabType, fingerprint }) {
    const captureTaskId = Number(input.captureTaskId || 0);
    const executorCaptureTaskId = Number(input.executorCaptureTaskId || 0);
    if (repository.findBatchByTaskAndTab) {
      if (
        (Number.isInteger(captureTaskId) && captureTaskId > 0) ||
        (Number.isInteger(executorCaptureTaskId) && executorCaptureTaskId > 0)
      ) {
        const taskBatch = await repository.findBatchByTaskAndTab({
          captureTaskId,
          executorCaptureTaskId,
          tabType,
        });
        if (taskBatch) return taskBatch;
      }
    }
    if (!fingerprint || !repository.findBatchByImportFingerprint) return null;
    return repository.findBatchByImportFingerprint(fingerprint);
  }

  async function saveImportedMaterials(input = {}, scope = null) {
    const context = await resolveImportContext(input, scope);
    const payload = normalizeMaterialImportBatch(input);
    const importFingerprint = buildMaterialImportFingerprint({
      input,
      context,
      payload,
    });
    const existingBatch = await findExistingImportBatch({
      input,
      tabType: materialBatchTabType(payload.tabs),
      fingerprint: importFingerprint,
    });
    if (existingBatch) {
      return {
        batch: serializeBatch(existingBatch),
        materialContext: context,
        tabSnapshots: [],
        assetSnapshots: [],
        items: [],
      };
    }
    const capturedAt = capturedAtFromInput(input, now());
    const result = await repository.createBatchWithSnapshots({
      qianchuanDataSheetId: context.qianchuanDataSheetId,
      liveDataSheetId: context.liveDataSheetId,
      captureTaskId: input.captureTaskId || null,
      executorCaptureTaskId: input.executorCaptureTaskId || null,
      businessDate: context.businessDate,
      roomName: context.roomName,
      hostName: context.hostName,
      accountName: context.accountName,
      operatorName: context.operatorName,
      tabType: materialBatchTabType(payload.tabs),
      source: payload.source,
      summary: payload.summary,
      totalItems: payload.tabs.reduce(
        (total, tab) => total + (tab.items || []).length,
        0
      ),
      tabSnapshots: payload.tabs.map(tabSnapshotFromPayload),
      assetSnapshots: payload.tabs.flatMap((tab) =>
        tab.tabType === "live_room" || tab.tabType === "aigc"
          ? []
          : tab.items.map(assetSnapshotFromItem)
      ),
      capturedAt,
      pageUrl: input.pageUrl || input.rawPayload?.pageUrl || null,
      pageTitle: input.pageTitle || input.rawPayload?.pageTitle || null,
      rawPayload: {
        importedAt: now().toISOString(),
        ...(input.rawPayload || {}),
        ...(payload.tabs.length === 1 ? payload.tabs[0].rawPayload || {} : {}),
        ...(importFingerprint ? { importFingerprint } : {}),
        rawRecordCount: payload.tabs.reduce(
          (total, tab) => total + tab.rawRecords.length,
          0
        ),
        tabs: payload.tabs.map((tab) => ({
          tabType: tab.tabType,
          rawRecordCount: tab.rawRecords.length,
          tabSummary: tab.tabSummary,
          summary: tab.summary,
        })),
        materialMatch: context.rawMatch,
      },
    });

    return {
      batch: serializeBatch(result.batch),
      materialContext: context,
      tabSnapshots: (result.tabSnapshots || []).map(serializeItem),
      assetSnapshots: (result.assetSnapshots || []).map(serializeItem),
      items: [
        ...(result.tabSnapshots || [])
          .filter(
            (snapshot) =>
              snapshot.tab_type === "live_room" || snapshot.tab_type === "aigc"
          )
          .map(serializeItem),
        ...(result.assetSnapshots || []).map(serializeItem),
      ],
    };
  }

  return {
    async listCaptureTasks(value) {
      const businessDate = normalizeBusinessDate(value, now);
      await ensureDataSheets(businessDate);
      const rows = await repository.listCaptureTasksByBusinessDate(businessDate);
      return {
        businessDate,
        tasks: rows.map(serializeMaterialTask),
      };
    },

    async listBySheetId(qianchuanDataSheetId) {
      await getRequiredSheet(qianchuanDataSheetId);
      const result = await repository.listBySheetId(qianchuanDataSheetId);
      return {
        batches: result.batches.map(serializeBatch),
        items: result.items.map(serializeItem),
      };
    },

    async listAssets(input = {}) {
      const scope = normalizeAssetScope(input, now);
      const result = await repository.listByScope(scope);
      let poolResult = null;
      if (scope.tabType !== "all") {
        poolResult = await repository.listByScope({
          ...scope,
          tabType: "all",
        });
      }
      return buildMaterialAssetsResponse({ scope, result, poolResult });
    },

    async saveMaterialLink(input = {}) {
      const row = await repository.upsertMaterialLink(
        normalizeMaterialLinkInput(input)
      );
      return serializeMaterialLink(row);
    },

    async createCaptureTask(input = {}) {
      const sheet = await getRequiredSheet(input.qianchuanDataSheetId);
      const link = await repository.getMaterialLink({
        roomName: sheet.room_name,
        accountName: sheet.account_name,
      });
      assertMaterialLinkConfigured(link);
      const draft = buildCaptureTaskDraft({
        input,
        sheet,
        now,
      });
      const row = await repository.createCaptureTask(draft.repositoryInput);
      return buildCaptureTaskResponse({
        row,
        token: draft.token,
        link,
        sheet,
      });
    },

    async importMaterials(input = {}, { scope = null } = {}) {
      const tabs = payloadTabs(input).filter(hasImportableTab);
      if (!tabs.length) throw materialError("没有可保存的素材数据");
      const saved = await saveImportedMaterials({
        ...input,
        source: input.source || (Array.isArray(input.tabs) ? "extension" : undefined),
      }, scope);
      return {
        qianchuanDataSheetId: null,
        materialContext: saved.materialContext,
        batch: saved.batch,
        batches: [saved.batch],
        tabSnapshots: saved.tabSnapshots,
        assetSnapshots: saved.assetSnapshots,
        items: saved.items,
      };
    },

    async uploadByToken(token, input = {}) {
      if (!token) throw materialError("缺少抓取任务 token", 401);
      const task = await repository.getCaptureTaskByTokenHash(
        hashCaptureToken(token)
      );
      assertCaptureTaskUploadable(task, now);

      try {
        const saved = await saveImportedMaterials({
          ...input,
          qianchuanDataSheetId: Number(task.qianchuan_data_sheet_id),
          captureTaskId: Number(task.id),
          source: "extension",
        });
        const updatedTask = await repository.markCaptureTaskCompleted(task.id);
        return {
          task: serializeCaptureTask(updatedTask),
          batches: [saved.batch],
          tabSnapshots: saved.tabSnapshots,
          assetSnapshots: saved.assetSnapshots,
        };
      } catch (error) {
        await repository.markCaptureTaskFailed(task.id, error.message);
        throw error;
      }
    },
  };
}

module.exports = {
  createQianchuanMaterialService,
  materialError,
};
