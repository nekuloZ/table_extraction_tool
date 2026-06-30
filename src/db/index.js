const { Pool } = require("pg");
const { MIGRATIONS } = require("./migrations");
const { migrate } = require("./migrate");
const { toShanghaiDate } = require("./time");
const {
  createSnapshotRepository,
} = require("./repositories/snapshot-repository");
const {
  createLiveDataSheetRepository,
} = require("./repositories/live-data-sheet-repository");
const {
  createQianchuanDataSheetRepository,
} = require("./repositories/qianchuan-data-sheet-repository");
const {
  createQianchuanMaterialRepository,
} = require("./repositories/qianchuan-material-repository");
const {
  createCaptureRepository,
} = require("./repositories/capture-repository");
const {
  createScheduleRepository,
} = require("./repositories/schedule-repository");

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
    liveDataSheetRepository: createLiveDataSheetRepository(databasePool),
    qianchuanDataSheetRepository: createQianchuanDataSheetRepository(databasePool),
    qianchuanMaterialRepository:
      createQianchuanMaterialRepository(databasePool),
    captureRepository: createCaptureRepository(databasePool),
    migrate: () => migrate(databasePool),
    close: () => databasePool.end(),
  };
}

module.exports = {
  MIGRATIONS,
  createDatabase,
  createCaptureRepository,
  createLiveDataSheetRepository,
  createQianchuanDataSheetRepository,
  createQianchuanMaterialRepository,
  createScheduleRepository,
  createSnapshotRepository,
  migrate,
  toShanghaiDate,
};
