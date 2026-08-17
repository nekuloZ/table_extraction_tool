const { withTransaction } = require("./transaction");

function streamerNameConflict({ name = "", ownerName = "" } = {}) {
  const error = new Error(
    ownerName
      ? `名称“${name}”已被主播“${ownerName}”或其历史别名占用`
      : `名称“${name}”已被其他主播档案或历史别名占用`
  );
  error.status = 409;
  error.expose = true;
  error.code = "STREAMER_NAME_CONFLICT";
  error.details = { name, ownerName };
  return error;
}

function futureEntrySummary(row) {
  return {
    id: Number(row.id),
    scheduleDate: String(row.schedule_date || "").slice(0, 10),
    roomId: Number(row.room_id),
  };
}

function streamerRoomInUse(entries) {
  const error = new Error("主播在被移除直播间仍有未来排班");
  error.status = 409;
  error.expose = true;
  error.code = "STREAMER_ROOM_IN_USE";
  error.details = { entries: entries.map(futureEntrySummary) };
  return error;
}

async function listFutureStreamerEntries(
  client,
  { streamerId, roomIds = null, futureFrom, lock = true }
) {
  const result = await client.query(
    `
      SELECT id, schedule_date, room_id
      FROM schedule_entries
      WHERE streamer_id = $1
        AND cancelled_at IS NULL
        AND (
          schedule_date + start_minute * INTERVAL '1 minute'
        ) AT TIME ZONE 'Asia/Shanghai' > $2::timestamptz
        AND ($3::smallint[] IS NULL OR room_id = ANY($3::smallint[]))
      ORDER BY schedule_date, room_id, start_minute, end_minute, id
      ${lock ? "FOR SHARE" : ""}
    `,
    [streamerId, futureFrom || new Date(), roomIds]
  );
  return result.rows;
}

function streamerProjection(alias = "streamer") {
  return `
    ${alias}.id, ${alias}.name, ${alias}.room_ids,
    COALESCE((
      SELECT jsonb_agg(room.name ORDER BY assignment.position)
      FROM unnest(${alias}.room_ids) WITH ORDINALITY AS assignment(room_id, position)
      JOIN schedule_rooms room ON room.slot_index = assignment.room_id
    ), '[]'::jsonb) AS room_names,
    ${alias}.cooperation_status, ${alias}.started_on,
    ${alias}.trial_started_on, ${alias}.notes, ${alias}.is_active,
    ${alias}.revision,
    COALESCE((
      SELECT jsonb_agg(history.alias ORDER BY history.created_at, history.id)
      FROM schedule_streamer_aliases history
      WHERE history.streamer_id = ${alias}.id
    ), '[]'::jsonb) AS aliases
  `;
}

async function findAliasOwner(client, name) {
  const result = await client.query(
    `
      SELECT alias.streamer_id, streamer.name AS streamer_name
      FROM schedule_streamer_aliases alias
      JOIN schedule_streamers streamer ON streamer.id = alias.streamer_id
      WHERE LOWER(BTRIM(alias.alias)) = LOWER(BTRIM($1))
      LIMIT 1
      FOR UPDATE OF alias
    `,
    [name]
  );
  return result.rows[0] || null;
}

async function findCurrentNameOwner(client, name, streamerId) {
  const result = await client.query(
    `
      SELECT id, name
      FROM schedule_streamers
      WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1))
        AND id <> $2
      LIMIT 1
      FOR UPDATE
    `,
    [name, streamerId]
  );
  return result.rows[0] || null;
}

async function assertIdentityNameAvailable(client, streamerId, name) {
  const currentOwner = await findCurrentNameOwner(client, name, streamerId);
  if (currentOwner) {
    throw streamerNameConflict({ name, ownerName: currentOwner.name });
  }
  const aliasOwner = await findAliasOwner(client, name);
  if (aliasOwner && Number(aliasOwner.streamer_id) !== Number(streamerId)) {
    throw streamerNameConflict({
      name,
      ownerName: aliasOwner.streamer_name,
    });
  }
  return aliasOwner;
}

