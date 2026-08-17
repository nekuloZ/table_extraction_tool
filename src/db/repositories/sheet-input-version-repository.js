const INPUT_OWNER = {
  live: {
    column: "live_data_sheet_id",
    table: "live_data_sheets",
  },
  qianchuan: {
    column: "qianchuan_data_sheet_id",
    table: "qianchuan_data_sheets",
  },
};

function ownerFor(sheetType) {
  const owner = INPUT_OWNER[sheetType];
  if (!owner) throw new Error(`未知数据单输入类型: ${sheetType}`);
  return owner;
}

function json(value) {
  return JSON.stringify(value || {});
}

function optionalText(value) {
  const text = String(value || "").trim();
  return text || null;
}

function normalizeInput(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    parent_input_version_id:
      row.parent_input_version_id === null || row.parent_input_version_id === undefined
        ? null
        : Number(row.parent_input_version_id),
    live_data_sheet_id:
      row.live_data_sheet_id === null || row.live_data_sheet_id === undefined
        ? null
        : Number(row.live_data_sheet_id),
    qianchuan_data_sheet_id:
      row.qianchuan_data_sheet_id === null ||
      row.qianchuan_data_sheet_id === undefined
        ? null
        : Number(row.qianchuan_data_sheet_id),
  };
}

function createSheetInputVersionRepository(pool) {
  return {
    withClient(client) {
      return createSheetInputVersionRepository(client);
    },

    async getInput(id) {
      const result = await pool.query(
        "SELECT * FROM sheet_input_versions WHERE id = $1 LIMIT 1",
        [id]
      );
      return normalizeInput(result.rows[0]);
    },

    async getInputForUpdate(id) {
      const result = await pool.query(
        "SELECT * FROM sheet_input_versions WHERE id = $1 FOR UPDATE",
        [id]
      );
      return normalizeInput(result.rows[0]);
    },

    async findExactRoot({ sheetType, sourceType, submissionKey, payloadHash }) {
      const result = await pool.query(
        `
          SELECT *
          FROM sheet_input_versions
          WHERE sheet_type = $1
            AND source_type = $2
            AND submission_key = $3
            AND payload_hash = $4
            AND parent_input_version_id IS NULL
          LIMIT 1
        `,
        [sheetType, sourceType, submissionKey, payloadHash]
      );
      return normalizeInput(result.rows[0]);
    },

    async listRootBySubmissionKey({ sheetType, sourceType, submissionKey }) {
      const result = await pool.query(
        `
          SELECT *
          FROM sheet_input_versions
          WHERE sheet_type = $1
            AND source_type = $2
            AND submission_key = $3
            AND parent_input_version_id IS NULL
          ORDER BY id
        `,
        [sheetType, sourceType, submissionKey]
      );
      return result.rows.map(normalizeInput);
    },

    async createInput({
      sheetType,
      sheetId = null,
      parentInputVersionId = null,
      sourceType,
      submissionKey,
      payloadHash,
      inputSchemaVersion,
      basePatch,
      rawPayload,
      evidence,
      sourceMetadata,
      actorId = null,
      actorName = null,
      capturedAt = null,
      reviewReasonCode = null,
    }) {
      const owner = ownerFor(sheetType);
      const ownerValues = {
        live_data_sheet_id: null,
        qianchuan_data_sheet_id: null,
      };
      if (sheetId !== null && sheetId !== undefined) {
        ownerValues[owner.column] = Number(sheetId);
      }
      const result = await pool.query(
        `
          INSERT INTO sheet_input_versions (
            sheet_type,
            live_data_sheet_id,
            qianchuan_data_sheet_id,
            parent_input_version_id,
            source_type,
            submission_key,
            payload_hash,
            input_schema_version,
            base_patch,
            raw_payload,
            evidence,
            source_metadata,
            actor_id,
            actor_name,
            captured_at,
            review_reason_code
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb,
            $13, $14, $15, $16
          )
          RETURNING *
        `,
        [
          sheetType,
          ownerValues.live_data_sheet_id,
          ownerValues.qianchuan_data_sheet_id,
          parentInputVersionId === null || parentInputVersionId === undefined
            ? null
            : Number(parentInputVersionId),
          sourceType,
          String(submissionKey || "").trim(),
          String(payloadHash || "").trim(),
          String(inputSchemaVersion || "").trim(),
          json(basePatch),
          json(rawPayload),
          json(evidence),
          json(sourceMetadata),
          optionalText(actorId),
          optionalText(actorName),
          capturedAt || null,
          optionalText(reviewReasonCode),
        ]
      );
      return normalizeInput(result.rows[0]);
    },

    async findAssignedChild({ parentInputVersionId, sheetType, sheetId }) {
      const owner = ownerFor(sheetType);
      const result = await pool.query(
        `
          SELECT *
          FROM sheet_input_versions
          WHERE parent_input_version_id = $1
            AND ${owner.column} = $2
          LIMIT 1
        `,
        [parentInputVersionId, sheetId]
      );
      return normalizeInput(result.rows[0]);
    },

    async listInputsForSheet({ sheetType, sheetId, includeIgnored = true }) {
      const owner = ownerFor(sheetType);
      const ignoredJoin = includeIgnored
        ? ""
        : "AND review_event.input_version_id IS NULL";
      const result = await pool.query(
        `
          SELECT
            input.*,
            adopted.id AS adopted_metric_version_id,
            review_event.id AS ignored_review_event_id,
            review_event.reason AS ignored_review_reason
          FROM sheet_input_versions AS input
          LEFT JOIN sheet_metric_versions AS adopted
            ON adopted.input_version_id = input.id
          LEFT JOIN LATERAL (
            SELECT id, reason
            FROM sheet_input_review_events
            WHERE input_version_id = input.id
              AND event_type = 'ignored'
            ORDER BY id DESC
            LIMIT 1
          ) AS review_event ON TRUE
          WHERE input.sheet_type = $1
            AND input.${owner.column} = $2
            ${ignoredJoin}
          ORDER BY input.id DESC
        `,
        [sheetType, sheetId]
      );
      return result.rows.map(normalizeInput);
    },

    async listInputsForSheets({ sheetType, sheetIds, includeIgnored = true }) {
      const owner = ownerFor(sheetType);
      const ids = [
        ...new Set(
          (Array.isArray(sheetIds) ? sheetIds : [])
            .map((value) => Number(value))
            .filter((value) => Number.isSafeInteger(value) && value > 0)
        ),
      ];
      if (!ids.length) return [];
      const ignoredJoin = includeIgnored
        ? ""
        : "AND review_event.input_version_id IS NULL";
      const result = await pool.query(
        `
          SELECT
            input.*,
            adopted.id AS adopted_metric_version_id,
            review_event.id AS ignored_review_event_id,
            review_event.reason AS ignored_review_reason
          FROM sheet_input_versions AS input
          LEFT JOIN sheet_metric_versions AS adopted
            ON adopted.input_version_id = input.id
          LEFT JOIN LATERAL (
            SELECT id, reason
            FROM sheet_input_review_events
            WHERE input_version_id = input.id
              AND event_type = 'ignored'
            ORDER BY id DESC
            LIMIT 1
          ) AS review_event ON TRUE
          WHERE input.sheet_type = $1
            AND input.${owner.column} = ANY($2::bigint[])
            ${ignoredJoin}
          ORDER BY input.${owner.column}, input.id DESC
        `,
        [sheetType, ids]
      );
      return result.rows.map(normalizeInput);
    },

    async listPendingInputsForSheet({ sheetType, sheetId }) {
      const owner = ownerFor(sheetType);
      const result = await pool.query(
        `
          SELECT input.*
          FROM sheet_input_versions AS input
          LEFT JOIN sheet_metric_versions AS adopted
            ON adopted.input_version_id = input.id
          LEFT JOIN sheet_input_review_events AS ignored
            ON ignored.input_version_id = input.id
            AND ignored.event_type = 'ignored'
          WHERE input.sheet_type = $1
            AND input.${owner.column} = $2
            AND adopted.id IS NULL
            AND ignored.id IS NULL
          ORDER BY input.id DESC
        `,
        [sheetType, sheetId]
      );
      return result.rows.map(normalizeInput);
    },

    async listPendingAssignedInputs({ limit = 100 } = {}) {
      const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 200));
      const result = await pool.query(
        `
          SELECT
            input.*,
            COALESCE(input.live_data_sheet_id, input.qianchuan_data_sheet_id) AS sheet_id,
            COALESCE(live.business_date, qianchuan.business_date) AS business_date,
            COALESCE(live.room_name, qianchuan.room_name) AS room_name,
            COALESCE(live.host_name, qianchuan.host_name) AS host_name,
            COALESCE(live.status, qianchuan.status) AS sheet_status
          FROM sheet_input_versions AS input
          LEFT JOIN live_data_sheets AS live
            ON input.live_data_sheet_id = live.id
          LEFT JOIN qianchuan_data_sheets AS qianchuan
            ON input.qianchuan_data_sheet_id = qianchuan.id
          WHERE (input.live_data_sheet_id IS NOT NULL OR input.qianchuan_data_sheet_id IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1
              FROM sheet_metric_versions AS adopted
              WHERE adopted.input_version_id = input.id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM sheet_input_review_events AS ignored
              WHERE ignored.input_version_id = input.id
                AND ignored.event_type = 'ignored'
            )
          ORDER BY input.created_at DESC, input.id DESC
          LIMIT $1
        `,
        [boundedLimit]
      );
      return result.rows.map(normalizeInput);
    },

    async listUnresolvedPluginInputs({ sheetType, limit = 100 }) {
      ownerFor(sheetType);
      const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 200));
      const result = await pool.query(
        `
          SELECT input.*
          FROM sheet_input_versions AS input
          WHERE input.sheet_type = $1
            AND input.source_type = 'plugin_auto'
            AND input.parent_input_version_id IS NULL
            AND input.live_data_sheet_id IS NULL
            AND input.qianchuan_data_sheet_id IS NULL
            AND NOT EXISTS (
              SELECT 1
              FROM sheet_input_versions AS assigned
              WHERE assigned.parent_input_version_id = input.id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM sheet_input_review_events AS ignored
              WHERE ignored.input_version_id = input.id
                AND ignored.event_type = 'ignored'
            )
          ORDER BY input.created_at DESC, input.id DESC
          LIMIT $2
        `,
        [sheetType, boundedLimit]
      );
      return result.rows.map(normalizeInput);
    },

    async getAdoptedMetricVersionId(inputVersionId) {
      const result = await pool.query(
        `
          SELECT id
          FROM sheet_metric_versions
          WHERE input_version_id = $1
          LIMIT 1
        `,
        [inputVersionId]
      );
      return result.rows[0] ? Number(result.rows[0].id) : null;
    },

    async appendIgnoredEvent({ inputVersionId, reason, actorId = null, actorName = null }) {
      const result = await pool.query(
        `
          INSERT INTO sheet_input_review_events (
            input_version_id, event_type, reason, actor_id, actor_name
          )
          VALUES ($1, 'ignored', $2, $3, $4)
          RETURNING *
        `,
        [
          inputVersionId,
          String(reason || "").trim(),
          optionalText(actorId),
          optionalText(actorName),
        ]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createSheetInputVersionRepository,
  ownerFor,
};
