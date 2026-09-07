const { withTransaction } = require("./transaction");
const { createHash } = require("node:crypto");
const {
  catalogFingerprint,
  catalogVersionForFingerprint,
  collectionAccountSelect,
  collectionSessionSelect,
  saveAccountCategories,
} = require("./competitor-collection-repository-support");

function createCollectionSessionRepository(pool) {  async function latestPlatformCategoryCatalog(executor = pool) {
    const result = await executor.query(`
      SELECT catalog.catalog_version, catalog.source, catalog.created_at,
             COUNT(node.node_id)::integer AS node_count
      FROM competitor_platform_category_catalogs catalog
      LEFT JOIN competitor_platform_category_nodes node
        ON node.catalog_version = catalog.catalog_version
      GROUP BY catalog.catalog_version, catalog.source, catalog.created_at
      ORDER BY catalog.created_at DESC, catalog.catalog_version DESC
      LIMIT 1
    `);
    return result.rows[0] || null;
  }

  async function upsertPlatformCategoryCatalog(executor, snapshot) {
    const fingerprint = catalogFingerprint(snapshot.nodes);
    const catalogVersion = catalogVersionForFingerprint(fingerprint);
    await executor.query(
      `
        INSERT INTO competitor_platform_category_catalogs (catalog_version, source, fingerprint)
        VALUES ($1, $2, $3)
        ON CONFLICT (fingerprint) DO UPDATE SET fingerprint = EXCLUDED.fingerprint
      `,
      [catalogVersion, snapshot.source, fingerprint]
    );
    await executor.query(
      `
        INSERT INTO competitor_platform_category_nodes (
          catalog_version, node_id, parent_node_id, name, level
        )
        SELECT $1, node.id, node."parentId", node.name, node.level
        FROM jsonb_to_recordset($2::jsonb) AS node(
          id TEXT, "parentId" TEXT, name TEXT, level INTEGER
        )
        ON CONFLICT (catalog_version, node_id) DO UPDATE
        SET parent_node_id = EXCLUDED.parent_node_id,
            name = EXCLUDED.name,
            level = EXCLUDED.level
      `,
      [catalogVersion, JSON.stringify(snapshot.nodes)]
    );
    return catalogVersion;
  }

  // 电商罗盘返回的是店铺可用类目“范围”。它通常是精选联盟目录的叶子，
  // 但平台也会把可继续展开的中间节点作为店铺范围返回；不能因此拒绝真实登录态。
  async function platformCatalogContainsCategoryScopes(executor, catalogVersion, categoryIds) {
    const result = await executor.query(
      `
        SELECT node.node_id
        FROM competitor_platform_category_nodes node
        WHERE node.catalog_version = $1
          AND node.node_id = ANY($2::text[])
      `,
      [catalogVersion, categoryIds]
    );
    return result.rows.length === categoryIds.length;
  }

  async function getAccount(executor, id) {
    const result = await executor.query(
      `${collectionAccountSelect("WHERE account.id = $1")} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async function getSession(executor, id) {
    const result = await executor.query(
      `${collectionSessionSelect("WHERE session.id = $1")} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async function getTarget(executor, id, { includeDeleted = false } = {}) {
    const result = await executor.query(
      `${collectionTargetSelect(
        `WHERE target.id = $1${includeDeleted ? "" : " AND target.deleted_at IS NULL"}`
      )} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async function getRun(executor, id) {
    const result = await executor.query(
      `${collectionRunSelect("WHERE run.id = $1")} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  return {
    async heartbeatCollectionSession({ id, deviceId, containerId }) {
      const result = await pool.query(`
        UPDATE competitor_collection_sessions
        SET last_heartbeat_at = NOW()
        WHERE id = $1 AND owner_device_id = $2 AND container_id = $3
          AND status NOT IN ('unbound', 'disabled')
        RETURNING id, container_id, last_heartbeat_at
      `, [id, deviceId, containerId]);
      return result.rows[0] || null;
    },

    async listCollectionAccessAccounts() {
      const result = await pool.query(
        `${collectionAccountSelect("")} ORDER BY account.status, account.name, account.id`
      );
      return result.rows;
    },

    async getCollectionAccessAccount(id) {
      return getAccount(pool, id);
    },

    async createCollectionAccessAccount({ name, status, categories }) {
      return withTransaction(pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO competitor_access_accounts (name, status) VALUES ($1, $2) RETURNING id`,
          [name, status]
        );
        const accountId = inserted.rows[0]?.id;
        await saveAccountCategories(client, accountId, categories);
        return getAccount(client, accountId);
      });
    },

    async updateCollectionAccessAccount(id, { name, status, categories }) {
      return withTransaction(pool, async (client) => {
        const updated = await client.query(
          `
            UPDATE competitor_access_accounts
            SET name = $2, status = $3, updated_at = NOW()
            WHERE id = $1
            RETURNING id
          `,
          [id, name, status]
        );
        if (!updated.rows[0]) return null;
        await saveAccountCategories(client, id, categories);
        return getAccount(client, id);
      });
    },

    async ensureCollectionAccountFingerprint({ accountId, identityFingerprint, verifiedAt }) {
      return withTransaction(pool, async (client) => {
        const account = await client.query(
          `SELECT * FROM competitor_access_accounts WHERE id = $1 FOR UPDATE`,
          [accountId]
        );
        const current = account.rows[0] || null;
        if (!current) return { status: "missing", account: null };
        const saved = String(current.shop_identity_fingerprint || "");
        if (saved && saved !== identityFingerprint) {
          return { status: "conflict", account: current };
        }
        if (!saved) {
          await client.query(
            `
              UPDATE competitor_access_accounts
              SET shop_identity_fingerprint = $2,
                  identity_verified_at = $3::timestamptz,
                  updated_at = NOW()
              WHERE id = $1
            `,
            [accountId, identityFingerprint, verifiedAt]
          );
        }
        return { status: "ok", account: await getAccount(client, accountId) };
      });
    },

    async listCollectionSessions({ includeUnbound = false } = {}) {
      const result = await pool.query(
        `${collectionSessionSelect(
          includeUnbound ? "" : "WHERE session.status <> 'unbound'"
        )} ORDER BY session.status, session.updated_at DESC, session.id DESC`
      );
      return result.rows;
    },

    async getCollectionSession(id) {
      return getSession(pool, id);
    },

    async getLatestPlatformCategoryCatalog() {
      return latestPlatformCategoryCatalog();
    },

    async getPlatformCategoryPath({ catalogVersion, leafId }) {
      const result = await pool.query(
        `
          WITH RECURSIVE path AS (
            SELECT catalog_version, node_id, parent_node_id, name, level
            FROM competitor_platform_category_nodes
            WHERE catalog_version = $1 AND node_id = $2
            UNION ALL
            SELECT parent.catalog_version, parent.node_id, parent.parent_node_id, parent.name, parent.level
            FROM competitor_platform_category_nodes parent
            JOIN path child
              ON child.catalog_version = parent.catalog_version
             AND child.parent_node_id = parent.node_id
          )
          SELECT node_id, parent_node_id, name, level
          FROM path
          ORDER BY level, node_id
        `,
        [catalogVersion, leafId]
      );
      return result.rows;
    },

    async getCollectionSessionCategoryCatalog({ collectionSessionId }) {
      const capability = await pool.query(
        `
          SELECT catalog_version, capability_state, capability_revision, checked_at,
                 supported_leaf_ids, failure_code
          FROM competitor_collection_session_capabilities
          WHERE collection_session_id = $1
        `,
        [collectionSessionId]
      );
      const projection = capability.rows[0] || null;
      if (!projection?.catalog_version) return { capability: projection, nodes: [] };
      const nodes = await pool.query(
        `
          SELECT node_id, parent_node_id, name, level
          FROM competitor_platform_category_nodes
          WHERE catalog_version = $1
          ORDER BY level, name, node_id
        `,
        [projection.catalog_version]
      );
      return { capability: projection, nodes: nodes.rows };
    },

    async getCollectionSessionByContainer({ deviceId, containerId }) {
      const result = await pool.query(
        `${collectionSessionSelect("WHERE session.owner_device_id = $1 AND session.container_id = $2")} LIMIT 1`,
        [deviceId, containerId]
      );
      return result.rows[0] || null;
    },

    // 终端是唯一能创建/更新远端会话投影的一方。以容器 ID 的事务锁保护
    // 首次登记的 ownerDeviceId，旧 revision 或已退役容器都不能把状态复活。
    async upsertTerminalCollectionSession(input) {
      return withTransaction(pool, async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [String(input.containerId)]);
        const existingResult = await client.query(
          `
            SELECT id, owner_device_id, status, protocol_version, terminal_revision
            FROM competitor_collection_sessions
            WHERE container_id = $1
            ORDER BY id DESC
            FOR UPDATE
          `,
          [input.containerId]
        );
        const existing = existingResult.rows[0] || null;
        if (existing && String(existing.owner_device_id) !== String(input.deviceId)) {
          return { outcome: "owner_conflict", session: await getSession(client, existing.id) };
        }
        if (existing && String(existing.status) === "unbound") {
          return { outcome: "retired", session: await getSession(client, existing.id) };
        }
        if (existing && Number(existing.terminal_revision || 0) > Number(input.revision || 0)) {
          return { outcome: "stale", session: await getSession(client, existing.id) };
        }
        if (
          existing
          && Number(existing.terminal_revision || 0) === Number(input.revision || 0)
          && Number(existing.protocol_version || 0) === Number(input.protocolVersion || 0)
        ) {
          await client.query(
            `UPDATE competitor_collection_sessions SET last_heartbeat_at = NOW() WHERE id = $1`,
            [existing.id]
          );
          return { outcome: "idempotent", session: await getSession(client, existing.id) };
        }
        let sessionId = existing?.id;
        if (sessionId) {
          await client.query(
            `
              UPDATE competitor_collection_sessions
              SET label = $2,
                  status = COALESCE($3, status),
                  verified_at = CASE WHEN $3 = 'ready' THEN $4::timestamptz ELSE verified_at END,
                  last_heartbeat_at = NOW(),
                  last_error_code = CASE WHEN $3 = 'ready' THEN '' ELSE last_error_code END,
                  protocol_version = $5,
                  terminal_revision = $6,
                  updated_at = NOW()
              WHERE id = $1
            `,
            [sessionId, input.label, input.status, input.verifiedAt, input.protocolVersion, input.revision]
          );
        } else {
          const created = await client.query(
            `
              INSERT INTO competitor_collection_sessions (
                access_account_id, owner_device_id, container_id, label, status,
                verified_at, last_heartbeat_at, protocol_version, terminal_revision, legacy_source_scope
              )
              VALUES (NULL, $1, $2, $3, COALESCE($4, 'needs_login'), $5::timestamptz, NOW(), $6, $7, '{}'::jsonb)
              RETURNING id
            `,
            [input.deviceId, input.containerId, input.label, input.status, input.verifiedAt, input.protocolVersion, input.revision]
          );
          sessionId = created.rows[0]?.id;
        }
        return { outcome: existing ? "updated" : "created", session: await getSession(client, sessionId) };
      });
    },



    async retireCollectionSession({ collectionSessionId, expectedContainerId }) {
      return withTransaction(pool, async (client) => {
        const locked = await client.query(
          `
            SELECT id, container_id, status
            FROM competitor_collection_sessions
            WHERE id = $1
            FOR UPDATE
          `,
          [collectionSessionId]
        );
        const session = locked.rows[0] || null;
        if (!session) return { outcome: 'missing', session: null, pausedRunCount: 0 };

        // 旧容器的本地删除可能在重绑之后才抵达。容器 ID 是退役事件的围栏；
        // 不匹配时仅确认事件已过期，绝不能把新容器也置为 unbound。
        if (session.container_id !== expectedContainerId) {
          return {
            outcome: 'stale_container',
            session: await getSession(client, collectionSessionId),
            pausedRunCount: 0,
          };
        }
        if (session.status === 'unbound') {
          return {
            outcome: 'already_retired',
            session: await getSession(client, collectionSessionId),
            pausedRunCount: 0,
          };
        }

        const paused = await client.query(
          `
            UPDATE competitor_collection_runs
            SET status = 'paused_for_login',
                error_code = 'SESSION_CONTAINER_RETIRED',
                error_message = '本机浏览器容器已清理，等待重新绑定独立会话',
                executor_device_id = NULL,
                claim_token = NULL,
                claim_expires_at = NULL,
                next_attempt_at = NULL,
                updated_at = NOW()
            WHERE collection_session_id = $1
              AND status IN ('queued', 'claimed', 'running', 'retrying')
          `,
          [collectionSessionId]
        );
        await client.query(
          `
            UPDATE competitor_collection_sessions
            SET status = 'unbound',
                last_error_code = 'SESSION_CONTAINER_RETIRED',
                updated_at = NOW()
            WHERE id = $1
          `,
          [collectionSessionId]
        );
        return {
          outcome: 'retired',
          session: await getSession(client, collectionSessionId),
          pausedRunCount: paused.rowCount,
        };
      });
    },

    async createCollectionSession(input) {
      const result = await pool.query(
        `
          INSERT INTO competitor_collection_sessions (
            access_account_id, owner_device_id, container_id, label, status,
            verified_at, last_heartbeat_at, protocol_version, legacy_source_scope
          )
          VALUES ($1, $2, $3, $4, 'ready', $5::timestamptz, NOW(), $6, $7::jsonb)
          RETURNING id
        `,
        [
          input.accessAccountId,
          input.deviceId,
          input.containerId,
          input.label,
          input.verifiedAt,
          input.protocolVersion,
          JSON.stringify(input.legacySourceScope || {}),
        ]
      );
      return getSession(pool, result.rows[0]?.id);
    },

    async updateCollectionSession(id, patch) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_sessions
          SET label = COALESCE($2, label),
              status = COALESCE($3, status),
              updated_at = NOW()
          WHERE id = $1
          RETURNING id
        `,
        [id, patch.label || null, patch.status || null]
      );
      return result.rows[0] ? getSession(pool, id) : null;
    },

    async touchCollectionSession({ id, protocolVersion, verifiedAt = null, succeeded = false, lastErrorCode = "" }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_sessions
          SET last_heartbeat_at = NOW(),
              protocol_version = $2,
              verified_at = COALESCE($3::timestamptz, verified_at),
              last_success_at = CASE WHEN $4::boolean THEN NOW() ELSE last_success_at END,
              -- 只有真实验证成功或采集成功才能把会话恢复为 ready。
              -- 失败诊断只更新心跳与错误码，不能意外覆盖 needs_login。
              status = CASE
                WHEN ($3 IS NOT NULL OR $4::boolean) AND status IN ('offline', 'needs_login') THEN 'ready'
                ELSE status
              END,
              last_error_code = CASE
                WHEN $5 <> '' THEN $5
                WHEN $3 IS NOT NULL OR $4::boolean THEN ''
                ELSE last_error_code
              END,
              updated_at = NOW()
          WHERE id = $1
          RETURNING id
        `,
        [id, protocolVersion, verifiedAt, succeeded, lastErrorCode]
      );
      return result.rows[0] ? getSession(pool, id) : null;
    },

    // v3 将平台公共目录与店铺叶子范围分两步写入。revision/attempt 是
    // 幂等栅栏：终端重放不会覆盖更新的确认，也不会制造两份能力投影。
    async confirmCollectionSessionValidation(input) {
      return withTransaction(pool, async (client) => {
        const locked = await client.query(
          `
            SELECT id, status, protocol_version, terminal_revision, confirmation_attempt_id
            FROM competitor_collection_sessions
            WHERE id = $1
            FOR UPDATE
          `,
          [input.collectionSessionId]
        );
        const session = locked.rows[0] || null;
        if (!session) return { outcome: "missing", session: null };
        const currentRevision = Number(session.terminal_revision || 0);
        if (currentRevision > input.terminalRevision) {
          return { outcome: "stale", session: await getSession(client, session.id) };
        }
        if (currentRevision === input.terminalRevision && Number(session.protocol_version || 0) === Number(input.protocolVersion || 0)) {
          return {
            outcome: session.confirmation_attempt_id === input.confirmationAttemptId ? "idempotent" : "confirmation_conflict",
            session: await getSession(client, session.id),
          };
        }

        let catalogVersion = null;
        let capabilityRevision = null;
        if (input.validation.state === "ready") {
          // 平台目录只初始化或更新一次；会话后续确认只复用最新全局目录。
          catalogVersion = input.catalogSnapshot
            ? await upsertPlatformCategoryCatalog(client, input.catalogSnapshot)
            : (await latestPlatformCategoryCatalog(client))?.catalog_version || null;
          if (!catalogVersion) {
            return { outcome: "catalog_unavailable", session: await getSession(client, session.id) };
          }
          if (input.capabilitySnapshot) {
            if (!await platformCatalogContainsCategoryScopes(client, catalogVersion, input.capabilitySnapshot.supportedLeafIds)) {
              return { outcome: "invalid_category_capability", session: await getSession(client, session.id) };
            }
            const capabilityFingerprint = createHash("sha256")
              .update(JSON.stringify({
                catalogVersion,
                state: input.capabilitySnapshot.state,
                supportedLeafIds: [...input.capabilitySnapshot.supportedLeafIds].sort(),
              }))
              .digest("hex");
            const capability = await client.query(
              `
                INSERT INTO competitor_collection_session_capabilities (
                  collection_session_id, catalog_version, capability_state, capability_revision,
                  capability_fingerprint, checked_at, supported_leaf_ids, failure_code, updated_at
                )
                VALUES ($1, $2, $3, 1, $4, $5::timestamptz, $6::jsonb, '', NOW())
                ON CONFLICT (collection_session_id) DO UPDATE
                SET catalog_version = EXCLUDED.catalog_version,
                    capability_state = EXCLUDED.capability_state,
                    capability_revision = competitor_collection_session_capabilities.capability_revision + 1,
                    capability_fingerprint = EXCLUDED.capability_fingerprint,
                    checked_at = EXCLUDED.checked_at,
                    supported_leaf_ids = EXCLUDED.supported_leaf_ids,
                    failure_code = '',
                    updated_at = NOW()
                RETURNING capability_revision
              `,
              [
                session.id,
                catalogVersion,
                input.capabilitySnapshot.state,
                capabilityFingerprint,
                input.capabilitySnapshot.checkedAt.toISOString(),
                JSON.stringify(input.capabilitySnapshot.supportedLeafIds),
              ]
            );
            capabilityRevision = Number(capability.rows[0]?.capability_revision || 0);
          }
        }

        const needsLogin = input.validation.state === "needs_login";
        if (needsLogin) {
          await client.query(
            `
              UPDATE competitor_collection_runs
              SET status = 'paused_for_login',
                  error_code = 'SESSION_AUTH_EXPIRED',
                  error_message = '独立会话验证确认抖店登录已失效，等待重新登录',
                  executor_device_id = NULL,
                  claim_token = NULL,
                  claim_expires_at = NULL,
                  next_attempt_at = NULL,
                  updated_at = NOW()
              WHERE collection_session_id = $1
                AND status IN ('queued', 'claimed', 'running', 'retrying')
            `,
            [session.id]
          );
        }
        await client.query(
          `
            UPDATE competitor_collection_sessions
            SET status = $2,
                verified_at = CASE WHEN $2 = 'ready' THEN NOW() ELSE verified_at END,
                last_heartbeat_at = NOW(),
                last_error_code = CASE WHEN $2 = 'needs_login' THEN 'SESSION_AUTH_EXPIRED' ELSE '' END,
                protocol_version = $3,
                terminal_revision = $4,
                confirmation_attempt_id = $5,
                updated_at = NOW()
            WHERE id = $1
          `,
          [session.id, needsLogin ? "needs_login" : "ready", input.protocolVersion, input.terminalRevision, input.confirmationAttemptId]
        );
        return {
          outcome: input.validation.state === "ready" && !input.capabilitySnapshot ? "catalog_synced" : "confirmed",
          catalogVersion,
          capabilityRevision,
          session: await getSession(client, session.id),
        };
      });
    },

  };
}

module.exports = { createCollectionSessionRepository };
