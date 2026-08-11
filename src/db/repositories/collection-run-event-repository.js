function createCollectionRunEventRepository(pool) {
  return {
    // run 事件时间线：只追加，不更新不删除。payload 必须在调用方完成脱敏。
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

module.exports = { createCollectionRunEventRepository };
