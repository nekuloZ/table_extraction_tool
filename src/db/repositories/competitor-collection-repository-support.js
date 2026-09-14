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
      (session.last_heartbeat_at >= NOW() - INTERVAL '15 minutes') AS terminal_online,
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
          AND (session.last_heartbeat_at IS NULL OR session.last_heartbeat_at < NOW() - INTERVAL '15 minutes')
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
      profile.uid AS profile_uid,
      profile.metadata_revision::text AS profile_revision,
      profile.profile_url AS confirmed_profile_url,
      profile.avatar AS confirmed_profile_avatar,
      session.label AS collection_session_label,
      CASE
        WHEN session.status = 'ready'
          AND (session.last_heartbeat_at IS NULL OR session.last_heartbeat_at < NOW() - INTERVAL '15 minutes')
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
    LEFT JOIN competitor_profiles profile ON profile.uid = target.confirmed_profile_uid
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
    "DELETE FROM competitor_access_account_categories WHERE access_account_id = $1",
    [accountId]
  );
  for (const category of categories) {
    await executor.query(
      "INSERT INTO competitor_access_account_categories (access_account_id, category_name) VALUES ($1, $2)",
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

module.exports = {
  catalogFingerprint,
  catalogVersionForFingerprint,
  collectionAccountSelect,
  collectionSessionSelect,
  collectionTargetSelect,
  collectionRunSelect,
  saveAccountCategories,
  sessionSnapshotSql,
  targetSnapshotSql,
};
