const assert = require("node:assert/strict");
const test = require("node:test");

const {
  runSheetLifecycleTransaction,
} = require("../src/services/sheet-lifecycle-transaction");

function createTransactionPool(calls) {
  const client = {
    async query(text, params = []) {
      calls.push({ text, params });
      return { rows: [] };
    },
    release() {
      calls.push({ text: "RELEASE", params: [] });
    },
  };
  return {
    async connect() {
      return client;
    },
  };
}

function createRepository(sheet) {
  const repository = {
    withClient() {
      return repository;
    },
    async getSheetForUpdate(id) {
      return Number(id) === Number(sheet.id) ? { ...sheet } : null;
    },
  };
  return repository;
}

test("生命周期事务要求正整数 expectedRevision，并在写入前稳定锁定数据单和身份分区", async () => {
  const calls = [];
  const pool = createTransactionPool(calls);
  const repository = createRepository({
    id: 8,
    revision: 4,
    room_id: 2,
    account_name: "大号",
  });

  const result = await runSheetLifecycleTransaction({
    pool,
    repository,
    sheetId: 8,
    expectedRevision: 4,
    domain: "live",
    operation: async ({ sheet }) => sheet.id,
  });

  assert.equal(result, 8);
  assert.equal(calls[0].text, "BEGIN");
  assert.equal(calls[1].text, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))");
  assert.deepEqual(calls[1].params, ["live:2:大号"]);
  assert.equal(calls[2].text, "COMMIT");
  assert.equal(calls[3].text, "RELEASE");
});

test("生命周期事务将缺失或过时 revision 统一投影为 SHEET_REVISION_CONFLICT 并回滚", async () => {
  const calls = [];
  const pool = createTransactionPool(calls);
  const repository = createRepository({
    id: 8,
    revision: 4,
    room_id: 2,
    account_name: "大号",
  });

  await assert.rejects(
    () =>
      runSheetLifecycleTransaction({
        pool,
        repository,
        sheetId: 8,
        expectedRevision: 3,
        domain: "qianchuan",
        operation: async () => null,
      }),
    (error) => error.code === "SHEET_REVISION_CONFLICT" && error.status === 409
  );
  assert.equal(calls[0].text, "BEGIN");
  assert.equal(calls[1].text, "ROLLBACK");
  assert.equal(calls[2].text, "RELEASE");

  await assert.rejects(
    () =>
      runSheetLifecycleTransaction({
        pool,
        repository,
        sheetId: 8,
        expectedRevision: undefined,
        domain: "qianchuan",
        operation: async () => null,
      }),
    (error) => error.code === "SHEET_REVISION_CONFLICT" && error.status === 409
  );
});

test("实际上下文变更会按数据单 ID 和旧新分区的稳定顺序加锁", async () => {
  const calls = [];
  const lockedIds = [];
  const pool = createTransactionPool(calls);
  const sheets = new Map([
    [3, { id: 3, revision: 2, room_id: 2, account_name: "小号" }],
    [8, { id: 8, revision: 4, room_id: 7, account_name: "大号" }],
  ]);
  const repository = {
    withClient() {
      return repository;
    },
    async getSheetForUpdate(id) {
      lockedIds.push(Number(id));
      return { ...sheets.get(Number(id)) };
    },
  };

  await runSheetLifecycleTransaction({
    pool,
    repository,
    sheetId: 8,
    expectedRevision: 4,
    domain: "live",
    additionalSheetIds: [3],
    resolveAdditionalPartitions: async ({ partitionForSheet }) => [
      partitionForSheet({ room_id: 2, account_name: "小号" }),
    ],
    operation: async () => null,
  });

  assert.deepEqual(lockedIds, [3, 8]);
  const lockCalls = calls.filter((call) =>
    call.text.includes("pg_advisory_xact_lock")
  );
  assert.deepEqual(
    lockCalls.map((call) => call.params[0]),
    ["live:2:小号", "live:7:大号"]
  );
});