async function addAlias(client, streamerId, name, source) {
  const owner = await assertIdentityNameAvailable(client, streamerId, name);
  if (owner) return;
  await client.query(
    `
      INSERT INTO schedule_streamer_aliases (streamer_id, alias, source)
      VALUES ($1, $2, $3)
    `,
    [streamerId, name, source]
  );
}

async function getStreamerWithHistory(client, id, { forUpdate = false } = {}) {
  const result = await client.query(
    `
      SELECT ${streamerProjection()}
      FROM schedule_streamers streamer
      WHERE streamer.id = $1
      LIMIT 1
      ${forUpdate ? "FOR UPDATE OF streamer" : ""}
    `,
    [id]
  );
  return result.rows[0] || null;
}

function createScheduleStreamerRepository(pool) {
  return {
    async listStreamers() {
      const result = await pool.query(`
        SELECT ${streamerProjection()}
        FROM schedule_streamers streamer
        ORDER BY streamer.is_active DESC, streamer.cooperation_status,
          streamer.name, streamer.id
      `);
      return result.rows;
    },

    async getStreamer(id) {
      return getStreamerWithHistory(pool, id);
    },

    async findStreamerByName(name) {
      const result = await pool.query(
        `
          SELECT ${streamerProjection()}
          FROM schedule_streamers streamer
          WHERE LOWER(BTRIM(streamer.name)) = LOWER(BTRIM($1))
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async findStreamersByNames(names) {
      if (!names.length) return [];
      const result = await pool.query(
        `
          SELECT ${streamerProjection()}
          FROM schedule_streamers streamer
          WHERE LOWER(BTRIM(streamer.name)) = ANY($1::text[])
             OR EXISTS (
               SELECT 1
               FROM schedule_streamer_aliases alias
               WHERE alias.streamer_id = streamer.id
                 AND LOWER(BTRIM(alias.alias)) = ANY($1::text[])
             )
        `,
        [names.map((name) => String(name).trim().toLowerCase())]
      );
      return result.rows;
    },

    async findStreamersByIds(ids) {
      const normalizedIds = [
        ...new Set(ids.map(Number).filter(Number.isSafeInteger)),
      ];
      if (!normalizedIds.length) return [];
      const result = await pool.query(
        `
          SELECT ${streamerProjection()}
          FROM schedule_streamers streamer
          WHERE streamer.id = ANY($1::bigint[])
        `,
        [normalizedIds]
      );
      return result.rows;
    },

    async listStreamerIdentityIssues() {
      const result = await pool.query(`
        SELECT
          issue.id, issue.schedule_entry_id, issue.host_name_snapshot,
          issue.candidate_streamer_ids, issue.reason, issue.created_at,
          entry.schedule_date, room.name AS room_name,
          entry.start_minute, entry.end_minute
        FROM schedule_streamer_identity_issues issue
        JOIN schedule_entries entry ON entry.id = issue.schedule_entry_id
        JOIN schedule_rooms room ON room.slot_index = entry.room_id
        WHERE issue.status = 'pending'
          AND entry.cancelled_at IS NULL
        ORDER BY entry.schedule_date, entry.id, issue.id
      `);
      return result.rows;
    },

    async createStreamer(streamer) {
      return withTransaction(pool, async (client) => {
        const inserted = await client.query(
          `
            INSERT INTO schedule_streamers (
              name, room_ids, cooperation_status,
              started_on, trial_started_on, notes, is_active
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id
          `,
          [
            streamer.name,
            streamer.roomIds || [],
            streamer.cooperationStatus,
            streamer.startedOn || null,
            streamer.trialStartedOn || null,
            streamer.notes || "",
            streamer.isActive,
          ]
        );
        const id = inserted.rows[0]?.id;
        await addAlias(client, id, streamer.name, "created");
        return getStreamerWithHistory(client, id);
      });
    },

    async updateStreamer(id, streamer, expectedRevision, { futureFrom } = {}) {
      return withTransaction(pool, async (client) => {
        const current = await getStreamerWithHistory(client, id, { forUpdate: true });
        if (!current) return null;
        if (Number(current.revision) !== Number(expectedRevision)) return null;
        const currentRoomIds = Array.isArray(current.room_ids)
          ? current.room_ids.map(Number)
          : [];
        const nextRoomIds = Array.isArray(streamer.roomIds)
          ? streamer.roomIds.map(Number)
          : [];
        const removedRoomIds = currentRoomIds.filter(
          (roomId) => !nextRoomIds.includes(roomId)
        );
        if (removedRoomIds.length) {
          const futureEntries = await listFutureStreamerEntries(client, {
            streamerId: id,
            roomIds: removedRoomIds,
            futureFrom: futureFrom || new Date(),
          });
          if (futureEntries.length) throw streamerRoomInUse(futureEntries);
        }
        if (streamer.name !== current.name) {
          await assertIdentityNameAvailable(client, id, streamer.name);
          await addAlias(client, id, current.name, "renamed");
        }
        const updated = await client.query(
          `
            UPDATE schedule_streamers
            SET
              name = $1,
              room_ids = $2,
              cooperation_status = $3,
              started_on = $4,
              trial_started_on = $5,
              notes = $6,
              is_active = $7,
              updated_at = NOW(),
              revision = revision + 1
            WHERE id = $8 AND revision = $9
            RETURNING id
          `,
          [
            streamer.name,
            streamer.roomIds || [],
            streamer.cooperationStatus,
            streamer.startedOn || null,
            streamer.trialStartedOn || null,
            streamer.notes || "",
            streamer.isActive,
            id,
            expectedRevision,
          ]
        );
        if (!updated.rows[0]) return null;
        return getStreamerWithHistory(client, id);
      });
    },

    async archiveStreamer(id, expectedRevision, { futureFrom } = {}) {
      return withTransaction(pool, async (client) => {
        const current = await getStreamerWithHistory(client, id, { forUpdate: true });
        if (!current) return null;
        if (Number(current.revision) !== Number(expectedRevision)) return null;
        const affectedEntries = await listFutureStreamerEntries(client, {
          streamerId: id,
          futureFrom: futureFrom || new Date(),
        });
        if (current.is_active) {
          const updated = await client.query(
            `
              UPDATE schedule_streamers
              SET is_active = FALSE, updated_at = NOW(), revision = revision + 1
              WHERE id = $1 AND revision = $2
              RETURNING id
            `,
            [id, expectedRevision]
          );
          if (!updated.rows[0]) return null;
        }
        return {
          streamer: await getStreamerWithHistory(client, id),
          affectedEntries,
        };
      });
    },

    async previewArchiveStreamer(id, { futureFrom } = {}) {
      const streamer = await getStreamerWithHistory(pool, id);
      if (!streamer) return null;
      const affectedEntries = await listFutureStreamerEntries(pool, {
        streamerId: id,
        futureFrom: futureFrom || new Date(),
        lock: false,
      });
      return { streamer, affectedEntries };
    },

    async restoreStreamer(id, expectedRevision) {
      return withTransaction(pool, async (client) => {
        const current = await getStreamerWithHistory(client, id, { forUpdate: true });
        if (!current) return null;
        if (Number(current.revision) !== Number(expectedRevision)) return null;
        if (current.is_active) return current;
        const updated = await client.query(
          `
            UPDATE schedule_streamers
            SET is_active = TRUE, updated_at = NOW(), revision = revision + 1
            WHERE id = $1 AND revision = $2
            RETURNING id
          `,
          [id, expectedRevision]
        );
        if (!updated.rows[0]) return null;
        return getStreamerWithHistory(client, id);
      });
    },

    async isStreamerUsed(id) {
      const result = await pool.query(
        `
          SELECT 1
      FROM schedule_entries
      WHERE streamer_id = $1
        AND cancelled_at IS NULL
        LIMIT 1
        `,
        [id]
      );
      return Boolean(result.rows[0]);
    },

    async deleteStreamer(id, expectedRevision) {
      const result = await pool.query(
        `
          DELETE FROM schedule_streamers
          WHERE id = $1 AND revision = $2
          RETURNING id
        `,
        [id, expectedRevision]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createScheduleStreamerRepository,
  streamerNameConflict,
};
