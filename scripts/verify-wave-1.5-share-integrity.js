const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createScheduleRepository,
} = require("../src/db/repositories/schedule-repository");
const {
  createScheduleMutationRepository,
} = require("../src/db/repositories/schedule-mutation-repository");
const {
  createScheduleShareRepository,
} = require("../src/db/repositories/schedule-share-repository");
const {
  createScheduleShareService,
} = require("../src/services/schedule-share-service");
const {
  createScheduleShareDeliveryWorker,
} = require("../src/services/schedule-share-delivery-worker");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function seedLegacyFixture(pool) {
  await pool.query(`
    CREATE TABLE schedule_entries (
      id BIGSERIAL PRIMARY KEY,
      schedule_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      start_minute SMALLINT NOT NULL,
      end_minute SMALLINT NOT NULL,
      host_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      account_name TEXT,
      operator_name TEXT,
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    INSERT INTO schedule_entries (
      schedule_date, room_name, start_minute, end_minute, host_names, account_name
    )
    VALUES ('2026-10-10', '直播间 1', 600, 720, '["主播 A"]'::jsonb, '大号')
  `);
}

function shareCommand({ requestId, scheduleDate, expectedGeneration, expectedRoomRevision }) {
  return {
    requestId,
    date: scheduleDate,
    roomId: 1,
    expectedGeneration,
    expectedRoomRevision,
  };
}

async function scopeGeneration(pool, scheduleDate) {
  const result = await pool.query(
    `SELECT generation FROM schedule_scope_revisions
     WHERE room_id = 1 AND schedule_date = $1::date`,
    [scheduleDate]
  );
  return Number(result.rows[0]?.generation || 0);
}

