const { withTransaction } = require("./transaction");

function dateText(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function mergeSourceKeywords(...values) {
  const seen = new Set();
  const items = [];
  values
    .flatMap((value) => String(value || "").split(/[、,，]/))
    .map((value) => value.trim())
    .filter(Boolean)
    .forEach((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      items.push(value);
    });
  return items.join("、");
}

function manualTagText(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return (
    value.tag ||
    value.label ||
    value.name ||
    value.title ||
    value.value ||
    value.text ||
    value.productName ||
    value.productTitle ||
    ""
  );
}

function mergeManualTags(...values) {
  const seen = new Set();
  const tags = [];
  values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .flatMap((value) => String(manualTagText(value) || "").split(/[、,，/|]/))
    .map((value) => String(value || "").replace(/\s+/g, " ").trim())
    .filter((value) => value && value !== "[object Object]")
    .forEach((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      tags.push(value.slice(0, 40));
    });
  return tags.slice(0, 8);
}

function createCompetitorRepository(pool) {
  async function existingLiveKeyForNaturalSession(session) {
    if (!session.profileUid || !session.liveStartedAt) return "";
    const result = await pool.query(
      `
        SELECT live_key
        FROM competitor_live_sessions
        WHERE
          profile_uid = $1
          AND live_started_at = $2::timestamptz
          AND duration_seconds IS NOT DISTINCT FROM $3::integer
        ORDER BY scraped_at DESC NULLS LAST, id DESC
        LIMIT 1
      `,
      [session.profileUid, session.liveStartedAt, session.durationSeconds ?? null]
    );
    return result.rows[0]?.live_key || "";
  }

  async function dedupeNaturalSessions({
    profileUid,
    liveStartedAt = null,
    durationSeconds = null,
  } = {}) {
    if (!profileUid) return 0;
    const params = [profileUid];
    const conditions = ["profile_uid = $1", "live_started_at IS NOT NULL"];
    if (liveStartedAt) {
      params.push(liveStartedAt);
      conditions.push(`live_started_at = $${params.length}::timestamptz`);
      params.push(durationSeconds);
      conditions.push(
        `duration_seconds IS NOT DISTINCT FROM $${params.length}::integer`
      );
    }
    const result = await pool.query(
      `
        WITH ranked AS (
          SELECT
            id,
            ROW_NUMBER() OVER (
              PARTITION BY
                profile_uid,
                live_started_at,
                COALESCE(duration_seconds, -1)
              ORDER BY scraped_at DESC NULLS LAST, id DESC
            ) AS row_rank
          FROM competitor_live_sessions
          WHERE ${conditions.join(" AND ")}
        )
        DELETE FROM competitor_live_sessions deleted_session
        USING ranked
        WHERE deleted_session.id = ranked.id
          AND ranked.row_rank > 1
        RETURNING deleted_session.id
      `,
      params
    );
    return result.rowCount;
  }

  return {
    async listProfiles({ keyword = "", limit = 50 } = {}) {
      const params = [];
      const conditions = [];
      if (keyword) {
        params.push(`%${keyword}%`);
        conditions.push(
          `(profile.source_keyword ILIKE $${params.length} OR profile.name ILIKE $${params.length})`
        );
      }
      params.push(Math.min(Math.max(Number(limit) || 50, 1), 200));
      const whereClause = conditions.length
        ? `WHERE ${conditions.join(" AND ")}`
        : "";
      const result = await pool.query(
        `
          SELECT
            profile.*,
            COUNT(session.id)::INTEGER AS session_count,
            MAX(session.scraped_at) AS latest_session_scraped_at
          FROM competitor_profiles profile
          LEFT JOIN competitor_live_sessions session
            ON session.profile_uid = profile.uid
          ${whereClause}
          GROUP BY profile.uid
          ORDER BY profile.updated_at DESC, profile.uid
          LIMIT $${params.length}
        `,
        params
      );
      return result.rows;
    },

    async listSessions({ profileUid = "", keyword = "", limit = null } = {}) {
      const params = [];
      const conditions = [];
      let limitClause = "";
      if (profileUid) {
        params.push(profileUid);
        conditions.push(`session.profile_uid = $${params.length}`);
      }
      if (keyword) {
        params.push(`%${keyword}%`);
        conditions.push(
          `(profile.source_keyword ILIKE $${params.length} OR profile.name ILIKE $${params.length})`
        );
      }
      const requestedLimit = Number(limit);
      if (Number.isFinite(requestedLimit) && requestedLimit > 0) {
        params.push(Math.min(Math.max(requestedLimit, 1), 5000));
        limitClause = `LIMIT $${params.length}`;
      }
      const whereClause = conditions.length
        ? `WHERE ${conditions.join(" AND ")}`
        : "";
      const result = await pool.query(
        `
          SELECT
            session.*,
            profile.name AS profile_name,
            profile.avatar AS profile_avatar,
            profile.summary AS profile_summary,
            profile.profile_url,
            profile.source_keyword
          FROM competitor_live_sessions session
          JOIN competitor_profiles profile
            ON profile.uid = session.profile_uid
          ${whereClause}
          ORDER BY
            session.live_started_at DESC NULLS LAST,
            session.scraped_at DESC,
            session.id DESC
          ${limitClause}
        `,
        params
      );
      return result.rows;
    },

    async listRuns({ limit = 20 } = {}) {
      const result = await pool.query(
        `
          SELECT *
          FROM competitor_scrape_runs
          ORDER BY created_at DESC, id DESC
          LIMIT $1
        `,
        [Math.min(Math.max(Number(limit) || 20, 1), 100)]
      );
      return result.rows;
    },

    async createRun({ keyword, mode, limitCount, payload }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_scrape_runs (
            keyword, mode, limit_count, payload
          )
          VALUES ($1, $2, $3, $4::jsonb)
          RETURNING *
        `,
        [keyword, mode, limitCount, JSON.stringify(payload || {})]
      );
      return result.rows[0] || null;
    },

    async claimNextRun({ executorId = "" } = {}) {
      const result = await pool.query(
        `
          UPDATE competitor_scrape_runs
          SET
            status = 'running',
            executor_id = $1,
            started_at = COALESCE(started_at, NOW()),
            updated_at = NOW()
          WHERE id = (
            SELECT id
            FROM competitor_scrape_runs
            WHERE status = 'pending'
            ORDER BY created_at, id
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          )
          RETURNING *
        `,
        [executorId]
      );
      return result.rows[0] || null;
    },

    async updateRunProgress(id, { status, current, total, message }) {
      const result = await pool.query(
        `
          UPDATE competitor_scrape_runs
          SET
            status = COALESCE($2, status),
            progress_current = COALESCE($3, progress_current),
            progress_total = COALESCE($4, progress_total),
            error_message = COALESCE($5, error_message),
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id, status || null, current ?? null, total ?? null, message || null]
      );
      return result.rows[0] || null;
    },

    async completeRun(id, { summary = {}, payload = {} } = {}) {
      const result = await pool.query(
        `
          UPDATE competitor_scrape_runs
          SET
            status = 'completed',
            result_summary = $2::jsonb,
            payload = payload || $3::jsonb,
            finished_at = NOW(),
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id, JSON.stringify(summary), JSON.stringify(payload)]
      );
      return result.rows[0] || null;
    },

    async failRun(id, { status = "failed", message = "" } = {}) {
      const result = await pool.query(
        `
          UPDATE competitor_scrape_runs
          SET
            status = $2,
            error_message = $3,
            finished_at = CASE WHEN $2 = 'failed' THEN NOW() ELSE finished_at END,
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id, status, message]
      );
      return result.rows[0] || null;
    },

    // Internal primitive: caller must authorize the locating result, validate
    // its identity and normalize metadata before entering the save transaction.
    // Pass that transaction's client so target binding and this CAS commit
    // together. No name matching, creation, or statistical projection here.
    async updateConfirmedProfileMetadata({ profileUid, expectedRevision, name, avatar, profileUrl, avatarAsset = null }, executor) {
      if (!executor || typeof executor.query !== "function") {
        throw new TypeError("Profile metadata update requires a transaction client");
      }
      if (typeof profileUid !== "string" || !profileUid.trim()
        || !/^(0|[1-9][0-9]*)$/.test(String(expectedRevision))
        || !["string", "number"].includes(typeof expectedRevision)
        || (typeof expectedRevision === "number" && !Number.isSafeInteger(expectedRevision))) {
        throw new TypeError("Invalid profile metadata identity or revision");
      }
      const result = await executor.query(
        `
          UPDATE competitor_profiles
          SET name = $3,
              avatar = COALESCE(NULLIF($4, ''), avatar),
              avatar_object_key = COALESCE($6, avatar_object_key),
              avatar_content_type = COALESCE($7, avatar_content_type),
              profile_url = $5,
              metadata_revision = metadata_revision + 1,
              updated_at = NOW()
          WHERE uid = $1 AND metadata_revision = $2::bigint
          RETURNING uid, name, avatar, profile_url, metadata_revision, updated_at
        `,
        [profileUid, expectedRevision, name, avatarAsset ? `/api/competitors/collection/avatars/${encodeURIComponent(profileUid)}?v=${BigInt(expectedRevision) + 1n}` : (avatar || ""),
          profileUrl, avatarAsset?.objectKey || null, avatarAsset?.contentType || null]
      );
      // null means missing profile or stale revision, never permission to upsert.
      return result.rows[0] || null;
    },

    async updateCollectedProfile(profileUid, profile) {
      if (typeof profileUid !== "string" || !profileUid.trim()) throw new Error("Invalid confirmed profile key");
      const result = await pool.query(`
        UPDATE competitor_profiles
        SET summary = COALESCE(NULLIF($2, ''), summary),
            overview = $3::jsonb, raw_payload = $4::jsonb,
            last_scraped_at = NOW(), updated_at = NOW()
        WHERE uid = $1 AND metadata_revision > 0
        RETURNING *
      `, [profileUid, profile.summary || "", JSON.stringify(profile.overview || {}), JSON.stringify(profile.rawPayload || {})]);
      return result.rows[0] || null;
    },

    async upsertProfile(profile) {
      // 身份优先级：buyin uid（当次会话）> 抖音号（跨会话稳定）> 详情页 URL > 名称+粉丝数 > 纯名称究底。
      // buyin uid 每次会话轮换、summary 是粉丝数会每天变化，两者都不能单独作为档案归属键。
      // 名称匹配必须过抖音号冲突防护：任一侧未知可桥接，双方已知且不同是两个不同的人，禁止合并。
      const douyinAccountId = String(
        profile.douyinAccountId || profile.douyin_account_id || ""
      ).trim();
      const douyinNoConflict = `($5 = '' OR douyin_account_id IS NULL OR douyin_account_id = '' OR douyin_account_id = $5)`;
      const duplicate = await pool.query(
        `
          SELECT uid, source_keyword, manual_tags
          FROM competitor_profiles
          WHERE
            uid = $1
            OR ($1 <> '' AND substring(profile_url from '[?&]uid=([^&#]+)') = $1)
            OR ($5 <> '' AND douyin_account_id = $5)
            OR ($3 <> '' AND profile_url = $3)
            OR (
              $2 <> ''
              AND $4 <> ''
              AND LOWER(name) = LOWER($2)
              AND summary = $4
              AND metadata_revision = 0
              AND ${douyinNoConflict}
            )
            OR (
              $2 <> ''
              AND LOWER(name) = LOWER($2)
              AND metadata_revision = 0
              AND ${douyinNoConflict}
            )
          ORDER BY
            CASE
              WHEN uid = $1 THEN 0
              WHEN $5 <> '' AND douyin_account_id = $5 THEN 1
              WHEN $3 <> '' AND profile_url = $3 THEN 2
              WHEN $2 <> '' AND $4 <> '' AND LOWER(name) = LOWER($2) AND summary = $4 THEN 3
              ELSE 4
            END,
            updated_at DESC
          LIMIT 1
        `,
        [
          profile.uid,
          profile.name,
          profile.profileUrl,
          profile.summary,
          douyinAccountId,
        ]
      );
      const existingProfile = duplicate.rows[0] || null;
      const uid = existingProfile?.uid || profile.uid;
      const sourceKeyword = mergeSourceKeywords(
        existingProfile?.source_keyword,
        profile.sourceKeyword
      );
      const manualTags = mergeManualTags(existingProfile?.manual_tags);
      let result;
      try {
        result = await pool.query(
          `
          INSERT INTO competitor_profiles (
            uid, name, avatar, summary, profile_url, douyin_account_id, source_keyword,
            manual_tags, overview, raw_payload, last_scraped_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, NOW())
          ON CONFLICT (uid)
          DO UPDATE SET
            name = CASE WHEN competitor_profiles.metadata_revision > 0 THEN competitor_profiles.name
              ELSE COALESCE(NULLIF(EXCLUDED.name, ''), competitor_profiles.name) END,
            avatar = CASE WHEN competitor_profiles.metadata_revision > 0 THEN competitor_profiles.avatar
              ELSE COALESCE(NULLIF(EXCLUDED.avatar, ''), competitor_profiles.avatar) END,
            summary = COALESCE(NULLIF(EXCLUDED.summary, ''), competitor_profiles.summary),
            profile_url = CASE WHEN competitor_profiles.metadata_revision > 0 THEN competitor_profiles.profile_url
              ELSE COALESCE(NULLIF(EXCLUDED.profile_url, ''), competitor_profiles.profile_url) END,
            douyin_account_id = CASE WHEN competitor_profiles.metadata_revision > 0 THEN competitor_profiles.douyin_account_id
              ELSE COALESCE(NULLIF(EXCLUDED.douyin_account_id, ''), competitor_profiles.douyin_account_id) END,
            source_keyword = COALESCE(NULLIF(EXCLUDED.source_keyword, ''), competitor_profiles.source_keyword),
            manual_tags = competitor_profiles.manual_tags,
            overview = EXCLUDED.overview,
            raw_payload = EXCLUDED.raw_payload,
            last_scraped_at = NOW(),
            updated_at = NOW()
          RETURNING *
        `,
          [
            uid,
            profile.name,
            profile.avatar,
            profile.summary,
            profile.profileUrl,
            douyinAccountId || null,
            sourceKeyword,
            JSON.stringify(manualTags),
            JSON.stringify(profile.overview || {}),
            JSON.stringify(profile.rawPayload || {}),
          ]
        );
      } catch (error) {
        // 抖音号唯一索引冲突：两个档案持有同一抖音号，是受控的数据冲突而非 500
        if (error?.code === "23505" && String(error?.constraint || "").includes("douyin_account")) {
          const conflict = new Error("同行达人档案抖音号冲突，请检查是否存在重复或改名达人");
          conflict.status = 409;
          conflict.code = "PROFILE_DOUYIN_CONFLICT";
          conflict.expose = true;
          throw conflict;
        }
        throw error;
      }
      const row = result.rows[0] || null;
      if (!row) return null;

      const duplicates = await pool.query(
        `
          SELECT uid, source_keyword, manual_tags
          FROM competitor_profiles
          WHERE
            uid <> $1
            AND (
              ($2 <> '' AND substring(profile_url from '[?&]uid=([^&#]+)') = $2)
              OR ($6 <> '' AND douyin_account_id = $6)
              OR ($3 <> '' AND profile_url = $3)
              OR (
                $4 <> ''
                AND $5 <> ''
                AND LOWER(name) = LOWER($4)
                AND summary = $5
                AND ($6 = '' OR douyin_account_id IS NULL OR douyin_account_id = '' OR douyin_account_id = $6)
              )
              OR (
                $4 <> ''
                AND LOWER(name) = LOWER($4)
                AND ($6 = '' OR douyin_account_id IS NULL OR douyin_account_id = '' OR douyin_account_id = $6)
              )
            )
        `,
        [
          row.uid,
          profile.uid,
          profile.profileUrl,
          profile.name,
          profile.summary,
          douyinAccountId,
        ]
      );
      const duplicateUids = duplicates.rows
        .map((item) => item.uid)
        .filter(Boolean);
      if (!duplicateUids.length) return row;

      const mergedSourceKeyword = mergeSourceKeywords(
        row.source_keyword,
        ...duplicates.rows.map((item) => item.source_keyword)
      );
      const mergedManualTags = mergeManualTags(
        row.manual_tags,
        ...duplicates.rows.map((item) => item.manual_tags)
      );
      if (mergedSourceKeyword && mergedSourceKeyword !== row.source_keyword) {
        await pool.query(
          `
            UPDATE competitor_profiles
            SET source_keyword = $2, updated_at = NOW()
            WHERE uid = $1
          `,
          [row.uid, mergedSourceKeyword]
        );
        row.source_keyword = mergedSourceKeyword;
      }
      if (JSON.stringify(mergedManualTags) !== JSON.stringify(row.manual_tags || [])) {
        await pool.query(
          `
            UPDATE competitor_profiles
            SET manual_tags = $2::jsonb, updated_at = NOW()
            WHERE uid = $1
          `,
          [row.uid, JSON.stringify(mergedManualTags)]
        );
        row.manual_tags = mergedManualTags;
      }

      await pool.query(
        `
          DELETE FROM competitor_live_sessions duplicate_session
          USING competitor_live_sessions kept_session
          WHERE
            duplicate_session.profile_uid = ANY($2::text[])
            AND kept_session.profile_uid = $1
            AND kept_session.live_key = duplicate_session.live_key
        `,
        [row.uid, duplicateUids]
      );
      await pool.query(
        `
          UPDATE competitor_live_sessions
          SET profile_uid = $1
          WHERE profile_uid = ANY($2::text[])
        `,
        [row.uid, duplicateUids]
      );
      await dedupeNaturalSessions({ profileUid: row.uid });
      await pool.query(
        `
          DELETE FROM competitor_profiles
          WHERE uid = ANY($1::text[])
        `,
        [duplicateUids]
      );
      return row;
    },

    async updateProfileTags(uid, tags = []) {
      const result = await pool.query(
        `
          UPDATE competitor_profiles
          SET manual_tags = $2::jsonb, updated_at = NOW()
          WHERE uid = $1
          RETURNING *
        `,
        [uid, JSON.stringify(tags)]
      );
      return result.rows[0] || null;
    },

    async updateProfileNote(uid, note = "") {
      const result = await pool.query(
        `
          UPDATE competitor_profiles
          SET account_note = $2, updated_at = NOW()
          WHERE uid = $1
          RETURNING *
        `,
        [uid, note]
      );
      return result.rows[0] || null;
    },

    async deleteProfile(uid) {
      return withTransaction(pool, async (client) => {
        const profileResult = await client.query(
          `
            SELECT uid, douyin_account_id
            FROM competitor_profiles
            WHERE uid = $1
            FOR UPDATE
          `,
          [uid]
        );
        const profile = profileResult.rows[0];
        if (!profile) return false;

        const douyinAccountId = String(profile.douyin_account_id || "").trim();
        if (douyinAccountId) {
          const targets = await client.query(
            `
              UPDATE competitor_watch_targets
              SET deleted_at = COALESCE(deleted_at, NOW()), updated_at = NOW()
              WHERE deleted_at IS NULL
                AND (canonical_platform_uid = $1 OR douyin_account_id = $1)
              RETURNING id
            `,
            [douyinAccountId]
          );
          const targetIds = targets.rows.map((row) => Number(row.id)).filter(Number.isFinite);
          if (targetIds.length) {
            await client.query(
              `
                UPDATE competitor_collection_runs
                SET status = 'cancelled',
                    error_code = 'TARGET_DELETED',
                    error_message = '同行目标已删除',
                    finished_at = NOW(),
                    updated_at = NOW()
                WHERE watch_target_id = ANY($1::bigint[])
                  AND status IN ('queued', 'retrying', 'paused_for_login')
              `,
              [targetIds]
            );
          }
        }

        const deleted = await client.query(
          `
            DELETE FROM competitor_profiles
            WHERE uid = $1
            RETURNING uid
          `,
          [uid]
        );
        return deleted.rowCount > 0;
      });
    },

    async clearAllData() {
      const deletedSessions = await pool.query(
        `
          DELETE FROM competitor_live_sessions
          RETURNING id
        `
      );
      const deletedProfiles = await pool.query(
        `
          DELETE FROM competitor_profiles
          RETURNING uid
        `
      );
      const deletedRuns = await pool.query(
        `
          DELETE FROM competitor_scrape_runs
          RETURNING id
        `
      );
      return {
        profileCount: deletedProfiles.rowCount,
        sessionCount: deletedSessions.rowCount,
        runCount: deletedRuns.rowCount,
      };
    },

    async upsertSessions(sessions = []) {
      const rows = [];
      const returnedIds = new Set();
      for (const session of sessions) {
        const liveKey =
          (await existingLiveKeyForNaturalSession(session)) || session.liveKey;
        const result = await pool.query(
          `
            INSERT INTO competitor_live_sessions (
              profile_uid, live_key, live_started_at, duration_seconds,
              exposed_viewers, viewers, transaction_users, viewer_peak,
              average_online_users, products_text, raw_row, scraped_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, NOW()
            )
            ON CONFLICT (profile_uid, live_key)
            DO UPDATE SET
              live_started_at = EXCLUDED.live_started_at,
              duration_seconds = EXCLUDED.duration_seconds,
              exposed_viewers = EXCLUDED.exposed_viewers,
              viewers = EXCLUDED.viewers,
              transaction_users = EXCLUDED.transaction_users,
              viewer_peak = EXCLUDED.viewer_peak,
              average_online_users = EXCLUDED.average_online_users,
              products_text = EXCLUDED.products_text,
              raw_row = EXCLUDED.raw_row,
              scraped_at = NOW()
            RETURNING *
          `,
          [
            session.profileUid,
            liveKey,
            session.liveStartedAt,
            session.durationSeconds,
            session.exposedViewers,
            session.viewers,
            session.transactionUsers,
            session.viewerPeak,
            session.averageOnlineUsers,
            session.productsText,
            JSON.stringify(session.rawRow || {}),
          ]
        );
        if (session.liveStartedAt) {
          await dedupeNaturalSessions({
            profileUid: session.profileUid,
            liveStartedAt: session.liveStartedAt,
            durationSeconds: session.durationSeconds,
          });
        }
        const row = result.rows[0];
        if (row && !returnedIds.has(row.id)) {
          returnedIds.add(row.id);
          rows.push(row);
        }
      }
      return rows;
    },
  };
}

