const { withTransaction } = require("./transaction");
const { collectionTargetSelect } = require("./competitor-collection-repository-support");
const { createCompetitorRepository } = require("./competitor-repository");
const { resolveTargetProfileConfirmation, normalizeLookupProfileConfirmation } = require("../../domain/competitor-confirmed-profile");
const { isDeepStrictEqual } = require("node:util");
const { collectionError } = require("../../domain/competitor-collection");
const { randomUUID } = require("node:crypto");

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
    // target must already have passed service category normalization. No public route yet.
    async createConfirmedWatchTarget(target, { lookupId, expectedRevision, avatarAsset = null }) {
      if (!Number.isSafeInteger(lookupId) || lookupId <= 0 || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw collectionError("确认结果或版本不正确", 409, "INVALID_PROFILE_SAVE_INPUT");
      }
      const creationInput = JSON.parse(JSON.stringify({ canonicalPlatformUid: target.canonicalPlatformUid, targetKind: target.targetKind,
        collectionSessionId: target.collectionSessionId, platformCategoryPath: target.platformCategoryPath,
        capabilityRevision: target.capabilityRevision, analysisSegment: target.analysisSegment, expectedRevision }));
      return withTransaction(pool, async client => {
        const lookup = (await client.query(`SELECT *, expires_at > clock_timestamp() AS result_valid
          FROM competitor_identity_lookups WHERE id = $1 FOR UPDATE`, [lookupId])).rows[0];
        if (!lookup || lookup.status !== "succeeded" || lookup.result_valid !== true) {
          throw collectionError("确认结果已失效", 409, "PROFILE_CONFIRMATION_EXPIRED");
        }
        const profile = normalizeLookupProfileConfirmation(lookup, lookup.confirmed_profile);
        if (!profile || profile.canonicalPlatformUid !== target.canonicalPlatformUid
          || profile.targetKind !== target.targetKind || Number(lookup.collection_session_id) !== Number(target.collectionSessionId)) {
          throw collectionError("确认结果与新目标不一致", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
        }
        const session = (await client.query("SELECT * FROM competitor_collection_sessions WHERE id = $1 FOR SHARE",
          [target.collectionSessionId])).rows[0];
        if (!session || ["unbound", "disabled"].includes(session.status)
          || !lookup.executor_device_id || lookup.executor_device_id !== session.owner_device_id) {
          throw collectionError("确认会话已变化", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
        }
        if (lookup.profile_save_receipt) {
          if (!isDeepStrictEqual(lookup.profile_save_receipt.creationInput, creationInput)) {
            throw collectionError("该结果已用于其他保存", 409, "PROFILE_SAVE_RECEIPT_CONFLICT");
          }
          return lookup.profile_save_receipt;
        }
        if (lookup.watch_target_id != null) throw collectionError("更新结果不能用于新建目标", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
        const writes = createWatchTargetRepository(pool);
        const created = await writes.createCollectionWatchTarget({ ...target, name: profile.name }, client);
        const targetId = Number(created.id);
        await client.query("UPDATE competitor_identity_lookups SET watch_target_id = $2 WHERE id = $1", [lookupId, targetId]);
        const saved = await writes.saveConfirmedTargetProfile({ targetId, lookupId, expectedProfileUid: null, expectedRevision, avatarAsset }, client);
        const receipt = { ...saved, creationInput };
        await client.query("UPDATE competitor_identity_lookups SET profile_save_receipt = $2::jsonb WHERE id = $1", [lookupId, JSON.stringify(receipt)]);
        return receipt;
      });
    },
    // Not exposed through HTTP until authenticated final-page reporting and
    // projection revision protection are wired. Lock order: target -> lookup
    // -> profile. Only server-held confirmation data supplies saved metadata.
    async saveConfirmedTargetProfile({ targetId, lookupId, expectedProfileUid = null, expectedRevision, avatarAsset = null }, executor = null) {
      if (!Number.isSafeInteger(targetId) || targetId <= 0 || !Number.isSafeInteger(lookupId) || lookupId <= 0
        || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0
        || !(expectedProfileUid === null || (typeof expectedProfileUid === "string" && expectedProfileUid.length > 0))) {
        throw collectionError("资料保存参数不正确", 409, "INVALID_PROFILE_SAVE_INPUT");
      }
      const transact = executor ? operation => operation(executor) : operation => withTransaction(pool, operation);
      return transact(async (client) => {
        const target = (await client.query("SELECT * FROM competitor_watch_targets WHERE id = $1 FOR UPDATE", [targetId])).rows[0];
        const lookup = (await client.query(`SELECT *, expires_at > clock_timestamp() AS result_valid
          FROM competitor_identity_lookups WHERE id = $1 FOR UPDATE`, [lookupId])).rows[0];
        const profile = resolveTargetProfileConfirmation(target, lookup);
        const session = (await client.query("SELECT * FROM competitor_collection_sessions WHERE id = $1 FOR SHARE", [target.collection_session_id])).rows[0];
        if (!session || ["unbound", "disabled"].includes(session.status)
          || !lookup.executor_device_id || lookup.executor_device_id !== session.owner_device_id) {
          throw collectionError("确认结果所属会话或终端已变化，请重新确认", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
        }
        const receipt = lookup.profile_save_receipt;
        if (receipt) {
          if (receipt.expectedRevision !== expectedRevision || receipt.expectedProfileUid !== expectedProfileUid) {
            throw collectionError("该确认结果已经用于其他保存请求", 409, "PROFILE_SAVE_RECEIPT_CONFLICT");
          }
          return receipt;
        }
        if ((target.confirmed_profile_uid || null) !== expectedProfileUid) {
          throw collectionError("资料关联已更新，请刷新后重试", 409, "PROFILE_REVISION_CONFLICT");
        }
        let stored;
        if (target.confirmed_profile_uid) {
          stored = (await client.query("SELECT * FROM competitor_profiles WHERE uid = $1 FOR UPDATE", [target.confirmed_profile_uid])).rows[0];
          if (!stored) throw collectionError("关联资料不存在", 409, "PROFILE_ASSOCIATION_MISSING");
        } else {
          const matches = await client.query(`SELECT * FROM competitor_profiles
            WHERE uid = $1 OR ($2 <> '' AND douyin_account_id = $2)
            ORDER BY uid FOR UPDATE`, [profile.pageUid, profile.douyinAccountId]);
          if (matches.rows.length > 1) throw collectionError("历史资料关联有歧义，请核对资料", 409, "PROFILE_ASSOCIATION_AMBIGUOUS");
          stored = matches.rows[0];
          if (!stored) {
            if (expectedRevision !== 0) throw collectionError("资料版本已变化", 409, "PROFILE_REVISION_CONFLICT");
            stored = (await client.query(`INSERT INTO competitor_profiles (uid, douyin_account_id)
              VALUES ($1, $2) RETURNING *`, [`confirmed-${randomUUID()}`, profile.douyinAccountId || null])).rows[0];
          }
        }
        if (stored.douyin_account_id && profile.douyinAccountId && stored.douyin_account_id !== profile.douyinAccountId) {
          throw collectionError("确认账号与原资料不一致", 409, "PROFILE_CONFIRMATION_IDENTITY_MISMATCH");
        }
        if (avatarAsset && (avatarAsset.sourceUrl !== profile.avatar || !avatarAsset.objectKey
          || !["image/png", "image/jpeg", "image/webp"].includes(avatarAsset.contentType))) {
          throw collectionError("头像与确认资料不一致", 409, "AVATAR_CONFIRMATION_MISMATCH");
        }
        const saved = await createCompetitorRepository(pool).updateConfirmedProfileMetadata({
          profileUid: stored.uid, expectedRevision, name: profile.name, avatar: "", profileUrl: profile.profileUrl, avatarAsset,
        }, client);
        if (!saved) throw collectionError("资料版本已变化，请刷新后重试", 409, "PROFILE_REVISION_CONFLICT");
        await client.query(`UPDATE competitor_watch_targets SET confirmed_profile_uid = $2,
          name = $3, updated_at = NOW() WHERE id = $1`, [targetId, saved.uid, saved.name]);
        const result = { targetId, lookupId, profileUid: saved.uid, revision: String(saved.metadata_revision), expectedProfileUid, expectedRevision };
        await client.query("UPDATE competitor_identity_lookups SET profile_save_receipt = $2::jsonb WHERE id = $1", [lookupId, JSON.stringify(result)]);
        return result;
      });
    },

    async getProfileAvatarAsset(profileUid) {
      const result = await pool.query("SELECT avatar_object_key, avatar_content_type FROM competitor_profiles WHERE uid = $1", [profileUid]);
      return result.rows[0] || null;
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

    async createCollectionWatchTarget(target, executor = pool) {
      const result = await executor.query(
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
      return getTarget(executor, result.rows[0]?.id);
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
