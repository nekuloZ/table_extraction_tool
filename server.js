const { createApp } = require("./src/app");
const { createAccountBenchmarkRepository } = require("./src/db/repositories/account-benchmark-repository");
const { createAccountBenchmarkService } = require("./src/services/account-benchmark-service");
const { createAccountBenchmarkRouter } = require("./src/routes/account-benchmark");
const { createPluginSheetAccessRepository } = require("./src/db/repositories/plugin-sheet-access-repository");
const { createPluginSheetAccessService } = require("./src/services/plugin-sheet-access-service");
const { createPluginSheetAccessRouter } = require("./src/routes/plugin-sheet-access");
const { loadConfig } = require("./src/config");
const { createEmployeeAuthRuntime } = require("./src/auth/employee-runtime");
const { createDatabase } = require("./src/db");
const path = require("node:path");
const { createTencentOcr } = require("./src/ocr/tencent");
const { createSchedulesRouter } = require("./src/routes/schedules");
const { createAccountProductPeriodService } = require("./src/services/account-product-period-service");
const { createScheduleSharesRouter } = require("./src/routes/schedule-shares");
const { createScheduleSheetSyncRouter } = require("./src/routes/schedule-sheet-sync");
const { createScheduleSheetSyncRuntime } = require("./src/services/schedule-sheet-sync-runtime");
const {
  createLiveDataSheetsRouter,
} = require("./src/routes/live-data-sheets");
const {
  createQianchuanDataSheetsRouter,
} = require("./src/routes/qianchuan-data-sheets");
const {
  createSheetPendingMessagesRouter,
} = require("./src/routes/sheet-pending-messages");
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
const {
  createStreamerComparisonRouter,
} = require("./src/routes/streamer-comparison");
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
  createSheetPendingMessageService,
} = require("./src/services/sheet-pending-message-service");
const {
  createSheetInputVersioningService,
} = require("./src/services/sheet-input-versioning");
const { LIVE_METRIC_REGISTRY } = require("./src/domain/live-metric-registry");
const {
  QIANCHUAN_METRIC_REGISTRY,
} = require("./src/domain/qianchuan-metric-registry");
const {
  createQianchuanMaterialService,
} = require("./src/services/qianchuan-material-service");
const {
  createQianchuanPlanService,
} = require("./src/services/qianchuan-plan-service");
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
  createPluginAccountTargetService,
} = require("./src/services/plugin-account-target-service");
const {
  createScheduleService,
} = require("./src/services/schedule-service");
const {
  createScheduleProjectionWorker,
} = require("./src/services/schedule-projection-worker");
const {
  createSheetDayProjection,
} = require("./src/services/sheet-day-projection");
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
const {
  createLarkOpenApiService,
} = require("./src/services/lark-openapi-service");
const {
  createLiveComparisonChainsService,
} = require("./src/services/live-comparison-chains-service");
const {
  createStreamerComparisonService,
} = require("./src/services/streamer-comparison-service");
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
const { createCompetitorAvatarService } = require("./src/services/competitor-avatar-service");
const {
  createCollaborationEventHub,
} = require("./src/realtime/collaboration-events");
const {
  createCollaborationEventsRouter,
} = require("./src/routes/collaboration-events");
const { createCollaborationNotifier } = require("./src/collaboration/notifier");

