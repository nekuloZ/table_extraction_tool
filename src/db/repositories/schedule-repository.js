const { withTransaction } = require("./transaction");
const { createStreamerWorkloadRepository } = require("./streamer-workload-repository");
const { withScheduleEligibility, assertNoNewProductConflicts, assertProductIdsExist } = require("./schedule-eligibility-repository");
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

function importGroup(group) {
  return {...group, entries: group.entries.map(entry => ({
    ...entry, scheduleDate: group.scheduleDate, roomId: group.roomId,
    roomNameSnapshot: entry.roomNameSnapshot || entry.roomName || group.roomName,
    source: "import",
  }))};
}

function groupScopes(groups) {
  return groups.flatMap(group => [
    ...group.entries,
    {roomId: group.roomId, scheduleDate: group.scheduleDate, startMinute: 0, endMinute: 2880},
  ]);
}

function dateRange(start, count) {
  const date = new Date(`${start}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== start) {
    throw Object.assign(new Error("排班日期无效"), {status: 400, expose: true});
  }
  return Array.from({length: count}, (_, offset) =>
    new Date(date.getTime() + offset * 86400000).toISOString().slice(0, 10));
}

// Only translate a persisted row; never recover a missing stable identity by name.
function copyRow(row, scheduleDate) {
  return {
    scheduleDate, roomId: row.room_id, roomNameSnapshot: row.room_name_snapshot || row.room_name,
    streamerId: row.streamer_id, hostNameSnapshot: row.host_name_snapshot,
    startMinute: row.start_minute, endMinute: row.end_minute,
    hostNames: row.host_names, accountName: row.account_name, accountId: row.account_id,
    operatorName: row.operator_name, operatorHandoffMinute: row.operator_handoff_minute,
    handoffOperatorName: row.handoff_operator_name, notes: row.notes, source: "manual",
  };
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
  const mutation = createScheduleMutationRepository(pool);
  async function copyDates(sourceDates, targetDates) {
    return mutation.executeScheduleMutation({scheduleDates: [...sourceDates, ...targetDates]}, async commands => {
      const copied = [];
      // Read all source rows before replacing any target (also safe for overlapping ranges).
      for (let offset = 0; offset < sourceDates.length; offset += 1) {
        const rows = await commands.listEntries(sourceDates[offset]);
        copied.push(...rows.map(row => copyRow(row, targetDates[offset])));
      }
      if (!copied.length) return [];
      for (const date of targetDates) await commands.deleteEntriesForDate(date);
      const created = [];
      for (const entry of copied) created.push(await commands.createEntry(entry));
      return created;
    });
  }
  return {
    ...mutation,
    ...createScheduleProjectionTaskRepository(pool),
    ...createScheduleStreamerRepository(pool),
    ...createStreamerWorkloadRepository(pool),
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
            product_id,
            (SELECT product.name FROM operating_products product
              WHERE product.id = schedule_rooms.product_id) AS product_label,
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
            product_id,
            (SELECT product.name FROM operating_products product
              WHERE product.id = schedule_rooms.product_id) AS product_label,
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
      return withScheduleEligibility(pool, "exclusive", async (client) => {
        const current = await client.query(
          `
            SELECT slot_index, display_order, name, lark_chat_id, account_names, product_name, product_id, revision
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
        if (patch.productId !== undefined) {
          if (!Number.isSafeInteger(patch.expectedRevision) || patch.expectedRevision < 1) {
            throw Object.assign(new Error("修改品需要当前版本，请刷新后重试"), {status:400, expose:true, code:"STREAMER_INPUT_INVALID"});
          }
          if (Number(currentRoom.revision) !== patch.expectedRevision) throw staleScheduleError();
          await assertProductIdsExist(client, patch.productId === null ? [] : [patch.productId], {allowEmpty:true});
          await assertNoNewProductConflicts(client, {roomId:slotIndex, productId:patch.productId, futureFrom});
        }
        if (patch.productName !== undefined && currentRoom.product_id !== null && currentRoom.product_id !== undefined) {
          throw Object.assign(new Error("请按品 ID 选择，不再单独修改品名称"), {status:400, expose:true, code:"STREAMER_INPUT_INVALID"});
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
              product_id = $4,
              updated_at = NOW(), revision = revision + 1
            WHERE slot_index = $3
            RETURNING slot_index, display_order, name, lark_chat_id, account_names, product_name, revision,
              product_id, (SELECT product.name FROM operating_products product
                WHERE product.id = schedule_rooms.product_id) AS product_label
          `,
          [nextName, nextProductName, slotIndex,
            patch.productId === undefined ? currentRoom.product_id ?? null : patch.productId]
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
            product_id,
            (SELECT product.name FROM operating_products product
              WHERE product.id = schedule_rooms.product_id) AS product_label,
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
      return mutation.executeScheduleMutation({entries: [entry]},
        commands => commands.createEntry(entry));
    },

    async updateEntry(id, entry, expectedRevision = entry.revision) {
      return mutation.executeScheduleMutation({entries: [entry], entryIds: [id]}, async commands => {
        const current = await commands.getEntry(id);
        if (!current || current.cancelled_at) return null;
        return commands.updateEntry(id, {...entry, source: current.source},
          expectedRevision ?? Number(current.revision));
      });
    },

    async correctEntry(id, input) {
      return mutation.executeScheduleMutation({entries: [input.entry], entryIds: [id]}, async commands => {
        const current = await commands.getEntry(id);
        if (!current || current.cancelled_at) return null;
        if (Number(current.revision) !== Number(input.revision)) throw staleScheduleError();
        const result = await commands.correctEntry(id, input);
        if (!result) throw staleScheduleError();
        return result;
      });
    },

    async deleteEntry(id) {
      return mutation.executeScheduleMutation({entryIds: [id]}, async commands => {
        const current = await commands.getEntry(id);
        if (!current || current.cancelled_at) return null;
        // Compatibility deletion never expands into deletion of actual data sheets.
        const removed = await commands.deleteEntry(id, Number(current.revision), {deleteAssociatedSheets: false});
        return removed ? {id: removed.id} : null;
      });
    },

    async applyOperations({updates = [], creates = [], deletes = []} = {}) {
      return mutation.executeScheduleMutation({
        entries: [...updates, ...creates],
        entryIds: [...updates, ...deletes].map(entry => entry.id),
      }, async commands => {
        const updated = [], created = [], deleted = [];
        for (const entry of updates) {
          const current = await commands.getEntry(entry.id);
          const row = current && !current.cancelled_at && await commands.updateEntry(entry.id,
            {...entry, source: current.source}, entry.revision);
          if (!row) throw staleScheduleError();
          updated.push(row);
        }
        for (const entry of deletes) {
          const row = await commands.deleteEntry(entry.id, entry.revision, {deleteAssociatedSheets: false});
          if (!row) throw staleScheduleError();
          deleted.push(row);
        }
        for (const entry of creates) created.push(await commands.createEntry(entry));
        return {updated, created, deleted};
      });
    },

    async replaceGroup(group) {
      const normalized = importGroup(group);
      return mutation.executeScheduleMutation({entries: groupScopes([normalized])},
        async commands => (await commands.replaceGroup(normalized)).rows);
    },

    async replaceGroups(groups) {
      const normalized = groups.map(importGroup);
      return mutation.executeScheduleMutation({entries: groupScopes(normalized)}, async commands => {
        const replaced = [];
        for (const group of normalized) {
          const {rows} = await commands.replaceGroup(group);
          replaced.push({scheduleDate: group.scheduleDate, roomName: group.roomName, rows});
        }
        return replaced;
      });
    },

    async copyDay(sourceDate, targetDate) {
      return copyDates(dateRange(sourceDate, 1), dateRange(targetDate, 1));
    },

    async copyWeek(sourceStart, targetStart) {
      return copyDates(dateRange(sourceStart, 7), dateRange(targetStart, 7));
    },
  };
}


module.exports = {
  createScheduleRepository,
};
