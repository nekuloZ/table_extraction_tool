// Operator-only entry point. No HTTP routes and no automatic activation/migrations.
function parseArgs(args) {
  const options = { mode: "preview" };
  const names = { "--mode": "mode", "--schedule-id": "scheduleId", "--operation-id": "operationId", "--expected-hash": "expectedHash" };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (seen.has(key)) throw Object.assign(new Error(), { code: "SYNC_CLI_ARGUMENTS_INVALID" });
    seen.add(key);
    if (key === "--confirm") { options.confirm = true; continue; }
    if (key === "--help") { options.help = true; continue; }
    if (!Object.hasOwn(names, key) || !args[i + 1] || args[i + 1].startsWith("--"))
      throw Object.assign(new Error(), { code: "SYNC_CLI_ARGUMENTS_INVALID" });
    options[names[key]] = args[++i];
  }
  if (options.scheduleId !== undefined) {
    if (!/^[1-9]\d*$/.test(options.scheduleId)) throw Object.assign(new Error(), { code: "SYNC_ID_INVALID" });
    options.scheduleId = Number(options.scheduleId);
  }
  return options;
}
async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("node scripts/schedule-sheet-sync.js [--mode preview] --schedule-id <ID>\n--mode activate --confirm\n--mode execute --schedule-id <ID> --operation-id <UUID> --expected-hash <preview fingerprint> --confirm\nactivate/execute also require SCHEDULE_SHEET_SYNC_WRITES_ENABLED=true. No migrations are run.");
    return;
  }
  require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env"), quiet: true });
  if (!process.env.DATABASE_URL) throw Object.assign(new Error(), { code: "SYNC_DATABASE_NOT_CONFIGURED" });
  const { Pool } = require("pg");
  const { createScheduleSheetSyncService } = require("../src/services/schedule-sheet-sync-service");
  const { createScheduleSheetSyncConfigurationService } = require("../src/services/schedule-sheet-sync-configuration-service");
  const { createLarkSheetsService } = require("../src/services/lark-sheets-service");
  const { createScheduleSheetSyncExecutor } = require("../src/services/schedule-sheet-sync-executor");
  const { createScheduleSheetSyncOperator } = require("../src/services/schedule-sheet-sync-operator");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 10000, statement_timeout: 15000 });
  try {
    const ledger = createScheduleSheetSyncService({ pool });
    const operator = createScheduleSheetSyncOperator({ ledger,
      writesEnabled: process.env.SCHEDULE_SHEET_SYNC_WRITES_ENABLED === "true",
      getExecutor: async () => {
        if (!process.env.LARK_APP_ID || !process.env.LARK_APP_SECRET) throw Object.assign(new Error(), { code: "LARK_SHEETS_NOT_CONFIGURED" });
        const targets = await createScheduleSheetSyncConfigurationService({ pool }).list();
        const sheets = createLarkSheetsService({ targets, appId: process.env.LARK_APP_ID, appSecret: process.env.LARK_APP_SECRET, enableWrites: true });
        return createScheduleSheetSyncExecutor({ ledger, sheets });
      },
    });
    const result = await operator.run(options);
    console.log(JSON.stringify(result, null, 2));
    if (result.mode === "execute" && result.state !== "succeeded") process.exitCode = 2;
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  // Never print raw database/network messages, connection strings or credentials.
  console.error(JSON.stringify({ error: /^[A-Z][A-Z0-9_]{1,63}$/.test(error.code || "") ? error.code : "SYNC_CLI_FAILED" }));
  process.exitCode = 1;
});
module.exports = { parseArgs };