async function assertShareIntegrity(pool) {
  const scheduleRepository = createScheduleRepository(pool);
  const mutationRepository = createScheduleMutationRepository(pool);
  const shareRepository = createScheduleShareRepository(pool);

  await scheduleRepository.updateRoom(1, { larkChatId: "oc_gate_room_1" });
  const room = (
    await pool.query(
      "SELECT revision FROM schedule_rooms WHERE slot_index = 1"
    )
  ).rows[0];
  const roomRevision = Number(room.revision);

  await mutationRepository.executeScheduleMutation(
    {
      entries: [
        {
          scheduleDate: "2026-10-10",
          roomId: 1,
          roomName: "直播间 1",
          roomNameSnapshot: "直播间 1",
          startMinute: 1380,
          endMinute: 1500,
          hostNames: ["主播 A"],
          accountName: "大号",
        },
      ],
    },
    async (commands) => {
      const entry = await commands.createEntry({
        scheduleDate: "2026-10-10",
        roomId: 1,
        roomName: "直播间 1",
        roomNameSnapshot: "直播间 1",
        startMinute: 1380,
        endMinute: 1500,
        hostNames: ["主播 A"],
        accountName: "大号",
      });
      await commands.enqueueProjectionTasks([entry]);
    }
  );
  assert.equal(await scopeGeneration(pool, "2026-10-10"), 1);
  assert.equal(await scopeGeneration(pool, "2026-10-11"), 1);

  const messenger = {
    isConfigured: true,
    async sendInteractiveMessage() {
      return { messageId: "om_gate_sent" };
    },
    async revokeMessage() {
      const error = new Error("connection interrupted after revoke dispatch");
      error.upstreamStatus = 503;
      throw error;
    },
  };
  let uuidSequence = 0;
  const service = createScheduleShareService({
    repository: shareRepository,
    messenger,
    now: () => new Date("2026-10-10T12:00:00.000Z"),
    createUuid: () => {
      uuidSequence += 1;
      return `11111111-1111-4111-8111-${String(uuidSequence).padStart(12, "0")}`;
    },
  });

  const command = shareCommand({
    requestId: "share-cross-midnight",
    scheduleDate: "2026-10-11",
    expectedGeneration: 1,
    expectedRoomRevision: roomRevision,
  });
  const created = await service.create(command);
  const duplicate = await service.create(command);
  assert.equal(created.id, duplicate.id);
  assert.equal(created.scheduleSnapshot.entries.length, 1);
  assert.equal(created.scheduleSnapshot.entries[0].scheduleDate, "2026-10-10");
  const recordCount = await pool.query("SELECT COUNT(*)::integer AS count FROM schedule_share_records");
  assert.equal(recordCount.rows[0].count, 1);
  const deliveryCount = await pool.query("SELECT COUNT(*)::integer AS count FROM schedule_share_deliveries");
  assert.equal(deliveryCount.rows[0].count, 1);

  await assert.rejects(
    () => service.create(shareCommand({
      requestId: "share-stale-generation",
      scheduleDate: "2026-10-11",
      expectedGeneration: 0,
      expectedRoomRevision: roomRevision,
    })),
    (error) => error.status === 409 && error.code === "SCHEDULE_CHANGED"
  );
  await assert.rejects(
    () => service.create(shareCommand({
      requestId: "share-stale-room",
      scheduleDate: "2026-10-11",
      expectedGeneration: 1,
      expectedRoomRevision: roomRevision - 1,
    })),
    (error) => error.status === 409 && error.code === "ROOM_CHANGED"
  );

  const worker = createScheduleShareDeliveryWorker({
    repository: shareRepository,
    messenger,
    now: () => new Date("2026-10-10T12:00:00.000Z"),
  });
  await worker.drain({ recordId: created.id, limit: 1 });
  const sentDetail = await shareRepository.getShareRecord(created.id);
  assert.equal(sentDetail.deliveries[0].sendStatus, "sent");
  assert.equal(sentDetail.deliveries[0].messageId, "om_gate_sent");

  const retrySource = await service.create(shareCommand({
    requestId: "share-retry-source",
    scheduleDate: "2026-10-10",
    expectedGeneration: 1,
    expectedRoomRevision: roomRevision,
  }));
  const failingWorker = createScheduleShareDeliveryWorker({
    repository: shareRepository,
    messenger: {
      async sendInteractiveMessage() {
        const error = new Error("bad target");
        error.upstreamStatus = 400;
        throw error;
      },
      async revokeMessage() {},
    },
    now: () => new Date("2026-10-10T12:00:00.000Z"),
  });
  await failingWorker.drain({ recordId: retrySource.id, limit: 1 });
  const retried = await shareRepository.retryFailedDeliveries({
    recordId: retrySource.id,
    requestId: "retry-original-snapshot",
    idempotencyKey: "22222222-2222-4222-8222-222222222222",
    dispatchDeadlineAt: new Date("2026-10-10T12:30:00.000Z"),
  });
  assert.equal(retried.duplicate, false);
  const retryRows = await pool.query(
    `SELECT attempt_no, target_snapshot, payload_snapshot
     FROM schedule_share_deliveries
     WHERE record_id = $1
     ORDER BY attempt_no`,
    [retrySource.id]
  );
  assert.equal(retryRows.rows.length, 2);
  assert.deepEqual(retryRows.rows[1].target_snapshot, retryRows.rows[0].target_snapshot);
  assert.deepEqual(retryRows.rows[1].payload_snapshot, retryRows.rows[0].payload_snapshot);

  await pool.query(
    `UPDATE schedule_share_deliveries
     SET send_status = 'sending',
         lease_token = '33333333-3333-4333-8333-333333333333'::uuid,
         lease_until = NOW() - INTERVAL '1 minute',
         dispatch_deadline_at = NOW() + INTERVAL '10 minutes'
     WHERE record_id = $1 AND attempt_no = 2`,
    [retrySource.id]
  );
  const recovered = await shareRepository.recoverExpiredDeliveries();
  assert.equal(recovered.recovered.length, 1);
  await pool.query(
    `UPDATE schedule_share_deliveries
     SET send_status = 'pending', dispatch_deadline_at = NOW() - INTERVAL '1 second'
     WHERE record_id = $1 AND attempt_no = 2`,
    [retrySource.id]
  );
  const expired = await shareRepository.recoverExpiredDeliveries();
  assert.equal(expired.unknown.length, 1);
  assert.equal(expired.unknown[0].sendStatus, "unknown");

  await shareRepository.requestRevoke({
    recordId: created.id,
    requestId: "revoke-sent-record",
  });
  await worker.drain({ recordId: created.id, limit: 1 });
  const revokedDetail = await shareRepository.getShareRecord(created.id);
  assert.equal(revokedDetail.deliveries[0].revokeStatus, "unknown");

  const indexes = await pool.query(
    `SELECT indexname
     FROM pg_indexes
     WHERE schemaname = current_schema()
       AND tablename IN ('schedule_share_records', 'schedule_share_deliveries')`
  );
  const indexNames = new Set(indexes.rows.map((row) => row.indexname));
  for (const name of [
    "schedule_share_records_room_created_idx",
    "schedule_share_deliveries_ready_claim_idx",
    "schedule_share_deliveries_sending_lease_idx",
  ]) {
    assert.ok(indexNames.has(name), `missing ${name}`);
  }
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedLegacyFixture(pool);
    await migrate(pool);
    await migrate(pool);
    await assertShareIntegrity(pool);
    console.log("Wave 1.5 share integrity PostgreSQL gate passed");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = { assertShareIntegrity, gateConnectionString, seedLegacyFixture };