function serializeProfile(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    name: row.name || "",
    avatar: row.avatar || "",
    summary: row.summary || "",
    followerCount: row.summary || "",
    profileUrl: row.profile_url || "",
    douyinAccountId: row.douyin_account_id || "",
    sourceKeyword: row.source_keyword || "",
    manualTags: mergeManualTags(row.manual_tags),
    note: row.account_note || "",
    overview: row.overview || {},
    sessionCount: Number(row.session_count || 0),
    lastScrapedAt: row.last_scraped_at || null,
    updatedAt: row.updated_at || null,
  };
}

function serializeSession(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    profileUid: row.profile_uid,
    profileName: row.profile_name || "",
    profileAvatar: row.profile_avatar || "",
    profileUrl: row.profile_url || "",
    sourceKeyword: row.source_keyword || "",
    liveStartedAt: row.live_started_at || null,
    businessDate: dateText(row.live_started_at),
    durationSeconds:
      row.duration_seconds === null || row.duration_seconds === undefined
        ? null
        : Number(row.duration_seconds),
    exposedViewers:
      row.exposed_viewers === null || row.exposed_viewers === undefined
        ? null
        : Number(row.exposed_viewers),
    viewers:
      row.viewers === null || row.viewers === undefined ? null : Number(row.viewers),
    transactionUsers:
      row.transaction_users === null || row.transaction_users === undefined
        ? null
        : Number(row.transaction_users),
    viewerPeak:
      row.viewer_peak === null || row.viewer_peak === undefined
        ? null
        : Number(row.viewer_peak),
    averageOnlineUsers:
      row.average_online_users === null || row.average_online_users === undefined
        ? null
        : Number(row.average_online_users),
    productsText: row.products_text || "",
    rawRow: row.raw_row || {},
    scrapedAt: row.scraped_at || null,
  };
}

function serializeRun(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    keyword: row.keyword || "",
    mode: row.mode || "search_and_detail",
    limit: Number(row.limit_count || 1),
    status: row.status || "pending",
    executorId: row.executor_id || "",
    progressCurrent: Number(row.progress_current || 0),
    progressTotal: Number(row.progress_total || 0),
    errorMessage: row.error_message || "",
    resultSummary: row.result_summary || {},
    payload: row.payload || {},
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null,
  };
}

module.exports = {
  createCompetitorRepository,
  serializeProfile,
  serializeRun,
  serializeSession,
};
