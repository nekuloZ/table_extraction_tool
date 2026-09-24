const { decideConnectionLease } = require("../../domain/browser-session-device");
const { usesSharedCaptureBinding } = require("../../domain/browser-session-container");
const { withTransaction } = require("./transaction");

function createBrowserSessionContainerRepository(pool) {
  const PENDING_CAPTURE_STATES = ["captured", "resolving", "auto_targeted", "manual_pending", "uploading"];

  function connectionLifecycle(row) {
    return String(row?.lifecycle_state || row?.lifecycleState || "active").trim() || "active";
  }

  function identityMigrationPreviewRevision(row) {
    const updatedAt = row?.updated_at || row?.updatedAt || "";
    return [
      Number(row?.connection_id ?? row?.connectionId) || 0,
      String(row?.source_type || row?.sourceType || ""),
      Number(row?.account_id ?? row?.accountId) || 0,
      connectionLifecycle(row),
      String(row?.container_id || row?.containerId || ""),
      String(row?.owner_device_id || row?.ownerDeviceId || ""),
      String(updatedAt),
    ].join(":");
  }

  function hasActiveLease(lease, now) {
    const expiresAt = new Date(lease?.expires_at || lease?.expiresAt || "");
    return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > new Date(now).getTime();
  }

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
    const bindings = await client.query(`
      SELECT connection.*, binding.container_id AS binding_container_id,
             binding.device_id AS binding_device_id
      FROM browser_session_connection_bindings AS binding
      JOIN browser_session_connections AS connection
        ON connection.connection_id = binding.connection_id
      WHERE binding.container_id = $1
      ORDER BY connection.source_type, connection.connection_id
      FOR UPDATE OF binding, connection
    `, [containerId]);
    const rows = new Map(result.rows.map((row) => [Number(row.connection_id), row]));
    for (const row of bindings.rows) {
      rows.set(Number(row.connection_id), {
        ...row,
        container_id: row.binding_container_id,
        owner_device_id: row.binding_device_id,
      });
    }
    return [...rows.values()];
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
    if (usesSharedCaptureBinding(connection?.source_type)) {
      if (!connection?.connection_id || !connection?.container_id || !connection?.owner_device_id) {
        throw new Error("采集连接缺少可登记的会话归属");
      }
      const binding = await client.query(`
        INSERT INTO browser_session_connection_bindings
          (connection_id, container_id, device_id, source_type, page_url, page_updated_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (connection_id, container_id) DO UPDATE
          SET updated_at = NOW()
          WHERE browser_session_connection_bindings.device_id = EXCLUDED.device_id
        RETURNING connection_id
      `, [connection.connection_id, connection.container_id, connection.owner_device_id,
        connection.source_type, String(connection.page_url || ""), connection.page_updated_at || null]);
      if (!binding.rows[0]) throw new Error("采集连接与现有会话绑定冲突");
    }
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
    if (existing && connectionLifecycle(existing) !== "active") {
      return { status: "rebind_required", connection: existing };
    }
    if (!existing?.container_id && existing?.reservation_state === "cancelled") {
      return { status: "reservation_required", connection: existing };
    }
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
      if (assigned && connectionLifecycle(assigned) !== "active") {
        return { status: "rebind_required", connection: assigned };
      }
      if (!assigned?.container_id && assigned?.reservation_state === "cancelled") {
        return { status: "reservation_required", connection: assigned };
      }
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
    async listBindingCatalog({ deviceId, credentialHash }) {
      // One statement rechecks authorization and reads only selection metadata.
      // LEFT JOIN retains an authorized empty catalog, distinct from a revoked device.
      const result = await pool.query(`
        SELECT account.id AS account_id, account.display_name,
               room.slot_index AS room_id, room.name AS room_name
        FROM browser_session_devices AS device
        LEFT JOIN live_accounts AS account
          ON account.status = 'confirmed' AND account.merged_into_account_id IS NULL
        LEFT JOIN schedule_room_accounts AS link ON link.account_id = account.id
        LEFT JOIN schedule_rooms AS room ON room.slot_index = link.room_id
        WHERE device.id = $1 AND device.credential_hash = $2 AND device.status = 'authorized'
        ORDER BY account.display_name, account.id, room.slot_index
      `, [deviceId, credentialHash]);
      return result.rows.length ? result.rows : null;
    },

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

    // One transaction owns proof validation, registration and legacy migration.
    async registerAuthenticatedInstallation({ container, installation, device, previousCredentialHash = "" }) {
      const reject = (status) => {
        throw Object.assign(new Error("Registration rejected"), { registrationStatus: status });
      };
      try {
        return await withTransaction(pool, async (client) => {
          // Row locks alone do not serialize registrations of an installation/device not yet created.
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            ["browser-registration:installation:" + installation.id]);
          for (const id of [...new Set([installation.id, device.id])].sort()) {
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
              ["browser-registration:device:" + id]);
          }
          const previous = (await client.query(
            "SELECT * FROM browser_plugin_installations WHERE id = $1 FOR UPDATE", [installation.id]
          )).rows[0];
          const oldId = previous?.device_id;
          const migrating = Boolean(previous && oldId !== device.id);
          // Pairing legitimately changes container_id without creating a new installation.
          // The stored device binding must still be proved; container IDs are not credentials.
          if (previous && (!oldId || (migrating && oldId !== installation.id))) {
            reject("ownership_conflict");
          }
          const devices = (await client.query(
            "SELECT * FROM browser_session_devices WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE",
            [[installation.id, device.id]]
          )).rows;
          const target = devices.find(row => row.id === device.id);
          const legacy = migrating ? devices.find(row => row.id === oldId) : null;
          if (target && target.credential_hash !== device.credentialHash) reject("credential_conflict");
          if (target?.status === "revoked" || legacy?.status === "revoked") reject("device_revoked");
          if (migrating) {
            if (!legacy || !previousCredentialHash || legacy.credential_hash !== previousCredentialHash) {
              reject("migration_proof_required");
            }
            // These domains have their own device/attempt contracts; do not silently move them.
            const dependencies = await client.query(
              "SELECT EXISTS(SELECT 1 FROM competitor_collection_sessions WHERE owner_device_id = $1) " +
              "OR EXISTS(SELECT 1 FROM competitor_watch_targets WHERE device_id = $1) " +
              "OR EXISTS(SELECT 1 FROM plugin_capture_contexts WHERE device_id = $1 " +
              "AND state IN ('captured','resolving','auto_targeted','manual_pending','uploading')) AS blocked",
              [oldId]
            );
            if (dependencies.rows[0].blocked) reject("migration_requires_review");
          }
          // Reuse existing SQL on the transaction client; no nested transaction or pool writes.
          const scoped = createBrowserSessionContainerRepository(client);
          const registered = await scoped.registerDevice(device);
          if (registered.status === "credential_conflict") reject("credential_conflict");
          if (registered.device.status === "revoked") reject("device_revoked");
          let savedDevice = registered.device;
          const saved = await scoped.registerInstallation({ container, installation: {
            ...installation, deviceId: device.id,
          } });
          if (migrating) {
            if (legacy.status === "authorized" && savedDevice.status === "pending") {
              savedDevice = (await client.query(
                "UPDATE browser_session_devices SET status = 'authorized', " +
                "authorized_at = COALESCE(authorized_at, $2::timestamptz, NOW()), updated_at = NOW() " +
                "WHERE id = $1 AND status = 'pending' RETURNING *",
                [device.id, legacy.authorized_at || null]
              )).rows[0];
            }
            await client.query("UPDATE browser_session_connections SET owner_device_id = $2 WHERE owner_device_id = $1", [oldId, device.id]);
            await client.query("UPDATE browser_session_connection_leases SET device_id = $2 WHERE device_id = $1", [oldId, device.id]);
            await client.query("UPDATE browser_session_connection_leases_v2 SET device_id = $2 WHERE device_id = $1", [oldId, device.id]);
            await client.query("UPDATE browser_plugin_installations SET device_id = $2 WHERE device_id = $1", [oldId, device.id]);
            // Keep historical FK attribution; deleting this row would erase or break references.
            await client.query("UPDATE browser_session_devices SET status = 'revoked', updated_at = NOW() WHERE id = $1", [oldId]);
          }
          return { status: "registered", ...saved, device: savedDevice };
        });
      } catch (error) {
        if (error.registrationStatus) return { status: error.registrationStatus };
        throw error;
      }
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

    async getConnectionBinding({ connectionId, containerId, deviceId = "" }) {
      const result = await pool.query(`
        SELECT connection.*, connection.container_id AS canonical_container_id,
               binding.container_id AS binding_container_id,
               binding.device_id AS binding_device_id,
               binding.page_url AS binding_page_url,
               binding.page_updated_at AS binding_page_updated_at,
               container.label AS container_label, container.mode AS container_mode,
               account.display_name AS account_display_name
        FROM browser_session_connection_bindings AS binding
        JOIN browser_session_connections AS connection
          ON connection.connection_id = binding.connection_id
        JOIN browser_session_containers AS container ON container.id = binding.container_id
        LEFT JOIN live_accounts AS account ON account.id = connection.account_id
        WHERE binding.connection_id = $1 AND binding.container_id = $2
          AND (NULLIF($3, '') IS NULL OR binding.device_id = $3)
        LIMIT 1
      `, [connectionId, containerId, deviceId]);
      const row = result.rows[0];
      return row ? {
        ...row,
        container_id: row.binding_container_id,
        owner_device_id: row.binding_device_id,
        page_url: row.binding_page_url,
        page_updated_at: row.binding_page_updated_at,
      } : null;
    },

    async listConnectionBindingsByDevice(deviceId) {
      const bound = await pool.query(`
        SELECT connection.*, connection.container_id AS canonical_container_id,
               binding.container_id AS binding_container_id,
               binding.device_id AS binding_device_id,
               binding.page_url AS binding_page_url,
               binding.page_updated_at AS binding_page_updated_at,
               lease.device_id AS lease_device_id,
               lease.container_id AS lease_container_id,
               lease.expires_at AS lease_expires_at,
               lease_device.label AS lease_device_label,
               lease_container.label AS lease_container_label,
               container.label AS container_label, container.mode AS container_mode,
               account.display_name AS account_display_name
        FROM browser_session_connection_bindings AS binding
        JOIN browser_session_connections AS connection
          ON connection.connection_id = binding.connection_id
        JOIN browser_session_containers AS container ON container.id = binding.container_id
        LEFT JOIN live_accounts AS account ON account.id = connection.account_id
        LEFT JOIN browser_session_connection_leases_v2 AS lease
          ON lease.connection_id = connection.connection_id
        LEFT JOIN browser_session_devices AS lease_device ON lease_device.id = lease.device_id
        LEFT JOIN browser_session_containers AS lease_container ON lease_container.id = lease.container_id
        WHERE binding.device_id = $1
          AND COALESCE(connection.lifecycle_state, 'active') = 'active'
        ORDER BY binding.updated_at DESC, connection.connection_id
      `, [deviceId]);
      const boundRows = bound.rows.map((row) => ({
        ...row,
        container_id: row.binding_container_id,
        owner_device_id: row.binding_device_id,
        page_url: row.binding_page_url,
        page_updated_at: row.binding_page_updated_at,
      }));
      const pending = await pool.query(`
        SELECT connection.*
        FROM browser_session_connections AS connection
        WHERE connection.owner_device_id = $1
          AND (connection.container_id IS NULL OR connection.source_type NOT IN ('compass', 'qianchuan'))
          AND COALESCE(connection.lifecycle_state, 'active') = 'active'
        ORDER BY connection.updated_at DESC
      `, [deviceId]);
      return [...boundRows, ...pending.rows];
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

    async listConnections({ includeSuperseded = false } = {}) {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            account.display_name AS account_display_name,
            container.label AS container_label,
            container.mode AS container_mode,
            COALESCE((
              SELECT array_agg(room.name ORDER BY room.slot_index)
              FROM schedule_room_accounts AS room_account
              JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
              WHERE room_account.account_id = connection.account_id
            ), ARRAY[]::text[]) AS available_room_names
          FROM browser_session_connections AS connection
          LEFT JOIN live_accounts AS account
            ON account.id = connection.account_id
          LEFT JOIN browser_session_containers AS container
            ON container.id = connection.container_id
          WHERE ($1::boolean = TRUE OR COALESCE(connection.lifecycle_state, 'active') <> 'superseded')
          ORDER BY connection.updated_at DESC, connection.source_type, connection.room_name, connection.account_name
        `,
        [Boolean(includeSuperseded)]
      );
      return result.rows;
    },

    async getConnectionIdentityAudit() {
      const result = await pool.query(
        `
          SELECT
            COUNT(*)::int AS total,
            COUNT(connection.account_id)::int AS assigned,
            COUNT(DISTINCT (connection.source_type, connection.account_id))
              FILTER (WHERE connection.account_id IS NOT NULL)::int AS unique_ids
          FROM browser_session_connections AS connection
          WHERE COALESCE(connection.lifecycle_state, 'active') <> 'superseded'
        `
      );
      return result.rows[0] || { total: 0, assigned: 0, unique_ids: 0 };
    },

    async listConnectionsByDevice(deviceId, { activeOnly = false } = {}) {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            account.display_name AS account_display_name,
            container.label AS container_label,
            container.mode AS container_mode,
            COALESCE((
              SELECT array_agg(room.name ORDER BY room.slot_index)
              FROM schedule_room_accounts AS room_account
              JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
              WHERE room_account.account_id = connection.account_id
            ), ARRAY[]::text[]) AS available_room_names
          FROM browser_session_connections AS connection
          LEFT JOIN live_accounts AS account
            ON account.id = connection.account_id
          LEFT JOIN browser_session_containers AS container
            ON container.id = connection.container_id
          WHERE connection.owner_device_id = $1
            AND COALESCE(connection.lifecycle_state, 'active') <> 'superseded'
            AND ($2::boolean = FALSE OR COALESCE(connection.lifecycle_state, 'active') = 'active')
          ORDER BY connection.updated_at DESC, connection.source_type, connection.room_name, connection.account_name
        `,
        [deviceId, Boolean(activeOnly)]
      );
      return result.rows;
    },

    async listConnectionsByContainer(containerId) {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            account.display_name AS account_display_name,
            COALESCE((
              SELECT array_agg(room.name ORDER BY room.slot_index)
              FROM schedule_room_accounts AS room_account
              JOIN schedule_rooms AS room ON room.slot_index = room_account.room_id
              WHERE room_account.account_id = connection.account_id
            ), ARRAY[]::text[]) AS available_room_names
          FROM browser_session_connections AS connection
          LEFT JOIN live_accounts AS account
            ON account.id = connection.account_id
          WHERE container_id = $1
            AND COALESCE(lifecycle_state, 'active') <> 'superseded'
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
        const bindings = await client.query(
          `SELECT COUNT(*)::int AS count FROM browser_session_connection_bindings WHERE connection_id = $1`,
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
        const bindingCount = Number(bindings.rows[0]?.count) || 0;
        const scheduleCount = Number(usage.rows[0]?.schedule_count) || 0;
        const sheetCount = Number(usage.rows[0]?.sheet_count) || 0;
        if (aliasCount || bindingCount || scheduleCount || sheetCount) {
          return {
            status: "blocked",
            connection,
            usage: { aliasCount, bindingCount, scheduleCount, sheetCount },
          };
        }
        const deleted = await client.query(
          `DELETE FROM browser_session_connections WHERE connection_id = $1 RETURNING *`,
          [connectionId]
        );
        return { status: deleted.rows[0] ? "deleted" : "absent", connection: deleted.rows[0] || null };
      });
    },

    async previewIdentityMigrations({ sourceConnectionIds = [] } = {}) {
      const connectionIds = [...new Set(
        (Array.isArray(sourceConnectionIds) ? sourceConnectionIds : [])
          .map((value) => Number(value))
          .filter((value) => Number.isSafeInteger(value) && value > 0)
      )].sort((left, right) => left - right);
      if (!connectionIds.length) return [];
      const result = await pool.query(
        `
          SELECT
            connection.*,
            lease.device_id AS lease_device_id,
            lease.expires_at AS lease_expires_at,
            COALESCE(pending_capture.pending_capture_count, 0)::int AS pending_capture_count,
            COALESCE(candidates.candidate_accounts, '[]'::jsonb) AS candidate_accounts
          FROM browser_session_connections AS connection
          LEFT JOIN browser_session_connection_leases_v2 AS lease
            ON lease.connection_id = connection.connection_id
          LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS pending_capture_count
            FROM plugin_capture_contexts AS context
            WHERE context.connection_id = connection.connection_id
              AND context.state = ANY($2::text[])
          ) AS pending_capture ON TRUE
          LEFT JOIN LATERAL (
            SELECT COALESCE(
              (
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'accountId', exact_candidate.id,
                    'displayName', exact_candidate.display_name,
                    'matchType', 'exact'
                  )
                  ORDER BY exact_candidate.id
                )
                FROM (
                  SELECT DISTINCT account.id, account.display_name
                  FROM schedule_rooms AS room
                  JOIN schedule_room_accounts AS room_account
                    ON room_account.room_id = room.slot_index
                  JOIN live_accounts AS account
                    ON account.id = room_account.account_id
                  WHERE room.name = connection.room_name
                    AND LOWER(BTRIM(account.display_name)) = LOWER(BTRIM(connection.account_name))
                    AND account.status = 'confirmed'
                ) AS exact_candidate
              ),
              (
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'accountId', manual_candidate.id,
                    'displayName', manual_candidate.display_name,
                    'matchType', 'manual'
                  )
                  ORDER BY manual_candidate.id
                )
                FROM (
                  SELECT account.id, account.display_name
                  FROM live_accounts AS account
                  WHERE account.status = 'confirmed'
                ) AS manual_candidate
              ),
              '[]'::jsonb
            ) AS candidate_accounts
          ) AS candidates ON TRUE
          WHERE connection.connection_id = ANY($1::bigint[])
          ORDER BY connection.connection_id
        `,
        [connectionIds, PENDING_CAPTURE_STATES]
      );
      return result.rows.map((row) => ({
        ...row,
        preview_revision: identityMigrationPreviewRevision(row),
      }));
    },

    async applyIdentityMigration({
      sourceConnectionId,
      targetAccountId,
      operationId,
      previewRevision,
      now = new Date(),
    }) {
      return withTransaction(pool, async (client) => {
        const sourceId = Number(sourceConnectionId);
        const accountId = Number(targetAccountId);
        const sourceLookup = await client.query(
          `SELECT connection_id FROM browser_session_connections WHERE connection_id = $1`,
          [sourceId]
        );
        const sourceLookupRow = sourceLookup.rows[0] || null;
        if (!sourceLookupRow) return { status: "not_found", source: null, target: null };

        // Lock the target account before resolving the canonical connection. This serializes
        // two legacy aliases that are being confirmed for the same global account.
        const accountResult = await client.query(
          `SELECT id FROM live_accounts WHERE id = $1 FOR UPDATE`,
          [accountId]
        );
        if (!accountResult.rows[0]) return { status: "target_account_not_found", source: null, target: null };

        const targetLookup = await client.query(
          `
            SELECT connection_id
            FROM browser_session_connections
            WHERE source_type = (
              SELECT source_type FROM browser_session_connections WHERE connection_id = $1
            )
              AND account_id = $2
            LIMIT 1
          `,
          [sourceId, accountId]
        );
        const targetId = Number(targetLookup.rows[0]?.connection_id) || null;
        const ids = [...new Set([sourceId, targetId].filter(Boolean))].sort((left, right) => left - right);
        const locked = await client.query(
          `
            SELECT *
            FROM browser_session_connections
            WHERE connection_id = ANY($1::bigint[])
            ORDER BY connection_id
            FOR UPDATE
          `,
          [ids]
        );
        const byId = new Map(locked.rows.map((row) => [Number(row.connection_id), row]));
        const source = byId.get(sourceId) || null;
        const target = targetId ? byId.get(targetId) || null : null;
        if (!source) return { status: "not_found", source: null, target: null };

        if (String(source.migration_operation_id || "") === String(operationId)) {
          const existingTargetId = Number(source.superseded_by_connection_id) || Number(source.connection_id);
          return {
            status: "already_applied",
            source,
            target: byId.get(existingTargetId) || source,
          };
        }
        if (connectionLifecycle(source) === "superseded") {
          return { status: "already_migrated", source, target: target || null };
        }
        if (identityMigrationPreviewRevision(source) !== String(previewRevision || "")) {
          return { status: "stale_preview", source, target: target || null };
        }

        const leaseResult = await client.query(
          `SELECT * FROM browser_session_connection_leases_v2 WHERE connection_id = $1 FOR UPDATE`,
          [sourceId]
        );
        const lease = leaseResult.rows[0] || null;
        if (hasActiveLease(lease, now)) {
          return { status: "active_lease", source, target: target || null, lease };
        }
        const pendingCaptureResult = await client.query(
          `
            SELECT COUNT(*)::int AS count
            FROM plugin_capture_contexts
            WHERE connection_id = $1
              AND state = ANY($2::text[])
          `,
          [sourceId, PENDING_CAPTURE_STATES]
        );
        const pendingCaptureCount = Number(pendingCaptureResult.rows[0]?.count) || 0;
        if (pendingCaptureCount > 0) {
          return { status: "pending_capture", source, target: target || null, pendingCaptureCount };
        }

        if (Number(source.account_id) === accountId) {
          const updated = await client.query(
            `
              UPDATE browser_session_connections
              SET migration_operation_id = $2,
                  migration_preview_revision = $3,
                  updated_at = NOW()
              WHERE connection_id = $1
              RETURNING *
            `,
            [sourceId, operationId, previewRevision]
          );
          return { status: "already_canonical", source: updated.rows[0] || source, target: updated.rows[0] || source };
        }

        if (!target) {
          const updated = await client.query(
            `
              UPDATE browser_session_connections
              SET account_id = $2,
                  lifecycle_state = 'active',
                  superseded_by_connection_id = NULL,
                  superseded_at = NULL,
                  migration_operation_id = $3,
                  migration_preview_revision = $4,
                  rebound_at = NOW(),
                  updated_at = NOW()
              WHERE connection_id = $1
              RETURNING *
            `,
            [sourceId, accountId, operationId, previewRevision]
          );
          const canonical = updated.rows[0] || source;
          await upsertConnectionAlias(client, {
            sourceType: source.source_type,
            roomName: source.room_name,
            accountName: source.account_name,
            connection: canonical,
          });
          return { status: "upgraded", source: canonical, target: canonical };
        }

        if (connectionLifecycle(target) !== "active") {
          return { status: "target_conflict", source, target };
        }

        // A pre-alias legacy row may not have had its natural-key alias seeded yet.
        // Write it before retargeting so the legacy caller resolves the canonical target.
        await upsertConnectionAlias(client, {
          sourceType: source.source_type,
          roomName: source.room_name,
          accountName: source.account_name,
          connection: target,
        });
        await client.query(
          `
            UPDATE browser_session_connection_aliases
            SET connection_id = $2,
                legacy_only = FALSE,
                migrated_at = NOW()
            WHERE connection_id = $1
          `,
          [sourceId, target.connection_id]
        );
        const targetBound = Boolean(target.container_id);
        const sourceUpdate = await client.query(
          `
            UPDATE browser_session_connections
            SET lifecycle_state = $2,
                superseded_by_connection_id = $3,
                superseded_at = CASE WHEN $2 = 'superseded' THEN NOW() ELSE NULL END,
                migration_operation_id = $4,
                migration_preview_revision = $5,
                container_id = CASE WHEN $2 = 'superseded' THEN NULL ELSE container_id END,
                page_url = CASE WHEN $2 = 'superseded' THEN '' ELSE page_url END,
                page_updated_at = CASE WHEN $2 = 'superseded' THEN NULL ELSE page_updated_at END,
                updated_at = NOW()
            WHERE connection_id = $1
            RETURNING *
          `,
          [
            sourceId,
            targetBound ? "superseded" : "migration_pending_rebind",
            target.connection_id,
            operationId,
            previewRevision,
          ]
        );
        return {
          status: targetBound ? "superseded" : "target_rebind_required",
          source: sourceUpdate.rows[0] || source,
          target,
        };
      });
    },

    async rebindIdentityConnection({ connectionId, containerId, deviceId, pageUrl, validateBinding, now = new Date() }) {
      return withTransaction(pool, async (client) => {
        const containers = await lockSessionContainers(client, [containerId]);
        const container = containers.get(String(containerId));
        if (!container) return { status: "container_missing", connection: null, superseded: [] };
        const existingConnections = await listContainerConnectionsForUpdate(client, containerId);
        const locked = await client.query(
          `SELECT * FROM browser_session_connections WHERE connection_id = $1 FOR UPDATE`,
          [connectionId]
        );
        const connection = locked.rows[0] || null;
        if (!connection) return { status: "not_found", connection: null, superseded: [] };
        if (connectionLifecycle(connection) !== "active" || !Number(connection.account_id)) {
          return { status: "rebind_required", connection, superseded: [] };
        }
        const decision = typeof validateBinding === "function"
          ? validateBinding({ container, existingConnections })
          : { ok: true };
        if (!decision?.ok) {
          return { status: "policy_conflict", policyCode: decision.code, connection, superseded: [] };
        }
        const leaseResult = await client.query(
          `SELECT * FROM browser_session_connection_leases_v2 WHERE connection_id = $1 FOR UPDATE`,
          [connectionId]
        );
        if (hasActiveLease(leaseResult.rows[0] || null, now)) {
          return { status: "active_lease", connection, superseded: [], lease: leaseResult.rows[0] };
        }
        const rebound = await client.query(
          `
            UPDATE browser_session_connections
            SET container_id = $2,
                owner_device_id = $3,
                page_url = $4,
                page_updated_at = NOW(),
                rebound_at = NOW(),
                reservation_token = NULL,
                reservation_state = 'none',
                updated_at = NOW()
            WHERE connection_id = $1
            RETURNING *
          `,
          [connectionId, containerId, deviceId, pageUrl]
        );
        const pendingSources = await client.query(
          `
            SELECT *
            FROM browser_session_connections
            WHERE superseded_by_connection_id = $1
              AND lifecycle_state = 'migration_pending_rebind'
            ORDER BY connection_id
            FOR UPDATE
          `,
          [connectionId]
        );
        let superseded = [];
        if (pendingSources.rows.length) {
          const sourceIds = pendingSources.rows.map((row) => Number(row.connection_id));
          const finalized = await client.query(
            `
              UPDATE browser_session_connections
              SET lifecycle_state = 'superseded',
                  superseded_at = NOW(),
                  container_id = NULL,
                  page_url = '',
                  page_updated_at = NULL,
                  updated_at = NOW()
              WHERE connection_id = ANY($1::bigint[])
              RETURNING *
            `,
            [sourceIds]
          );
          superseded = finalized.rows;
        }
        return { status: "rebound", connection: rebound.rows[0] || connection, superseded };
      });
    },

    async reserveConnection({ sourceType, roomName, accountName, accountId = null, deviceId, reservationToken }) {
      return withTransaction(pool, async (client) => {
        const normalizedAccountId = Number.isSafeInteger(Number(accountId)) && Number(accountId) > 0
          ? Number(accountId)
          : null;
        if (normalizedAccountId) {
          const canonicalResult = await client.query(
            `
              SELECT *
              FROM browser_session_connections
              WHERE source_type = $1
                AND account_id = $2
                AND COALESCE(lifecycle_state, 'active') = 'active'
              ORDER BY connection_id
              LIMIT 1
              FOR UPDATE
            `,
            [sourceType, normalizedAccountId]
          );
          const canonical = canonicalResult.rows[0] || null;
          if (canonical?.container_id) {
            // A second session may prepare a binding without changing the active
            // canonical owner. Claim still requires an authorized paired container.
            return sourceType === "compass" || sourceType === "qianchuan"
              ? { status: "shared_reserved", connection: canonical }
              : { status: "conflict", reason: "already_bound", connection: canonical };
          }
          if (canonical?.owner_device_id && canonical.owner_device_id !== deviceId) {
            return { status: "conflict", reason: "owned_by_another_device", connection: canonical };
          }
          if (canonical) {
            const reservedCanonical = await client.query(
              `
                UPDATE browser_session_connections
                SET owner_device_id = $2,
                    reservation_token = $3,
                    reservation_state = 'reserved',
                    updated_at = NOW()
                WHERE connection_id = $1
                RETURNING *
              `,
              [canonical.connection_id, deviceId, reservationToken]
            );
            return { status: "reserved", connection: reservedCanonical.rows[0] || canonical };
          }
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
              source_type, room_name, account_name, account_id, rebound_at, container_id, owner_device_id, reservation_token
            )
            VALUES ($1, $2, $3, $4, CASE WHEN $4::bigint IS NULL THEN NULL ELSE NOW() END, NULL, $5, $6)
            RETURNING *
          `,
          [sourceType, roomName, accountName, normalizedAccountId, deviceId, reservationToken]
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

    async claimSharedAccountConnectionWithBindingPolicy({
      sourceType, roomName, accountName, accountId, containerId, deviceId,
      reservationToken = "", validateBinding,
    }) {
      return withTransaction(pool, async (client) => {
        const containers = await lockSessionContainers(client, [containerId]);
        const container = containers.get(String(containerId));
        if (!container) return { status: "container_missing", connection: null };
        const existingConnections = await listContainerConnectionsForUpdate(client, containerId);
        const decision = validateBinding({ container, existingConnections });
        if (!decision?.ok) {
          return { status: "policy_conflict", policyCode: decision?.code, connection: null };
        }
        const assignedResult = await client.query(`
          SELECT * FROM browser_session_connections
          WHERE source_type = $1 AND account_id = $2 FOR UPDATE
        `, [sourceType, accountId]);
        const assigned = assignedResult.rows[0] || null;
        if (assigned && connectionLifecycle(assigned) !== "active") {
          return { status: "rebind_required", connection: assigned };
        }
        if (assigned?.container_id && assigned.container_id !== containerId) {
          const inserted = await client.query(`
            INSERT INTO browser_session_connection_bindings
              (connection_id, container_id, device_id, source_type)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (connection_id, container_id) DO UPDATE
              SET updated_at = NOW()
              WHERE browser_session_connection_bindings.device_id = EXCLUDED.device_id
            RETURNING *
          `, [assigned.connection_id, containerId, deviceId, sourceType]);
          if (!inserted.rows[0]) return { status: "conflict", connection: assigned };
          await upsertConnectionAlias(client, {
            sourceType, roomName, accountName, connection: assigned,
          });
          return {
            status: "claimed",
            connection: {
              ...assigned,
              canonical_container_id: assigned.container_id,
              container_id: containerId,
              owner_device_id: deviceId,
              page_url: inserted.rows[0].page_url,
              page_updated_at: inserted.rows[0].page_updated_at,
            },
          };
        }
        const claimed = await claimConnectionInTransaction(client, {
          sourceType, roomName, accountName, accountId,
          containerId, deviceId, reservationToken,
        });
        return claimed;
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
          SELECT lease.*, device.label AS device_label, container.label AS container_label
          FROM browser_session_connection_leases_v2 AS lease
          LEFT JOIN browser_session_devices AS device ON device.id = lease.device_id
          LEFT JOIN browser_session_containers AS container ON container.id = lease.container_id
          WHERE lease.connection_id = $1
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

    async acquireCanonicalConnectionLease({ connectionId, deviceId, containerId, now, ttlMs }) {
      return withTransaction(pool, async (client) => {
        const connectionResult = await client.query(`
          SELECT source_type, container_id, owner_device_id
          FROM browser_session_connections
          WHERE connection_id = $1 FOR UPDATE
        `, [connectionId]);
        const connection = connectionResult.rows[0];
        if (!connection) return { status: "binding_missing", lease: null };
        if (usesSharedCaptureBinding(connection.source_type)) {
          const binding = await client.query(`
            SELECT connection_id FROM browser_session_connection_bindings
            WHERE connection_id = $1 AND device_id = $2 AND container_id = $3
            FOR UPDATE
          `, [connectionId, deviceId, containerId]);
          if (!binding.rows[0]) return { status: "binding_missing", lease: null };
        } else if (connection.container_id !== containerId || connection.owner_device_id !== deviceId) {
          return { status: "binding_missing", lease: null };
        }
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
          containerId,
          now,
          ttlMs,
        });
        if (decision.status === "conflict") {
          return { status: "conflict", expiresAt: decision.expiresAt,
            ownerDeviceId: existingResult.rows[0]?.device_id || "",
            ownerContainerId: existingResult.rows[0]?.container_id || "" };
        }
        const result = await client.query(
          `
            INSERT INTO browser_session_connection_leases_v2 (
              connection_id, device_id, container_id, expires_at
            )
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (connection_id)
            DO UPDATE SET
              device_id = EXCLUDED.device_id,
              container_id = EXCLUDED.container_id,
              expires_at = EXCLUDED.expires_at,
              updated_at = NOW()
            RETURNING *
          `,
          [connectionId, deviceId, containerId, decision.expiresAt]
        );
        return { status: decision.status, lease: result.rows[0] || null };
      });
    },

    async releaseCanonicalConnectionLease({ connectionId, deviceId, containerId }) {
      const result = await pool.query(`
        DELETE FROM browser_session_connection_leases_v2
        WHERE connection_id = $1 AND device_id = $2 AND container_id = $3
        RETURNING connection_id
      `, [connectionId, deviceId, containerId]);
      return Boolean(result.rows[0]);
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

    async updateConnectionBindingPage({ connectionId, containerId, deviceId, pageUrl }) {
      return withTransaction(pool, async (client) => {
        await client.query(`
          SELECT connection_id FROM browser_session_connections
          WHERE connection_id = $1 FOR UPDATE
        `, [connectionId]);
        const updated = await client.query(`
          UPDATE browser_session_connection_bindings
          SET page_url = $4, page_updated_at = NOW(), updated_at = NOW()
          WHERE connection_id = $1 AND container_id = $2 AND device_id = $3
          RETURNING *
        `, [connectionId, containerId, deviceId, pageUrl]);
        const binding = updated.rows[0];
        if (!binding) return null;
        await client.query(`
          UPDATE browser_session_connections
          SET page_url = $3, page_updated_at = NOW(), updated_at = NOW()
          WHERE connection_id = $1 AND container_id = $2
        `, [connectionId, containerId, pageUrl]);
        const connection = await client.query(`
          SELECT connection.*, container.label AS container_label,
                 container.mode AS container_mode,
                 account.display_name AS account_display_name
          FROM browser_session_connections AS connection
          JOIN browser_session_containers AS container ON container.id = $2
          LEFT JOIN live_accounts AS account ON account.id = connection.account_id
          WHERE connection.connection_id = $1
        `, [connectionId, containerId]);
        return connection.rows[0] ? {
          ...connection.rows[0],
          canonical_container_id: connection.rows[0].container_id,
          container_id: containerId,
          owner_device_id: deviceId,
          page_url: binding.page_url,
          page_updated_at: binding.page_updated_at,
        } : null;
      });
    },

    async unbindConnectionBinding({ connectionId, containerId, deviceId }) {
      return withTransaction(pool, async (client) => {
        const locked = await client.query(`
          SELECT * FROM browser_session_connections
          WHERE connection_id = $1 FOR UPDATE
        `, [connectionId]);
        if (!locked.rows[0]) return null;
        const removed = await client.query(`
          DELETE FROM browser_session_connection_bindings
          WHERE connection_id = $1 AND container_id = $2 AND device_id = $3
          RETURNING *
        `, [connectionId, containerId, deviceId]);
        if (!removed.rows[0]) return null;
        await client.query(`
          DELETE FROM browser_session_connection_leases_v2
          WHERE connection_id = $1 AND container_id = $2 AND device_id = $3
        `, [connectionId, containerId, deviceId]);
        // Remove only this device's obsolete natural-key lease. The canonical
        // lease above remains fenced by the exact container binding.
        await client.query(`
          DELETE FROM browser_session_connection_leases AS lease
          USING browser_session_connections AS connection
          WHERE connection.connection_id = $1 AND lease.device_id = $2
            AND lease.source_type = connection.source_type
            AND lease.room_name = connection.room_name
            AND lease.account_name = connection.account_name
        `, [connectionId, deviceId]);
        const replacement = await client.query(`
          SELECT * FROM browser_session_connection_bindings
          WHERE connection_id = $1 ORDER BY created_at, container_id LIMIT 1
        `, [connectionId]);
        const next = replacement.rows[0] || null;
        const connection = await client.query(`
          UPDATE browser_session_connections
          SET container_id = $2, owner_device_id = $3,
              page_url = $4, page_updated_at = $5,
              reservation_token = NULL,
              reservation_state = CASE WHEN $2::text IS NULL THEN 'cancelled' ELSE 'none' END,
              updated_at = NOW()
          WHERE connection_id = $1 AND container_id = $6
          RETURNING *
        `, [connectionId, next?.container_id || null, next?.device_id || null,
          next?.page_url || "", next?.page_updated_at || null, containerId]);
        if (connection.rows[0]) return {
          ...connection.rows[0], canonical_container_id: connection.rows[0].container_id,
          container_id: null, owner_device_id: null, page_url: "", page_updated_at: null,
        };
        const canonical = await client.query(`
          SELECT * FROM browser_session_connections WHERE connection_id = $1
        `, [connectionId]);
        return canonical.rows[0] ? {
          ...canonical.rows[0], canonical_container_id: canonical.rows[0].container_id,
          container_id: null, owner_device_id: null, page_url: "", page_updated_at: null,
        } : null;
      });
    },

    async unbindOwnedConnection({ connectionId, deviceId, containerId }) {
      return withTransaction(pool, async (client) => {
        // 先锁定且更新明确归属，再撤销租约；竞争失败不能动其他连接的租约。
        const result = await client.query(`
          UPDATE browser_session_connections
          SET container_id = NULL, owner_device_id = NULL,
              page_url = '', page_updated_at = NULL,
              reservation_token = NULL, reservation_state = 'cancelled', updated_at = NOW()
          WHERE connection_id = $1 AND owner_device_id = $2 AND container_id = $3
            AND COALESCE(lifecycle_state, 'active') = 'active'
          RETURNING *
        `, [connectionId, deviceId, containerId]);
        const saved = result.rows[0];
        if (!saved) return null;
        await client.query(`DELETE FROM browser_session_connection_leases_v2 WHERE connection_id = $1`, [connectionId]);
        await client.query(`
          DELETE FROM browser_session_connection_leases
          WHERE (source_type = $1 AND room_name = $2 AND account_name = $3)
             OR (source_type, room_name, account_name) IN (
               SELECT source_type, room_name, account_name FROM browser_session_connection_aliases WHERE connection_id = $4
             )
        `, [saved.source_type, saved.room_name, saved.account_name, connectionId]);
        return saved;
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
