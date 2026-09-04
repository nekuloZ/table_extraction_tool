const { withTransaction } = require("./transaction");
const {
  createScheduleMutationRepository,
} = require("./schedule-mutation-repository");
const {
  createScheduleProjectionTaskRepository,
} = require("./schedule-projection-task-repository");
const {
  createScheduleStreamerRepository,
} = require("./schedule-streamer-repository");
const {
  createScheduleConfigurationRepository,
} = require("./schedule-configuration-repository");

async function replaceScheduleGroup(client, group) {
  await client.query(
    `
      DELETE FROM schedule_entries
      WHERE schedule_date = $1 AND room_id = $2 AND cancelled_at IS NULL
    `,
    [group.scheduleDate, group.roomId]
  );
  const rows = [];
  for (const entry of group.entries) {
    const result = await client.query(
      `
        INSERT INTO schedule_entries (
          schedule_date, room_id, room_name, room_name_snapshot,
          start_minute, end_minute,
          host_names, account_name, operator_name,
          operator_handoff_minute, handoff_operator_name,
          notes, source
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'import')
        RETURNING *
      `,
      [
        group.scheduleDate,
        entry.roomId,
        null,
        entry.roomNameSnapshot || entry.roomName,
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
  error.code = "REVISION_CONFLICT";
  return error;
}

function accountKey(value) {
  return String(value || "").trim().toLocaleLowerCase("zh-CN");
}

async function synchronizeRoomDisplayName(client, { slotIndex, name }) {
  // 直播间改名是元数据变更：实际数据、指标和归属保持不动，
  // 仅让同一 room_id 的数据单继续以当前直播间名称展示，避免被拆成旧名标签。
  await client.query(
    `
      UPDATE live_data_sheets
      SET
        room_name = $1,
        room_name_snapshot = $1,
        schedule_context = jsonb_set(
          COALESCE(schedule_context, '{}'::jsonb),
          '{room_name}',
          to_jsonb($1::text),
          true
        ),
        actual_context = CASE
          WHEN COALESCE(actual_context, '{}'::jsonb) ? 'room_name'
          THEN jsonb_set(actual_context, '{room_name}', to_jsonb($1::text), true)
          ELSE actual_context
        END,
        updated_at = NOW(),
        revision = revision + 1
      WHERE room_id = $2
        AND (
          room_name IS DISTINCT FROM $1
          OR room_name_snapshot IS DISTINCT FROM $1
          OR COALESCE(schedule_context ->> 'room_name', '') IS DISTINCT FROM $1
          OR (
            COALESCE(actual_context, '{}'::jsonb) ? 'room_name'
            AND actual_context ->> 'room_name' IS DISTINCT FROM $1
          )
        )
    `,
    [name, slotIndex]
  );

  await client.query(
    `
      UPDATE qianchuan_data_sheets
      SET
        room_name = $1,
        room_name_snapshot = $1,
        schedule_context = jsonb_set(
          COALESCE(schedule_context, '{}'::jsonb),
          '{room_name}',
          to_jsonb($1::text),
          true
        ),
        actual_context = CASE
          WHEN COALESCE(actual_context, '{}'::jsonb) ? 'room_name'
          THEN jsonb_set(actual_context, '{room_name}', to_jsonb($1::text), true)
          ELSE actual_context
        END,
        updated_at = NOW(),
        revision = revision + 1
      WHERE room_id = $2
        AND (
          room_name IS DISTINCT FROM $1
          OR room_name_snapshot IS DISTINCT FROM $1
          OR COALESCE(schedule_context ->> 'room_name', '') IS DISTINCT FROM $1
          OR (
            COALESCE(actual_context, '{}'::jsonb) ? 'room_name'
            AND actual_context ->> 'room_name' IS DISTINCT FROM $1
          )
        )
    `,
    [name, slotIndex]
  );
}

function accountInUseError(entries) {
  const error = new Error("被移除账号仍有未来排班引用");
  error.status = 409;
  error.expose = true;
  error.code = "ACCOUNT_IN_USE";
  error.details = {
    entries: entries.map((entry) => ({
      id: Number(entry.id),
      scheduleDate: String(entry.schedule_date || "").slice(0, 10),
      roomId: Number(entry.room_id),
      accountName: entry.account_name || null,
    })),
  };
  return error;
}

function createScheduleRepository(pool) {
  return {
    ...createScheduleMutationRepository(pool),
    ...createScheduleProjectionTaskRepository(pool),
    ...createScheduleStreamerRepository(pool),
    ...createScheduleConfigurationRepository(pool),
    async listRooms() {
      const result = await pool.query(
        `
          SELECT
            slot_index,
            display_order,
            name,
            lark_chat_id,
            account_names,
            product_name,
            revision,
            COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', account.id,
                  'displayName', account.display_name,
                  'status', account.status
                )
                ORDER BY room_account.sort_order, account.id
              )
              FROM schedule_room_accounts AS room_account
              JOIN live_accounts AS account ON account.id = room_account.account_id
              WHERE room_account.room_id = schedule_rooms.slot_index
                AND account.merged_into_account_id IS NULL
            ), '[]'::jsonb) AS live_accounts
          FROM schedule_rooms
          ORDER BY COALESCE(display_order, slot_index), slot_index
        `
      );
      return result.rows;
    },

    async findRoomByName(name) {
      const result = await pool.query(
        `
          SELECT
            slot_index,
            display_order,
            name,
            lark_chat_id,
            account_names,
            product_name,
            revision,
            COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', account.id,
                  'displayName', account.display_name,
                  'status', account.status
                )
                ORDER BY room_account.sort_order, account.id
              )
              FROM schedule_room_accounts AS room_account
              JOIN live_accounts AS account ON account.id = room_account.account_id
              WHERE room_account.room_id = schedule_rooms.slot_index
                AND account.merged_into_account_id IS NULL
            ), '[]'::jsonb) AS live_accounts
          FROM schedule_rooms
          WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1))
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async updateRoom(slotIndex, patch = {}, { futureFrom } = {}) {
      return withTransaction(pool, async (client) => {
        const current = await client.query(
          `
            SELECT slot_index, display_order, name, lark_chat_id, account_names, product_name, revision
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
        const nextProductName =
          patch.productName === undefined
            ? currentRoom.product_name || ""
            : patch.productName;
        let nextAccounts = null;
        let currentAccounts = [];
        if (patch.accountIds !== undefined) {
          const currentAccountsResult = await client.query(
            `
              SELECT account.id, account.display_name
              FROM schedule_room_accounts AS room_account
              JOIN live_accounts AS account ON account.id = room_account.account_id
              WHERE room_account.room_id = $1
              ORDER BY room_account.sort_order, account.id
              FOR UPDATE
            `,
            [slotIndex]
          );
          currentAccounts = currentAccountsResult.rows;
          if (patch.accountIds.length) {
            const configuredAccounts = await client.query(
              `
                SELECT id, display_name, normalized_name, status
                FROM live_accounts
                WHERE id = ANY($1::bigint[])
                  AND merged_into_account_id IS NULL
                FOR SHARE
              `,
              [patch.accountIds]
            );
            if (configuredAccounts.rows.length !== patch.accountIds.length) {
              const error = new Error("选择的直播账号不存在或已合并，请刷新后重试");
              error.status = 409;
              error.expose = true;
              error.code = "LIVE_ACCOUNT_STALE";
              throw error;
            }
            const byId = new Map(
              configuredAccounts.rows.map((account) => [Number(account.id), account])
            );
            nextAccounts = patch.accountIds.map((id) => byId.get(Number(id)));
          } else {
            nextAccounts = [];
          }
        }
        const nextAccountIds = new Set((nextAccounts || currentAccounts).map((account) => Number(account.id)));
        const removedAccountKeys = currentAccounts
          .filter((account) => !nextAccountIds.has(Number(account.id)))
          .map((account) => accountKey(account.display_name))
          .filter(Boolean);
        if (removedAccountKeys.length) {
          const futureEntries = await client.query(
            `
              SELECT id, schedule_date, room_id, account_name
              FROM schedule_entries
              WHERE room_id = $1
                AND cancelled_at IS NULL
                AND (
                  schedule_date + start_minute * INTERVAL '1 minute'
                ) AT TIME ZONE 'Asia/Shanghai' > $2::timestamptz
                AND LOWER(BTRIM(COALESCE(account_name, ''))) = ANY($3::text[])
              ORDER BY schedule_date, start_minute, end_minute, id
              FOR SHARE
            `,
            [
              slotIndex,
              futureFrom || new Date(),
              removedAccountKeys,
            ]
          );
          if (futureEntries.rows.length) throw accountInUseError(futureEntries.rows);
        }
        if (nextAccounts) {
          await client.query(
            "DELETE FROM schedule_room_accounts WHERE room_id = $1",
            [slotIndex]
          );
          for (let index = 0; index < nextAccounts.length; index += 1) {
            await client.query(
              `
                INSERT INTO schedule_room_accounts (room_id, account_id, sort_order)
                VALUES ($1, $2, $3)
              `,
              [slotIndex, nextAccounts[index].id, index]
            );
          }
        }
        const updated = await client.query(
          `
            UPDATE schedule_rooms
            SET
              name = $1,
              product_name = $2,
              updated_at = NOW(), revision = revision + 1
            WHERE slot_index = $3
            RETURNING slot_index, display_order, name, lark_chat_id, account_names, product_name, revision
          `,
          [nextName, nextProductName, slotIndex]
        );
        if (patch.name !== undefined && currentRoom.name !== nextName) {
          await synchronizeRoomDisplayName(client, {
            slotIndex,
            name: nextName,
          });
        }
        return {
          ...updated.rows[0],
          live_accounts: (nextAccounts || currentAccounts).map((account) => ({
            id: Number(account.id),
            displayName: account.display_name,
            status: account.status || "candidate",
          })),
        };
      });
    },

    async renameRoom(slotIndex, name) {
      return this.updateRoom(slotIndex, { name });
    },

    async reorderRooms(slotIndexes) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `
            UPDATE schedule_rooms
            SET display_order = display_order + $2::smallint
            WHERE slot_index = ANY($1::smallint[])
          `,
          [slotIndexes, slotIndexes.length]
        );
        const updated = await client.query(
          `
            UPDATE schedule_rooms AS room
            SET
              display_order = ordered.display_order::smallint,
              updated_at = NOW(),
              revision = revision + 1
            FROM unnest($1::smallint[]) WITH ORDINALITY AS ordered(slot_index, display_order)
            WHERE room.slot_index = ordered.slot_index
            RETURNING room.slot_index, room.display_order
          `,
          [slotIndexes]
        );
        return updated.rows;
      });
    },

    async listEntries(scheduleDate) {
      const result = await pool.query(
        `
          SELECT entries.*, rooms.name AS room_name
          FROM schedule_entries entries
          JOIN schedule_rooms rooms ON rooms.slot_index = entries.room_id
          WHERE entries.schedule_date = $1
            AND entries.cancelled_at IS NULL
          ORDER BY entries.room_id, entries.start_minute, entries.end_minute, entries.id
        `,
        [scheduleDate]
      );
      return result.rows;
    },

    async listEntriesRange(startDate, endDate, roomId = null, accountName = null) {
      const result = await pool.query(
        `
          SELECT entries.*, rooms.name AS room_name
          FROM schedule_entries entries
          JOIN schedule_rooms rooms ON rooms.slot_index = entries.room_id
          WHERE entries.schedule_date >= $1
            AND entries.schedule_date < $2
            AND entries.cancelled_at IS NULL
            AND ($3::smallint IS NULL OR entries.room_id = $3)
            AND ($4::text IS NULL OR entries.account_name = $4::text)
          ORDER BY entries.schedule_date, entries.room_id, entries.start_minute,
            entries.end_minute, entries.id
        `,
        [startDate, endDate, roomId, accountName]
      );
      return result.rows;
    },

    async listEntriesForTimelineDay(scheduleDate) {
      const result = await pool.query(
        `
          SELECT entries.*, rooms.name AS room_name
          FROM schedule_entries entries
          JOIN schedule_rooms rooms ON rooms.slot_index = entries.room_id
          WHERE (
              entries.schedule_date + entries.start_minute * INTERVAL '1 minute'
            ) < ($1::date + INTERVAL '1 day')
            AND (
              entries.schedule_date + entries.end_minute * INTERVAL '1 minute'
            ) > $1::date
            AND entries.cancelled_at IS NULL
          ORDER BY entries.room_id, entries.schedule_date, entries.start_minute,
            entries.end_minute, entries.id
        `,
        [scheduleDate]
      );
      return result.rows;
    },

    async listWeekEntries(startDate, endDate, roomId) {
      const result = await pool.query(
        `
          SELECT entries.*, rooms.name AS room_name
          FROM schedule_entries entries
          JOIN schedule_rooms rooms ON rooms.slot_index = entries.room_id
          WHERE entries.room_id = $3
            AND entries.cancelled_at IS NULL
            AND (
              entries.schedule_date + entries.start_minute * INTERVAL '1 minute'
            ) < $2::date
            AND (
              entries.schedule_date + entries.end_minute * INTERVAL '1 minute'
            ) > $1::date
          ORDER BY entries.schedule_date, entries.start_minute, entries.end_minute,
            entries.id
        `,
        [startDate, endDate, roomId]
      );
      return result.rows;
    },

    async getEntry(id) {
      const result = await pool.query(
        `
          SELECT entries.*, rooms.name AS room_name
          FROM schedule_entries entries
          JOIN schedule_rooms rooms ON rooms.slot_index = entries.room_id
          WHERE entries.id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async findRoomById(slotIndex) {
      const result = await pool.query(
        `
          SELECT
            slot_index,
            name,
            lark_chat_id,
            account_names,
            product_name,
            revision,
            COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', account.id,
                  'displayName', account.display_name,
                  'status', account.status
                )
                ORDER BY room_account.sort_order, account.id
              )
              FROM schedule_room_accounts AS room_account
              JOIN live_accounts AS account ON account.id = room_account.account_id
              WHERE room_account.room_id = schedule_rooms.slot_index
                AND account.merged_into_account_id IS NULL
            ), '[]'::jsonb) AS live_accounts
          FROM schedule_rooms
          WHERE slot_index = $1
          LIMIT 1
        `,
        [slotIndex]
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
          WHERE room_id = $2
            AND cancelled_at IS NULL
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
          entry.roomId,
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
            schedule_date, room_id, room_name, room_name_snapshot,
            start_minute, end_minute,
            host_names, account_name, operator_name,
            operator_handoff_minute, handoff_operator_name,
            notes, source
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          RETURNING *
        `,
        [
          entry.scheduleDate,
          entry.roomId,
          null,
          entry.roomNameSnapshot || entry.roomName,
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
            room_id = $2,
            room_name = $3,
            room_name_snapshot = $4,
            start_minute = $5,
            end_minute = $6,
            host_names = $7,
            account_name = $8,
            operator_name = $9,
            operator_handoff_minute = $10,
            handoff_operator_name = $11,
            notes = $12,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $13 AND cancelled_at IS NULL
          RETURNING *
        `,
        [
          entry.scheduleDate,
          entry.roomId,
          null,
          entry.roomNameSnapshot || entry.roomName,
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
          "SELECT * FROM schedule_entries WHERE id = $1 AND cancelled_at IS NULL FOR UPDATE",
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
            room_id = $2,
            room_name = $3,
            room_name_snapshot = $4,
            start_minute = $5,
            end_minute = $6,
            host_names = $7,
            account_name = $8,
            notes = $9,
            locked_at = COALESCE(locked_at, NOW()),
            correction_count = correction_count + 1,
            updated_at = NOW(),
            revision = revision + 1
          WHERE id = $10 AND revision = $11 AND cancelled_at IS NULL
            RETURNING *
          `,
          [
          entry.scheduleDate,
          entry.roomId,
          null,
          entry.roomNameSnapshot || entry.roomName,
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
        "DELETE FROM schedule_entries WHERE id = $1 AND cancelled_at IS NULL RETURNING id",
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
                room_id = $2,
                room_name = $3,
                room_name_snapshot = $4,
                start_minute = $5,
                end_minute = $6,
                host_names = $7,
                account_name = $8,
                operator_name = $9,
                operator_handoff_minute = $10,
                handoff_operator_name = $11,
                notes = $12,
                updated_at = NOW(),
                revision = revision + 1
              WHERE id = $13 AND revision = $14 AND cancelled_at IS NULL
              RETURNING *
            `,
            [
              entry.scheduleDate,
              entry.roomId,
              null,
              entry.roomNameSnapshot || entry.roomName,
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
              WHERE id = $1 AND revision = $2 AND cancelled_at IS NULL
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
                schedule_date, room_id, room_name, room_name_snapshot,
                start_minute, end_minute,
                host_names, account_name, operator_name,
                operator_handoff_minute, handoff_operator_name,
                notes, source
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
              RETURNING *
            `,
            [
              entry.scheduleDate,
              entry.roomId,
              null,
              entry.roomNameSnapshot || entry.roomName,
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
            WHERE schedule_date = $1 AND cancelled_at IS NULL
            ORDER BY room_id, start_minute, end_minute, id
          `,
          [sourceDate]
        );
        if (!source.rows.length) {
          return [];
        }
        await client.query(
          "DELETE FROM schedule_entries WHERE schedule_date = $1 AND cancelled_at IS NULL",
          [targetDate]
        );
        const copied = await client.query(
          `
            INSERT INTO schedule_entries (
              schedule_date, room_id, room_name, room_name_snapshot,
              start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, source
            )
            SELECT
              $2, room_id, NULL, room_name_snapshot,
              start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, 'manual'
            FROM schedule_entries
            WHERE schedule_date = $1 AND cancelled_at IS NULL
            ORDER BY room_id, start_minute, end_minute, id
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
            WHERE schedule_date >= $1 AND schedule_date < $2 AND cancelled_at IS NULL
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
            WHERE schedule_date >= $1 AND schedule_date < $2 AND cancelled_at IS NULL
          `,
          [targetStart, targetEnd.rows[0].value]
        );
        const copied = await client.query(
          `
            INSERT INTO schedule_entries (
              schedule_date, room_id, room_name, room_name_snapshot,
              start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, source
            )
            SELECT
              schedule_date + ($2::date - $1::date),
              room_id, NULL, room_name_snapshot,
              start_minute, end_minute,
              host_names, account_name, operator_name,
              operator_handoff_minute, handoff_operator_name,
              notes, 'manual'
            FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $3 AND cancelled_at IS NULL
            ORDER BY schedule_date, room_id, start_minute, id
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
