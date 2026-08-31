const { withTransaction } = require("./transaction");

const SHEET_VERSION_OWNER = {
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
  const owner = SHEET_VERSION_OWNER[sheetType];
  if (!owner) throw new Error(`未知数据单版本类型: ${sheetType}`);
  return owner;
}

function normalizeOcrRequestId(value) {
  return String(value || "no_ocr").trim() || "no_ocr";
}

function normalizeCalculationVersion(value) {
  return String(value || "legacy-v1").trim() || "legacy-v1";
}

function normalizeOrigin(value) {
  const origin = String(value || "snapshot_capture").trim();
  if (
    ![
      "legacy_snapshot",
      "snapshot_capture",
      "recovery",
      "input_adoption",
      "continuation_recompute",
      "confirmation",
      "system_recalculation",
    ].includes(origin)
  ) {
    throw new Error(`未知数据单指标版本来源: ${origin}`);
  }
  return origin;
}

function metricPayloadFields(versionData = {}) {
  return {
    baseMetrics: versionData.baseMetrics || versionData.rawMetrics || null,
    calculatedMetrics:
      versionData.calculatedMetrics || versionData.normalizedMetrics || null,
    finalMetrics: versionData.finalMetrics || null,
    calculationWarnings: Array.isArray(versionData.calculationWarnings)
      ? versionData.calculationWarnings
      : [],
  };
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stableJson(value[key])])
    );
  }
  return value;
}

function versionFingerprint({
  snapshotId,
  ocrRequestId,
  origin,
  calculationVersion,
  versionData,
  inputVersionId,
  causedByMetricVersionId,
}) {
  const semanticVersionData = { ...(versionData || {}) };
  // 这两个字段是审计元数据，不改变输入、结果或当前指针；纳入指纹会让同一
  // 系统重算因为时间戳/父版本号变化而无限新增版本。
  delete semanticVersionData.savedAt;
  delete semanticVersionData.causedByMetricVersionId;
  return JSON.stringify(stableJson({
    snapshotId: snapshotId || null,
    ocrRequestId: normalizeOcrRequestId(ocrRequestId),
    origin: normalizeOrigin(origin),
    calculationVersion: normalizeCalculationVersion(calculationVersion),
    versionData: semanticVersionData,
    inputVersionId: inputVersionId || null,
  }));
}

