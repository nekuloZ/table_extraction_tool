const { withTransaction } = require("./transaction");
const { collectionTargetSelect } = require("./competitor-collection-repository-support");

function createWatchTargetRepository(pool) {  async function getTarget(executor, id, { includeDeleted = false } = {}) {
    const result = await executor.query(
      `${collectionTargetSelect(
        `WHERE target.id = $1${includeDeleted ? "" : " AND target.deleted_at IS NULL"}`
      )} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  return {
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

  };
}

module.exports = { createWatchTargetRepository };
