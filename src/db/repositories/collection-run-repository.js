const { withTransaction } = require("./transaction");
const { collectionError } = require("../../domain/competitor-collection");
const { createCollectionRunEventRepository } = require("./collection-run-event-repository");
const {
  collectionRunSelect,
  sessionSnapshotSql,
  targetSnapshotSql,
} = require("./competitor-collection-repository-support");

function createCollectionRunRepository(pool) {
  const MAX_MANUAL_CLAIM_ATTEMPTS = 2;

  async function getRun(executor, id) {
    const result = await executor.query(
      `${collectionRunSelect("WHERE run.id = $1")} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async function databaseOperationTime(client) {
    const result = await client.query("SELECT clock_timestamp() AS operation_time");
    return result.rows[0]?.operation_time || new Date();
  }

  async function appendAutomaticRunEvent(client, run, eventType, operationTime, {
    outcome = "",
    errorCode = "",
    payload = {},
  } = {}) {
    await client.query(
      `
        INSERT INTO competitor_collection_run_events (
          run_id, event_type, occurred_at, target_id, collection_session_id,
          device_id, outcome, error_code, payload
        )
        VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7, $8, $9::jsonb)
      `,
      [
        run.id,
        eventType,
        operationTime,
        run.watch_target_id,
        run.collection_session_id,
        run.executor_device_id || "",
        outcome,
        errorCode,
        JSON.stringify(payload),
      ]
    );
  }

  async function appendAutomaticRunEvents(client, rows, eventType, operationTime, options) {
    for (const run of rows) {
      await appendAutomaticRunEvent(client, run, eventType, operationTime, options(run));
    }
  }

  // 任何会改变“可领取 / 可回传”判定的入口都先调用本函数。它使用同一个
  // PostgreSQL clock_timestamp 和同一个事务写状态与事件，避免 scheduler、claim、
  // report 三条链路各自判定造成的幽灵 queued / 重复事件。
  async function reconcileCollectionRunDeadlinesInTransaction(client, operationTime) {
    // 兼容滚动升级中旧代码创建的手动 run：第一次看到时由服务器补齐独立等待窗口。
    await client.query(
      `
        UPDATE competitor_collection_runs run
        SET claim_deadline_at = GREATEST(
              $1::timestamptz,
              COALESCE(run.next_attempt_at, $1::timestamptz)
            ) + INTERVAL '5 minutes',
            updated_at = NOW()
        WHERE run.trigger_type = 'manual'
          AND run.status IN ('queued', 'retrying')
          AND run.claim_deadline_at IS NULL
      `,
      [operationTime]
    );

    // 每日任务到自己的 SLA 后必须先收敛。只冻结“在 SLA 那一刻仍持有有效
    // claim”的 token；早已过 lease 的旧终端不能借 missed 状态迟到写回。
    const scheduledMissed = await client.query(
      `
        UPDATE competitor_collection_runs run
        SET status = 'missed',
            error_code = 'SESSION_SLA_EXCEEDED',
            error_message = '超过该会话预计执行时限，当天不再自动补抓',
            outcome = 'failed',
            snapshot_state = 'executor_unavailable',
            finished_at = $1::timestamptz,
            claim_expires_at = NULL,
            late_report_claim_token = CASE
              WHEN run.status IN ('claimed', 'running')
                AND run.claim_expires_at > run.execution_sla_at
                THEN run.claim_token
              ELSE ''
            END,
            updated_at = NOW()
        WHERE run.trigger_type = 'scheduled'
          AND run.status IN ('queued', 'claimed', 'running', 'retrying')
          AND run.execution_sla_at IS NOT NULL
          AND run.execution_sla_at <= $1::timestamptz
        RETURNING run.*
      `,
      [operationTime]
    );
    await appendAutomaticRunEvents(client, scheduledMissed.rows, "run_missed", operationTime, (run) => ({
      outcome: "failed",
      errorCode: "SESSION_SLA_EXCEEDED",
      payload: {
        reason: "execution_sla_exceeded",
        lateReportEligible: Boolean(run.late_report_claim_token),
      },
    }));

    // 尚未跨过每日 SLA 的 scheduled lease 失效可以重新入队；跨过 SLA 的已在上一步
    // 固化为 missed，因而不会再被重新激活。
    const scheduledRetried = await client.query(
      `
        UPDATE competitor_collection_runs run
        SET status = 'retrying',
            error_code = 'TERMINAL_OFFLINE',
            error_message = '终端领取租约过期，已重新排队',
            outcome = 'retryable',
            snapshot_state = 'executor_unavailable',
            next_attempt_at = $1::timestamptz,
            claim_expires_at = NULL,
            progress = '',
            updated_at = NOW()
        WHERE run.trigger_type = 'scheduled'
          AND run.status IN ('claimed', 'running')
          AND run.claim_expires_at IS NOT NULL
          AND run.claim_expires_at <= $1::timestamptz
          AND (run.execution_sla_at IS NULL OR run.execution_sla_at > $1::timestamptz)
        RETURNING run.*
      `,
      [operationTime]
    );
    await appendAutomaticRunEvents(client, scheduledRetried.rows, "run_retrying", operationTime, () => ({
      outcome: "retryable",
      errorCode: "TERMINAL_OFFLINE",
      payload: { reason: "claim_lease_expired" },
    }));

    // 手动补抓最多允许一次服务器自动重新入队。第二次 lease 失效改为明确失败，
    // 不让单个离线终端留下永不结束的任务。
    const manualRetried = await client.query(
      `
        UPDATE competitor_collection_runs run
        SET status = 'retrying',
            error_code = 'TERMINAL_OFFLINE',
            error_message = '终端领取租约过期，已自动重新排队一次',
            outcome = 'retryable',
            snapshot_state = 'executor_unavailable',
            next_attempt_at = $1::timestamptz,
            claim_deadline_at = $1::timestamptz + INTERVAL '5 minutes',
            claim_expires_at = NULL,
            progress = '',
            updated_at = NOW()
        WHERE run.trigger_type = 'manual'
          AND run.status IN ('claimed', 'running')
          AND run.claim_expires_at IS NOT NULL
          AND run.claim_expires_at <= $1::timestamptz
          AND run.attempt_count < $2::integer
        RETURNING run.*
      `,
      [operationTime, MAX_MANUAL_CLAIM_ATTEMPTS]
    );
    await appendAutomaticRunEvents(client, manualRetried.rows, "run_retrying", operationTime, () => ({
      outcome: "retryable",
      errorCode: "TERMINAL_OFFLINE",
      payload: { reason: "claim_lease_expired", automaticRetry: true },
    }));

    const manualLeaseFailed = await client.query(
      `
        UPDATE competitor_collection_runs run
        SET status = 'failed',
            error_code = 'TERMINAL_OFFLINE',
            error_message = '终端领取租约再次过期，手动补抓已停止',
            outcome = 'failed',
            snapshot_state = 'executor_unavailable',
            finished_at = $1::timestamptz,
            claim_expires_at = NULL,
            progress = '',
            updated_at = NOW()
        WHERE run.trigger_type = 'manual'
          AND run.status IN ('claimed', 'running')
          AND run.claim_expires_at IS NOT NULL
          AND run.claim_expires_at <= $1::timestamptz
          AND run.attempt_count >= $2::integer
        RETURNING run.*
      `,
      [operationTime, MAX_MANUAL_CLAIM_ATTEMPTS]
    );
    await appendAutomaticRunEvents(client, manualLeaseFailed.rows, "run_failed", operationTime, () => ({
      outcome: "failed",
      errorCode: "TERMINAL_OFFLINE",
      payload: { reason: "claim_lease_expired", automaticRetryExhausted: true },
    }));

    const manualDeadlineFailed = await client.query(
      `
        UPDATE competitor_collection_runs run
        SET status = 'failed',
            error_code = 'TERMINAL_OFFLINE',
            error_message = '手动补抓在等待窗口内未被终端领取',
            outcome = 'failed',
            snapshot_state = 'executor_unavailable',
            finished_at = $1::timestamptz,
            updated_at = NOW()
        WHERE run.trigger_type = 'manual'
          AND run.status IN ('queued', 'retrying')
          AND run.claim_deadline_at IS NOT NULL
          AND run.claim_deadline_at <= $1::timestamptz
        RETURNING run.*
      `,
      [operationTime]
    );
    await appendAutomaticRunEvents(client, manualDeadlineFailed.rows, "run_failed", operationTime, () => ({
      outcome: "failed",
      errorCode: "TERMINAL_OFFLINE",
      payload: { reason: "claim_deadline_exceeded" },
    }));

    return {
      missed: scheduledMissed.rows.length,
      retrying: scheduledRetried.rows.length + manualRetried.rows.length,
      failed: manualLeaseFailed.rows.length + manualDeadlineFailed.rows.length,
    };
  }

  return {
    ...createCollectionRunEventRepository(pool),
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

    async listCollectionRuns({ limit = 50, beforeId = null, targetId = null } = {}) {
      const normalizedLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
      const conditions = [];
      const params = [normalizedLimit];
      if (beforeId) {
        params.push(Number(beforeId));
        conditions.push(`run.id < $${params.length}::bigint`);
      }
      if (targetId) {
        params.push(Number(targetId));
        conditions.push(`run.watch_target_id = $${params.length}::bigint`);
      }
      const result = await pool.query(
        `${collectionRunSelect(conditions.length ? `WHERE ${conditions.join(" AND ")}` : "")} ORDER BY run.id DESC LIMIT $1`,
        params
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

    async reconcileCollectionRunDeadlines() {
      return withTransaction(pool, async (client) => {
        const operationTime = await databaseOperationTime(client);
        const transitions = await reconcileCollectionRunDeadlinesInTransaction(client, operationTime);
        return { operationTime, ...transitions };
      });
    },

    // 兼容旧调用方；实际实现与领取、结果回传共享同一个 deadline 收敛器。
    async markExpiredCollectionRuns() {
      return withTransaction(pool, async (client) => {
        const operationTime = await databaseOperationTime(client);
        const transitions = await reconcileCollectionRunDeadlinesInTransaction(client, operationTime);
        return transitions.missed;
      });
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

    // 重算某会话每日定时队列的 SLA：手动补抓不应因终端暂时离线而过期。
    async recomputeCollectionSessionSla({ collectionSessionId, avgExecutionSeconds }) {
      const avg = Number(avgExecutionSeconds) > 0 ? Number(avgExecutionSeconds) : 300;
      await pool.query(
        `
          UPDATE competitor_collection_runs
          SET execution_sla_at = NULL,
              updated_at = NOW()
          WHERE collection_session_id = $1
            AND trigger_type = 'manual'
            AND status IN ('queued', 'retrying')
            AND execution_sla_at IS NOT NULL
        `,
        [Number(collectionSessionId)]
      );
      await pool.query(
        `
          WITH queued AS (
            SELECT
              id,
              queue_entered_at,
              ROW_NUMBER() OVER (ORDER BY queue_entered_at NULLS LAST, scheduled_for, id) AS position
            FROM competitor_collection_runs
            WHERE collection_session_id = $1
              AND trigger_type = 'scheduled'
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
            scheduled_for, business_date, status, queue_entered_at, claim_deadline_at,
            target_snapshot, source_snapshot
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
            clock_timestamp() + INTERVAL '5 minutes',
            ${targetSnapshotSql()},
            ${sessionSnapshotSql()}
          FROM competitor_watch_targets target
          JOIN competitor_collection_sessions session
            ON session.id = target.collection_session_id
          WHERE target.id = $1
            AND target.collection_session_id = $2
            AND target.deleted_at IS NULL
            AND session.status IN ('ready', 'needs_login')
          ON CONFLICT (watch_target_id, collection_session_id)
            WHERE trigger_type = 'manual'
              AND status IN ('queued', 'claimed', 'running', 'retrying')
            DO UPDATE SET updated_at = competitor_collection_runs.updated_at
          RETURNING id, (xmax = 0) AS created
        `,
        [watchTargetId, collectionSessionId, scheduledFor, businessDate]
      );
      if (!result.rows[0]) return null;
      return {
        run: await getRun(pool, result.rows[0].id),
        created: Boolean(result.rows[0].created),
      };
    },

    async claimNextCollectionRun({ deviceId, collectionSessionId, claimTtlSeconds, now, supportsDirectProfile = false }) {
      return withTransaction(pool, async (client) => {
        // 同一设备的不同独立 Profile 可以并行；同一 Profile 仍由事务锁串行领取。
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2::text))`,
          [String(deviceId), String(collectionSessionId)]
        );
        const operationTime = await databaseOperationTime(client);
        await reconcileCollectionRunDeadlinesInTransaction(client, operationTime);
        const result = await client.query(
          `
            WITH candidate AS (
              SELECT run.id, CASE WHEN profile.uid IS NOT NULL THEN jsonb_build_object(
                'profileUid', profile.uid, 'revision', profile.metadata_revision::text,
                'profileUrl', profile.profile_url, 'avatar', profile.avatar,
                'name', profile.name, 'targetKind', target.target_kind,
                'canonicalPlatformUid', target.canonical_platform_uid,
                'collectionSessionId', target.collection_session_id
              ) ELSE NULL END AS confirmed_profile_snapshot
              FROM competitor_collection_runs run
              JOIN competitor_collection_sessions session
                ON session.id = run.collection_session_id
              JOIN competitor_watch_targets target
                ON target.id = run.watch_target_id
              LEFT JOIN competitor_profiles profile ON profile.uid = target.confirmed_profile_uid
              WHERE run.status IN ('queued', 'retrying')
                AND run.collection_session_id = $2
                AND session.owner_device_id = $1
                AND session.status IN ('ready', 'needs_login')
                AND target.deleted_at IS NULL
                AND target.collection_session_id = run.collection_session_id
                AND (run.next_attempt_at IS NULL OR run.next_attempt_at <= $3::timestamptz)
                AND (
                  (run.trigger_type = 'manual' AND run.claim_deadline_at > $3::timestamptz)
                  OR (
                    run.trigger_type = 'scheduled'
                    AND (run.execution_sla_at IS NULL OR run.execution_sla_at > $3::timestamptz)
                  )
                )
                AND NOT EXISTS (
                  SELECT 1
                  FROM competitor_collection_runs active_run
                  WHERE active_run.collection_session_id = $2
                    AND active_run.status IN ('claimed', 'running')
                    AND active_run.claim_expires_at > $3::timestamptz
                )
              ORDER BY run.queue_entered_at NULLS LAST, run.scheduled_for, run.id
              -- Match target deletion/save lock order; per-session advisory lock serializes claimers.
              FOR UPDATE OF target SKIP LOCKED
              LIMIT 1
            )
            UPDATE competitor_collection_runs run
            SET status = 'claimed',
                executor_device_id = $1,
                claimed_at = $3::timestamptz,
                claim_expires_at = $3::timestamptz + ($4::integer * INTERVAL '1 second'),
                claim_token = md5(random()::text || clock_timestamp()::text || run.id::text),
                attempt_count = run.attempt_count + 1,
                target_snapshot = COALESCE(run.target_snapshot, '{}'::jsonb)
                  || jsonb_build_object('confirmedProfile', candidate.confirmed_profile_snapshot),
                progress = 'claimed',
                updated_at = NOW()
            FROM candidate
            WHERE run.id = candidate.id
              AND run.status IN ('queued', 'retrying')
            RETURNING run.id
          `,
          [deviceId, collectionSessionId, operationTime, claimTtlSeconds]
        );
          const claimed = result.rows[0] ? await getRun(client, result.rows[0].id) : null;
          if (claimed?.target_snapshot?.confirmedProfile && supportsDirectProfile !== true) {
            // Throw before COMMIT: token, attempt count and claim state all roll back.
            throw collectionError("请升级采集终端及执行插件以支持主页直达", 409, "PROFILE_DIRECT_UPGRADE_REQUIRED");
          }
          return claimed;
      });
    },

    async completeCollectionRun({ runId, deviceId, claimToken, resultSnapshot, evidenceSnapshot, evidenceState, evidenceErrorCode, capturedAt, outcome, snapshotState, projectionStatus, projectionError }) {
      return withTransaction(pool, async (client) => {
        const operationTime = await databaseOperationTime(client);
        await reconcileCollectionRunDeadlinesInTransaction(client, operationTime);
        const result = await client.query(
          `
            UPDATE competitor_collection_runs run
            SET status = 'succeeded',
                result_snapshot = $4::jsonb,
                evidence_snapshot = $5::jsonb,
                evidence_state = $6,
                evidence_expires_at = $13::timestamptz + INTERVAL '90 days',
                outcome = COALESCE(NULLIF($7, ''), outcome),
                snapshot_state = COALESCE(NULLIF($8, ''), snapshot_state),
                projection_status = COALESCE(NULLIF($11, ''), projection_status),
                projection_error = CASE WHEN $12 <> '' THEN $12 ELSE projection_error END,
                error_code = CASE WHEN $9 <> '' THEN $9 ELSE '' END,
                error_message = CASE WHEN $9 <> '' THEN '排障证据已截断' ELSE '' END,
                captured_at = $10::timestamptz,
                finished_at = $13::timestamptz,
                claim_expires_at = NULL,
                terminal_report_claim_token = $3,
                progress = 'reported',
                updated_at = NOW()
            WHERE run.id = $1
              AND run.executor_device_id = $2
              AND (
                (
                  run.claim_token = $3
                  AND run.status IN ('claimed', 'running')
                  AND run.claim_expires_at > $13::timestamptz
                  AND (
                    run.trigger_type = 'manual'
                    OR run.execution_sla_at IS NULL
                    OR run.execution_sla_at > $13::timestamptz
                  )
                )
                OR (
                  run.trigger_type = 'scheduled'
                  AND run.status = 'missed'
                  AND run.late_report_claim_token = $3
                )
              )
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
            operationTime,
          ]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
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

    // 投影是外部副作用，只能做到至少一次。lease 保护状态条件写，资料库 upsert
    // 负责容忍过期 worker 的重复导入。
    async claimNextRepairableProjection({ now, leaseTtlSeconds = 300, force = false, runId = null } = {}) {
      return withTransaction(pool, async (client) => {
        const result = await client.query(
          `
            WITH candidate AS (
              SELECT run.id
              FROM competitor_collection_runs run
              WHERE run.status = 'succeeded'
                AND jsonb_typeof(run.result_snapshot -> 'profile') = 'object'
                AND run.result_snapshot -> 'profile' <> '{}'::jsonb
                AND ($4::bigint IS NULL OR run.id = $4::bigint)
                AND (
                  run.projection_status = 'pending'
                  OR (
                    run.projection_status = 'failed'
                    AND (
                      $3::boolean
                      OR run.projection_retry_after IS NULL
                      OR run.projection_retry_after <= $1::timestamptz
                    )
                  )
                  OR (
                    run.projection_status = 'processing'
                    AND (
                      run.projection_lease_expires_at IS NULL
                      OR run.projection_lease_expires_at <= $1::timestamptz
                    )
                  )
                )
              ORDER BY run.projection_retry_after NULLS FIRST, run.finished_at NULLS LAST, run.id
              FOR UPDATE OF run SKIP LOCKED
              LIMIT 1
            )
            UPDATE competitor_collection_runs run
            SET projection_status = 'processing',
                projection_error = '',
                projection_lease_token = md5(random()::text || clock_timestamp()::text || run.id::text),
                projection_lease_expires_at = $1::timestamptz + ($2::integer * INTERVAL '1 second'),
                projection_retry_after = NULL,
                projection_attempt_count = run.projection_attempt_count + 1,
                updated_at = NOW()
            FROM candidate
            WHERE run.id = candidate.id
            RETURNING run.id
          `,
          [now, leaseTtlSeconds, Boolean(force), runId ? Number(runId) : null]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
    },

    async finishCollectionRunProjection({ runId, leaseToken, projectionStatus, projectionError = "", projectionRetryAfter = null }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs run
          SET projection_status = $3,
              projection_error = $4,
              projection_retry_after = $5::timestamptz,
              projection_lease_token = '',
              projection_lease_expires_at = NULL,
              updated_at = NOW()
          WHERE run.id = $1
            AND run.projection_status = 'processing'
            AND run.projection_lease_token = $2
          RETURNING run.id
        `,
        [
          Number(runId),
          String(leaseToken || ''),
          String(projectionStatus || ''),
          String(projectionError || '').slice(0, 500),
          projectionRetryAfter,
        ]
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    async failCollectionRun({ runId, deviceId, claimToken, status, errorCode, errorMessage, nextAttemptAt, outcome, snapshotState, evidenceSnapshot, evidenceState }) {
      return withTransaction(pool, async (client) => {
        const operationTime = await databaseOperationTime(client);
        await reconcileCollectionRunDeadlinesInTransaction(client, operationTime);
        const result = await client.query(
          `
            UPDATE competitor_collection_runs run
            SET status = $4,
                error_code = $5,
                error_message = $6,
                next_attempt_at = $7::timestamptz,
                outcome = COALESCE(NULLIF($8, ''), outcome),
                snapshot_state = COALESCE(NULLIF($9, ''), snapshot_state),
                evidence_snapshot = CASE WHEN $11 <> '' THEN $10::jsonb ELSE run.evidence_snapshot END,
                evidence_state = CASE WHEN $11 <> '' THEN $11 ELSE run.evidence_state END,
                evidence_expires_at = CASE WHEN $11 <> '' THEN $12::timestamptz + INTERVAL '90 days' ELSE run.evidence_expires_at END,
                finished_at = CASE WHEN $4 = 'retrying' THEN NULL ELSE $12::timestamptz END,
                claim_expires_at = NULL,
                claim_deadline_at = CASE
                  WHEN $4 = 'retrying' AND run.trigger_type = 'manual'
                    THEN GREATEST(COALESCE($7::timestamptz, $12::timestamptz), $12::timestamptz)
                      + INTERVAL '5 minutes'
                  ELSE run.claim_deadline_at
                END,
                terminal_report_claim_token = CASE
                  WHEN $4 = 'retrying' THEN run.terminal_report_claim_token
                  ELSE $3
                END,
                updated_at = NOW()
            WHERE run.id = $1
              AND run.executor_device_id = $2
              AND (
                (
                  run.claim_token = $3
                  AND run.status IN ('claimed', 'running')
                  AND run.claim_expires_at > $12::timestamptz
                  AND (
                    run.trigger_type = 'manual'
                    OR run.execution_sla_at IS NULL
                    OR run.execution_sla_at > $12::timestamptz
                  )
                )
                OR (
                  $4 <> 'retrying'
                  AND run.trigger_type = 'scheduled'
                  AND run.status = 'missed'
                  AND run.late_report_claim_token = $3
                )
              )
            RETURNING run.id
          `,
          [
            runId,
            deviceId,
            claimToken,
            status,
            errorCode,
            errorMessage,
            nextAttemptAt,
            outcome || '',
            snapshotState || '',
            JSON.stringify(evidenceSnapshot || {}),
            evidenceState || '',
            operationTime,
          ]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
    },

    // dispatched 是终端实际开始执行的唯一边界：claimed -> running；其余进度只补充阶段。
    // progress 记录任务卡在哪一环，executor_info 记录上报时的插件版本/协议。
    async updateCollectionRunProgress({ runId, deviceId, claimToken, progress, executorInfo }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs run
          SET status = CASE
                WHEN $4 = 'dispatched' AND run.status = 'claimed' THEN 'running'
                ELSE run.status
              END,
              progress = $4,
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

  };
}

module.exports = { createCollectionRunRepository };
