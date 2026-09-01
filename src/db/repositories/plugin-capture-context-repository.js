function normalize(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    connection_id: Number(row.connection_id),
    account_id: Number(row.account_id),
    root_input_version_id:
      row.root_input_version_id === null || row.root_input_version_id === undefined
        ? null
        : Number(row.root_input_version_id),
    selected_sheet_id:
      row.selected_sheet_id === null || row.selected_sheet_id === undefined
        ? null
        : Number(row.selected_sheet_id),
    selected_revision:
      row.selected_revision === null || row.selected_revision === undefined
        ? null
        : Number(row.selected_revision),
  };
}

function json(value) {
  return JSON.stringify(value || {});
}

function createPluginCaptureContextRepository(pool) {
  return {
    withClient(client) {
      return createPluginCaptureContextRepository(client);
    },

    async findByConnectionCapture({ connectionId, captureId, forUpdate = false }) {
      const result = await pool.query(
        `
          SELECT *
          FROM plugin_capture_contexts
          WHERE connection_id = $1 AND capture_id = $2::uuid
          LIMIT 1
          ${forUpdate ? "FOR UPDATE" : ""}
        `,
        [connectionId, captureId]
      );
      return normalize(result.rows[0]);
    },

    async createOrGet({
      captureId,
      connectionId,
      accountId,
      installationId,
      deviceId,
      capturedAt,
      payloadHash,
    }) {
      const result = await pool.query(
        `
          INSERT INTO plugin_capture_contexts (
            capture_id, connection_id, account_id, installation_id, device_id,
            captured_at, payload_hash
          )
          VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (connection_id, capture_id) DO NOTHING
          RETURNING *
        `,
        [captureId, connectionId, accountId, installationId, deviceId, capturedAt, payloadHash]
      );
      if (result.rows[0]) return { context: normalize(result.rows[0]), created: true };
      const context = await this.findByConnectionCapture({ connectionId, captureId });
      return { context, created: false };
    },

    async attachRoot({ contextId, rootInputVersionId, payloadHash }) {
      const result = await pool.query(
        `
          UPDATE plugin_capture_contexts
          SET root_input_version_id = $2,
              updated_at = NOW()
          WHERE id = $1
            AND payload_hash = $3
            AND (root_input_version_id IS NULL OR root_input_version_id = $2)
          RETURNING *
        `,
        [contextId, rootInputVersionId, payloadHash]
      );
      return normalize(result.rows[0]);
    },

    async transition({
      contextId,
      fromStates = null,
      toState,
      selectedSheetId = null,
      selectedRevision = null,
      matchBasis = null,
      submissionKey = null,
      manualOverride = false,
      operatorDeviceId = null,
      reasonCode = null,
      reasonNote = null,
      selectedAt = null,
      details = {},
    }) {
      const permittedStates = Array.isArray(fromStates) && fromStates.length
        ? fromStates
        : null;
      const result = await pool.query(
        `
          WITH prior AS (
            SELECT *
            FROM plugin_capture_contexts
            WHERE id = $1
              AND ($12::text[] IS NULL OR state = ANY($12::text[]))
            FOR UPDATE
          ), updated AS (
            UPDATE plugin_capture_contexts AS context
            SET state = $2,
                selected_sheet_id = $3,
                selected_revision = $4,
                match_basis = $5,
                submission_key = $6,
                manual_override = $7,
                operator_device_id = $8,
                reason_code = $9,
                reason_note = $10,
                selected_at = $11,
                updated_at = NOW()
            FROM prior
            WHERE context.id = prior.id
            RETURNING context.*, prior.state AS from_state
          ), event AS (
            INSERT INTO plugin_capture_events (
              capture_context_id, from_state, to_state, reason_code,
              reason_note, operator_device_id, details
            )
            SELECT
              updated.id,
              updated.from_state,
              updated.state,
              $9,
              $10,
              $8,
              $13::jsonb
            FROM updated
            RETURNING capture_context_id
          )
          SELECT updated.* FROM updated
        `,
        [
          contextId,
          toState,
          selectedSheetId,
          selectedRevision,
          matchBasis,
          submissionKey,
          manualOverride,
          operatorDeviceId,
          reasonCode,
          reasonNote,
          selectedAt,
          permittedStates,
          json(details),
        ]
      );
      return normalize(result.rows[0]);
    },

    async appendEvent({ contextId, fromState = null, toState, reasonCode = null, reasonNote = null, operatorDeviceId = null, details = {} }) {
      const result = await pool.query(
        `
          INSERT INTO plugin_capture_events (
            capture_context_id, from_state, to_state, reason_code,
            reason_note, operator_device_id, details
          ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
          RETURNING *
        `,
        [contextId, fromState, toState, reasonCode, reasonNote, operatorDeviceId, json(details)]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createPluginCaptureContextRepository,
};
