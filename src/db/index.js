const { Pool } = require("pg");
const { MIGRATIONS } = require("./migrations");
const { migrate } = require("./migrate");
const { toShanghaiDate } = require("./time");
const { createAccountProductPeriodRepository } = require("./repositories/account-product-period-repository");
const {
  createSnapshotRepository,
} = require("./repositories/snapshot-repository");
const {
  createLiveDataSheetRepository,
} = require("./repositories/live-data-sheet-repository");
const {
  createLiveActualSegmentRepository,
} = require("./repositories/live-actual-segment-repository");
const {
  createQianchuanDataSheetRepository,
} = require("./repositories/qianchuan-data-sheet-repository");
const {
  createSheetMetricVersionRepository,
} = require("./repositories/sheet-metric-version-repository");
const {
  createSheetInputVersionRepository,
} = require("./repositories/sheet-input-version-repository");
const {
  createPluginCaptureContextRepository,
} = require("./repositories/plugin-capture-context-repository");
const {
  createSheetOcrPreviewRepository,
} = require("./repositories/sheet-ocr-preview-repository");
const {
  createQianchuanMaterialRepository,
} = require("./repositories/qianchuan-material-repository");
const {
  createQianchuanPlanRepository,
} = require("./repositories/qianchuan-plan-repository");
const {
  createQianchuanDashboardCaptureRepository,
} = require("./repositories/qianchuan-dashboard-capture-repository");
const {
  createCaptureRepository,
} = require("./repositories/capture-repository");
const {
  createCaptureLabRepository,
} = require("./repositories/capture-lab-repository");
const {
  createBrowserSessionContainerRepository,
} = require("./repositories/browser-session-container-repository");
const {
  createScheduleRepository,
} = require("./repositories/schedule-repository");
const {
  createScheduleShareRepository,
} = require("./repositories/schedule-share-repository");
const {
  createScheduleReadinessRepository,
} = require("./repositories/schedule-readiness-repository");
const {
  createDailyHandoffRepository,
} = require("./repositories/daily-handoff-repository");
const {
  createCompetitorRepository,
} = require("./repositories/competitor-repository");
const {
  createCompetitorCollectionRepository,
} = require("./repositories/competitor-collection-repository");
const {
  createQuickReplyRepository,
} = require("./repositories/quick-reply-repository");
const {
  createCollaborationAuditRepository,
} = require("./repositories/collaboration-audit-repository");

function createDatabase({ connectionString, pool } = {}) {
  const databasePool =
    pool ||
    new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
    });

  return {
    pool: databasePool,
    repository: createSnapshotRepository(databasePool),
    scheduleRepository: createScheduleRepository(databasePool),
    accountProductPeriodRepository: createAccountProductPeriodRepository(databasePool),
    scheduleShareRepository: createScheduleShareRepository(databasePool),
    scheduleReadinessRepository: createScheduleReadinessRepository(databasePool),
    dailyHandoffRepository: createDailyHandoffRepository(databasePool),
    liveDataSheetRepository: createLiveDataSheetRepository(databasePool),
    liveActualSegmentRepository: createLiveActualSegmentRepository(),
    qianchuanDataSheetRepository: createQianchuanDataSheetRepository(databasePool),
    sheetMetricVersionRepository:
      createSheetMetricVersionRepository(databasePool),
    sheetInputVersionRepository:
      createSheetInputVersionRepository(databasePool),
    pluginCaptureContextRepository:
      createPluginCaptureContextRepository(databasePool),
    sheetOcrPreviewRepository:
      createSheetOcrPreviewRepository(databasePool),
    qianchuanMaterialRepository:
      createQianchuanMaterialRepository(databasePool),
    qianchuanPlanRepository: createQianchuanPlanRepository(databasePool),
    qianchuanDashboardCaptureRepository:
      createQianchuanDashboardCaptureRepository(databasePool),
    captureRepository: createCaptureRepository(databasePool),
    captureLabRepository: createCaptureLabRepository(databasePool),
    browserSessionContainerRepository:
      createBrowserSessionContainerRepository(databasePool),
    competitorRepository: createCompetitorRepository(databasePool),
    competitorCollectionRepository:
      createCompetitorCollectionRepository(databasePool),
    quickReplyRepository: createQuickReplyRepository(databasePool),
    collaborationAuditRepository:
      createCollaborationAuditRepository(databasePool),
    migrate: () => migrate(databasePool),
    close: () => databasePool.end(),
  };
}

module.exports = {
  MIGRATIONS,
  createDatabase,
  createAccountProductPeriodRepository,
  createCaptureRepository,
  createCaptureLabRepository,
  createBrowserSessionContainerRepository,
  createCollaborationAuditRepository,
  createCompetitorCollectionRepository,
  createCompetitorRepository,
  createLiveDataSheetRepository,
  createLiveActualSegmentRepository,
  createQianchuanDataSheetRepository,
  createSheetMetricVersionRepository,
  createSheetInputVersionRepository,
  createPluginCaptureContextRepository,
  createSheetOcrPreviewRepository,
  createQianchuanDashboardCaptureRepository,
  createQianchuanMaterialRepository,
  createQianchuanPlanRepository,
  createQuickReplyRepository,
  createScheduleRepository,
  createScheduleShareRepository,
  createScheduleReadinessRepository,
  createDailyHandoffRepository,
  createSnapshotRepository,
  migrate,
  toShanghaiDate,
};
