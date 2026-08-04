const { withTransaction } = require("./transaction");

async function replaceScheduleGroup(client, group) {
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
          host_names, account_name, operator_name,
          operator_handoff_minute, handoff_operator_name,
          notes, source
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'import')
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
        entry.operatorHandoffMinute ?? null,
        entry.handoffOperatorName || null,
        entry.notes || null,
      ]
    );
    rows.push(result.rows[0]);
  }
  return rows;
}


function staleScheduleError() {
  const error = new Error("排班已被其他人更新，请刷新后重试");
  error.status = 409;
  error.expose = true;
  return error;
}
function createScheduleRepository(pool) {
  return {
    async listRooms() {
      const result = await pool.query(
        `
          SELECT slot_index, name, lark_chat_id, account_names
          FROM schedule_rooms
          ORDER BY slot_index
        `
      );
      return result.rows;
    },

    async findRoomByName(name) {
      const result = await pool.query(
        `
          SELECT slot_index, name, lark_chat_id, account_names
          FROM schedule_rooms
          WHERE LOWER(name) = LOWER($1)
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async updateRoom(slotIndex, patch = {}) {
      return withTransaction(pool, async (client) => {
        const current = await client.query(
          `
            SELECT slot_index, name, lark_chat_id, account_names
            FROM schedule_rooms
            WHERE slot_index = $1
            FOR UPDATE
          `,
          [slotIndex]
        );
        const currentRoom = current.rows[0];
        if (!currentRoom) {
          return null;
        }
        const nextName =
          patch.name === undefined ? currentRoom.name : patch.name;
        const nextLarkChatId =
          patch.larkChatId === undefined
            ? currentRoom.lark_chat_id || ""
            : patch.larkChatId;
        const nextAccountNames =
          patch.accountNames === undefined
            ? currentRoom.account_names || []
            : patch.accountNames;
        if (nextName !== currentRoom.name) {
          await client.query(
            `
              UPDATE schedule_entries
              SET room_name = $1, updated_at = NOW(), revision = revision + 1
              WHERE room_name = $2
            `,
            [nextName, currentRoom.name]
          );
          await client.query(
            `
              UPDATE schedule_streamers
              SET
                room_names = (
                  SELECT COALESCE(
                    jsonb_agg(
                      to_jsonb(
                        CASE
                          WHEN room.value = $2 THEN $1
                          ELSE room.value
                        END
                      )
                      ORDER BY room.position
                    ),
                    '[]'::jsonb
                  )
                  FROM jsonb_array_elements_text(room_names)
                    WITH ORDINALITY AS room(value, position)
                ),
                updated_at = NOW(), revision = revision + 1
              WHERE EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(room_names) AS used(value)
                WHERE used.value = $2
              )
            `,
            [nextName, currentRoom.name]
          );
        }
        const updated = await client.query(
          `
            UPDATE schedule_rooms
            SET
              name = $1,
              lark_chat_id = $2,
              account_names = $3,
              updated_at = NOW(), revision = revision + 1
            WHERE slot_index = $4
            RETURNING slot_index, name, lark_chat_id, account_names
          `,
          [nextName, nextLarkChatId, JSON.stringify(nextAccountNames), slotIndex]
        );
        return updated.rows[0];
      });
    },

    async renameRoom(slotIndex, name) {
      return this.updateRoom(slotIndex, { name });
    },

    async listStreamers() {
      const result = await pool.query(
        `
          SELECT
            id, name, room_names, cooperation_status,
            started_on, trial_started_on, notes, is_active
          FROM schedule_streamers
          ORDER BY is_active DESC, cooperation_status, name, id
        `
      );
      return result.rows;
    },

    async getStreamer(id) {
      const result = await pool.query(
        `
          SELECT
            id, name, room_names, cooperation_status,
            started_on, trial_started_on, notes, is_active
          FROM schedule_streamers
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async findStreamerByName(name) {
      const result = await pool.query(
        `
          SELECT
            id, name, room_names, cooperation_status,
            started_on, trial_started_on, notes, is_active
          FROM schedule_streamers
          WHERE LOWER(name) = LOWER($1)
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
          SELECT
            id, name, room_names, cooperation_status,
            started_on, trial_started_on, notes, is_active
          FROM schedule_streamers
          WHERE LOWER(name) = ANY($1::text[])
        `,
        [names.map((name) => name.toLowerCase())]
      );
      return result.rows;
    },

    async createStreamer(streamer) {
      const result = await pool.query(
        `
          INSERT INTO schedule_streamers (
            name, room_names, cooperation_status,
            started_on, trial_started_on, notes, is_active
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING
            id, name, room_names, cooperation_status,
            started_on, trial_started_on, notes, is_active
        `,
        [
          streamer.name,
          JSON.stringify(streamer.roomNames || []),
          streamer.cooperationStatus,
          streamer.startedOn || null,
          streamer.trialStartedOn || null,
          streamer.notes || "",
          streamer.isActive,
        ]
      );
      return result.rows[0];
    },

    async updateStreamer(id, streamer, previousName) {
      return withTransaction(pool, async (client) => {
        if (streamer.name !== previousName) {
          await client.query(
            `
              UPDATE schedule_entries
              SET
                host_names = (
                  SELECT COALESCE(
                    jsonb_agg(
                      to_jsonb(
                        CASE
                          WHEN LOWER(host.value) = LOWER($1) THEN $2
                          ELSE host.value
                        END
                      )
                      ORDER BY host.position
                    ),
                    '[]'::jsonb
                  )
                  FROM jsonb_array_elements_text(host_names)
                    WITH ORDINALITY AS host(value, position)
                ),
                updated_at = NOW(), revision = revision + 1
              WHERE EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(host_names) AS used(value)
                WHERE LOWER(used.value) = LOWER($1)
              )
            `,
            [previousName, streamer.name]
          );
        }
        const result = await client.query(
          `
            UPDATE schedule_streamers
            SET
              name = $1,
              room_names = $2,
              cooperation_status = $3,
              started_on = $4,
              trial_started_on = $5,
              notes = $6,
              is_active = $7,
              updated_at = NOW(), revision = revision + 1
            WHERE id = $8
            RETURNING
              id, name, room_names, cooperation_status,
              started_on, trial_started_on, notes, is_active
          `,
          [
            streamer.name,
            JSON.stringify(streamer.roomNames || []),
            streamer.cooperationStatus,
            streamer.startedOn || null,
            streamer.trialStartedOn || null,
            streamer.notes || "",
            streamer.isActive,
            id,
          ]
        );
        return result.rows[0] || null;
      });
    },

    async isStreamerUsed(id) {
      const result = await pool.query(
        `
          SELECT 1
          FROM schedule_streamers streamer
          JOIN schedule_entries entry
            ON EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(entry.host_names) AS host(value)
              WHERE LOWER(host.value) = LOWER(streamer.name)
            )
          WHERE streamer.id = $1
          LIMIT 1
        `,
        [id]
      );
      return Boolean(result.rows[0]);
    },

    async deleteStreamer(id) {
      const result = await pool.query(
        `
          DELETE FROM schedule_streamers
          WHERE id = $1
          RETURNING id
        `,
        [id]
      );
      return result.rows[0] || null;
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

    async listEntriesRange(startDate, endDate, roomName = "") {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE schedule_date >= $1
            AND schedule_date < $2
            AND ($3::text = '' OR room_name = $3)
          ORDER BY schedule_date, room_name, start_minute, end_minute, id
        `,
        [startDate, endDate, roomName]
      );
      return result.rows;
    },

    async listEntriesForTimelineDay(scheduleDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE (
              schedule_date + start_minute * INTERVAL '1 minute'
            ) < ($1::date + INTERVAL '1 day')
            AND (
              schedule_date + end_minute * INTERVAL '1 minute'
            ) > $1::date
          ORDER BY room_name, schedule_date, start_minute, end_minute, id
        `,
        [scheduleDate]
      );
      return result.rows;
    },

    async listWeekEntries(startDate, endDate, roomName) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE room_name = $3
            AND (
              schedule_date + start_minute * INTERVAL '1 minute'
            ) < $2::date
            AND (
              schedule_date + end_minute * INTERVAL '1 minute'
            ) > $1::date
          ORDER BY schedule_date, start_minute, end_minute, id
        `,
        [startDate, endDate, roomName]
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

    async listCorrections(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entry_corrections
          WHERE schedule_entry_id = $1
          ORDER BY correction_revision DESC, id DESC
        `,
        [id]
      );
      return result.rows;
    },

    async listControlShiftSnapshots(startDate, endDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM control_shift_snapshots
          WHERE schedule_date >= $1 AND schedule_date < $2
          ORDER BY schedule_date
        `,
        [startDate, endDate]
      );
      return result.rows;
    },

    async listControlShiftOverrides(startDate, endDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM control_shift_overrides
          WHERE schedule_date >= $1 AND schedule_date < $2
          ORDER BY schedule_date
        `,
        [startDate, endDate]
      );
      return result.rows;
    },

    async upsertControlShiftOverride(override) {
      const result = await pool.query(
        `
          INSERT INTO control_shift_overrides (
            schedule_date, start_minute, end_minute, handoff_minute,
            early_operator, late_operator
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (schedule_date) DO UPDATE SET
            start_minute = EXCLUDED.start_minute,
            end_minute = EXCLUDED.end_minute,
            handoff_minute = EXCLUDED.handoff_minute,
            early_operator = EXCLUDED.early_operator,
            late_operator = EXCLUDED.late_operator,
            updated_at = NOW()
          RETURNING *
        `,
        [
          override.scheduleDate,
          override.startMinute,
          override.endMinute,
          override.handoffMinute,
          override.earlyOperator,
          override.lateOperator,
        ]
      );
      return result.rows[0] || null;
    },

    async removeControlShiftOverride(scheduleDate) {
      const result = await pool.query(
        `
          DELETE FROM control_shift_overrides
          WHERE schedule_date = $1
          RETURNING *
        `,
        [scheduleDate]
      );
      return result.rows[0] || null;
    },

    async findOverlap(entry, excludeId = null) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE room_name = $2
            AND (
              schedule_date + start_minute * INTERVAL '1 minute'
            ) < (
              $1::date + $4 * INTERVAL '1 minute'
            )
            AND (
              schedule_date + end_minute * INTERVAL '1 minute'
            ) > (
              $1::date + $3 * INTERVAL '1 minute'
            )
            AND ($5::bigint IS NULL OR id <> $5)
          ORDER BY schedule_date, start_minute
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
            host_names, account_name, operator_name,
            operator_handoff_minute, handoff_operator_name,
            notes, source
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
          entry.operatorHandoffMinute ?? null,
          entry.handoffOperatorName || null,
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
            operator_handoff_minute = $8,
            handoff_operator_name = $9,
            notes = $10,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $11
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
          entry.operatorHandoffMinute ?? null,
          entry.handoffOperatorName || null,
          entry.notes || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async correctEntry(id, { entry, revision, reason, snapshot }) {
      return withTransaction(pool, async (client) => {
        const currentResult = await client.query(
          "SELECT * FROM schedule_entries WHERE id = $1 FOR UPDATE",
          [id]
        );
        const current = currentResult.rows[0];
        if (!current) return null;
        if (Number(current.revision ?? 1) !== Number(revision)) {
          throw staleScheduleError();
        }

        if (snapshot) {
          await client.query(
            `
              INSERT INTO control_shift_snapshots (
                schedule_date, start_minute, end_minute, handoff_minute,
                early_operator, late_operator
              )
              VALUES ($1, $2, $3, $4, $5, $6)
              ON CONFLICT (schedule_date) DO NOTHING
            `,
            [
              snapshot.date,
              snapshot.startMinute,
              snapshot.endMinute,
              snapshot.handoffMinute,
              snapshot.earlyOperator,
              snapshot.lateOperator,
            ]
          );
        }

        const updatedResult = await client.query(
          `
            UPDATE schedule_entries
            SET
              schedule_date = $1,
              room_name = $2,
              start_minute = $3,
              end_minute = $4,
              host_names = $5,
              account_name = $6,
              notes = $7,
              locked_at = COALESCE(locked_at, NOW()),
              correction_count = correction_count + 1,
              updated_at = NOW(),
              revision = revision + 1
            WHERE id = $8 AND revision = $9
            RETURNING *
          `,
          [
            entry.scheduleDate,
            entry.roomName,
            entry.startMinute,
            entry.endMinute,
            JSON.stringify(entry.hostNames || []),
            entry.accountName || null,
            entry.notes || null,
            id,
            revision,
          ]
        );
        const updated = updatedResult.rows[0];
        if (!updated) throw staleScheduleError();

        const correctionResult = await client.query(
          `
            INSERT INTO schedule_entry_corrections (
              schedule_entry_id, base_revision, correction_revision,
              reason, before_snapshot, after_snapshot
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
          `,
          [
            id,
            Number(current.revision ?? 1),
            Number(updated.revision),
            reason,
            JSON.stringify(current),
            JSON.stringify(updated),
          ]
        );
        return { entry: updated, correction: correctionResult.rows[0] };
      });
    },

    async deleteEntry(id) {
      const result = await pool.query(
        "DELETE FROM schedule_entries WHERE id = $1 RETURNING id",
        [id]
      );
      return result.rows[0] || null;
    },

    async applyOperations({ updates = [], creates = [], deletes = [] } = {}) {
      return withTransaction(pool, async (client) => {
        const updated = [];
        const created = [];
        const deleted = [];

        for (const entry of updates) {
          const result = await client.query(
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
                operator_handoff_minute = $8,
                handoff_operator_name = $9,
                notes = $10,
                updated_at = NOW(),
                revision = revision + 1
              WHERE id = $11 AND revision = $12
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
              entry.operatorHandoffMinute ?? null,
              entry.handoffOperatorName || null,
              entry.notes || null,
              entry.id,
              entry.revision,
            ]
          );
          if (!result.rows[0]) throw staleScheduleError();
          updated.push(result.rows[0]);
        }

        for (const entry of deletes) {
          const result = await client.query(
            `
              DELETE FROM schedule_entries
              WHERE id = $1 AND revision = $2
              RETURNING *
            `,
            [entry.id, entry.revision]
          );
          if (!result.rows[0]) throw staleScheduleError();
          deleted.push(result.rows[0]);
        }

        for (const entry of creates) {
          const result = await client.query(
            `
              INSERT INTO schedule_entries (
                schedule_date, room_name, start_minute, end_minute,
                host_names, account_name, operator_name,
                operator_handoff_minute, handoff_operator_name,
                notes, source
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
              entry.operatorHandoffMinute ?? null,
              entry.handoffOperatorName || null,
              entry.notes || null,
              entry.source || "manual",
            ]
          );
          created.push(result.rows[0]);
        }

        return { updated, created, deleted };
      });
    },
    async replaceGroup(group) {
      return withTransaction(pool, async (client) => {
        return replaceScheduleGroup(client, group);
      });
    },

    async replaceGroups(groups) {
      return withTransaction(pool, async (client) => {
        const replaced = [];
        for (const group of groups) {
          const rows = await replaceScheduleGroup(client, group);
          replaced.push({
            scheduleDate: group.scheduleDate,
            roomName: group.roomName,
            rows,
          });
        }
        return replaced;
      });
    },

    async copyDay(sourceDate, targetDate) {
      return withTransaction(pool, async (client) => {
        const source = await client.query(
          `
            SELECT *
            FROM schedule_entries
            WHERE schedule_date = $1
            ORDER BY room_name, start_minute, end_minute, id
          `,
          [sourceDate]
        );
        if (!source.rows.length) {
          return [];
        }
        await client.query(
          "DELETE FROM schedule_entries WHERE schedule_date = $1",
          [targetDate]
        );
        const copied = await client.query(
          `
            INSERT INTO schedule_entries (
              schedule_date, room_name, start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, source
            )
            SELECT
              $2, room_name, start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, 'manual'
            FROM schedule_entries
            WHERE schedule_date = $1
            ORDER BY room_name, start_minute, end_minute, id
            RETURNING *
          `,
          [sourceDate, targetDate]
        );
        return copied.rows;
      });
    },

    async copyWeek(sourceStart, targetStart) {
      return withTransaction(pool, async (client) => {
        const sourceEnd = await client.query(
          "SELECT ($1::date + INTERVAL '7 days')::date AS value",
          [sourceStart]
        );
        const targetEnd = await client.query(
          "SELECT ($1::date + INTERVAL '7 days')::date AS value",
          [targetStart]
        );
        const source = await client.query(
          `
            SELECT 1
            FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $2
            LIMIT 1
          `,
          [sourceStart, sourceEnd.rows[0].value]
        );
        if (!source.rows.length) {
          return [];
        }
        await client.query(
          `
            DELETE FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $2
          `,
          [targetStart, targetEnd.rows[0].value]
        );
        const copied = await client.query(
          `
            INSERT INTO schedule_entries (
              schedule_date, room_name, start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, source
            )
            SELECT
              schedule_date + ($2::date - $1::date),
              room_name, start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, 'manual'
            FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $3
            ORDER BY schedule_date, room_name, start_minute, id
            RETURNING *
          `,
          [sourceStart, targetStart, sourceEnd.rows[0].value]
        );
        return copied.rows;
      });
    },
  };
}


module.exports = {
  createScheduleRepository,
};