function createSheetMetricVersionRepository(pool) {
  return {
    async appendRecoveryRecord({ client, sheetType, sheetId, versionData }) {
      const owner = ownerFor(sheetType);
      if (!client?.query) throw new Error("恢复版本必须使用数据单事务 client");
      const inserted = await client.query(
        `
          INSERT INTO sheet_metric_versions (
            ${owner.column}, snapshot_id, ocr_request_id, origin,
            calculation_version, version_data
          )
          VALUES ($1, NULL, 'no_ocr', 'recovery', $2, $3::jsonb)
          RETURNING *
        `,
        [
          sheetId,
          normalizeCalculationVersion(versionData?.calculationVersion),
          JSON.stringify(versionData || {}),
        ]
      );
      const version = inserted.rows[0];
      const updated = await client.query(
        `
          UPDATE ${owner.table}
          SET current_version_id = $1,
              updated_at = NOW(),
              revision = revision + 1
          WHERE id = $2
          RETURNING *
        `,
        [version.id, sheetId]
      );
      return { version, sheet: updated.rows[0] || null };
    },
    async appendCurrentVersion({
      client = null,
      sheetType,
      sheetId,
      snapshotId,
      ocrRequestId,
      origin,
      calculationVersion,
      versionData,
      inputVersionId = null,
      causedByMetricVersionId = null,
      sheetStatus = null,
      markConfirmed = false,
      markActualInput = false,
      actualInputAt = null,
      }) {
        const owner = ownerFor(sheetType);
        const append = async (queryable) => {
          const shouldMarkLiveActualInput =
            sheetType === "live" && Boolean(markActualInput);
          const fields = metricPayloadFields(versionData);
          const normalizedOrigin = normalizeOrigin(origin);
          const normalizedCalculationVersion = normalizeCalculationVersion(
            calculationVersion || versionData?.calculationVersion
          );
          const normalizedOcrRequestId = normalizeOcrRequestId(ocrRequestId);
          const requestedFingerprint = versionFingerprint({
            snapshotId,
            ocrRequestId: normalizedOcrRequestId,
            origin: normalizedOrigin,
            calculationVersion: normalizedCalculationVersion,
            versionData,
            inputVersionId,
            causedByMetricVersionId,
          });
          const current = await queryable.query(
            `
              SELECT sheet.*, version.id AS metric_version_id,
                     version.snapshot_id, version.ocr_request_id, version.origin,
                     version.calculation_version, version.version_data,
                     version.input_version_id, version.caused_by_metric_version_id
              FROM ${owner.table} AS sheet
              LEFT JOIN sheet_metric_versions AS version
                ON version.id = sheet.current_version_id
              WHERE sheet.id = $1
              FOR UPDATE OF sheet
            `,
            [sheetId]
          );
          const currentSheet = current.rows[0] || null;
          if (!currentSheet) return { version: null, sheet: null };
          if (currentSheet.metric_version_id && currentSheet.version_data) {
            const currentFingerprint = versionFingerprint({
              snapshotId: currentSheet.snapshot_id,
              ocrRequestId: currentSheet.ocr_request_id,
              origin: currentSheet.origin,
              calculationVersion: currentSheet.calculation_version,
              versionData: currentSheet.version_data,
              inputVersionId: currentSheet.input_version_id,
              causedByMetricVersionId: currentSheet.caused_by_metric_version_id,
            });
            const shouldConfirm = Boolean(markConfirmed) &&
              Number(currentSheet.confirmed_version_id) !== Number(currentSheet.current_version_id);
            const shouldUpdateStatus = sheetStatus && String(currentSheet.status) !== String(sheetStatus);
            const shouldUpdateActualInput = shouldMarkLiveActualInput &&
              (!currentSheet.has_actual_input || !currentSheet.actual_input_at);
            if (currentFingerprint === requestedFingerprint) {
              if (!shouldConfirm && !shouldUpdateStatus && !shouldUpdateActualInput) {
                return {
                  version: { ...currentSheet, id: currentSheet.metric_version_id },
                  sheet: currentSheet,
                };
              }
              const reconciliationValues = [sheetId, shouldConfirm, sheetStatus || null];
              const reconciliationActualInput = shouldMarkLiveActualInput
                ? `
                      has_actual_input = TRUE,
                      actual_input_at = COALESCE(
                        actual_input_at,
                        $${reconciliationValues.length + 1}::timestamptz,
                        NOW()
                      ),`
                : "";
              if (shouldMarkLiveActualInput) reconciliationValues.push(actualInputAt || null);
              const reconciled = await queryable.query(
                `
                  UPDATE ${owner.table}
                  SET confirmed_version_id = CASE WHEN $2 THEN current_version_id ELSE confirmed_version_id END,
                      status = COALESCE($3, status),
                      ${reconciliationActualInput}
                      updated_at = NOW(),
                      revision = revision + 1
                  WHERE id = $1
                  RETURNING *
                `,
                reconciliationValues
              );
              return {
                version: { ...currentSheet, id: currentSheet.metric_version_id },
                sheet: reconciled.rows[0] || currentSheet,
              };
            }
          }
          const inserted = await queryable.query(
          `
            INSERT INTO sheet_metric_versions (
              ${owner.column}, snapshot_id, ocr_request_id, origin,
              calculation_version, version_data, input_version_id,
              caused_by_metric_version_id, base_metrics, calculated_metrics,
              final_metrics, calculation_warnings
            )
            VALUES (
              $1, $2, $3, $4, $5, $6::jsonb, $7, $8,
              $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb
            )
            RETURNING *
          `,
          [
            sheetId,
            snapshotId || null,
            normalizedOcrRequestId,
            normalizedOrigin,
            normalizedCalculationVersion,
            JSON.stringify(versionData || {}),
            inputVersionId || null,
            causedByMetricVersionId || null,
            fields.baseMetrics ? JSON.stringify(fields.baseMetrics) : null,
            fields.calculatedMetrics
              ? JSON.stringify(fields.calculatedMetrics)
              : null,
            fields.finalMetrics ? JSON.stringify(fields.finalMetrics) : null,
            JSON.stringify(fields.calculationWarnings),
          ]
        );
        const version = inserted.rows[0];
        const updateValues = [version.id, sheetStatus, Boolean(markConfirmed)];
        const updateActualInput = shouldMarkLiveActualInput
          ? `
              has_actual_input = TRUE,
              actual_input_at = COALESCE(
                actual_input_at,
                $${updateValues.length + 1}::timestamptz,
                NOW()
              ),`
          : "";
        if (shouldMarkLiveActualInput) updateValues.push(actualInputAt || null);
        updateValues.push(sheetId);
        const updated = await queryable.query(
          `
          UPDATE ${owner.table}
          SET current_version_id = $1,
              confirmed_version_id = CASE
                WHEN $3 THEN $1
                ELSE confirmed_version_id
              END,
              status = COALESCE($2, status),
              ${updateActualInput}
              updated_at = NOW(),
              revision = revision + 1
          WHERE id = $${updateValues.length}
          RETURNING *
        `,
          updateValues
        );
        return {
          version,
          sheet: updated.rows[0] || null,
        };
      };
      if (client) return append(client);
      return withTransaction(pool, append);
    },

    async findCurrentVersion({ sheetType, sheetId, client = null }) {
      const owner = ownerFor(sheetType);
      const queryable = client || pool;
      const result = await queryable.query(
        `
          SELECT version.*
          FROM ${owner.table} AS sheet
          JOIN sheet_metric_versions AS version
            ON version.id = sheet.current_version_id
          WHERE sheet.id = $1
          LIMIT 1
        `,
        [sheetId]
      );
      return result.rows[0] || null;
    },

    async findConfirmedVersion({ sheetType, sheetId, client = null }) {
      const owner = ownerFor(sheetType);
      const queryable = client || pool;
      const result = await queryable.query(
        `
          SELECT version.*
          FROM ${owner.table} AS sheet
          JOIN sheet_metric_versions AS version
            ON version.id = sheet.confirmed_version_id
          WHERE sheet.id = $1
          LIMIT 1
        `,
        [sheetId]
      );
      return result.rows[0] || null;
    },

    async findVersionByInput({ inputVersionId, client = null }) {
      const queryable = client || pool;
      const result = await queryable.query(
        `
          SELECT *
          FROM sheet_metric_versions
          WHERE input_version_id = $1
          LIMIT 1
        `,
        [inputVersionId]
      );
      return result.rows[0] || null;
    },

    async findVersionById({ sheetType, sheetId, metricVersionId, client = null }) {
      const owner = ownerFor(sheetType);
      const queryable = client || pool;
      const result = await queryable.query(
        `
          SELECT *
          FROM sheet_metric_versions
          WHERE id = $1
            AND ${owner.column} = $2
          LIMIT 1
        `,
        [metricVersionId, sheetId]
      );
      return result.rows[0] || null;
    },

    async listVersionsForSheet({ sheetType, sheetId, client = null }) {
      const owner = ownerFor(sheetType);
      const queryable = client || pool;
      const result = await queryable.query(
        `
          SELECT *
          FROM sheet_metric_versions
          WHERE ${owner.column} = $1
          ORDER BY id DESC
        `,
        [sheetId]
      );
      return result.rows;
    },

    async findLatestVersion({
      sheetType,
      sheetId,
      snapshotId,
      ocrRequestId,
    }) {
      const owner = ownerFor(sheetType);
      const requestedOcrId = normalizeOcrRequestId(ocrRequestId);
      const result = await pool.query(
        `
          SELECT *
          FROM sheet_metric_versions
          WHERE ${owner.column} = $1
            AND snapshot_id = $2
            AND ocr_request_id IN ($3, 'no_ocr')
          ORDER BY
            CASE WHEN ocr_request_id = $3 THEN 0 ELSE 1 END,
            id DESC
          LIMIT 1
        `,
        [sheetId, snapshotId, requestedOcrId]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createSheetMetricVersionRepository,
};
