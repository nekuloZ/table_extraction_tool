const { createApp } = require("./src/app");
const { loadConfig } = require("./src/config");
const { createDatabase } = require("./src/db");
const { createTencentOcr } = require("./src/ocr/tencent");
const { createSchedulesRouter } = require("./src/routes/schedules");
const { createSnapshotsRouter } = require("./src/routes/snapshots");
const {
  createScheduleService,
} = require("./src/services/schedule-service");
const { createSnapshotService } = require("./src/services/snapshot-service");
const { createR2Storage } = require("./src/storage/r2");

async function start() {
  const config = loadConfig();
  const database = createDatabase({ connectionString: config.databaseUrl });
  const storage = createR2Storage(config.r2);
  const ocr = createTencentOcr(config.tencent);

  await database.migrate();
  await storage.assertBucket();

  const service = createSnapshotService({
    repository: database.repository,
    storage,
    ocr,
  });
  const snapshotRouter = createSnapshotsRouter({ service, config });
  const scheduleService = createScheduleService({
    repository: database.scheduleRepository,
  });
  const scheduleRouter = createSchedulesRouter({
    service: scheduleService,
  });
  const app = createApp({
    config,
    snapshotRouter,
    scheduleRouter,
    healthCheck: async () => {
      await database.pool.query("SELECT 1");
      return { database: "ok", r2: "ok" };
    },
  });

  const server = app.listen(config.port, "0.0.0.0", () => {
    console.log(`OCR history dashboard listening on port ${config.port}`);
  });

  async function shutdown(signal) {
    console.log(`Received ${signal}, shutting down`);
    server.close(async () => {
      await database.close();
      process.exit(0);
    });
  }

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));

  return server;
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  start,
};
