const { createScheduleSheetSyncService } = require("./schedule-sheet-sync-service");
const { createScheduleSheetSyncConfigurationService } = require("./schedule-sheet-sync-configuration-service");
const { createScheduleSheetSyncOperator } = require("./schedule-sheet-sync-operator");
const { createScheduleSheetSyncExecutor } = require("./schedule-sheet-sync-executor");
const { createLarkSheetsService } = require("./lark-sheets-service");

function createScheduleSheetSyncRuntime({ pool, env = process.env }) {
  const service = createScheduleSheetSyncService({ pool });
  const writesEnabled = env.SCHEDULE_SHEET_SYNC_WRITES_ENABLED === "true";
  const operator = createScheduleSheetSyncOperator({ ledger: service, writesEnabled, getExecutor: async () => {
    if (!env.LARK_APP_ID || !env.LARK_APP_SECRET) throw Object.assign(new Error(), { code: "LARK_SHEETS_NOT_CONFIGURED" });
    const targets = await createScheduleSheetSyncConfigurationService({ pool }).list();
    const sheets = createLarkSheetsService({ targets, appId: env.LARK_APP_ID, appSecret: env.LARK_APP_SECRET, enableWrites: true });
    return createScheduleSheetSyncExecutor({ ledger: service, sheets });
  } });
  return { service, operator, writesEnabled };
}
module.exports = { createScheduleSheetSyncRuntime };
