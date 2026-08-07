const { withTransaction } = require("./transaction");
const { createHash } = require("node:crypto");

function catalogFingerprint(nodes = []) {
  const canonical = nodes
    .map((node) => ({ id: node.id, parentId: node.parentId || null, name: node.name, level: Number(node.level) }))
    .sort((left, right) => left.id.localeCompare(right.id));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

function catalogVersionForFingerprint(fingerprint) {
  return `buyin-${fingerprint.slice(0, 24)}`;
}

function collectionAccountSelect(whereClause = "") {
  return `
    SELECT
      account.*,
      COALESCE(
        JSONB_AGG(category.category_name ORDER BY category.category_name)
          FILTER (WHERE category.category_name IS NOT NULL),
        '[]'::jsonb
      ) AS categories
    FROM competitor_access_accounts account
    LEFT JOIN competitor_access_account_categories category
      ON category.access_account_id = account.id
    ${whereClause}
    GROUP BY account.id
  `;
}

function collectionSessionSelect(whereClause = "") {
  return `
    SELECT
      session.*,
      device.label AS device_label,
      device.status AS device_status,
      device.last_seen_at AS device_last_seen_at,
      container.label AS container_label,
      container.mode AS container_mode,
      capability.catalog_version AS capability_catalog_version,
      capability.capability_state,
      capability.capability_revision,
      capability.capability_fingerprint,
      capability.checked_at AS capability_checked_at,
      capability.supported_leaf_ids,
      capability.failure_code AS capability_failure_code,
      CASE
        WHEN session.status = 'ready'
          AND (device.last_seen_at IS NULL OR device.last_seen_at < NOW() - INTERVAL '15 minutes')
          THEN 'offline'
        ELSE session.status
      END AS effective_status,
      EXISTS (
        SELECT 1
        FROM competitor_collection_runs active_run
        WHERE active_run.collection_session_id = session.id
          AND active_run.status IN ('claimed', 'running')
          AND active_run.claim_expires_at > NOW()
      ) AS display_busy
    FROM competitor_collection_sessions session
    JOIN browser_session_devices device
      ON device.id = session.owner_device_id
    JOIN browser_session_containers container
      ON container.id = session.container_id
    LEFT JOIN competitor_collection_session_capabilities capability
      ON capability.collection_session_id = session.id
    ${whereClause}
  `;
}

function collectionTargetSelect(whereClause = "") {
  return `
    SELECT
      target.*,
      session.label AS collection_session_label,
      CASE
        WHEN session.status = 'ready'
          AND (device.last_seen_at IS NULL OR device.last_seen_at < NOW() - INTERVAL '15 minutes')
          THEN 'offline'
        ELSE session.status
      END AS collection_session_status,
      session.owner_device_id AS session_device_id,
      session.container_id AS session_container_id,
    session.protocol_version AS session_protocol_version,
    session.confirmation_attempt_id AS session_confirmation_attempt_id,
    capability.catalog_version AS session_capability_catalog_version,
    capability.capability_state AS session_capability_state,
    capability.capability_revision AS session_capability_revision,
      device.label AS session_device_label,
      device.status AS session_device_status,
      device.last_seen_at AS session_device_last_seen_at
    FROM competitor_watch_targets target
    LEFT JOIN competitor_collection_sessions session
      ON session.id = target.collection_session_id
    LEFT JOIN browser_session_devices device
      ON device.id = session.owner_device_id
    LEFT JOIN competitor_collection_session_capabilities capability
      ON capability.collection_session_id = session.id
    ${whereClause}
  `;
}

function collectionRunSelect(whereClause = "") {
  return `
    SELECT
      run.*,
      target.douyin_account_id,
      target.name AS target_name,
      target.target_kind,
      target.industry,
      target.primary_category,
      target.sub_category,
      target.collection_session_id AS target_collection_session_id,
      session.label AS collection_session_label,
      session.owner_device_id AS session_device_id,
      session.container_id AS session_container_id
    FROM competitor_collection_runs run
    JOIN competitor_watch_targets target
      ON target.id = run.watch_target_id
    LEFT JOIN competitor_collection_sessions session
      ON session.id = run.collection_session_id
    ${whereClause}
  `;
}

async function saveAccountCategories(executor, accountId, categories) {
  await executor.query(
    `DELETE FROM competitor_access_account_categories WHERE access_account_id = $1`,
    [accountId]
  );
  for (const category of categories) {
    await executor.query(
      `INSERT INTO competitor_access_account_categories (access_account_id, category_name) VALUES ($1, $2)`,
      [accountId, category]
    );
  }
}

function targetSnapshotSql() {
  return `
    JSONB_BUILD_OBJECT(
      'watchTargetId', target.id,
      'douyinAccountId', target.douyin_account_id,
      'name', target.name,
      'targetKind', target.target_kind,
      'industry', target.industry,
      'primaryCategory', target.primary_category,
      'subCategory', target.sub_category
    )
  `;
}

function sessionSnapshotSql() {
  return `
    JSONB_BUILD_OBJECT(
      'collectionSessionId', session.id,
      'collectionSessionLabel', session.label,
      'deviceId', session.owner_device_id,
      'containerId', session.container_id,
      'protocolVersion', session.protocol_version
    )
  `;
}

function createCompetitorCollectionRepository(pool) {
  async function latestPlatformCategoryCatalog(executor = pool) {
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

    async registerOrRebindCollectionSession(input) {
      return withTransaction(pool, async (client) => {
        // 新流程只以「电脑 + 独立浏览器容器」确认登录态归属，不再把工作台中
        // 的访问账号名称当作平台登录身份。相同容器重试保持幂等；容器重建则
        // 显式重新选择会话，避免不可靠的店铺 DOM 识别造成错绑。
        if (!input.accessAccountId) {
          const existing = await client.query(
            `
              SELECT id
              FROM competitor_collection_sessions
              WHERE owner_device_id = $1 AND container_id = $2
              FOR UPDATE
            `,
            [input.deviceId, input.containerId]
          );
          const sessionId = existing.rows[0]?.id;
          if (sessionId) {
            await client.query(
              `
                UPDATE competitor_collection_sessions
                SET label = $2,
                    status = 'ready',
                    verified_at = $3::timestamptz,
                    last_heartbeat_at = NOW(),
                    last_error_code = '',
                    protocol_version = $4,
                    updated_at = NOW()
                WHERE id = $1
              `,
              [sessionId, input.label, input.verifiedAt, input.protocolVersion]
            );
            return getSession(client, sessionId);
          }
          const created = await client.query(
            `
              INSERT INTO competitor_collection_sessions (
                access_account_id, owner_device_id, container_id, label, status,
                verified_at, last_heartbeat_at, protocol_version, legacy_source_scope
              )
              VALUES (NULL, $1, $2, $3, 'ready', $4::timestamptz, NOW(), $5, $6::jsonb)
              RETURNING id
            `,
            [
              input.deviceId,
              input.containerId,
              input.label,
              input.verifiedAt,
              input.protocolVersion,
              JSON.stringify(input.legacySourceScope || {}),
            ]
          );
          return getSession(client, created.rows[0]?.id);
        }
        // 锁住同一账号、同一设备的所有可恢复会话，避免两个并发绑定各自创建一条记录。
        // unbound 是本机容器已清理后的逻辑退役态，不是历史垃圾；重建容器必须复用它，
        // 才能保住既有目标、任务与审计链路。
        const sessions = await client.query(
          `
            SELECT id, container_id, status
            FROM competitor_collection_sessions
            WHERE access_account_id = $1
              AND owner_device_id = $2
              AND status <> 'disabled'
            ORDER BY updated_at DESC, id DESC
            FOR UPDATE
          `,
          [input.accessAccountId, input.deviceId]
        );
        const sessionIds = sessions.rows.map((row) => row.id);
        const targetCounts = new Map();
        if (sessionIds.length) {
          const references = await client.query(
            `
              SELECT collection_session_id, COUNT(*)::int AS count
              FROM competitor_watch_targets
              WHERE collection_session_id = ANY($1::bigint[])
                AND deleted_at IS NULL
              GROUP BY collection_session_id
            `,
            [sessionIds]
          );
          references.rows.forEach((row) => targetCounts.set(Number(row.collection_session_id), Number(row.count)));
        }
        const sameContainer = sessions.rows.find((row) => row.container_id === input.containerId);
        const recoverableUnbound = sessions.rows.find(
          (row) => row.status === 'unbound' && targetCounts.get(Number(row.id)) > 0
        );
        const active = sessions.rows.find((row) => row.status !== 'unbound');
        const kept = sameContainer || recoverableUnbound || active || sessions.rows[0] || null;
        let sessionId = kept?.id;

        if (sessionId) {
          await client.query(
            `
              UPDATE competitor_collection_sessions
              SET container_id = $2,
                  label = $3,
                  status = 'ready',
                  verified_at = $4::timestamptz,
                  last_heartbeat_at = NOW(),
                  last_error_code = '',
                  protocol_version = $5,
                  updated_at = NOW()
              WHERE id = $1
            `,
            [sessionId, input.containerId, input.label, input.verifiedAt, input.protocolVersion]
          );
        } else {
          const created = await client.query(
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
          sessionId = created.rows[0]?.id;
        }

        const staleSessionIds = sessions.rows
          .map((row) => row.id)
          .filter((id) => id !== sessionId);
        if (staleSessionIds.length) {
          // 目标先迁移；队列随后迁移。这样新任务从这一刻起只会进入保留会话。
          await client.query(
            `
              UPDATE competitor_watch_targets
              SET collection_session_id = $1, updated_at = NOW()
              WHERE collection_session_id = ANY($2::bigint[])
                AND deleted_at IS NULL
            `,
            [sessionId, staleSessionIds]
          );
          // 同一目标若已有新会话的活跃手动任务，旧任务不重复执行；其余未完成
          // 任务（包括原先已 claim/running 的孤儿）统一回到新会话重新调度。
          await client.query(
            `
              UPDATE competitor_collection_runs AS stale
              SET status = 'cancelled',
                  error_code = 'SESSION_REBOUND_SUPERSEDED',
                  error_message = '浏览器会话已重绑，重复手动任务已取消',
                  finished_at = NOW(),
                  updated_at = NOW()
              WHERE stale.collection_session_id = ANY($1::bigint[])
                AND stale.trigger_type = 'manual'
                AND stale.status IN ('queued', 'claimed', 'running', 'retrying')
                AND EXISTS (
                  SELECT 1
                  FROM competitor_collection_runs AS current
                  WHERE current.watch_target_id = stale.watch_target_id
                    AND current.collection_session_id = $2
                    AND current.trigger_type = 'manual'
                    AND current.status IN ('queued', 'claimed', 'running', 'retrying')
                )
            `,
            [staleSessionIds, sessionId]
          );
          await client.query(
            `
              UPDATE competitor_collection_runs
              SET collection_session_id = $1,
                  status = CASE
                    WHEN status IN ('claimed', 'running') THEN 'retrying'
                    ELSE status
                  END,
                  executor_device_id = CASE
                    WHEN status IN ('claimed', 'running') THEN NULL
                    ELSE executor_device_id
                  END,
                  claim_token = CASE
                    WHEN status IN ('claimed', 'running') THEN NULL
                    ELSE claim_token
                  END,
                  claim_expires_at = CASE
                    WHEN status IN ('claimed', 'running') THEN NULL
                    ELSE claim_expires_at
                  END,
                  next_attempt_at = CASE
                    WHEN status IN ('claimed', 'running') THEN NOW()
                    ELSE next_attempt_at
                  END,
                  updated_at = NOW()
              WHERE collection_session_id = ANY($2::bigint[])
                AND status IN ('queued', 'claimed', 'running', 'retrying', 'paused_for_login')
            `,
            [sessionId, staleSessionIds]
          );
          await client.query(
            `
              UPDATE competitor_collection_sessions
              SET status = 'unbound', updated_at = NOW()
              WHERE id = ANY($1::bigint[])
            `,
            [staleSessionIds]
          );
        }
        // 仅恢复因“本机容器被清理”暂停的任务；登录失效或权限不足仍必须等待人工恢复。
        await client.query(
          `
            UPDATE competitor_collection_runs
            SET status = 'retrying',
                error_code = '',
                error_message = '',
                executor_device_id = NULL,
                claim_token = NULL,
                claim_expires_at = NULL,
                finished_at = NULL,
                next_attempt_at = NOW(),
                updated_at = NOW()
            WHERE collection_session_id = $1
              AND status = 'paused_for_login'
              AND error_code = 'SESSION_CONTAINER_RETIRED'
          `,
          [sessionId]
        );
        return getSession(client, sessionId);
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

    async listCollectionWatchTargets({ includeDeleted = false } = {}) {
      const result = await pool.query(
        `${collectionTargetSelect(
          includeDeleted ? "" : "WHERE target.deleted_at IS NULL"
        )} ORDER BY target.deleted_at NULLS FIRST, target.updated_at DESC, target.id DESC`
      );
      return result.rows;
    },

    async getCollectionWatchTarget(id, { includeDeleted = false } = {}) {
      return getTarget(pool, id, { includeDeleted });
    },

    async createCollectionWatchTarget(target) {
      const result = await pool.query(
        `
          INSERT INTO competitor_watch_targets (
            douyin_account_id, canonical_platform_uid, name, target_kind,
            industry, primary_category, sub_category,
            platform_category_path, platform_category_leaf_id, platform_category_catalog_version,
            capability_revision, analysis_segment, collection_session_id
          )
          VALUES ($1, $1, $2, $3, '', '', '', $4::jsonb, $5, $6, $7, $8, $9)
          RETURNING id
        `,
        [
          target.canonicalPlatformUid,
          target.name,
          target.targetKind,
          JSON.stringify(target.platformCategoryPath),
          target.platformCategoryPath.leafId,
          target.platformCategoryPath.catalogVersion,
          target.capabilityRevision,
          target.analysisSegment,
          target.collectionSessionId,
        ]
      );
      return getTarget(pool, result.rows[0]?.id);
    },

    async updateCollectionWatchTarget(id, target) {
      const result = await pool.query(
        `
          UPDATE competitor_watch_targets
          SET douyin_account_id = $2,
              canonical_platform_uid = $2,
              name = $3,
              target_kind = $4,
              industry = '',
              primary_category = '',
              sub_category = '',
              platform_category_path = $5::jsonb,
              platform_category_leaf_id = $6,
              platform_category_catalog_version = $7,
              capability_revision = $8,
              analysis_segment = $9,
              access_account_id = NULL,
              collection_session_id = $10,
              updated_at = NOW()
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING id
        `,
        [
          id,
          target.canonicalPlatformUid,
          target.name,
          target.targetKind,
          JSON.stringify(target.platformCategoryPath),
          target.platformCategoryPath.leafId,
          target.platformCategoryPath.catalogVersion,
          target.capabilityRevision,
          target.analysisSegment,
          target.collectionSessionId,
        ]
      );
      return result.rows[0] ? getTarget(pool, id) : null;
    },

    async softDeleteCollectionWatchTarget(id) {
      return withTransaction(pool, async (client) => {
        const target = await client.query(
          `
            UPDATE competitor_watch_targets
            SET deleted_at = COALESCE(deleted_at, NOW()), updated_at = NOW()
            WHERE id = $1 AND deleted_at IS NULL
            RETURNING id
          `,
          [id]
        );
        if (!target.rows[0]) return false;
        await client.query(
          `
            UPDATE competitor_collection_runs
            SET status = 'cancelled',
                error_code = 'TARGET_DELETED',
                error_message = '同行目标已删除',
                finished_at = NOW(),
                updated_at = NOW()
            WHERE watch_target_id = $1 AND status IN ('queued', 'retrying', 'paused_for_login')
          `,
          [id]
        );
        return true;
      });
    },

    async getIdentityLookup(id) {
      const result = await pool.query(`SELECT * FROM competitor_identity_lookups WHERE id = $1`, [id]);
      return result.rows[0] || null;
    },

    async getIdentityLookupByRequestId(requestId) {
      const result = await pool.query(`SELECT * FROM competitor_identity_lookups WHERE request_id = $1`, [requestId]);
      return result.rows[0] || null;
    },

    async createIdentityLookup({ requestId, collectionSessionId, accountName, expiresAt }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_identity_lookups (
            request_id, collection_session_id, account_name, expires_at
          ) VALUES ($1, $2, $3, $4)
          RETURNING *
        `,
        [requestId, collectionSessionId, accountName, expiresAt]
      );
      return result.rows[0] || null;
    },

    async claimNextIdentityLookup({ deviceId, collectionSessionId, claimTtlSeconds, now }) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `
            UPDATE competitor_identity_lookups
            SET status = 'expired', updated_at = NOW()
            WHERE status IN ('queued', 'claimed') AND expires_at <= $1
          `,
          [now]
        );
        const candidate = await client.query(
          `
            SELECT id
            FROM competitor_identity_lookups
            WHERE collection_session_id = $1
              AND status = 'queued'
              AND expires_at > $2
            ORDER BY id
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          `,
          [collectionSessionId, now]
        );
        const id = candidate.rows[0]?.id;
        if (!id) return null;
        const result = await client.query(
          `
            UPDATE competitor_identity_lookups
            SET status = 'claimed', executor_device_id = $2, claim_token = md5(random()::text || clock_timestamp()::text),
                claimed_at = $3::timestamptz,
                claim_expires_at = $3::timestamptz + ($4::text || ' seconds')::interval,
                updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [id, deviceId, now, Number(claimTtlSeconds)]
        );
        return result.rows[0] || null;
      });
    },

    async completeIdentityLookup({ id, deviceId, claimToken, candidates }) {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'succeeded', candidates = $4::jsonb, error_code = '', error_message = '',
              completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'claimed' AND executor_device_id = $2 AND claim_token = $3
            AND expires_at > NOW() AND claim_expires_at > NOW()
          RETURNING *
        `,
        [id, deviceId, claimToken, JSON.stringify(candidates)]
      );
      return result.rows[0] || null;
    },

    async failIdentityLookup({ id, deviceId, claimToken, errorCode, errorMessage }) {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'failed', error_code = $4, error_message = $5, completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'claimed' AND executor_device_id = $2 AND claim_token = $3
          RETURNING *
        `,
        [id, deviceId, claimToken, errorCode, errorMessage]
      );
      return result.rows[0] || null;
    },

    async hasActiveCollectionRunsForTarget({ targetId }) {
      const result = await pool.query(
        `
          SELECT EXISTS (
            SELECT 1
            FROM competitor_collection_runs
            WHERE watch_target_id = $1
              AND status IN ('queued', 'claimed', 'running', 'retrying')
          ) AS active
        `,
        [Number(targetId)]
      );
      return Boolean(result.rows[0]?.active);
    },

    async listCollectionRuns({ limit = 50, beforeId = null } = {}) {
      const normalizedLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
      const result = await pool.query(
        `${collectionRunSelect(
          "WHERE ($2::bigint IS NULL OR run.id < $2::bigint)"
        )} ORDER BY run.id DESC LIMIT $1`,
        [normalizedLimit, beforeId ? Number(beforeId) : null]
      );
      return result.rows;
    },

    // dashboard 读模型（目标架构 §5.2）：某会话待执行队列，按入队顺序
    async listQueuedCollectionRuns({ collectionSessionId = null } = {}) {
      const conditions = ["run.status IN ('queued', 'retrying')"];
      const params = [];
      if (collectionSessionId) {
        params.push(Number(collectionSessionId));
        conditions.push(`run.collection_session_id = $${params.length}`);
      }
      const result = await pool.query(
        `${collectionRunSelect(`WHERE ${conditions.join(" AND ")}`)} ORDER BY run.collection_session_id, run.queue_entered_at NULLS LAST, run.scheduled_for, run.id`,
        params
      );
      return result.rows;
    },

    // dashboard revision：跨表最新更新时间的最大值，任何变化都会推进 revision
    async collectionRevision() {
      const result = await pool.query(
        `
          SELECT GREATEST(
            (SELECT MAX(updated_at) FROM competitor_collection_runs),
            (SELECT MAX(updated_at) FROM competitor_collection_sessions),
            (SELECT MAX(updated_at) FROM competitor_watch_targets),
            (SELECT MAX(created_at) FROM competitor_collection_run_events)
          ) AS revision
        `
      );
      return result.rows[0]?.revision || null;
    },

    async getCollectionRun(id) {
      return getRun(pool, id);
    },

    async listCollectionHealth({ businessDate }) {
      const result = await pool.query(
        `
          WITH latest AS (
            SELECT DISTINCT ON (run.watch_target_id)
              run.*
            FROM competitor_collection_runs run
            WHERE run.business_date = $1::date
              AND run.trigger_type = 'scheduled'
            ORDER BY run.watch_target_id, run.created_at DESC, run.id DESC
          )
          SELECT
            target.id AS watch_target_id,
            target.douyin_account_id,
            target.target_kind,
            target.primary_category,
            session.id AS collection_session_id,
            session.label AS collection_session_label,
            CASE
              WHEN session.status = 'ready'
                AND (device.last_seen_at IS NULL OR device.last_seen_at < NOW() - INTERVAL '15 minutes')
                THEN 'offline'
              ELSE session.status
            END AS session_status,
            session.protocol_version,
            device.label AS device_label,
            device.status AS device_status,
            device.last_seen_at,
            latest.id AS run_id,
            latest.status AS run_status,
            latest.error_code,
            latest.error_message,
            latest.scheduled_for,
            latest.finished_at
          FROM competitor_watch_targets target
          JOIN competitor_collection_sessions session
            ON session.id = target.collection_session_id
          JOIN browser_session_devices device
            ON device.id = session.owner_device_id
          LEFT JOIN latest ON latest.watch_target_id = target.id
          WHERE target.deleted_at IS NULL
          ORDER BY session.label, target.id
        `,
        [businessDate]
      );
      return result.rows;
    },

    async countCollectionManualRuns({ businessDate }) {
      const result = await pool.query(
        `
          SELECT status, COUNT(*)::integer AS count
          FROM competitor_collection_runs
          WHERE business_date = $1::date
            AND trigger_type = 'manual'
          GROUP BY status
        `,
        [businessDate]
      );
      return result.rows;
    },

    // 目标架构 §7：12:00 是建单时间不是硬失败线；建单即入队，SLA 由 recompute 计算
    async createScheduledCollectionRuns({ scheduledFor, businessDate, retryDeadlineAt, now }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_collection_runs (
            watch_target_id, collection_session_id, page_route, trigger_type,
            scheduled_for, business_date, status, retry_deadline_at, queue_entered_at,
            target_snapshot, source_snapshot
          )
          SELECT
            target.id,
            session.id,
            CASE WHEN target.target_kind = 'creator' THEN 'buyin' ELSE 'compass' END,
            'scheduled',
            $1::timestamptz,
            $2::date,
            'queued',
            $3::timestamptz,
            $4::timestamptz,
            ${targetSnapshotSql()},
            ${sessionSnapshotSql()}
          FROM competitor_watch_targets target
          JOIN competitor_collection_sessions session
            ON session.id = target.collection_session_id
          WHERE target.deleted_at IS NULL
            AND session.status <> 'unbound'
          ON CONFLICT (watch_target_id, scheduled_for)
            WHERE trigger_type = 'scheduled'
            DO NOTHING
          RETURNING id
        `,
        [scheduledFor, businessDate, retryDeadlineAt, now]
      );
      if (!result.rows.length) return [];
      const ids = result.rows.map((row) => row.id);
      const rows = await pool.query(
        `${collectionRunSelect("WHERE run.id = ANY($1::bigint[])")} ORDER BY run.id`,
        [ids]
      );
      return rows.rows;
    },

    async markExpiredCollectionRuns({ now }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs
          SET status = 'missed',
              error_code = 'SESSION_SLA_EXCEEDED',
              error_message = '超过该会话预计执行时限，当天不再自动补抓',
              finished_at = $1::timestamptz,
              claim_expires_at = NULL,
              updated_at = NOW()
          WHERE trigger_type = 'scheduled'
            AND status IN ('queued', 'claimed', 'running', 'retrying')
            AND execution_sla_at IS NOT NULL
            AND execution_sla_at <= $1::timestamptz
          RETURNING id
        `,
        [now]
      );
      return result.rowCount;
    },

    // 会话近 7 天成功 run 的平均执行耗时（秒）：SLA 估算样本（目标架构 §7）
    async avgExecutionSecondsForSession({ collectionSessionId }) {
      const result = await pool.query(
        `
          SELECT AVG(EXTRACT(EPOCH FROM (captured_at - claimed_at))) AS avg_seconds
          FROM competitor_collection_runs
          WHERE collection_session_id = $1
            AND status = 'succeeded'
            AND claimed_at IS NOT NULL
            AND captured_at IS NOT NULL
            AND captured_at > claimed_at
            AND captured_at >= NOW() - INTERVAL '7 days'
        `,
        [Number(collectionSessionId)]
      );
      const value = Number(result.rows[0]?.avg_seconds);
      return Number.isFinite(value) && value > 0 ? value : null;
    },

    // 重算某会话待执行队列的 SLA：按入队顺序逐个累加平均耗时（目标架构 §7）
    async recomputeCollectionSessionSla({ collectionSessionId, avgExecutionSeconds }) {
      const avg = Number(avgExecutionSeconds) > 0 ? Number(avgExecutionSeconds) : 300;
      await pool.query(
        `
          WITH queued AS (
            SELECT
              id,
              queue_entered_at,
              ROW_NUMBER() OVER (ORDER BY queue_entered_at NULLS LAST, scheduled_for, id) AS position
            FROM competitor_collection_runs
            WHERE collection_session_id = $1
              AND status IN ('queued', 'retrying')
          )
          UPDATE competitor_collection_runs run
          SET execution_sla_at = queued.queue_entered_at
                + (queued.position * $2::double precision * INTERVAL '1 second'),
              updated_at = NOW()
          FROM queued
          WHERE run.id = queued.id
        `,
        [Number(collectionSessionId), avg]
      );
    },

    async createManualCollectionRun({ watchTargetId, collectionSessionId, scheduledFor, businessDate }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_collection_runs (
            watch_target_id, collection_session_id, page_route, trigger_type,
            scheduled_for, business_date, status, queue_entered_at, target_snapshot, source_snapshot
          )
          SELECT
            target.id,
            session.id,
            CASE WHEN target.target_kind = 'creator' THEN 'buyin' ELSE 'compass' END,
            'manual',
            $3::timestamptz,
            $4::date,
            'queued',
            $3::timestamptz,
            ${targetSnapshotSql()},
            ${sessionSnapshotSql()}
          FROM competitor_watch_targets target
          JOIN competitor_collection_sessions session
            ON session.id = target.collection_session_id
          WHERE target.id = $1
            AND target.collection_session_id = $2
            AND target.deleted_at IS NULL
            AND session.status = 'ready'
          ON CONFLICT (watch_target_id, collection_session_id)
            WHERE trigger_type = 'manual'
              AND status IN ('queued', 'claimed', 'running', 'retrying')
            DO UPDATE SET updated_at = competitor_collection_runs.updated_at
          RETURNING id
        `,
        [watchTargetId, collectionSessionId, scheduledFor, businessDate]
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    async claimNextCollectionRun({ deviceId, collectionSessionId, claimTtlSeconds, now }) {
      return withTransaction(pool, async (client) => {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [String(deviceId)]);
        await client.query(
          `
            UPDATE competitor_collection_runs
            SET status = 'missed',
                error_code = 'SESSION_SLA_EXCEEDED',
                error_message = '超过该会话预计执行时限，当天不再自动补抓',
                finished_at = $1::timestamptz,
                claim_expires_at = NULL,
                updated_at = NOW()
            WHERE trigger_type = 'scheduled'
              AND status IN ('queued', 'claimed', 'running', 'retrying')
              AND execution_sla_at IS NOT NULL
              AND execution_sla_at <= $1::timestamptz
          `,
          [now]
        );
        const result = await client.query(
          `
            WITH candidate AS (
              SELECT run.id
              FROM competitor_collection_runs run
              JOIN competitor_collection_sessions session
                ON session.id = run.collection_session_id
              JOIN competitor_watch_targets target
                ON target.id = run.watch_target_id
              WHERE run.status IN ('queued', 'retrying')
                AND run.collection_session_id = $2
                AND session.owner_device_id = $1
                AND session.status = 'ready'
                AND target.deleted_at IS NULL
                AND (run.next_attempt_at IS NULL OR run.next_attempt_at <= $3::timestamptz)
                AND (run.execution_sla_at IS NULL OR run.execution_sla_at > $3::timestamptz)
                AND NOT EXISTS (
                  SELECT 1
                  FROM competitor_collection_runs active_run
                  WHERE active_run.executor_device_id = $1
                    AND active_run.status IN ('claimed', 'running')
                    AND active_run.claim_expires_at > $3::timestamptz
                )
              ORDER BY run.queue_entered_at NULLS LAST, run.scheduled_for, run.id
              FOR UPDATE OF run SKIP LOCKED
              LIMIT 1
            )
            UPDATE competitor_collection_runs run
            SET status = 'claimed',
                executor_device_id = $1,
                claimed_at = $3::timestamptz,
                claim_expires_at = $3::timestamptz + ($4::integer * INTERVAL '1 second'),
                claim_token = md5(random()::text || clock_timestamp()::text || run.id::text),
                attempt_count = run.attempt_count + 1,
                progress = 'claimed',
                updated_at = NOW()
            FROM candidate
            WHERE run.id = candidate.id
            RETURNING run.id
          `,
          [deviceId, collectionSessionId, now, claimTtlSeconds]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
    },

    async completeCollectionRun({ runId, deviceId, claimToken, resultSnapshot, evidenceSnapshot, evidenceState, evidenceErrorCode, capturedAt, outcome, snapshotState, projectionStatus, projectionError }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs run
          SET status = 'succeeded',
              result_snapshot = $4::jsonb,
              evidence_snapshot = $5::jsonb,
              evidence_state = $6,
              evidence_expires_at = NOW() + INTERVAL '90 days',
              outcome = COALESCE(NULLIF($7, ''), outcome),
              snapshot_state = COALESCE(NULLIF($8, ''), snapshot_state),
              projection_status = COALESCE(NULLIF($11, ''), projection_status),
              projection_error = CASE WHEN $12 <> '' THEN $12 ELSE projection_error END,
              error_code = CASE WHEN $9 <> '' THEN $9 ELSE '' END,
              error_message = CASE WHEN $9 <> '' THEN '排障证据已截断' ELSE '' END,
              captured_at = $10::timestamptz,
              finished_at = NOW(),
              claim_expires_at = NULL,
              progress = 'reported',
              updated_at = NOW()
          WHERE run.id = $1
            AND run.status IN ('claimed', 'running')
            AND run.executor_device_id = $2
            AND run.claim_token = $3
            AND run.claim_expires_at > NOW()
          RETURNING run.id
        `,
        [
          runId,
          deviceId,
          claimToken,
          JSON.stringify(resultSnapshot || {}),
          JSON.stringify(evidenceSnapshot || {}),
          evidenceState || 'none',
          outcome || '',
          snapshotState || resultSnapshot?.snapshotState || resultSnapshot?.snapshot_state || '',
          evidenceErrorCode || '',
          capturedAt,
          projectionStatus || '',
          projectionError || '',
        ]
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    // 投影状态（目标架构 §4.2）：run 本体保持成功，投影结果独立记录
    async setCollectionRunProjection({ runId, projectionStatus, projectionError = "" }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs
          SET projection_status = $2,
              projection_error = $3,
              updated_at = NOW()
          WHERE id = $1
          RETURNING id
        `,
        [Number(runId), String(projectionStatus || ""), String(projectionError || "").slice(0, 500)]
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    async failCollectionRun({ runId, deviceId, claimToken, status, errorCode, errorMessage, nextAttemptAt, outcome, snapshotState }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs run
          SET status = $4,
              error_code = $5,
              error_message = $6,
              next_attempt_at = $7::timestamptz,
              outcome = COALESCE(NULLIF($8, ''), outcome),
              snapshot_state = COALESCE(NULLIF($9, ''), snapshot_state),
              finished_at = CASE WHEN $4 = 'retrying' THEN NULL ELSE NOW() END,
              claim_expires_at = NULL,
              updated_at = NOW()
          WHERE run.id = $1
            AND run.status IN ('claimed', 'running')
            AND run.executor_device_id = $2
            AND run.claim_token = $3
            AND run.claim_expires_at > NOW()
          RETURNING run.id
        `,
        [runId, deviceId, claimToken, status, errorCode, errorMessage, nextAttemptAt, outcome || '', snapshotState || '']
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    // 管理器模型的执行进度回报：只推进阶段与执行器信息，不改任务状态。
    // progress 记录任务卡在哪一环，executor_info 记录上报时的插件版本/协议。
    async updateCollectionRunProgress({ runId, deviceId, claimToken, progress, executorInfo }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs run
          SET progress = $4,
              executor_info = CASE WHEN $5::jsonb = '{}'::jsonb THEN executor_info ELSE $5::jsonb END,
              updated_at = NOW()
          WHERE run.id = $1
            AND run.status IN ('claimed', 'running')
            AND run.executor_device_id = $2
            AND run.claim_token = $3
            AND run.claim_expires_at > NOW()
          RETURNING run.id
        `,
        [runId, deviceId, claimToken, progress, JSON.stringify(executorInfo || {})]
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    async pauseCollectionSessionQueue({ collectionSessionId, errorCode, errorMessage }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs
          SET status = 'paused_for_login',
              error_code = $2,
              error_message = $3,
              finished_at = NOW(),
              updated_at = NOW()
          WHERE collection_session_id = $1
            AND status IN ('queued', 'retrying')
        `,
        [collectionSessionId, errorCode, errorMessage]
      );
      await pool.query(
        `
          UPDATE competitor_collection_sessions
          SET status = 'needs_login', last_error_code = $2, updated_at = NOW()
          WHERE id = $1
        `,
        [collectionSessionId, errorCode]
      );
      return result.rowCount;
    },

    async clearExpiredCollectionEvidence({ limit = 200 }) {
      const result = await pool.query(
        `
          WITH expired AS (
            SELECT id
            FROM competitor_collection_runs
            WHERE evidence_state IN ('available', 'truncated')
              AND evidence_expires_at <= NOW()
            ORDER BY evidence_expires_at, id
            LIMIT $1
            FOR UPDATE SKIP LOCKED
          )
          UPDATE competitor_collection_runs run
          SET evidence_snapshot = '{}'::jsonb,
              evidence_state = 'expired',
              updated_at = NOW()
          FROM expired
          WHERE run.id = expired.id
          RETURNING run.id
        `,
        [Math.max(1, Math.min(1000, Number(limit) || 200))]
      );
      return result.rowCount;
    },

    // run 事件时间线（目标架构 §5.1）：只追加，不更新不删除。
    // payload 必须在调用方完成脱敏（禁止 Cookie、凭据、页面全文）。
    async appendRunEvent({
      runId = null,
      eventType,
      occurredAt = null,
      targetId = null,
      collectionSessionId = null,
      deviceId = "",
      adapter = "",
      outcome = "",
      errorCode = "",
      payload = {},
    }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_collection_run_events (
            run_id, event_type, occurred_at, target_id, collection_session_id,
            device_id, adapter, outcome, error_code, payload
          )
          VALUES ($1, $2, COALESCE($3::timestamptz, NOW()), $4, $5, $6, $7, $8, $9, $10::jsonb)
          RETURNING *
        `,
        [
          runId,
          String(eventType || "").slice(0, 60),
          occurredAt,
          targetId,
          collectionSessionId,
          String(deviceId || "").slice(0, 160),
          String(adapter || "").slice(0, 40),
          String(outcome || "").slice(0, 40),
          String(errorCode || "").slice(0, 80),
          JSON.stringify(payload || {}),
        ]
      );
      return result.rows[0] || null;
    },

    // cursor 分页（目标架构 §5.2）：cursor = 上一页最后一条的 id
    async listRunEvents({ runId = null, targetId = null, collectionSessionId = null, beforeId = null, limit = 50 } = {}) {
      const conditions = [];
      const params = [];
      if (runId) {
        params.push(Number(runId));
        conditions.push(`run_id = $${params.length}`);
      }
      if (targetId) {
        params.push(Number(targetId));
        conditions.push(`target_id = $${params.length}`);
      }
      if (collectionSessionId) {
        params.push(Number(collectionSessionId));
        conditions.push(`collection_session_id = $${params.length}`);
      }
      if (beforeId) {
        params.push(Number(beforeId));
        conditions.push(`id < $${params.length}`);
      }
      params.push(Math.max(1, Math.min(200, Number(limit) || 50)));
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await pool.query(
        `
          SELECT *
          FROM competitor_collection_run_events
          ${where}
          ORDER BY id DESC
          LIMIT $${params.length}
        `,
        params
      );
      return result.rows;
    },
  };
}

module.exports = {
  createCompetitorCollectionRepository,
};
