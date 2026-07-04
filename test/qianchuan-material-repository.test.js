const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createQianchuanMaterialRepository,
} = require("../src/db/repositories/qianchuan-material-repository");
const {
  createFakePool,
  normalizeSql,
} = require("../test-support/fake-pool.cjs");

function batchInput(items = [{ materialId: "video-a" }]) {
  return {
    qianchuanDataSheetId: 7,
    liveDataSheetId: 8,
    captureTaskId: 9,
    executorCaptureTaskId: 10,
    businessDate: "2026-07-04",
    roomName: "水泵直播间",
    hostName: "kimi",
    accountName: "大号",
    operatorName: "陈家",
    tabType: "video",
    source: "plugin",
    summary: { totalItems: items.length },
    rawPayload: { source: "test" },
    items: items.map((item, index) => ({
      tabType: "video",
      materialId: item.materialId || `video-${index + 1}`,
      title: item.title || `素材${index + 1}`,
      impressions: 100,
      clicks: 10,
      clickRate: 10,
      conversionRate: 1,
      orders: 1,
      revenue: 100,
      revenueShare: 50,
      spend: 20,
      spendShare: 40,
      payRoi: 5,
      averageOrderValue: 100,
      costPerOrder: 20,
      thousandImpressionRevenue: 1000,
      thousandImpressionOrders: 10,
      netRoi: 4,
      oneHourRefundRate: 0,
      rawRow: { index },
    })),
  };
}

test("千川素材仓库批次和明细写入成功时提交事务", async () => {
  let tabId = 10;
  let itemId = 20;
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("INSERT INTO qianchuan_material_batches")) {
      return { rows: [{ id: 11, total_items: params[11] }] };
    }
    if (statement.startsWith("INSERT INTO qianchuan_material_tab_snapshots")) {
      tabId += 1;
      return { rows: [{ id: tabId, batch_id: params[0], tab_type: params[1] }] };
    }
    if (statement.startsWith("INSERT INTO qianchuan_material_asset_snapshots")) {
      itemId += 1;
      return {
        rows: [
          {
            id: itemId,
            batch_id: params[0],
            material_id: params[3],
          },
        ],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createQianchuanMaterialRepository(fake.pool);

  const result = await repository.createBatchWithItems(
    batchInput([{ materialId: "video-a" }, { materialId: "video-b" }])
  );

  const statements = fake.calls.map((call) => call.statement);
  assert.equal(result.batch.id, 11);
  assert.deepEqual(
    result.items.map((item) => item.material_id),
    ["video-a", "video-b"]
  );
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(!statements.includes("ROLLBACK"));
  assert.ok(fake.released);
});

test("千川素材仓库明细写入失败时回滚整个批次", async () => {
  let itemInsertCount = 0;
  const fake = createFakePool((statement) => {
    if (["BEGIN", "ROLLBACK"].includes(statement)) return { rows: [] };
    if (statement.startsWith("INSERT INTO qianchuan_material_batches")) {
      return { rows: [{ id: 12 }] };
    }
    if (statement.startsWith("INSERT INTO qianchuan_material_tab_snapshots")) {
      return { rows: [{ id: 13, batch_id: 12, tab_type: "video" }] };
    }
    if (statement.startsWith("INSERT INTO qianchuan_material_asset_snapshots")) {
      itemInsertCount += 1;
      if (itemInsertCount === 2) throw new Error("item insert failed");
      return { rows: [{ id: 21, batch_id: 12, material_id: "video-a" }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createQianchuanMaterialRepository(fake.pool);

  await assert.rejects(
    repository.createBatchWithItems(
      batchInput([{ materialId: "video-a" }, { materialId: "video-b" }])
    ),
    /item insert failed/
  );

  const statements = fake.calls.map((call) => call.statement);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.includes("COMMIT"));
  assert.ok(fake.released);
});

test("千川素材仓库按任务和 tab 查询已完成批次用于幂等复用", async () => {
  const calls = [];
  const repository = createQianchuanMaterialRepository({
    async query(sql, params = []) {
      const statement = normalizeSql(sql);
      calls.push({ statement, params });
      return {
        rows: [
          {
            id: 31,
            capture_task_id: params[0],
            executor_capture_task_id: params[0],
            tab_type: params[1],
            status: "completed",
          },
        ],
      };
    },
  });

  const direct = await repository.findBatchByTaskAndTab({
    captureTaskId: 9,
    tabType: "video",
  });
  const executor = await repository.findBatchByTaskAndTab({
    executorCaptureTaskId: 10,
    tabType: "live_room",
  });
  const missing = await repository.findBatchByTaskAndTab({ tabType: "video" });

  assert.equal(direct.id, 31);
  assert.equal(executor.id, 31);
  assert.equal(missing, null);
  assert.match(calls[0].statement, /WHERE batch\.capture_task_id = \$1/);
  assert.match(calls[0].statement, /AND snapshot\.tab_type = \$2/);
  assert.match(calls[0].statement, /AND batch\.status = 'completed'/);
  assert.match(calls[1].statement, /WHERE batch\.executor_capture_task_id = \$1/);
  assert.deepEqual(calls[0].params, [9, "video"]);
  assert.deepEqual(calls[1].params, [10, "live_room"]);
});

test("千川素材仓库按导入指纹查询已完成批次用于 payload 幂等", async () => {
  const calls = [];
  const repository = createQianchuanMaterialRepository({
    async query(sql, params = []) {
      const statement = normalizeSql(sql);
      calls.push({ statement, params });
      return {
        rows: [
          {
            id: 41,
            raw_payload: { importFingerprint: params[0] },
            status: "completed",
          },
        ],
      };
    },
  });

  const batch = await repository.findBatchByImportFingerprint("abc123");
  const missing = await repository.findBatchByImportFingerprint("");

  assert.equal(batch.id, 41);
  assert.equal(missing, null);
  assert.match(
    calls[0].statement,
    /WHERE raw_payload->>'importFingerprint' = \$1/
  );
  assert.match(calls[0].statement, /AND status = 'completed'/);
  assert.deepEqual(calls[0].params, ["abc123"]);
  assert.equal(calls.length, 1);
});
