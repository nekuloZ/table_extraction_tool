const { createApp } = require("./src/app");
const { loadConfig } = require("./src/config");
const { createDatabase, toShanghaiDate } = require("./src/db");
const path = require("node:path");
const { createTencentOcr } = require("./src/ocr/tencent");
const { createSchedulesRouter } = require("./src/routes/schedules");
const { createScheduleSharesRouter } = require("./src/routes/schedule-shares");
const {
  createLiveDataSheetsRouter,
} = require("./src/routes/live-data-sheets");
const {
  createQianchuanDataSheetsRouter,
} = require("./src/routes/qianchuan-data-sheets");
const {
  createQianchuanMaterialsRouter,
} = require("./src/routes/qianchuan-materials");
const {
  createQianchuanPlansRouter,
} = require("./src/routes/qianchuan-plans");
const { createCaptureRouter } = require("./src/routes/capture");
const { createCaptureLabRouter } = require("./src/routes/capture-lab");
const { createLiveMonitorRouter } = require("./src/routes/live-monitor");
const {
  createBrowserSessionContainersRouter,
} = require("./src/routes/browser-session-containers");
const { createSnapshotsRouter } = require("./src/routes/snapshots");
const { createLiveComparisonRouter } = require("./src/routes/live-comparison");
const { createCompetitorsRouter } = require("./src/routes/competitors");
const {
  createCompetitorCollectionRouter,
} = require("./src/routes/competitor-collection");
const { createQuickRepliesRouter } = require("./src/routes/quick-replies");
const {
  createLiveDataSheetService,
} = require("./src/services/live-data-sheet-service");
const {
  createQianchuanDataSheetService,
} = require("./src/services/qianchuan-data-sheet-service");
const {
  createQianchuanDashboardImportService,
} = require("./src/services/qianchuan-dashboard-import-service");
const {
  createQianchuanMaterialService,
} = require("./src/services/qianchuan-material-service");
const {
  createQianchuanPlanService,
} = require("./src/services/qianchuan-plan-service");
const {
  createSheetAutoUploadService,
} = require("./src/services/sheet-auto-upload-service");
const { createCaptureService } = require("./src/services/capture-service");
const {
  createCaptureLabService,
} = require("./src/services/capture-lab-service");
const {
  createLiveMonitorService,
} = require("./src/services/live-monitor-service");
const {
  createBrowserSessionContainerService,
} = require("./src/services/browser-session-container-service");
const {
  createScheduleService,
} = require("./src/services/schedule-service");
const {
  createScheduleProjectionWorker,
} = require("./src/services/schedule-projection-worker");
const {
  createScheduleShareService,
} = require("./src/services/schedule-share-service");
const {
  createScheduleShareDeliveryWorker,
} = require("./src/services/schedule-share-delivery-worker");
const {
  createScheduleReadinessService,
} = require("./src/services/schedule-readiness-service");
const {
  createControlShiftService,
} = require("./src/services/control-shift-service");
const { createSnapshotService } = require("./src/services/snapshot-service");
const { createLiveComparisonService } = require("./src/services/live-comparison-service");
const {
  createLarkOpenApiService,
} = require("./src/services/lark-openapi-service");
const {
  createLiveComparisonInterpretService,
} = require("./src/services/live-comparison-interpret-service");
const {
  createCompetitorService,
} = require("./src/services/competitor-service");
const {
  createQuickReplyService,
} = require("./src/services/quick-reply-service");
const {
  createCompetitorCollectionService,
} = require("./src/services/competitor-collection-service");
const {
  createCompetitorCollectionReadModel,
} = require("./src/services/competitor-collection-read-model");
const {
  createCompetitorCollectionScheduler,
} = require("./src/services/competitor-collection-scheduler");
const { createR2Storage } = require("./src/storage/r2");
const {
  createCollaborationEventHub,
} = require("./src/realtime/collaboration-events");
const {
  createCollaborationEventsRouter,
} = require("./src/routes/collaboration-events");
const { createCollaborationNotifier } = require("./src/collaboration/notifier");

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function start() {
  const config = loadConfig();
  const database = createDatabase({ connectionString: config.databaseUrl });
  const storage = createR2Storage(config.r2);
  const ocr = createTencentOcr(config.tencent);
  const collaborationEventHub = createCollaborationEventHub();
  const collaborationEventsRouter = createCollaborationEventsRouter({
    eventHub: collaborationEventHub,
  });
  const collaborationNotifier = createCollaborationNotifier({
    eventHub: collaborationEventHub,
    auditRepository: database.collaborationAuditRepository,
  });

  await database.migrate();
  await database.collaborationAuditRepository.cleanupExpired();
  await storage.assertBucket();

  const service = createSnapshotService({
    repository: database.repository,
    storage,
    ocr,
  });
  const snapshotRouter = createSnapshotsRouter({ service, config });
  const browserSessionContainerService = createBrowserSessionContainerService({
    repository: database.browserSessionContainerRepository,
    collectionSessionRepository: database.competitorCollectionRepository,
  });
  const liveDataSheetService = createLiveDataSheetService({
    repository: database.liveDataSheetRepository,
    scheduleRepository: database.scheduleRepository,
    snapshotService: service,
    browserSessionContainerService,
    actualSegmentRepository: database.liveActualSegmentRepository,
    collaboration: collaborationNotifier
  });
  const liveDataSheetAutoUploadService = createSheetAutoUploadService({
    sheetService: liveDataSheetService,
    targetType: "live_data_sheet",
    targetLabel: "直播数据单",
  });
  const liveDataSheetRouter = createLiveDataSheetsRouter({
    service: liveDataSheetService,
    autoUploadService: liveDataSheetAutoUploadService,
    config,
    collaboration: collaborationNotifier,
  });
  const qianchuanDataSheetService = createQianchuanDataSheetService({
    repository: database.qianchuanDataSheetRepository,
    scheduleRepository: database.scheduleRepository,
    liveDataSheetRepository: database.liveDataSheetRepository,
    snapshotService: service,
    dashboardCaptureRepository: database.qianchuanDashboardCaptureRepository,
    collaboration: collaborationNotifier
  });
  let scheduleProjectionWorker = null;
  const larkMessenger = createLarkOpenApiService({
    appId: config.lark.scheduleAppId,
    appSecret: config.lark.scheduleAppSecret,
  });
  const scheduleReadinessService = createScheduleReadinessService({
    repository: database.scheduleReadinessRepository,
  });
  const scheduleService = createScheduleService({
    repository: database.scheduleRepository,
    liveDataSheetRepository: database.liveDataSheetRepository,
    collaboration: collaborationNotifier,
    requestProjectionDrain: () => {
      if (!scheduleProjectionWorker) return null;
      return scheduleProjectionWorker.drain({
        limit: 2,
        deadlineAt: new Date(Date.now() + 5_000),
      });
    },
    readinessService: scheduleReadinessService,
  });
  scheduleProjectionWorker = createScheduleProjectionWorker({
    repository: database.scheduleRepository,
    projections: {
      live: { ensureDay: (date) => liveDataSheetService.ensureDay(date) },
      qianchuan: { ensureDay: (date) => qianchuanDataSheetService.ensureDay(date) },
    },
  });
  const controlShiftService = createControlShiftService({
    scheduleRepository: database.scheduleRepository,
  });
  const scheduleRouter = createSchedulesRouter({
    service: scheduleService,
    controlShiftService,
    collaboration: collaborationNotifier,
  });
  let scheduleShareDeliveryWorker = null;
  const scheduleShareService = createScheduleShareService({
    repository: database.scheduleShareRepository,
    messenger: larkMessenger,
    requestDeliveryDrain: (options) =>
      scheduleShareDeliveryWorker?.drain(options) || null,
  });
  scheduleShareDeliveryWorker = createScheduleShareDeliveryWorker({
    repository: database.scheduleShareRepository,
    messenger: larkMessenger,
  });
  const scheduleShareRouter = createScheduleSharesRouter({
    service: scheduleShareService,
  });
  const qianchuanDashboardImportService = createQianchuanDashboardImportService({
    qianchuanDataSheetService,
    qianchuanDataSheetRepository: database.qianchuanDataSheetRepository,
    captureRepository: database.qianchuanDashboardCaptureRepository,
    browserSessionContainerService,
  });
  const qianchuanDataSheetAutoUploadService = createSheetAutoUploadService({
    sheetService: qianchuanDataSheetService,
    targetType: "qianchuan_data_sheet",
    targetLabel: "千川数据单",
  });
  const qianchuanDataSheetRouter = createQianchuanDataSheetsRouter({
    service: qianchuanDataSheetService,
    autoUploadService: qianchuanDataSheetAutoUploadService,
    structuredImportService: qianchuanDashboardImportService,
    config,
    collaboration: collaborationNotifier,
  });
  const qianchuanMaterialService = createQianchuanMaterialService({
    repository: database.qianchuanMaterialRepository,
    ensureDataSheets: (date) => qianchuanDataSheetService.ensureDay(date),
    collaboration: collaborationNotifier,
  });
  const qianchuanPlanService = createQianchuanPlanService({
    repository: database.qianchuanPlanRepository,
  });
  const captureService = createCaptureService({
    repository: database.captureRepository,
    qianchuanMaterialRepository: database.qianchuanMaterialRepository,
    qianchuanMaterialService,
    ensureQianchuanDataSheets: (date) => qianchuanDataSheetService.ensureDay(date),
  });
  const captureLabService = createCaptureLabService({
    repository: database.captureLabRepository,
  });
  const liveMonitorService = createLiveMonitorService({
    captureLabRepository: database.captureLabRepository,
  });
  const qianchuanMaterialsRouter = createQianchuanMaterialsRouter({
    service: qianchuanMaterialService,
    captureService,
    collaboration: collaborationNotifier,
  });
  const qianchuanPlansRouter = createQianchuanPlansRouter({
    service: qianchuanPlanService,
    collaboration: collaborationNotifier,
  });
  const captureRouter = createCaptureRouter({ service: captureService });
  const captureLabRouter = createCaptureLabRouter({
    service: captureLabService,
    config,
  });
  const liveMonitorRouter = createLiveMonitorRouter({
    service: liveMonitorService,
  });
  const browserSessionContainerRouter = createBrowserSessionContainersRouter({
    service: browserSessionContainerService,
  });
  const liveComparisonService = createLiveComparisonService({
    port: config.port,
    publicDir: path.resolve(__dirname, "public"),
  });
  const liveComparisonInterpretService = createLiveComparisonInterpretService({
    liveRepository: database.liveDataSheetRepository,
    qianchuanRepository: database.qianchuanDataSheetRepository,
    config,
  });
  const competitorService = createCompetitorService({
    repository: database.competitorRepository,
  });
  const competitorCollectionService = createCompetitorCollectionService({
    repository: database.competitorCollectionRepository,
    browserSessionContainerService,
    competitorService,
  });
  const competitorCollectionReadModel = createCompetitorCollectionReadModel({
    service: competitorCollectionService,
    repository: database.competitorCollectionRepository,
  });
  const competitorCollectionRouter = createCompetitorCollectionRouter({
    service: competitorCollectionService,
    readModel: competitorCollectionReadModel,
  });
  const competitorCollectionScheduler = createCompetitorCollectionScheduler({
    service: competitorCollectionService,
  });
  const competitorsRouter = createCompetitorsRouter({
    service: competitorService,
    collectionRouter: competitorCollectionRouter,
  });
  const quickReplyService = createQuickReplyService({
    repository: database.quickReplyRepository,
  });
  const quickRepliesRouter = createQuickRepliesRouter({
    service: quickReplyService,
  });
  const liveComparisonRouter = createLiveComparisonRouter({
    service: liveComparisonService,
    interpretService: liveComparisonInterpretService,
    liveDataSheetService,
  });
  const app = createApp({
    config,
    snapshotRouter,
    scheduleRouter,
    scheduleShareRouter,
    liveDataSheetRouter,
    qianchuanDataSheetRouter,
    qianchuanMaterialsRouter,
    qianchuanPlansRouter,
    captureRouter,
    captureLabRouter,
    liveMonitorRouter,
    browserSessionContainerRouter,
    liveComparisonRouter,
    competitorsRouter,
    quickRepliesRouter,
    collaborationEventsRouter,
    healthCheck: async () => {
      await database.pool.query("SELECT 1");
      return { database: "ok", r2: "ok" };
    },
  });

  const server = app.listen(config.port, "0.0.0.0", () => {
    console.log(`OCR history dashboard listening on port ${config.port}`);
  });
  const preGenerate = async () => {
    const today = toShanghaiDate();
    try {
      await liveDataSheetService.ensureDay(today);
      await liveDataSheetService.ensureDay(addDays(today, 1));
      await qianchuanDataSheetService.ensureDay(today);
      await qianchuanDataSheetService.ensureDay(addDays(today, 1));
    } catch (error) {
      console.error("Data sheet pre-generation failed", error);
    }
  };
  await preGenerate();
  const preGenerationTimer = setInterval(preGenerate, 60 * 60 * 1000);
  preGenerationTimer.unref();
  scheduleProjectionWorker.start();
  scheduleShareDeliveryWorker.start();
  competitorCollectionScheduler.start();
  const auditCleanupTimer = setInterval(() => {
    database.collaborationAuditRepository.cleanupExpired().catch((error) => {
      console.error("Collaboration audit cleanup failed", error);
    });
  }, 24 * 60 * 60 * 1000);
  auditCleanupTimer.unref();

  async function shutdown(signal) {
    console.log(`Received ${signal}, shutting down`);
    clearInterval(preGenerationTimer);
    clearInterval(auditCleanupTimer);
    scheduleProjectionWorker.stop();
    scheduleShareDeliveryWorker.stop();
    competitorCollectionScheduler.stop();
    collaborationEventHub.close();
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