async function start() {
  const config = loadConfig();
  const database = createDatabase({ connectionString: config.databaseUrl });
  const employeeAuth = createEmployeeAuthRuntime({ config: config.employeeAuth, pool: database.pool });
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
  const sheetInputVersioningService = createSheetInputVersioningService({
    repository: database.sheetInputVersionRepository,
    registries: {
      live: LIVE_METRIC_REGISTRY,
      qianchuan: QIANCHUAN_METRIC_REGISTRY,
    },
    tokenSecret: config.sheetInputOperationSecret,
  });
  const pluginAccountTargetService = createPluginAccountTargetService({
    liveDataSheetRepository: database.liveDataSheetRepository,
    browserSessionContainerService,
    inputVersioningService: sheetInputVersioningService,
    inputVersionRepository: database.sheetInputVersionRepository,
    captureContextRepository: database.pluginCaptureContextRepository,
    tokenSecret: config.sheetInputOperationSecret,
  });
  const qianchuanDataSheetService = createQianchuanDataSheetService({
    pool: database.pool,
    repository: database.qianchuanDataSheetRepository,
    scheduleRepository: database.scheduleRepository,
    liveDataSheetRepository: database.liveDataSheetRepository,
    snapshotService: service,
    browserSessionContainerService,
    dashboardCaptureRepository: database.qianchuanDashboardCaptureRepository,
    versionRepository: database.sheetMetricVersionRepository,
    inputVersionRepository: database.sheetInputVersionRepository,
    ocrPreviewRepository: database.sheetOcrPreviewRepository,
    inputVersioningService: sheetInputVersioningService,
    storage,
    collaboration: collaborationNotifier
  });
  const liveDataSheetService = createLiveDataSheetService({
    pool: database.pool,
    repository: database.liveDataSheetRepository,
    scheduleRepository: database.scheduleRepository,
    snapshotService: service,
    browserSessionContainerService,
    pluginAccountTargetService,
    actualSegmentRepository: database.liveActualSegmentRepository,
    qianchuanDataSheetService,
    versionRepository: database.sheetMetricVersionRepository,
    inputVersionRepository: database.sheetInputVersionRepository,
    ocrPreviewRepository: database.sheetOcrPreviewRepository,
    inputVersioningService: sheetInputVersioningService,
    storage,
    collaboration: collaborationNotifier
  });
  const { createPluginInputAdmissionService } = require("./src/services/plugin-input-admission-service");
  const inputAdmission = createPluginInputAdmissionService({
    browserSessionContainerService,
  });
  const liveDataSheetRouter = createLiveDataSheetsRouter({
    inputAdmission,
    service: liveDataSheetService,
    config,
    collaboration: collaborationNotifier,
  });
  const pluginSheetAccessRouter = createPluginSheetAccessRouter({
    service: createPluginSheetAccessService({
      repository: createPluginSheetAccessRepository(database.pool),
      browserSessionContainerService, liveDataSheetService, qianchuanDataSheetService,
    }),
  });
  let scheduleProjectionWorker = null;
  const larkMessenger = createLarkOpenApiService({
    appId: config.lark.scheduleAppId,
    appSecret: config.lark.scheduleAppSecret,
  });
  const scheduleReadinessService = createScheduleReadinessService({
    repository: database.scheduleReadinessRepository,
  });
  const sheetDayProjection = createSheetDayProjection({
    pool: database.pool,
    liveDataSheetRepository: database.liveDataSheetRepository,
    qianchuanDataSheetRepository: database.qianchuanDataSheetRepository,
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
    projector: sheetDayProjection,
  });
  const controlShiftService = createControlShiftService({
    scheduleRepository: database.scheduleRepository,
  });
  const scheduleRouter = createSchedulesRouter({
    service: scheduleService,
    accountProductPeriodService: createAccountProductPeriodService({
      pool: database.pool,
      repository: database.accountProductPeriodRepository,
    }),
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
  const qianchuanDataSheetRouter = createQianchuanDataSheetsRouter({
    inputAdmission,
    service: qianchuanDataSheetService,
    config,
    collaboration: collaborationNotifier,
  });
  const sheetPendingMessagesRouter = createSheetPendingMessagesRouter({
    service: createSheetPendingMessageService({
      inputVersionRepository: database.sheetInputVersionRepository,
      liveDataSheetRepository: database.liveDataSheetRepository,
      qianchuanDataSheetRepository: database.qianchuanDataSheetRepository,
      liveDataSheetService,
      qianchuanDataSheetService,
    }),
  });
  const qianchuanMaterialService = createQianchuanMaterialService({
    repository: database.qianchuanMaterialRepository,
    collaboration: collaborationNotifier,
  });
  const qianchuanPlanService = createQianchuanPlanService({
    repository: database.qianchuanPlanRepository,
  });
  const captureService = createCaptureService({
    repository: database.captureRepository,
    qianchuanMaterialRepository: database.qianchuanMaterialRepository,
    qianchuanMaterialService,
  });
  const captureLabService = createCaptureLabService({
    repository: database.captureLabRepository,
  });
  const { createPluginUploadAccessService } = require("./src/services/plugin-upload-access-service");
  const pluginUploadAccess = createPluginUploadAccessService({
    repository: createPluginSheetAccessRepository(database.pool),
    browserSessionContainerService, captureLabService, qianchuanMaterialService,
  });
  const liveMonitorService = createLiveMonitorService({
    captureLabRepository: database.captureLabRepository,
  });
  const qianchuanMaterialsRouter = createQianchuanMaterialsRouter({
    service: qianchuanMaterialService,
    uploadAccess: pluginUploadAccess,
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
    uploadAccess: pluginUploadAccess,
    config,
  });
  const liveMonitorRouter = createLiveMonitorRouter({
    service: liveMonitorService,
  });
  const browserSessionContainerRouter = createBrowserSessionContainersRouter({
    service: browserSessionContainerService,
  });
  const liveComparisonChainsService = createLiveComparisonChainsService({
    pool: database.pool,
    productRepository: database.accountProductPeriodRepository,
    liveRepository: database.liveDataSheetRepository,
    qianchuanRepository: database.qianchuanDataSheetRepository,
    scheduleRepository: database.scheduleRepository,
  });
  const streamerComparisonService = createStreamerComparisonService({
    chainsService: liveComparisonChainsService,
  });
  const competitorService = createCompetitorService({
    repository: database.competitorRepository,
  });
  const competitorCollectionService = createCompetitorCollectionService({
    repository: database.competitorCollectionRepository,
    browserSessionContainerService,
    competitorService,
    avatarService: createCompetitorAvatarService({ storage }),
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
    chainsService: liveComparisonChainsService,
  });
  const streamerComparisonRouter = createStreamerComparisonRouter({
    service: streamerComparisonService,
  });
  const app = createApp({
    config,
    ...employeeAuth,
    accountBenchmarkRouter: createAccountBenchmarkRouter({
      service: createAccountBenchmarkService({
        repository: createAccountBenchmarkRepository({
          pool: database.pool,
          productRepository: database.accountProductPeriodRepository,
          liveRepository: database.liveDataSheetRepository,
        }),
      }),
    }),
    snapshotRouter,
    scheduleRouter,
    scheduleShareRouter,
    scheduleSheetSyncRouter: createScheduleSheetSyncRouter(createScheduleSheetSyncRuntime({ pool: database.pool })),
    liveDataSheetRouter,
    pluginSheetAccessRouter,
    qianchuanDataSheetRouter,
    sheetPendingMessagesRouter,
    qianchuanMaterialsRouter,
    qianchuanPlansRouter,
    captureRouter,
    captureLabRouter,
    liveMonitorRouter,
    browserSessionContainerRouter,
    liveComparisonRouter,
    streamerComparisonRouter,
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
