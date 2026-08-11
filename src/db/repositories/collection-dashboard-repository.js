const { withTransaction } = require("./transaction");
const {
  collectionRunSelect,
  collectionSessionSelect,
  collectionTargetSelect,
} = require("./competitor-collection-repository-support");

// 当前账本必须来自同一个 PostgreSQL snapshot。把目标、会话、最新任务和
// 今日健康拆开读取会让前端把不同事实点拼成同一行；这里保持只读查询职责，
// 不引入缓存或额外的状态表。
function createCollectionDashboardRepository(pool) {
  return {
    async readCollectionDashboard({ businessDate }) {
      return withTransaction(pool, async (client) => {
        await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const operation = await client.query("SELECT CURRENT_TIMESTAMP AS computed_at");

        const targets = await client.query(
          `${collectionTargetSelect("WHERE target.deleted_at IS NULL")} ORDER BY target.updated_at DESC, target.id DESC`
        );
        const sessions = await client.query(
          `${collectionSessionSelect("WHERE session.status <> 'unbound'")} ORDER BY session.status, session.updated_at DESC, session.id DESC`
        );
        const latestRuns = await client.query(
          `${collectionRunSelect(`
            WHERE run.id IN (
              SELECT DISTINCT ON (latest_run.watch_target_id) latest_run.id
              FROM competitor_collection_runs latest_run
              JOIN competitor_watch_targets latest_target
                ON latest_target.id = latest_run.watch_target_id
              WHERE latest_target.deleted_at IS NULL
              ORDER BY latest_run.watch_target_id, latest_run.created_at DESC, latest_run.id DESC
            )
          `)} ORDER BY run.watch_target_id, run.id DESC`
        );
        const health = await client.query(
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
        const manualCounts = await client.query(
          `
            SELECT status, COUNT(*)::integer AS count
            FROM competitor_collection_runs
            WHERE business_date = $1::date
              AND trigger_type = 'manual'
            GROUP BY status
          `,
          [businessDate]
        );
        const queuedRuns = await client.query(
          `${collectionRunSelect("WHERE run.status IN ('queued', 'retrying')")} ORDER BY run.collection_session_id, run.queue_entered_at NULLS LAST, run.scheduled_for, run.id`
        );
        const revision = await client.query(
          `
            SELECT GREATEST(
              (SELECT MAX(updated_at) FROM competitor_collection_runs),
              (SELECT MAX(updated_at) FROM competitor_collection_sessions),
              (SELECT MAX(updated_at) FROM competitor_watch_targets),
              (SELECT MAX(created_at) FROM competitor_collection_run_events)
            ) AS revision
          `
        );

        return {
          targets: targets.rows,
          sessions: sessions.rows,
          latestRuns: latestRuns.rows,
          health: health.rows,
          manualCounts: manualCounts.rows,
          queuedRuns: queuedRuns.rows,
          revision: revision.rows[0]?.revision || null,
          computedAt: operation.rows[0]?.computed_at || null,
        };
      });
    },
  };
}

module.exports = { createCollectionDashboardRepository };
