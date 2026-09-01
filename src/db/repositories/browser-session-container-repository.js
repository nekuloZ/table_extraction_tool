const { decideConnectionLease } = require("../../domain/browser-session-device");
const { withTransaction } = require("./transaction");

function createBrowserSessionContainerRepository(pool) {
  async function lockSessionContainers(client, containerIds) {
    const ids = [...new Set(containerIds.map((id) => String(id)))].sort();
    const result = await client.query(
      `
        SELECT *
        FROM browser_session_containers
        WHERE id = ANY($1::text[])
        ORDER BY id
        FOR UPDATE
      `,
      [ids]
    );
    return new Map(result.rows.map((container) => [String(container.id), container]));
  }

  async function listContainerConnectionsForUpdate(client, containerId) {
    const result = await client.query(
      `
        SELECT *
        FROM browser_session_connections
        WHERE container_id = $1
        ORDER BY source_type, room_name, account_name
        FOR UPDATE
      `,
      [containerId]
    );
    return result.rows;
  }

  // A legacy plugin still identifies a connection by source/room/account. Keep
  // that tuple as an alias only: the canonical connection row remains the
  // single mutable owner of browser state and account-target leases.
  async function upsertConnectionAlias(client, {
    sourceType,
    roomName,
    accountName,
    connection,
  }) {
    const connectionId = Number(connection?.connection_id ?? connection?.connectionId);
    if (!Number.isSafeInteger(connectionId) || connectionId <= 0) return;
    const accountId = Number(connection?.account_id ?? connection?.accountId);
    const isCanonical = Number.isSafeInteger(accountId) && accountId > 0;
    await client.query(
      `
        INSERT INTO browser_session_connection_aliases (
          source_type, room_name, account_name, connection_id, legacy_only,
          source_type_snapshot, room_name_snapshot, account_name_snapshot, migrated_at
        )
        VALUES ($1, $2, $3, $4, $5, $1, $2, $3, CASE WHEN $5 THEN NULL ELSE NOW() END)
        ON CONFLICT (source_type, room_name, account_name)
        DO UPDATE SET
          connection_id = EXCLUDED.connection_id,
          legacy_only = EXCLUDED.legacy_only,
          source_type_snapshot = EXCLUDED.source_type_snapshot,
          room_name_snapshot = EXCLUDED.room_name_snapshot,
          account_name_snapshot = EXCLUDED.account_name_snapshot,
          migrated_at = CASE WHEN EXCLUDED.legacy_only THEN NULL ELSE NOW() END
      `,
      [sourceType, roomName, accountName, connectionId, !isCanonical]
    );
  }

  async function claimedWithAlias(client, alias, connection) {
    await upsertConnectionAlias(client, { ...alias, connection });
    return { status: "claimed", connection };
  }

  async function claimConnectionInTransaction(client, {
    sourceType,
    roomName,
    accountName,
    accountId = null,
    containerId,
    deviceId = "",
    reservationToken = "",
  }) {
    const existingResult = await client.query(
      `
        SELECT *
        FROM browser_session_connections
        WHERE source_type = $1
          AND room_name = $2
          AND account_name = $3
        FOR UPDATE
      `,
      [sourceType, roomName, accountName]
    );
    const existing = existingResult.rows[0] || null;
    const normalizedAccountId = Number.isSafeInteger(Number(accountId)) && Number(accountId) > 0
      ? Number(accountId)
      : null;
    if (normalizedAccountId) {
      const accountIdentityResult = await client.query(
        `
          SELECT *
          FROM browser_session_connections
          WHERE source_type = $1
            AND account_id = $2
          FOR UPDATE
        `,
        [sourceType, normalizedAccountId]
      );
      const assigned = accountIdentityResult.rows[0] || null;
      if (assigned && Number(assigned.connection_id) !== Number(existing?.connection_id)) {
        const assignedOwnedByAnotherDevice =
          assigned.owner_device_id && deviceId && assigned.owner_device_id !== deviceId;
        if (
          (assigned.container_id && assigned.container_id !== containerId) ||
          assignedOwnedByAnotherDevice
        ) {
          return { status: "conflict", connection: assigned };
        }
        if (assigned.container_id) {
          // 同一全局账号可被多个直播间引用；浏览器连接仍只有一条账号级身份。
          return claimedWithAlias(client, { sourceType, roomName, accountName }, assigned);
        }
        const claimedAccount = await client.query(
          `
            UPDATE browser_session_connections
            SET container_id = $1,
                owner_device_id = COALESCE(owner_device_id, NULLIF($2, '')),
                rebound_at = NOW(),
                reservation_token = NULL,
                reservation_state = 'none',
                updated_at = NOW()
            WHERE connection_id = $3
            RETURNING *
          `,
          [containerId, deviceId, assigned.connection_id]
        );
        return claimedWithAlias(
          client,
          { sourceType, roomName, accountName },
          claimedAccount.rows[0] || assigned
        );
      }
      if (existing?.account_id && Number(existing.account_id) !== normalizedAccountId) {
        return { status: "conflict", connection: existing };
      }
    }
    const ownedByAnotherDevice =
      existing?.owner_device_id && deviceId && existing.owner_device_id !== deviceId;
    const normalizedReservationToken = String(reservationToken || "").trim();
    if (
      existing &&
      ((existing.container_id && existing.container_id !== containerId) || ownedByAnotherDevice)
    ) {
      return { status: "conflict", connection: existing };
    }

    if (existing?.container_id) {
      if (!normalizedAccountId || Number(existing.account_id) === normalizedAccountId) {
        return claimedWithAlias(client, { sourceType, roomName, accountName }, existing);
      }
      const rebound = await client.query(
        `
          UPDATE browser_session_connections
          SET account_id = $1,
              rebound_at = NOW(),
              updated_at = NOW()
          WHERE connection_id = $2
          RETURNING *
        `,
        [normalizedAccountId, existing.connection_id]
      );
      return claimedWithAlias(
        client,
        { sourceType, roomName, accountName },
        rebound.rows[0] || existing
      );
    }

    const reservationState = String(existing?.reservation_state || "").trim();
    if (["reserved", "cancelled"].includes(reservationState) && !normalizedReservationToken) {
      return { status: "reservation_required", connection: existing };
    }
    if (reservationState === "cancelled") {
      return { status: "reservation_expired", connection: existing };
    }
    if (
      normalizedReservationToken &&
      (!existing || existing.reservation_token !== normalizedReservationToken)
    ) {
      return { status: "reservation_expired", connection: existing };
    }

    if (existing) {
      const refreshed = await client.query(
        `
          UPDATE browser_session_connections
          SET container_id = $4,
            owner_device_id = COALESCE(owner_device_id, NULLIF($5, '')),
            account_id = COALESCE($6::bigint, account_id),
            rebound_at = CASE WHEN $6::bigint IS NULL THEN rebound_at ELSE NOW() END,
            reservation_token = NULL,
            reservation_state = 'none',
            page_url = CASE WHEN container_id IS NULL THEN '' ELSE page_url END,
            page_updated_at = CASE WHEN container_id IS NULL THEN NULL ELSE page_updated_at END,
            updated_at = NOW()
          WHERE source_type = $1
            AND room_name = $2
            AND account_name = $3
          RETURNING *
        `,
        [sourceType, roomName, accountName, containerId, deviceId, normalizedAccountId]
      );
      return claimedWithAlias(
        client,
        { sourceType, roomName, accountName },
        refreshed.rows[0] || existing
      );
    }

    const inserted = await client.query(
      `
        INSERT INTO browser_session_connections (
          source_type, room_name, account_name, account_id, rebound_at, container_id, owner_device_id
        )
        VALUES ($1, $2, $3, $4, CASE WHEN $4::bigint IS NULL THEN NULL ELSE NOW() END, $5, NULLIF($6, ''))
        RETURNING *
      `,
      [sourceType, roomName, accountName, normalizedAccountId, containerId, deviceId]
    );
    return claimedWithAlias(
      client,
      { sourceType, roomName, accountName },
      inserted.rows[0] || null
    );
  }

  return {
    async registerDevice({ id, label, credentialHash }) {
      const result = await pool.query(
        `
          INSERT INTO browser_session_devices (
            id, label, credential_hash, last_seen_at
          )
          VALUES ($1, $2, $3, NOW())
          ON CONFLICT (id)
          DO UPDATE SET
            label = EXCLUDED.label,
            last_seen_at = NOW(),
            updated_at = NOW()
          WHERE browser_session_devices.credential_hash = EXCLUDED.credential_hash
          RETURNING *
        `,
        [id, label, credentialHash]
      );
      return result.rows[0]
        ? { status: "registered", device: result.rows[0] }
        : { status: "credential_conflict", device: null };
    },

    async getDevice(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_devices
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async listDevices() {
      const result = await pool.query(
        `
          SELECT
            device.*,
            COUNT(installation.id)::int AS instance_count,
            COALESCE(
              JSON_AGG(
                JSON_BUILD_OBJECT(
                  'id', installation.id,
                  'container_id', installation.container_id,
                  'container_label', container.label,
                  'container_mode', container.mode,
                  'extension_version', installation.extension_version,
                  'capabilities', installation.capabilities,
                  'last_seen_at', installation.last_seen_at
                )
                ORDER BY installation.last_seen_at DESC
              ) FILTER (WHERE installation.id IS NOT NULL),
              '[]'::json
            ) AS instances
          FROM browser_session_devices device
          LEFT JOIN browser_plugin_installations installation
            ON installation.device_id = device.id
          LEFT JOIN browser_session_containers container
            ON container.id = installation.container_id
          GROUP BY device.id
          ORDER BY device.status, device.updated_at DESC, device.id
        `
      );
      return result.rows;
    },

    async authorizeDevice(id) {
      const result = await pool.query(
        `
          UPDATE browser_session_devices
          SET status = 'authorized',
              authorized_at = COALESCE(authorized_at, NOW()),
              updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async revokeDevice(id) {
      const result = await pool.query(
        `
          UPDATE browser_session_devices
          SET status = 'revoked',
              updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async deleteDevice(id) {
      const result = await pool.query(
        `
          DELETE FROM browser_session_devices
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async mergeLegacyDeviceIntoWorkstation({ legacyDeviceId, workstationId }) {
      if (legacyDeviceId === workstationId) {
        const current = await pool.query(
          "SELECT * FROM browser_session_devices WHERE id = $1 LIMIT 1",
          [workstationId]
        );
        return current.rows[0] || null;
      }
      return withTransaction(pool, async (client) => {
        const legacyResult = await client.query(
          `
            SELECT *
            FROM browser_session_devices
            WHERE id = $1
            FOR UPDATE
          `,
          [legacyDeviceId]
        );
        const legacy = legacyResult.rows[0];
        if (!legacy) {
          const current = await client.query(
            "SELECT * FROM browser_session_devices WHERE id = $1 LIMIT 1",
            [workstationId]
          );
          return current.rows[0] || null;
        }

        const workstationResult = await client.query(
          `
            UPDATE browser_session_devices
            SET status = CASE
                  WHEN status = 'authorized' OR $2 = 'authorized' THEN 'authorized'
                  ELSE status
                END,
                authorized_at = CASE
                  WHEN status = 'authorized' OR $2 = 'authorized'
                    THEN COALESCE(authorized_at, $3::timestamptz, NOW())
                  ELSE authorized_at
                END,
                updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [workstationId, legacy.status, legacy.authorized_at || null]
        );
        await client.query(
          "UPDATE browser_session_connections SET owner_device_id = $2 WHERE owner_device_id = $1",
          [legacyDeviceId, workstationId]
        );
        await client.query(
          "UPDATE browser_session_connection_leases SET device_id = $2 WHERE device_id = $1",
          [legacyDeviceId, workstationId]
        );
        await client.query(
          "UPDATE browser_plugin_installations SET device_id = $2 WHERE device_id = $1",
          [legacyDeviceId, workstationId]
        );
        await client.query(
          "DELETE FROM browser_session_devices WHERE id = $1",
          [legacyDeviceId]
        );
        return workstationResult.rows[0] || null;
      });
    },

    async registerInstallation({ container, installation }) {
      const savedContainer = await pool.query(
        `
          INSERT INTO browser_session_containers (id, label, mode)
          VALUES ($1, $2, $3)
          ON CONFLICT (id)
          DO UPDATE SET
            label = EXCLUDED.label,
            mode = EXCLUDED.mode,
            updated_at = NOW()
          RETURNING *
        `,
        [container.id, container.label, container.mode]
      );
      const savedInstallation = await pool.query(
        `
          INSERT INTO browser_plugin_installations (
            id, container_id, device_id, extension_version, capabilities,
            capabilities_reported_at, last_seen_at
          )
          VALUES ($1, $2, NULLIF($3, ''), $4, $5::jsonb, NOW(), NOW())
          ON CONFLICT (id)
          DO UPDATE SET
            container_id = EXCLUDED.container_id,
            device_id = COALESCE(EXCLUDED.device_id, browser_plugin_installations.device_id),
            extension_version = EXCLUDED.extension_version,
            capabilities = EXCLUDED.capabilities,
            capabilities_reported_at = NOW(),
            last_seen_at = NOW(),
            updated_at = NOW()
          RETURNING *
        `,
        [
          installation.id,
          installation.containerId,
          installation.deviceId || "",
          installation.extensionVersion,
          JSON.stringify(installation.capabilities || []),
        ]
      );
      return {
        container: savedContainer.rows[0] || null,
        installation: savedInstallation.rows[0] || null,
      };
    },

    // 终端投影只登记本机容器，不创建插件安装实例。插件何时加载不影响
    // 容器的远端身份，避免把 installationId 误当成会话主键。
    async upsertTerminalContainer(container) {
      const result = await pool.query(
        `
          INSERT INTO browser_session_containers (id, label, mode)
          VALUES ($1, $2, $3)
          ON CONFLICT (id)
          DO UPDATE SET
            label = EXCLUDED.label,
            mode = EXCLUDED.mode,
            updated_at = NOW()
          RETURNING *
        `,
        [container.id, container.label, container.mode]
      );
      return result.rows[0] || null;
    },

    async touchInstallation(id) {
      const result = await pool.query(
        `
          UPDATE browser_plugin_installations
          SET last_seen_at = NOW(),
              updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async touchDevice(id) {
      const result = await pool.query(
        `
          UPDATE browser_session_devices
          SET last_seen_at = NOW(),
              updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async getContainer(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_containers
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async getInstallation(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_plugin_installations
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async getConnection({ sourceType, roomName, accountName }) {
      const aliased = await pool.query(
        `
          SELECT
            connection.*,
            alias.legacy_only AS alias_legacy_only,
            alias.source_type AS alias_source_type,
            alias.room_name AS alias_room_name,
            alias.account_name AS alias_account_name
          FROM browser_session_connection_aliases AS alias
          JOIN browser_session_connections AS connection
            ON connection.connection_id = alias.connection_id
          WHERE alias.source_type = $1
            AND alias.room_name = $2
            AND alias.account_name = $3
          LIMIT 1
        `,
        [sourceType, roomName, accountName]
      );
      if (aliased.rows[0]) return aliased.rows[0];
      // Rows created before the alias migration remain readable while the
      // migration transaction initializes their aliases.
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_connections
          WHERE source_type = $1
            AND room_name = $2
            AND account_name = $3
          LIMIT 1
        `,
        [sourceType, roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async getConnectionAlias({ sourceType, roomName, accountName }) {
      const result = await pool.query(
        `
          SELECT alias.*, connection.source_type AS connection_source_type,
            connection.room_name AS connection_room_name,
            connection.account_name AS connection_account_name,
            connection.account_id, connection.container_id, connection.owner_device_id
          FROM browser_session_connection_aliases AS alias
          JOIN browser_session_connections AS connection
            ON connection.connection_id = alias.connection_id
          WHERE alias.source_type = $1
            AND alias.room_name = $2
            AND alias.account_name = $3
          LIMIT 1
        `,
        [sourceType, roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async getConnectionById(connectionId) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_connections
          WHERE connection_id = $1
          LIMIT 1
        `,
        [connectionId]
      );
      return result.rows[0] || null;
    },

    async getAccountTargetRollout() {
      const result = await pool.query(
        `
          SELECT enabled, enabled_at, updated_at
          FROM browser_session_account_target_rollout
          WHERE singleton = TRUE
          LIMIT 1
        `
      );
      return result.rows[0] || { enabled: false, enabled_at: null, updated_at: null };
    },

    async setAccountTargetRolloutEnabled(enabled) {
      const result = await pool.query(
        `
          INSERT INTO browser_session_account_target_rollout (singleton, enabled, enabled_at)
          VALUES (TRUE, $1, CASE WHEN $1 THEN NOW() ELSE NULL END)
          ON CONFLICT (singleton)
          DO UPDATE SET
            enabled = EXCLUDED.enabled,
            enabled_at = CASE WHEN EXCLUDED.enabled THEN NOW() ELSE NULL END,
            updated_at = NOW()
          RETURNING *
        `,
        [Boolean(enabled)]
      );
      return result.rows[0] || null;
    },

    async listAccountTargetDevices() {
      const result = await pool.query(
        `
          SELECT
            device.id AS device_id,
            installation.id AS installation_id,
            installation.capabilities,
            installation.capabilities_reported_at,
            connection.connection_id,
            connection.account_id,
            connection.rebound_at,
            connection.account_target_smoke_at
          FROM browser_session_devices AS device
          JOIN browser_plugin_installations AS installation
            ON installation.device_id = device.id
          LEFT JOIN browser_session_connections AS connection
            ON connection.owner_device_id = device.id
          WHERE device.status = 'authorized'
          ORDER BY device.id, installation.last_seen_at DESC, connection.updated_at DESC NULLS LAST
        `
      );
      return result.rows;
    },

    async markAccountTargetSmoke({ connectionId, deviceId }) {
      const result = await pool.query(
        `
          UPDATE browser_session_connections
          SET account_target_smoke_at = NOW(), updated_at = NOW()
          WHERE connection_id = $1
            AND owner_device_id = $2
            AND account_id IS NOT NULL
          RETURNING *
        `,
        [connectionId, deviceId]
      );
      return result.rows[0] || null;
    },

    async listConnections() {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            container.label AS container_label,
            container.mode AS container_mode,
            COALESCE((
              SELECT array_agg(room.name ORDER BY room.slot_index)
              FROM schedule_room_accounts AS room_account
              JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
              WHERE room_account.account_id = connection.account_id
            ), ARRAY[]::text[]) AS available_room_names
          FROM browser_session_connections AS connection
          LEFT JOIN browser_session_containers AS container
            ON container.id = connection.container_id
          ORDER BY connection.updated_at DESC, connection.source_type, connection.room_name, connection.account_name
        `
      );
      return result.rows;
    },

    async getConnectionIdentityAudit() {
      const result = await pool.query(
        `
          SELECT
            COUNT(*)::int AS total,
            COUNT(connection_id)::int AS assigned,
            COUNT(DISTINCT connection_id)::int AS unique_ids
          FROM browser_session_connections
        `
      );
      return result.rows[0] || { total: 0, assigned: 0, unique_ids: 0 };
    },

    async listConnectionsByDevice(deviceId) {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            container.label AS container_label,
            container.mode AS container_mode,
            COALESCE((
              SELECT array_agg(room.name ORDER BY room.slot_index)
              FROM schedule_room_accounts AS room_account
              JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
              WHERE room_account.account_id = connection.account_id
            ), ARRAY[]::text[]) AS available_room_names
          FROM browser_session_connections AS connection
          LEFT JOIN browser_session_containers AS container
            ON container.id = connection.container_id
          WHERE connection.owner_device_id = $1
          ORDER BY connection.updated_at DESC, connection.source_type, connection.room_name, connection.account_name
        `,
        [deviceId]
      );
      return result.rows;
    },

    async listConnectionsByContainer(containerId) {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            COALESCE((
              SELECT array_agg(room.name ORDER BY room.slot_index)
              FROM schedule_room_accounts AS room_account
              JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
              WHERE room_account.account_id = connection.account_id
            ), ARRAY[]::text[]) AS available_room_names
          FROM browser_session_connections AS connection
          WHERE container_id = $1
          ORDER BY updated_at DESC, source_type, room_name, account_name
        `,
        [containerId]
      );
      return result.rows;
    },

    async deleteConnection({ sourceType, roomName, accountName }) {
      const result = await pool.query(
        `
          DELETE FROM browser_session_connections
          WHERE source_type = $1
            AND room_name = $2
            AND account_name = $3
          RETURNING *
        `,
        [sourceType, roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async deleteCanonicalConnection({ connectionId }) {
      return withTransaction(pool, async (client) => {
        const connectionResult = await client.query(
          `SELECT * FROM browser_session_connections WHERE connection_id = $1 FOR UPDATE`,
          [connectionId]
        );
        const connection = connectionResult.rows[0] || null;
        if (!connection) return { status: "absent", connection: null };
        const aliases = await client.query(
          `SELECT COUNT(*)::int AS count FROM browser_session_connection_aliases WHERE connection_id = $1`,
          [connectionId]
        );
        const accountId = Number(connection.account_id);
        const usage = Number.isSafeInteger(accountId) && accountId > 0
          ? await client.query(
            `
              SELECT
                (SELECT COUNT(*)::int FROM schedule_entries WHERE account_id = $1 AND cancelled_at IS NULL) AS schedule_count,
                (SELECT COUNT(*)::int FROM live_data_sheets WHERE account_id = $1) AS sheet_count
            `,
            [accountId]
          )
          : { rows: [{ schedule_count: 0, sheet_count: 0 }] };
        const aliasCount = Number(aliases.rows[0]?.count) || 0;
        const scheduleCount = Number(usage.rows[0]?.schedule_count) || 0;
        const sheetCount = Number(usage.rows[0]?.sheet_count) || 0;
        if (aliasCount || scheduleCount || sheetCount) {
          return {
            status: "blocked",
            connection,
            usage: { aliasCount, scheduleCount, sheetCount },
          };
        }
        const deleted = await client.query(
          `DELETE FROM browser_session_connections WHERE connection_id = $1 RETURNING *`,
          [connectionId]
        );
        return { status: deleted.rows[0] ? "deleted" : "absent", connection: deleted.rows[0] || null };
      });
    },

    async reserveConnection({ sourceType, roomName, accountName, deviceId, reservationToken }) {
      return withTransaction(pool, async (client) => {
        const existingResult = await client.query(
          `
            SELECT *
            FROM browser_session_connections
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
            FOR UPDATE
          `,
          [sourceType, roomName, accountName]
        );
        const existing = existingResult.rows[0] || null;
        if (existing?.container_id) {
          return { status: "conflict", reason: "already_bound", connection: existing };
        }
        if (existing?.owner_device_id && existing.owner_device_id !== deviceId) {
          return { status: "conflict", reason: "owned_by_another_device", connection: existing };
        }
        if (existing) {
          const reserved = await client.query(
            `
              UPDATE browser_session_connections
              SET owner_device_id = $4,
                reservation_token = $5,
                reservation_state = 'reserved',
                updated_at = NOW()
              WHERE source_type = $1
                AND room_name = $2
                AND account_name = $3
              RETURNING *
            `,
            [sourceType, roomName, accountName, deviceId, reservationToken]
          );
          return { status: "reserved", connection: reserved.rows[0] || existing };
        }

        const inserted = await client.query(
          `
            INSERT INTO browser_session_connections (
              source_type, room_name, account_name, container_id, owner_device_id, reservation_token
            )
            VALUES ($1, $2, $3, NULL, $4, $5)
            RETURNING *
          `,
          [sourceType, roomName, accountName, deviceId, reservationToken]
        );
        return { status: "reserved", connection: inserted.rows[0] || null };
      });
    },

    async cancelConnectionReservation({
      sourceType,
      roomName,
      accountName,
      deviceId,
      reservationToken = "",
    }) {
      return withTransaction(pool, async (client) => {
        const existingResult = await client.query(
          `
            SELECT *
            FROM browser_session_connections
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
            FOR UPDATE
          `,
          [sourceType, roomName, accountName]
        );
        const existing = existingResult.rows[0] || null;
        if (!existing) return { status: "absent", connection: null };
        if (existing.container_id) return { status: "bound", connection: existing };
        if (existing.owner_device_id && existing.owner_device_id !== deviceId) {
          return { status: "owned_by_another_device", connection: existing };
        }
        if (!existing.owner_device_id) {
          return { status: "not_reserved", connection: existing };
        }
        const normalizedReservationToken = String(reservationToken || "").trim();
        const reservationState = String(existing.reservation_state || "").trim();
        if (reservationState === "reserved" && !normalizedReservationToken) {
          return { status: "reservation_token_required", connection: existing };
        }
        if (
          normalizedReservationToken &&
          String(existing.reservation_token || "").trim() !== normalizedReservationToken
        ) {
          return { status: "stale_reservation", connection: existing };
        }
        const cancelled = await client.query(
          `
            UPDATE browser_session_connections
            SET owner_device_id = NULL,
              reservation_token = NULL,
              reservation_state = 'cancelled',
              updated_at = NOW()
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
              AND owner_device_id = $4
              AND container_id IS NULL
            RETURNING *
          `,
          [sourceType, roomName, accountName, deviceId]
        );
        return cancelled.rows[0]
          ? { status: "cancelled", connection: cancelled.rows[0] }
          : { status: "absent", connection: null };
      });
    },

    async claimConnection({
      sourceType,
      roomName,
      accountName,
      accountId = null,
      containerId,
      deviceId = "",
      reservationToken = "",
    }) {
      return withTransaction(pool, (client) =>
        claimConnectionInTransaction(client, {
          sourceType,
          roomName,
          accountName,
          accountId,
          containerId,
          deviceId,
          reservationToken,
        })
      );
    },

    async claimConnectionWithBindingPolicy({
      sourceType,
      roomName,
      accountName,
      accountId = null,
      containerId,
      deviceId = "",
      reservationToken = "",
      validateBinding,
    }) {
      return withTransaction(pool, async (client) => {
        const containers = await lockSessionContainers(client, [containerId]);
        const container = containers.get(String(containerId));
        if (!container) return { status: "container_missing", connection: null };

        const existingConnections = await listContainerConnectionsForUpdate(client, containerId);
        const decision = validateBinding({ container, existingConnections });
        if (!decision?.ok) {
          return {
            status: "policy_conflict",
            policyCode: decision?.code || "connection_binding_not_allowed",
            connection: null,
          };
        }
        return claimConnectionInTransaction(client, {
          sourceType,
          roomName,
          accountName,
          accountId,
          containerId,
          deviceId,
          reservationToken,
        });
      });
    },

    async getConnectionLease({ sourceType, roomName, accountName }) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_connection_leases
          WHERE source_type = $1
            AND room_name = $2
            AND account_name = $3
          LIMIT 1
        `,
        [sourceType, roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async getConnectionLeaseV2({ connectionId }) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_connection_leases_v2
          WHERE connection_id = $1
          LIMIT 1
        `,
        [connectionId]
      );
      return result.rows[0] || null;
    },

    async acquireConnectionLease({ connection, deviceId, now, ttlMs }) {
      const { sourceType, roomName, accountName } = connection;
      return withTransaction(pool, async (client) => {
        const existingResult = await client.query(
          `
            SELECT *
            FROM browser_session_connection_leases
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
            FOR UPDATE
          `,
          [sourceType, roomName, accountName]
        );
        const decision = decideConnectionLease({
          existing: existingResult.rows[0] || null,
          deviceId,
          now,
          ttlMs,
        });
        if (decision.status === "conflict") {
          return { status: "conflict", expiresAt: decision.expiresAt };
        }
        const result = await client.query(
          `
            INSERT INTO browser_session_connection_leases (
              source_type, room_name, account_name, device_id, expires_at
            )
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (source_type, room_name, account_name)
            DO UPDATE SET
              device_id = EXCLUDED.device_id,
              expires_at = EXCLUDED.expires_at,
              updated_at = NOW()
            RETURNING *
          `,
          [sourceType, roomName, accountName, deviceId, decision.expiresAt]
        );
        return { status: decision.status, lease: result.rows[0] || null };
      });
    },

    async acquireCanonicalConnectionLease({ connectionId, deviceId, now, ttlMs }) {
      return withTransaction(pool, async (client) => {
        const existingResult = await client.query(
          `
            SELECT *
            FROM browser_session_connection_leases_v2
            WHERE connection_id = $1
            FOR UPDATE
          `,
          [connectionId]
        );
        const decision = decideConnectionLease({
          existing: existingResult.rows[0] || null,
          deviceId,
          now,
          ttlMs,
        });
        if (decision.status === "conflict") {
          return { status: "conflict", expiresAt: decision.expiresAt };
        }
        const result = await client.query(
          `
            INSERT INTO browser_session_connection_leases_v2 (
              connection_id, device_id, expires_at
            )
            VALUES ($1, $2, $3)
            ON CONFLICT (connection_id)
            DO UPDATE SET
              device_id = EXCLUDED.device_id,
              expires_at = EXCLUDED.expires_at,
              updated_at = NOW()
            RETURNING *
          `,
          [connectionId, deviceId, decision.expiresAt]
        );
        return { status: decision.status, lease: result.rows[0] || null };
      });
    },

    async updateConnectionPage({
      sourceType,
      roomName,
      accountName,
      containerId,
      pageUrl,
      deviceId = "",
    }) {
      return withTransaction(pool, async (client) => {
        const result = await client.query(
          `
            UPDATE browser_session_connections
            SET page_url = $5,
                page_updated_at = NOW(),
                updated_at = NOW()
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
              AND container_id = $4
              AND (NULLIF($6, '') IS NULL OR owner_device_id = $6)
            RETURNING *
          `,
          [sourceType, roomName, accountName, containerId, pageUrl, deviceId]
        );
        return result.rows[0] || null;
      });
    },

    async migrateConnection({
      sourceType,
      roomName,
      accountName,
      containerId,
      targetContainerId,
      deviceId = "",
    }) {
      return withTransaction(pool, async (client) => {
        const result = await client.query(
          `
            UPDATE browser_session_connections
            SET container_id = $5,
                updated_at = NOW()
            WHERE source_type = $1
              AND room_name = $2
                AND account_name = $3
                AND container_id = $4
                AND (NULLIF($6, '') IS NULL OR owner_device_id = $6)
            RETURNING *
          `,
          [sourceType, roomName, accountName, containerId, targetContainerId, deviceId]
        );
        return result.rows[0] || null;
      });
    },
    async migrateConnectionWithBindingPolicy({
      sourceType,
      roomName,
      accountName,
      containerId,
      targetContainerId,
      deviceId = "",
      validateBinding,
    }) {
      return withTransaction(pool, async (client) => {
        const containers = await lockSessionContainers(client, [containerId, targetContainerId]);
        const targetContainer = containers.get(String(targetContainerId));
        if (!targetContainer) {
          return { status: "target_container_missing", connection: null, targetContainer: null };
        }

        const existingResult = await client.query(
          `
            SELECT *
            FROM browser_session_connections
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
            FOR UPDATE
          `,
          [sourceType, roomName, accountName]
        );
        const existing = existingResult.rows[0] || null;
        const ownerDeviceId = String(existing?.owner_device_id || "");
        if (
          !existing ||
          existing.container_id !== containerId ||
          (deviceId && ownerDeviceId !== deviceId)
        ) {
          return {
            status: "not_owned",
            reason: ownerDeviceId && ownerDeviceId !== deviceId
              ? "owned_by_another_device"
              : "container_mismatch",
            connection: existing,
            targetContainer,
          };
        }

        const existingConnections = await listContainerConnectionsForUpdate(client, targetContainerId);
        const decision = validateBinding({ container: targetContainer, existingConnections });
        if (!decision?.ok) {
          return {
            status: "policy_conflict",
            policyCode: decision?.code || "connection_binding_not_allowed",
            connection: null,
            targetContainer,
          };
        }

        const result = await client.query(
          `
            UPDATE browser_session_connections
            SET container_id = $5,
                updated_at = NOW()
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
              AND container_id = $4
              AND (NULLIF($6, '') IS NULL OR owner_device_id = $6)
            RETURNING *
          `,
          [sourceType, roomName, accountName, containerId, targetContainerId, deviceId]
        );
        const connection = result.rows[0] || null;
        return connection
          ? { status: "migrated", connection, targetContainer }
          : { status: "not_owned", reason: "container_mismatch", connection: null, targetContainer };
      });
    },
    async unbindConnection({ sourceType, roomName, accountName, containerId, deviceId = "" }) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `
            DELETE FROM browser_session_connection_leases
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
          `,
          [sourceType, roomName, accountName]
        );
        const result = await client.query(
          `
            UPDATE browser_session_connections
            SET container_id = NULL,
                owner_device_id = NULL,
                page_url = '',
                page_updated_at = NULL,
                updated_at = NOW()
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
              AND container_id = $4
              AND (NULLIF($5, '') IS NULL OR owner_device_id = $5)
            RETURNING *
          `,
          [sourceType, roomName, accountName, containerId, deviceId]
        );
        return result.rows[0] || null;
      });
    },

    async recordUploadAttempt(input = {}) {
      const result = await pool.query(
        `
          INSERT INTO browser_session_upload_attempts (
            installation_id, device_id, executor_instance_id, profile_id,
            room_name, account_name, schedule_entry_id, trigger_type,
            status, failure_node, error_message, extension_version,
            attempted_at, details, connection_id, account_id,
            target_sheet_id, target_revision, match_basis, selection_mode, captured_at
          )
          VALUES (
            $1, $2, $3, $4,
            $5, $6, $7, $8,
            $9, $10, $11, $12,
            $13, $14::jsonb, $15, $16,
            $17, $18, $19, $20, $21
          )
          RETURNING *
        `,
        [
          input.installationId,
          input.deviceId,
          input.executorInstanceId,
          input.profileId,
          input.roomName,
          input.accountName,
          input.scheduleEntryId,
          input.triggerType,
          input.status,
          input.failureNode,
          input.errorMessage,
          input.extensionVersion,
          input.attemptedAt,
          JSON.stringify(input.details || {}),
          input.connectionId || null,
          input.accountId || null,
          input.targetSheetId || null,
          input.targetRevision ?? null,
          input.matchBasis || null,
          input.selectionMode || null,
          input.capturedAt || null,
        ]
      );
      return result.rows[0] || null;
    },

    async listUploadAttempts(limit = 100) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_upload_attempts
          ORDER BY attempted_at DESC, id DESC
          LIMIT $1
        `,
        [Math.max(1, Math.min(500, Number(limit) || 100))]
      );
      return result.rows;
    },
  };
}

module.exports = {
  createBrowserSessionContainerRepository,
};
