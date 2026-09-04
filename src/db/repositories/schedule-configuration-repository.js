const { withTransaction } = require("./transaction");

function translateLiveAccountNameConflict(error) {
  if (
    error?.code === "23505" &&
    error?.constraint === "live_accounts_active_normalized_name_uidx"
  ) {
    const conflict = new Error("账号名称已存在，请复用现有账号");
    conflict.status = 409;
    conflict.expose = true;
    conflict.code = "LIVE_ACCOUNT_NAME_CONFLICT";
    throw conflict;
  }
  throw error;
}

function createScheduleConfigurationRepository(pool) {
  return {
    async resolveConfirmedRoomAccount({ roomId, accountId = null, accountName = null }) {
      const normalizedRoomId = Number(roomId);
      const normalizedAccountId = Number(accountId);
      const normalizedName = String(accountName || "").trim().toLocaleLowerCase("zh-CN");
      if (!Number.isInteger(normalizedRoomId) || normalizedRoomId <= 0) return null;
      if (!Number.isSafeInteger(normalizedAccountId) && !normalizedName) return null;
      const result = await pool.query(
        `
          SELECT account.*
          FROM schedule_room_accounts AS room_account
          JOIN live_accounts AS account ON account.id = room_account.account_id
          WHERE room_account.room_id = $1
            AND account.status = 'confirmed'
            AND account.merged_into_account_id IS NULL
            AND (
              ($2::bigint IS NOT NULL AND account.id = $2)
              OR ($2::bigint IS NULL AND account.normalized_name = $3)
            )
          ORDER BY account.id
          LIMIT 2
        `,
        [
          normalizedRoomId,
          Number.isSafeInteger(normalizedAccountId) && normalizedAccountId > 0
            ? normalizedAccountId
            : null,
          normalizedName,
        ]
      );
      return result.rows.length === 1 ? result.rows[0] : null;
    },

    async listLiveAccounts() {
      const result = await pool.query(`
        SELECT
          account.id,
          account.display_name,
          account.normalized_name,
          account.status,
          account.source_room_id,
          account.merged_into_account_id,
          account.revision,
          account.created_at,
          account.updated_at,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'slotIndex', room.slot_index,
                'name', room.name
              )
              ORDER BY room.slot_index
            )
            FROM schedule_room_accounts AS room_account
            JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
            WHERE room_account.account_id = account.id
          ), '[]'::jsonb) AS room_refs
        FROM live_accounts AS account
        WHERE account.merged_into_account_id IS NULL
        ORDER BY
          CASE account.status WHEN 'candidate' THEN 0 ELSE 1 END,
          account.display_name,
          account.id
      `);
      return result.rows;
    },

    async createLiveAccount({ displayName, normalizedName, status = "confirmed" }) {
      try {
        const result = await pool.query(
          `
            INSERT INTO live_accounts (
              display_name, normalized_name, status
            )
            VALUES ($1, $2, $3)
            RETURNING *
          `,
          [displayName, normalizedName, status]
        );
        return result.rows[0] || null;
      } catch (error) {
        translateLiveAccountNameConflict(error);
      }
    },

    async updateLiveAccountStatus(id, status) {
      const result = await pool.query(
        `
          UPDATE live_accounts
          SET status = $2, revision = revision + 1, updated_at = NOW()
          WHERE id = $1 AND merged_into_account_id IS NULL
          RETURNING *
        `,
        [id, status]
      );
      return result.rows[0] || null;
    },

    async renameLiveAccount({ accountId, displayName, normalizedName }) {
      try {
        const result = await pool.query(
          `
            UPDATE live_accounts
            SET
              display_name = $2,
              normalized_name = $3,
              revision = revision + 1,
              updated_at = NOW()
            WHERE id = $1
              AND merged_into_account_id IS NULL
            RETURNING *
          `,
          [accountId, displayName, normalizedName]
        );
        return result.rows[0] || null;
      } catch (error) {
        translateLiveAccountNameConflict(error);
      }
    },

    async mergeLiveAccountInto({ sourceAccountId, targetAccountId }) {
      return withTransaction(pool, async (client) => {
        const accounts = await client.query(
          `
            SELECT id, display_name, normalized_name, status, merged_into_account_id
            FROM live_accounts
            WHERE id = ANY($1::bigint[])
            FOR UPDATE
          `,
          [[sourceAccountId, targetAccountId]]
        );
        const source = accounts.rows.find((row) => Number(row.id) === Number(sourceAccountId));
        const target = accounts.rows.find((row) => Number(row.id) === Number(targetAccountId));
        if (
          !source ||
          !target ||
          source.merged_into_account_id ||
          target.merged_into_account_id ||
          source.status !== "candidate" ||
          target.status !== "confirmed"
        ) {
          return null;
        }

        const sourceRooms = await client.query(
          `
            SELECT room_id, sort_order
            FROM schedule_room_accounts
            WHERE account_id = $1
            ORDER BY room_id, sort_order
            FOR UPDATE
          `,
          [sourceAccountId]
        );
        for (const room of sourceRooms.rows) {
          const existing = await client.query(
            `
              SELECT 1
              FROM schedule_room_accounts
              WHERE room_id = $1 AND account_id = $2
              LIMIT 1
            `,
            [room.room_id, targetAccountId]
          );
          if (!existing.rows.length) {
            await client.query(
              `
                INSERT INTO schedule_room_accounts (room_id, account_id, sort_order)
                SELECT $1, $2, COALESCE(MAX(sort_order) + 1, 0)
                FROM schedule_room_accounts
                WHERE room_id = $1
              `,
              [room.room_id, targetAccountId]
            );
          }
        }
        await client.query(
          "DELETE FROM schedule_room_accounts WHERE account_id = $1",
          [sourceAccountId]
        );
        const result = await client.query(
          `
            UPDATE live_accounts
            SET merged_into_account_id = $2, revision = revision + 1, updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [sourceAccountId, targetAccountId]
        );
        return result.rows[0] || null;
      });
    },

    async listScheduleSendConfigs() {
      const result = await pool.query(`
        SELECT
          config.id,
          config.name,
          config.chat_id,
          config.enabled,
          config.revision,
          config.created_at,
          config.updated_at,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'slotIndex', room.slot_index,
                'name', room.name,
                'productName', room.product_name,
                'accountCount', account_counts.count
              )
              ORDER BY room.slot_index
            )
            FROM schedule_send_config_rooms AS config_room
            JOIN schedule_rooms AS room ON room.slot_index = config_room.room_id
            LEFT JOIN LATERAL (
              SELECT COUNT(*)::integer AS count
              FROM schedule_room_accounts
              WHERE room_id = room.slot_index
            ) AS account_counts ON TRUE
            WHERE config_room.config_id = config.id
          ), '[]'::jsonb) AS room_refs
        FROM schedule_send_configs AS config
        ORDER BY config.name, config.id
      `);
      return result.rows;
    },

    async createScheduleSendConfig({ name, chatId, enabled, roomIds }) {
      return withTransaction(pool, async (client) => {
        const created = await client.query(
          `
            INSERT INTO schedule_send_configs (name, chat_id, enabled)
            VALUES ($1, $2, $3)
            RETURNING *
          `,
          [name, chatId, enabled]
        );
        const config = created.rows[0];
        for (const roomId of roomIds) {
          await client.query(
            `
              INSERT INTO schedule_send_config_rooms (config_id, room_id)
              VALUES ($1, $2)
            `,
            [config.id, roomId]
          );
        }
        return config;
      });
    },

    async updateScheduleSendConfig(id, { name, chatId, enabled, roomIds }) {
      return withTransaction(pool, async (client) => {
        const current = await client.query(
          `
            SELECT *
            FROM schedule_send_configs
            WHERE id = $1
            FOR UPDATE
          `,
          [id]
        );
        const existing = current.rows[0];
        if (!existing) return null;
        const updated = await client.query(
          `
            UPDATE schedule_send_configs
            SET
              name = $2,
              chat_id = $3,
              enabled = $4,
              revision = revision + 1,
              updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [
            id,
            name ?? existing.name,
            chatId ?? existing.chat_id,
            enabled ?? existing.enabled,
          ]
        );
        if (roomIds !== undefined) {
          await client.query(
            "DELETE FROM schedule_send_config_rooms WHERE config_id = $1",
            [id]
          );
          for (const roomId of roomIds) {
            await client.query(
              `
                INSERT INTO schedule_send_config_rooms (config_id, room_id)
                VALUES ($1, $2)
              `,
              [id, roomId]
            );
          }
        }
        return updated.rows[0] || null;
      });
    },
  };
}

module.exports = {
  createScheduleConfigurationRepository,
};
