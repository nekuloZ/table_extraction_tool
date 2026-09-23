const { withTransaction } = require("./transaction");
const { toShanghaiDate } = require("../time");
const { evaluateStreamerProductEligibility } = require("../../domain/streamer-product-eligibility");

const ELIGIBILITY_LOCK_NAMESPACE = "schedule-streamer-product-eligibility";

function productConflict(entries) {
  return Object.assign(new Error("主播与直播间的品或录用状态不匹配，请核对排班"), {
    status: 409, expose: true, code: "SCHEDULE_PRODUCT_CONFLICT", details: { entries },
  });
}

// Always BEGIN -> eligibility lock -> existing row/scope locks -> latest reads.
// Never upgrade a shared lock. Collection and actual-sheet writes do not use this.
async function withScheduleEligibility(pool, mode, operation) {
  if (mode !== "shared" && mode !== "exclusive") throw new TypeError("Invalid eligibility lock mode");
  try {
    return await withTransaction(pool, async (client) => {
      await client.query("SET LOCAL lock_timeout = '3s'");
      const lock = mode === "shared" ? "pg_advisory_xact_lock_shared" : "pg_advisory_xact_lock";
      await client.query(`SELECT ${lock}(hashtext($1), 0)`, [ELIGIBILITY_LOCK_NAMESPACE]);
      return operation(client);
    });
  } catch (error) {
    if (error.code === "55P03" && !error.rollbackError) {
      throw Object.assign(new Error("排班配置正在更新，请稍后重试"), {
        status: 503, expose: true, code: "SCHEDULE_ELIGIBILITY_BUSY", cause: error,
      });
    }
    throw error;
  }
}

function day(value) {
  return value instanceof Date ? toShanghaiDate(value) : String(value || "").slice(0, 10);
}

// Unchanged placements may keep their historical/archived references. A new
// room, streamer, date or time is a new placement and must pass current rules.
function samePlacement(entry, previous) {
  return Boolean(previous && !previous.cancelled_at &&
    Number(entry.streamerId) > 0 &&
    Number(entry.streamerId) === Number(previous.streamer_id) &&
    Number(entry.roomId) === Number(previous.room_id) &&
    day(entry.scheduleDate) === day(previous.schedule_date) &&
    Number(entry.startMinute) === Number(previous.start_minute) &&
    Number(entry.endMinute) === Number(previous.end_minute));
}

async function assertScheduleEntryEligibility(client, entry, previous = null) {
  if (samePlacement(entry, previous)) return;
  const { rows } = await client.query(`
    SELECT room.slot_index, room.product_id, streamer.id AS streamer_id,
      streamer.is_active, streamer.cooperation_status,
      ARRAY(SELECT product_id FROM schedule_streamer_products
        WHERE streamer_id = streamer.id ORDER BY product_id) AS product_ids
    FROM (VALUES (1)) AS singleton(n)
    LEFT JOIN schedule_rooms room ON room.slot_index = $1
    LEFT JOIN schedule_streamers streamer ON streamer.id = $2
  `, [entry.roomId, entry.streamerId ?? null]);
  const row = rows[0];
  const result = evaluateStreamerProductEligibility({
    room: row?.slot_index ? { slotIndex: row.slot_index, productId: row.product_id } : null,
    streamer: row?.streamer_id ? { id: row.streamer_id, isActive: row.is_active,
      cooperationStatus: row.cooperation_status, productIds: row.product_ids } : null,
  });
  if (!result.eligible) throw productConflict([{
    id: previous ? Number(previous.id) : null, roomId: Number(entry.roomId),
    streamerId: entry.streamerId == null ? null : Number(entry.streamerId),
    scheduleDate: day(entry.scheduleDate), reasonCode: result.reasonCode,
  }]);
}

async function assertNoNewProductConflicts(client, {
  streamerId = null, roomId = null, productIds, productId, futureFrom = new Date(),
}) {
  const { rows } = await client.query(`
    SELECT entry.id, entry.schedule_date, entry.room_id, entry.streamer_id,
      room.product_id, streamer.is_active, streamer.cooperation_status,
      ARRAY(SELECT product_id FROM schedule_streamer_products
        WHERE streamer_id = streamer.id ORDER BY product_id) AS product_ids
    FROM schedule_entries entry
    JOIN schedule_rooms room ON room.slot_index = entry.room_id
    LEFT JOIN schedule_streamers streamer ON streamer.id = entry.streamer_id
    WHERE entry.cancelled_at IS NULL
      AND (entry.schedule_date + entry.start_minute * INTERVAL '1 minute')
        AT TIME ZONE 'Asia/Shanghai' > $3::timestamptz
      AND (($1::bigint IS NOT NULL AND entry.streamer_id = $1)
        OR ($2::smallint IS NOT NULL AND entry.room_id = $2))
    ORDER BY entry.id
  `, [streamerId, roomId, futureFrom]);
  const conflicts = [];
  for (const row of rows) {
    const room = {slotIndex: row.room_id, productId: row.product_id};
    const streamer = {id: row.streamer_id, isActive: row.is_active,
      cooperationStatus: row.cooperation_status, productIds: row.product_ids};
    const before = evaluateStreamerProductEligibility({room, streamer});
    const after = evaluateStreamerProductEligibility({
      room: roomId === null ? room : {...room, productId},
      streamer: streamerId === null ? streamer : {...streamer, productIds},
    });
    if (before.eligible && !after.eligible) conflicts.push({
      id: Number(row.id), scheduleDate: day(row.schedule_date), roomId: Number(row.room_id),
      streamerId: Number(row.streamer_id), reasonCode: after.reasonCode,
    });
  }
  if (conflicts.length) throw productConflict(conflicts);
}

async function assertProductIdsExist(client, ids, {allowEmpty = false} = {}) {
  if (!Array.isArray(ids) || (!ids.length && !allowEmpty) ||
    ids.some(id => typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length) {
    throw Object.assign(new Error("请选择有效且不重复的品"), {status:400, expose:true, code:"STREAMER_INPUT_INVALID"});
  }
  const result = await client.query("SELECT id FROM operating_products WHERE id = ANY($1::bigint[])", [ids]);
  if (result.rows.length !== ids.length) throw Object.assign(new Error("品不存在，请刷新后重新选择"), {
    status:409, expose:true, code:"SCHEDULE_PRODUCT_CONFLICT", details:{productIds:ids},
  });
}

module.exports = { ELIGIBILITY_LOCK_NAMESPACE, withScheduleEligibility,
  assertScheduleEntryEligibility, assertNoNewProductConflicts, assertProductIdsExist, samePlacement };
