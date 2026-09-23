async function loadScheduleReadinessContext(
  client,
  { roomId, from, to, lockRoom = false } = {}
) {
  const roomResult = await client.query(
    `
      SELECT slot_index, name, lark_chat_id, account_names, revision, product_id
      FROM schedule_rooms
      WHERE slot_index = $1
      LIMIT 1
      ${lockRoom ? "FOR UPDATE" : ""}
    `,
    [roomId]
  );
  const room = roomResult.rows[0] || null;
  if (!room) return { room: null, entries: [], scopeGenerations: [], latestShares: [] };

  // 同一 transaction client 只能有一条 in-flight statement（node-postgres 约束）。
  // 保持三次有界读取，顺序加载以避免 N+1。
  const entriesResult = await client.query(
    `
      SELECT
        entries.*,
        rooms.name AS room_name,
        streamer.id AS streamer_id_resolved,
        streamer.is_active AS streamer_is_active,
        streamer.room_ids AS streamer_room_ids,
        streamer.cooperation_status AS streamer_cooperation_status,
        rooms.product_id AS room_product_id,
        ARRAY(
          SELECT assignment.product_id
          FROM schedule_streamer_products assignment
          WHERE assignment.streamer_id = streamer.id
          ORDER BY assignment.product_id
        ) AS streamer_product_ids
      FROM schedule_entries entries
      JOIN schedule_rooms rooms ON rooms.slot_index = entries.room_id
      LEFT JOIN schedule_streamers streamer ON streamer.id = entries.streamer_id
      WHERE entries.room_id = $1
        AND (
          entries.schedule_date + entries.start_minute * INTERVAL '1 minute'
        ) < $3::date
        AND (
          entries.schedule_date + entries.end_minute * INTERVAL '1 minute'
        ) > $2::date
      ORDER BY entries.schedule_date, entries.start_minute, entries.end_minute, entries.id
    `,
    [roomId, from, to]
  );
  const scopeResult = await client.query(
    `
      SELECT schedule_date, generation
      FROM schedule_scope_revisions
      WHERE room_id = $1
        AND schedule_date >= $2::date
        AND schedule_date < $3::date
      ORDER BY schedule_date
    `,
    [roomId, from, to]
  );
  const latestSharesResult = await client.query(
    `
      SELECT DISTINCT ON (schedule_date)
        schedule_date, scope_generation, created_at, id
      FROM schedule_share_records
      WHERE room_id = $1
        AND schedule_date >= $2::date
        AND schedule_date < $3::date
      ORDER BY schedule_date, created_at DESC, id DESC
    `,
    [roomId, from, to]
  );

  return {
    room,
    entries: entriesResult.rows,
    scopeGenerations: scopeResult.rows,
    latestShares: latestSharesResult.rows,
  };
}

function createScheduleReadinessRepository(pool) {
  return {
    async loadContext({ roomId, from, to } = {}) {
      return loadScheduleReadinessContext(pool, { roomId, from, to });
    },
  };
}

module.exports = {
  createScheduleReadinessRepository,
  loadScheduleReadinessContext,
};
