const { Pool } = require("pg");
const { MIGRATIONS } = require("./migrations");

function toShanghaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function createSnapshotRepository(pool) {
  return {
    async insertSnapshot(snapshot) {
      const result = await pool.query(
        `
          INSERT INTO snapshots (
            business_date, source_ip, image_object_key, original_filename,
            mime_type, image_width, image_height, file_size, status,
            ocr_request_id, ocr_elapsed_ms, metrics, modules, ocr_raw,
            error_message
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15
          )
          RETURNING *
        `,
        [
          snapshot.businessDate,
          snapshot.sourceIp || null,
          snapshot.imageObjectKey,
          snapshot.originalFilename,
          snapshot.mimeType,
          snapshot.imageWidth,
          snapshot.imageHeight,
          snapshot.fileSize,
          snapshot.status,
          snapshot.ocrRequestId || null,
          snapshot.ocrElapsedMs || null,
          snapshot.metrics || {},
          snapshot.modules || {},
          snapshot.ocrRaw || null,
          snapshot.errorMessage || null,
        ]
      );
      return result.rows[0];
    },

    async getPreviousSnapshot(businessDate, currentId) {
      const result = await pool.query(
        `
          SELECT *
          FROM snapshots
          WHERE business_date = $1
            AND id < $2
            AND status = 'success'
          ORDER BY id DESC
          LIMIT 1
        `,
        [businessDate, currentId]
      );
      return result.rows[0] || null;
    },

    async listSnapshots(businessDate) {
      const result = await pool.query(
        `
          SELECT
            id, uploaded_at, business_date, source_ip, image_object_key,
            original_filename, mime_type, image_width, image_height,
            file_size, status, ocr_request_id, ocr_elapsed_ms,
            metrics, modules, error_message
          FROM snapshots
          WHERE business_date = $1
          ORDER BY id DESC
        `,
        [businessDate]
      );
      return result.rows;
    },

    async getSnapshot(id) {
      const result = await pool.query(
        "SELECT * FROM snapshots WHERE id = $1 LIMIT 1",
        [id]
      );
      return result.rows[0] || null;
    },
  };
}

function createScheduleRepository(pool) {
  return {
    async listRooms() {
      const result = await pool.query(
        `
          SELECT slot_index, name
          FROM schedule_rooms
          ORDER BY slot_index
        `
      );
      return result.rows;
    },

    async findRoomByName(name) {
      const result = await pool.query(
        `
          SELECT slot_index, name
          FROM schedule_rooms
          WHERE LOWER(name) = LOWER($1)
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async renameRoom(slotIndex, name) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const current = await client.query(
          `
            SELECT slot_index, name
            FROM schedule_rooms
            WHERE slot_index = $1
            FOR UPDATE
          `,
          [slotIndex]
        );
        if (!current.rows[0]) {
          await client.query("ROLLBACK");
          return null;
        }
        await client.query(
          `
            UPDATE schedule_entries
            SET room_name = $1, updated_at = NOW()
            WHERE room_name = $2
          `,
          [name, current.rows[0].name]
        );
        const updated = await client.query(
          `
            UPDATE schedule_rooms
            SET name = $1, updated_at = NOW()
            WHERE slot_index = $2
            RETURNING slot_index, name
          `,
          [name, slotIndex]
        );
        await client.query("COMMIT");
        return updated.rows[0];
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async listEntries(scheduleDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE schedule_date = $1
          ORDER BY room_name, start_minute, end_minute, id
        `,
        [scheduleDate]
      );
      return result.rows;
    },

    async getEntry(id) {
      const result = await pool.query(
        "SELECT * FROM schedule_entries WHERE id = $1 LIMIT 1",
        [id]
      );
      return result.rows[0] || null;
    },

    async findOverlap(entry, excludeId = null) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE schedule_date = $1
            AND room_name = $2
            AND start_minute < $4
            AND end_minute > $3
            AND ($5::bigint IS NULL OR id <> $5)
          ORDER BY start_minute
          LIMIT 1
        `,
        [
          entry.scheduleDate,
          entry.roomName,
          entry.startMinute,
          entry.endMinute,
          excludeId,
        ]
      );
      return result.rows[0] || null;
    },

    async createEntry(entry) {
      const result = await pool.query(
        `
          INSERT INTO schedule_entries (
            schedule_date, room_name, start_minute, end_minute,
            host_names, account_name, operator_name, notes, source
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *
        `,
        [
          entry.scheduleDate,
          entry.roomName,
          entry.startMinute,
          entry.endMinute,
          JSON.stringify(entry.hostNames || []),
          entry.accountName || null,
          entry.operatorName || null,
          entry.notes || null,
          entry.source || "manual",
        ]
      );
      return result.rows[0];
    },

    async updateEntry(id, entry) {
      const result = await pool.query(
        `
          UPDATE schedule_entries
          SET
            schedule_date = $1,
            room_name = $2,
            start_minute = $3,
            end_minute = $4,
            host_names = $5,
            account_name = $6,
            operator_name = $7,
            notes = $8,
            updated_at = NOW()
          WHERE id = $9
          RETURNING *
        `,
        [
          entry.scheduleDate,
          entry.roomName,
          entry.startMinute,
          entry.endMinute,
          JSON.stringify(entry.hostNames || []),
          entry.accountName || null,
          entry.operatorName || null,
          entry.notes || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async deleteEntry(id) {
      const result = await pool.query(
        "DELETE FROM schedule_entries WHERE id = $1 RETURNING id",
        [id]
      );
      return result.rows[0] || null;
    },

    async replaceGroup(group) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `
            DELETE FROM schedule_entries
            WHERE schedule_date = $1 AND room_name = $2
          `,
          [group.scheduleDate, group.roomName]
        );
        const rows = [];
        for (const entry of group.entries) {
          const result = await client.query(
            `
              INSERT INTO schedule_entries (
                schedule_date, room_name, start_minute, end_minute,
                host_names, account_name, operator_name, notes, source
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'import')
              RETURNING *
            `,
            [
              group.scheduleDate,
              group.roomName,
              entry.startMinute,
              entry.endMinute,
              JSON.stringify(entry.hostNames || []),
              entry.accountName || null,
              entry.operatorName || null,
              entry.notes || null,
            ]
          );
          rows.push(result.rows[0]);
        }
        await client.query("COMMIT");
        return rows;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const migration of MIGRATIONS) {
      await client.query(migration);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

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
    migrate: () => migrate(databasePool),
    close: () => databasePool.end(),
  };
}

module.exports = {
  MIGRATIONS,
  createDatabase,
  createScheduleRepository,
  createSnapshotRepository,
  migrate,
  toShanghaiDate,
};
