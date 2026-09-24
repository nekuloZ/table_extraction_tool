const { flattenMigrationGroups } = require("./migration-groups");
const { EMPLOYEE_AUTH_MIGRATIONS } = require("./employee-auth-migrations");
const { CAPTURE_EXECUTOR_AUTH_MIGRATIONS } = require("./capture-executor-auth-migrations");
const { SCHEDULE_SHEET_SYNC_MIGRATIONS } = require("./schedule-sheet-sync-migrations");
const { STREAMER_LIFECYCLE_MIGRATIONS } = require("./streamer-lifecycle-migrations");
const QUICK_REPLIES_SEED = require("./quick-replies-seed.json");

function sqlStringLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

const NUMERIC_SQL_PATTERN = "^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$";

function metricValueSql(metricsColumn, key) {
  return `NULLIF(COALESCE(${metricsColumn} -> '${key}' ->> 'value', ${metricsColumn} ->> '${key}'), '')`;
}

function buildZeroDenominatorStateBackfill({
  sheetTable,
  ownerColumn,
  sheetMetricAssignments,
  metrics,
}) {
  const denominatorKeys = [...new Set(metrics.map((metric) => metric.denominator))];
  const denominatorSelections = denominatorKeys
    .map(
      (key) =>
        `        ${metricValueSql("current_versions.base_metrics", key)} AS ${key}_text`
    )
    .join(",\n");
  const stateEntries = metrics
    .map(({ key, denominator, dependencyKeys }) => {
      const derivedValue = metricValueSql("calculated_metrics", key);
      const finalValue = metricValueSql("final_metrics", key);
      return `
          '${key}', CASE
            WHEN ${denominator}_text ~ '${NUMERIC_SQL_PATTERN}'
              AND ${denominator}_text::numeric = 0
              AND COALESCE(${derivedValue}, ${finalValue}) ~ '${NUMERIC_SQL_PATTERN}'
              AND COALESCE(${derivedValue}, ${finalValue})::numeric = 0
            THEN jsonb_build_object(
              'status', 'not_computable',
              'reasonCode', 'zero_denominator',
              'dependencyKeys', ${sqlStringLiteral(JSON.stringify(dependencyKeys))}::jsonb
            )
          END`;
    })
    .join(",");

  return `
    WITH current_versions AS (
      SELECT
        sheet.id AS sheet_id,
        sheet.confirmed_version_id,
        version.id AS caused_by_metric_version_id,
        version.snapshot_id,
        version.ocr_request_id,
        version.input_version_id,
        COALESCE(NULLIF(version.base_metrics, '{}'::jsonb), version.version_data -> 'baseMetrics', version.version_data -> 'rawMetrics', '{}'::jsonb) AS base_metrics,
        COALESCE(NULLIF(version.calculated_metrics, '{}'::jsonb), version.version_data -> 'calculatedMetrics', '{}'::jsonb) AS calculated_metrics,
        COALESCE(NULLIF(version.final_metrics, '{}'::jsonb), version.version_data -> 'finalMetrics', '{}'::jsonb) AS final_metrics,
        COALESCE(version.calculation_warnings, version.version_data -> 'calculationWarnings', '[]'::jsonb) AS calculation_warnings,
        COALESCE(version.version_data, '{}'::jsonb) AS version_data
      FROM ${sheetTable} AS sheet
      INNER JOIN sheet_metric_versions AS version
        ON version.id = sheet.current_version_id
      WHERE version.${ownerColumn} = sheet.id
    ),
    source_values AS (
      SELECT
        current_versions.*,
${denominatorSelections}
      FROM current_versions
    ),
    candidates AS (
      SELECT
        source_values.*,
        jsonb_strip_nulls(jsonb_build_object(${stateEntries}
        )) AS zero_denominator_states
      FROM source_values
    ),
    corrected AS (
      SELECT
        candidates.*,
        ARRAY(SELECT jsonb_object_keys(zero_denominator_states)) AS invalid_metric_keys
      FROM candidates
      WHERE zero_denominator_states <> '{}'::jsonb
    ),
    inserted AS (
      INSERT INTO sheet_metric_versions (
        ${ownerColumn}, snapshot_id, ocr_request_id, origin,
        calculation_version, version_data, input_version_id,
        caused_by_metric_version_id, base_metrics, calculated_metrics,
        final_metrics, calculation_warnings
      )
      SELECT
        sheet_id,
        snapshot_id,
        ocr_request_id,
        'system_recalculation',
        'zero-denominator-states-v1',
        jsonb_set(
          jsonb_set(
            jsonb_set(
              jsonb_set(
                CASE
                  WHEN input_version_id IS NULL THEN version_data
                  ELSE jsonb_set(version_data, '{sourceInputVersionId}', to_jsonb(input_version_id), true)
                END,
                '{calculatedMetrics}', calculated_metrics - invalid_metric_keys, true
              ),
              '{finalMetrics}', final_metrics - invalid_metric_keys, true
            ),
            '{calculationStates}', COALESCE(version_data -> 'calculationStates', '{}'::jsonb) || zero_denominator_states, true
          ),
          '{calculationVersion}', '"zero-denominator-states-v1"'::jsonb, true
        ),
        NULL,
        caused_by_metric_version_id,
        base_metrics,
        calculated_metrics - invalid_metric_keys,
        final_metrics - invalid_metric_keys,
        calculation_warnings
      FROM corrected
      RETURNING id, ${ownerColumn}, calculated_metrics, final_metrics
    )
    UPDATE ${sheetTable} AS sheet
    SET
      current_version_id = inserted.id,
      confirmed_version_id = CASE
        WHEN sheet.confirmed_version_id IS NOT NULL THEN inserted.id
        ELSE NULL
      END,
      ${sheetMetricAssignments},
      updated_at = NOW(),
      revision = sheet.revision + 1
    FROM inserted
    WHERE sheet.id = inserted.${ownerColumn}
  `;
}

// 种子仅空表灌入：WHERE NOT EXISTS 保证用户删除/编辑后重启不复活（计划 §6）
function buildQuickRepliesSeedInsert(seed = QUICK_REPLIES_SEED) {
  const payload = sqlStringLiteral(JSON.stringify(seed));
  return `
    INSERT INTO quick_replies (kind, category, keywords, reply_text, priority)
    SELECT
      entry.kind,
      entry.category,
      entry.keywords,
      entry.reply_text,
      entry.priority
    FROM jsonb_to_recordset(${payload}::jsonb) AS entry(
      kind TEXT,
      category TEXT,
      keywords JSONB,
      reply_text TEXT,
      priority INTEGER
    )
    WHERE NOT EXISTS (SELECT 1 FROM quick_replies)
  `;
}

const SNAPSHOT_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS snapshots (
      id BIGSERIAL PRIMARY KEY,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      business_date DATE NOT NULL,
      source_ip INET,
      image_object_key TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      image_width INTEGER NOT NULL,
      image_height INTEGER NOT NULL,
      file_size INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
      ocr_request_id TEXT,
      ocr_elapsed_ms INTEGER,
      metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      modules JSONB NOT NULL DEFAULT '{}'::jsonb,
      ocr_raw JSONB,
      error_message TEXT
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS snapshots_business_time_idx
    ON snapshots (business_date, uploaded_at DESC, id DESC)
  `,
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ
  `,
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS room_name TEXT
  `,
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS account_name TEXT
  `,
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS profile_type TEXT
  `,
  `
    UPDATE snapshots
    SET captured_at = COALESCE(captured_at, uploaded_at)
    WHERE captured_at IS NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS snapshots_scope_capture_idx
    ON snapshots (
      business_date, room_name, account_name, profile_type,
      captured_at DESC, id DESC
    )
  `,
];

const SCHEDULE_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS schedule_entries (
      id BIGSERIAL PRIMARY KEY,
      schedule_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      start_minute SMALLINT NOT NULL
        CHECK (start_minute >= 0 AND start_minute < 1440),
      end_minute SMALLINT NOT NULL
        CHECK (end_minute > 0 AND end_minute <= 2880),
      host_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      account_name TEXT,
      operator_name TEXT,
      operator_handoff_minute SMALLINT
        CHECK (operator_handoff_minute IS NULL OR operator_handoff_minute >= 0),
      handoff_operator_name TEXT,
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'manual'
        CHECK (source IN ('manual', 'import')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (end_minute > start_minute)
    )
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS operator_handoff_minute SMALLINT
        CHECK (operator_handoff_minute IS NULL OR operator_handoff_minute >= 0)
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS handoff_operator_name TEXT
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_entries_date_room_time_idx
    ON schedule_entries (
      schedule_date, room_name, start_minute, end_minute, id
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_rooms (
      slot_index SMALLINT PRIMARY KEY
        CHECK (slot_index >= 1 AND slot_index <= 5),
      name TEXT NOT NULL,
      lark_chat_id TEXT NOT NULL DEFAULT '',
      account_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE schedule_rooms
      ADD COLUMN IF NOT EXISTS lark_chat_id TEXT
      NOT NULL DEFAULT ''
  `,
  `
    ALTER TABLE schedule_rooms
      ADD COLUMN IF NOT EXISTS account_names JSONB
      NOT NULL DEFAULT '[]'::jsonb
  `,
  `
    WITH existing_rooms AS (
      SELECT
        room_name,
        ROW_NUMBER() OVER (
          ORDER BY MIN(created_at), room_name
        )::SMALLINT AS slot_index
      FROM schedule_entries
      GROUP BY room_name
      LIMIT 5
    )
    INSERT INTO schedule_rooms (slot_index, name)
    SELECT
      slot,
      COALESCE(
        (
          SELECT room_name
          FROM existing_rooms
          WHERE existing_rooms.slot_index = slot
        ),
        '直播间 ' || slot
      )
    FROM generate_series(1, 5) AS slot
    ON CONFLICT (slot_index) DO NOTHING
  `,
  `
    WITH account_usage AS (
      SELECT
        room_name,
        BTRIM(account_name) AS account_name,
        MIN(created_at) AS first_seen
      FROM schedule_entries
      WHERE BTRIM(COALESCE(account_name, '')) <> ''
      GROUP BY room_name, BTRIM(account_name)
    ),
    room_accounts AS (
      SELECT
        room_name,
        jsonb_agg(account_name ORDER BY first_seen, account_name) AS account_names
      FROM account_usage
      GROUP BY room_name
    )
    UPDATE schedule_rooms AS room
    SET account_names = room_accounts.account_names,
        updated_at = NOW()
    FROM room_accounts
    WHERE room.name = room_accounts.room_name
      AND room.account_names = '[]'::jsonb
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS room_id SMALLINT
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS room_name_snapshot TEXT
  `,
  `
    UPDATE schedule_entries
    SET room_name_snapshot = room_name
    WHERE room_name_snapshot IS NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_entries_room_id_time_idx
    ON schedule_entries (room_id, schedule_date, start_minute, end_minute, id)
  `,
  `
    DO $migration$
    DECLARE
      duplicate_rooms JSONB;
    BEGIN
      SELECT jsonb_agg(to_jsonb(conflict))
      INTO duplicate_rooms
      FROM (
        SELECT LOWER(BTRIM(name)) AS normalized_name, array_agg(slot_index ORDER BY slot_index) AS slot_indexes
        FROM schedule_rooms
        GROUP BY LOWER(BTRIM(name))
        HAVING COUNT(*) > 1
        ORDER BY LOWER(BTRIM(name))
        LIMIT 20
      ) conflict;
      IF duplicate_rooms IS NOT NULL THEN
        RAISE EXCEPTION 'schedule room identity preflight failed: duplicate room names: %', duplicate_rooms;
      END IF;
    END
    $migration$
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_rooms_name_lower_uidx
    ON schedule_rooms (LOWER(BTRIM(name)))
  `,
  `
    UPDATE schedule_entries AS entry
    SET room_id = room.slot_index
    FROM schedule_rooms AS room
    WHERE entry.room_id IS NULL
      AND LOWER(BTRIM(entry.room_name)) = LOWER(BTRIM(room.name))
  `,
  `
    DO $migration$
    DECLARE
      unresolved_entries JSONB;
    BEGIN
      SELECT jsonb_agg(to_jsonb(unresolved))
      INTO unresolved_entries
      FROM (
        SELECT id, schedule_date, room_name
        FROM schedule_entries
        WHERE room_id IS NULL
        ORDER BY id
        LIMIT 20
      ) unresolved;
      IF unresolved_entries IS NOT NULL THEN
        RAISE EXCEPTION 'schedule room identity preflight failed: unresolved room mappings: %', unresolved_entries;
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    DECLARE
      overlapping_entries JSONB;
    BEGIN
      SELECT jsonb_agg(to_jsonb(conflict))
      INTO overlapping_entries
      FROM (
        SELECT
          earlier.id AS earlier_entry_id,
          later.id AS later_entry_id,
          earlier.room_id,
          earlier.schedule_date AS earlier_schedule_date,
          later.schedule_date AS later_schedule_date
        FROM schedule_entries AS earlier
        JOIN schedule_entries AS later
          ON later.room_id = earlier.room_id
         AND later.id > earlier.id
         AND tsrange(
           earlier.schedule_date + earlier.start_minute * INTERVAL '1 minute',
           earlier.schedule_date + earlier.end_minute * INTERVAL '1 minute',
           '[)'
         ) && tsrange(
           later.schedule_date + later.start_minute * INTERVAL '1 minute',
           later.schedule_date + later.end_minute * INTERVAL '1 minute',
           '[)'
         )
        ORDER BY earlier.id, later.id
        LIMIT 20
      ) conflict;
      IF overlapping_entries IS NOT NULL THEN
        RAISE EXCEPTION 'schedule overlap preflight failed: %', overlapping_entries;
      END IF;
    END
    $migration$
  `,
  `
    ALTER TABLE schedule_entries
      ALTER COLUMN room_id SET NOT NULL,
      ALTER COLUMN room_name_snapshot SET NOT NULL
  `,
  `
    ALTER TABLE schedule_entries
      ALTER COLUMN room_name DROP NOT NULL
  `,
  `
    CREATE EXTENSION IF NOT EXISTS btree_gist
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'schedule_entries'::regclass
          AND conname = 'schedule_entries_room_time_excl'
      ) THEN
        ALTER TABLE schedule_entries
          ADD CONSTRAINT schedule_entries_room_time_excl
          EXCLUDE USING gist (
            room_id WITH =,
            tsrange(
              schedule_date + start_minute * INTERVAL '1 minute',
              schedule_date + end_minute * INTERVAL '1 minute',
              '[)'
            ) WITH &&
          )
          DEFERRABLE INITIALLY DEFERRED;
      END IF;
    END
    $migration$
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_projection_tasks (
      business_date DATE NOT NULL,
      projection_type TEXT NOT NULL
        CHECK (projection_type IN ('live', 'qianchuan')),
      generation BIGINT NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'claimed', 'succeeded', 'retrying', 'failed')),
      attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
      last_error TEXT,
      next_attempt_at TIMESTAMPTZ,
      claim_token UUID,
      lease_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (business_date, projection_type)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_projection_tasks_claim_idx
    ON schedule_projection_tasks (
      status, next_attempt_at, lease_until, business_date, projection_type
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_streamers (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      room_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      cooperation_status TEXT NOT NULL DEFAULT 'full_time'
        CHECK (
          cooperation_status IN (
            'trialing', 'full_time', 'part_time',
            'trial_converted_full_time', 'trial_converted_part_time',
            'trial_abandoned'
          )
        ),
      started_on DATE,
      trial_started_on DATE,
      notes TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS room_names JSONB
      NOT NULL DEFAULT '[]'::jsonb
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS cooperation_status TEXT
      NOT NULL DEFAULT 'full_time'
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS started_on DATE
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS trial_started_on DATE
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS notes TEXT
      NOT NULL DEFAULT ''
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'schedule_streamers'::regclass
          AND conname = 'schedule_streamers_cooperation_status_check'
      ) THEN
        ALTER TABLE schedule_streamers
          ADD CONSTRAINT schedule_streamers_cooperation_status_check
          CHECK (
            cooperation_status IN (
              'trialing', 'full_time', 'part_time',
              'trial_converted_full_time', 'trial_converted_part_time',
              'trial_abandoned'
            )
          );
      END IF;
    END
    $migration$
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_streamers_name_lower_uidx
    ON schedule_streamers (LOWER(name))
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS streamer_id BIGINT
        REFERENCES schedule_streamers(id) ON DELETE RESTRICT
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS host_name_snapshot TEXT
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_streamer_aliases (
      id BIGSERIAL PRIMARY KEY,
      streamer_id BIGINT NOT NULL
        REFERENCES schedule_streamers(id) ON DELETE RESTRICT,
      alias TEXT NOT NULL,
      source TEXT NOT NULL
        CHECK (source IN ('created', 'backfill', 'renamed', 'manual')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (streamer_id, alias)
    )
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_streamer_aliases_alias_lower_uidx
    ON schedule_streamer_aliases (LOWER(BTRIM(alias)))
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_streamer_identity_issues (
      id BIGSERIAL PRIMARY KEY,
      schedule_entry_id BIGINT NOT NULL
        REFERENCES schedule_entries(id) ON DELETE RESTRICT,
      host_name_snapshot TEXT NOT NULL,
      candidate_streamer_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'resolved', 'dismissed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ,
      UNIQUE (schedule_entry_id)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_streamer_identity_issues_pending_idx
    ON schedule_streamer_identity_issues (status, schedule_entry_id)
  `,
  `
    INSERT INTO schedule_streamer_aliases (streamer_id, alias, source)
    SELECT streamer.id, streamer.name, 'backfill'
    FROM schedule_streamers streamer
    ON CONFLICT (streamer_id, alias) DO NOTHING
  `,
  `
    UPDATE schedule_entries entry
    SET host_name_snapshot = BTRIM(entry.host_names ->> 0)
    WHERE entry.host_name_snapshot IS NULL
      AND jsonb_array_length(entry.host_names) = 1
      AND BTRIM(entry.host_names ->> 0) <> ''
  `,
  `
    WITH unique_match AS (
      SELECT
        entry.id AS schedule_entry_id,
        MIN(streamer.id) AS streamer_id
      FROM schedule_entries entry
      JOIN schedule_streamers streamer
        ON LOWER(BTRIM(streamer.name)) = LOWER(BTRIM(entry.host_name_snapshot))
      WHERE entry.streamer_id IS NULL
        AND entry.host_name_snapshot IS NOT NULL
        AND entry.host_name_snapshot !~ '[（(]试播[）)]'
      GROUP BY entry.id
      HAVING COUNT(*) = 1
    )
    UPDATE schedule_entries entry
    SET streamer_id = unique_match.streamer_id
    FROM unique_match
    WHERE entry.id = unique_match.schedule_entry_id
  `,
  `
    INSERT INTO schedule_streamer_identity_issues (
      schedule_entry_id, host_name_snapshot, candidate_streamer_ids, reason
    )
    SELECT
      entry.id,
      COALESCE(entry.host_name_snapshot, ''),
      COALESCE(candidates.ids, '[]'::jsonb),
      CASE
        WHEN entry.host_name_snapshot IS NULL OR entry.host_name_snapshot = ''
          THEN 'missing_single_host_snapshot'
        WHEN entry.host_name_snapshot ~ '[（(]试播[）)]'
          THEN 'legacy_qualified_name'
        WHEN COALESCE(candidates.count, 0) = 0 THEN 'no_matching_streamer'
        ELSE 'ambiguous_streamer_name'
      END
    FROM schedule_entries entry
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*) AS count,
        jsonb_agg(to_jsonb(streamer.id) ORDER BY streamer.id) AS ids
      FROM schedule_streamers streamer
      WHERE LOWER(BTRIM(streamer.name)) = LOWER(BTRIM(entry.host_name_snapshot))
    ) candidates ON TRUE
    WHERE entry.streamer_id IS NULL
    ON CONFLICT (schedule_entry_id) DO NOTHING
  `,
  `
    DO $migration$
    DECLARE
      product_managed_ids BIGINT[] := '{}'::BIGINT[];
    BEGIN
      -- An explicit lifecycle create receipt distinguishes intentional empty
      -- room bindings from unresolved legacy room identities on restart.
      IF to_regclass('schedule_streamer_lifecycle_operations') IS NOT NULL THEN
        SELECT COALESCE(array_agg(streamer_id), '{}'::BIGINT[])
        INTO product_managed_ids FROM schedule_streamer_lifecycle_operations WHERE action = 'create';
      END IF;
    WITH used_rooms AS (
      SELECT
        streamer.id,
        jsonb_agg(to_jsonb(room_name) ORDER BY room_name) AS room_names
      FROM schedule_streamers streamer
      JOIN LATERAL (
        SELECT DISTINCT entry.room_name
        FROM schedule_entries entry
        WHERE EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(entry.host_names) AS host(value)
          WHERE LOWER(host.value) = LOWER(streamer.name)
        )
      ) rooms ON TRUE
      GROUP BY streamer.id
    ),
    all_rooms AS (
      SELECT COALESCE(
        jsonb_agg(to_jsonb(name) ORDER BY slot_index),
        '[]'::jsonb
      ) AS room_names
      FROM schedule_rooms
    ),
    streamer_rooms AS (
      SELECT
        streamer.id,
        COALESCE(used_rooms.room_names, all_rooms.room_names, '[]'::jsonb)
          AS room_names
      FROM schedule_streamers streamer
      CROSS JOIN all_rooms
      LEFT JOIN used_rooms ON used_rooms.id = streamer.id
    )
    UPDATE schedule_streamers streamer
    SET room_names = streamer_rooms.room_names,
        updated_at = NOW()
    FROM streamer_rooms
    WHERE streamer.id = streamer_rooms.id
      AND jsonb_array_length(streamer.room_names) = 0
      AND jsonb_array_length(streamer_rooms.room_names) > 0
      AND NOT (streamer.id = ANY(product_managed_ids));
    END
    $migration$
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS room_ids SMALLINT[]
      NOT NULL DEFAULT '{}'::SMALLINT[]
  `,
  `
    DO $migration$
    DECLARE
      unresolved_room_names JSONB;
      duplicate_room_names JSONB;
    BEGIN
      WITH legacy_room_names AS (
        SELECT
          streamer.id AS streamer_id,
          BTRIM(legacy_room.value) AS room_name,
          ARRAY(
            SELECT room.slot_index
            FROM schedule_rooms room
            WHERE LOWER(BTRIM(room.name)) = LOWER(BTRIM(legacy_room.value))
            ORDER BY room.slot_index
          ) AS candidate_room_ids
        FROM schedule_streamers streamer
        CROSS JOIN LATERAL jsonb_array_elements_text(streamer.room_names) AS legacy_room(value)
        WHERE BTRIM(legacy_room.value) <> ''
          AND cardinality(streamer.room_ids) = 0
      ),
      unresolved AS (
        SELECT
          streamer_id,
          jsonb_agg(
            jsonb_build_object(
              'room_name', room_name,
              'candidate_room_ids', candidate_room_ids
            )
            ORDER BY room_name
          ) AS mappings
        FROM legacy_room_names
        WHERE cardinality(candidate_room_ids) <> 1
        GROUP BY streamer_id
        ORDER BY streamer_id
        LIMIT 20
      )
      SELECT jsonb_agg(to_jsonb(unresolved))
      INTO unresolved_room_names
      FROM unresolved;

      IF unresolved_room_names IS NOT NULL THEN
        RAISE EXCEPTION
          'schedule streamer room identity preflight failed: unresolved room mappings: %',
          unresolved_room_names;
      END IF;

      WITH duplicate_values AS (
        SELECT
          streamer.id AS streamer_id,
          LOWER(BTRIM(legacy_room.value)) AS normalized_room_name,
          jsonb_agg(BTRIM(legacy_room.value) ORDER BY legacy_room.value) AS source_names
        FROM schedule_streamers streamer
        CROSS JOIN LATERAL jsonb_array_elements_text(streamer.room_names) AS legacy_room(value)
        WHERE BTRIM(legacy_room.value) <> ''
        GROUP BY streamer.id, LOWER(BTRIM(legacy_room.value))
        HAVING COUNT(*) > 1
        ORDER BY streamer.id, LOWER(BTRIM(legacy_room.value))
        LIMIT 20
      )
      SELECT jsonb_agg(to_jsonb(duplicate_values))
      INTO duplicate_room_names
      FROM duplicate_values;

      IF duplicate_room_names IS NOT NULL THEN
        RAISE EXCEPTION
          'schedule streamer room identity preflight failed: duplicate legacy room names: %',
          duplicate_room_names;
      END IF;
    END
    $migration$
  `,
  `
    WITH resolved_room_ids AS (
      SELECT
        streamer.id AS streamer_id,
        ARRAY_AGG(room.slot_index::SMALLINT ORDER BY room.slot_index) AS room_ids
      FROM schedule_streamers streamer
      CROSS JOIN LATERAL jsonb_array_elements_text(streamer.room_names) AS legacy_room(value)
      JOIN schedule_rooms room
        ON LOWER(BTRIM(room.name)) = LOWER(BTRIM(legacy_room.value))
      WHERE BTRIM(legacy_room.value) <> ''
      GROUP BY streamer.id
    )
    UPDATE schedule_streamers streamer
    SET room_ids = resolved_room_ids.room_ids,
        updated_at = NOW()
    FROM resolved_room_ids
    WHERE streamer.id = resolved_room_ids.streamer_id
      AND cardinality(streamer.room_ids) = 0
  `,
  `
    DO $migration$
    DECLARE
      unresolved_streamers JSONB;
      product_managed_ids BIGINT[] := '{}'::BIGINT[];
    BEGIN
      IF to_regclass('schedule_streamer_lifecycle_operations') IS NOT NULL THEN
        SELECT COALESCE(array_agg(streamer_id), '{}'::BIGINT[])
        INTO product_managed_ids FROM schedule_streamer_lifecycle_operations WHERE action = 'create';
      END IF;
      SELECT jsonb_agg(to_jsonb(unresolved))
      INTO unresolved_streamers
      FROM (
        SELECT id, room_names, room_ids
        FROM schedule_streamers
        WHERE cardinality(room_ids) = 0
          AND NOT (id = ANY(product_managed_ids))
        ORDER BY id
        LIMIT 20
      ) unresolved;
      IF unresolved_streamers IS NOT NULL THEN
        RAISE EXCEPTION
          'schedule streamer room identity preflight failed: streamers require at least one room: %',
          unresolved_streamers;
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'schedule_streamers'::regclass
          AND conname IN ('schedule_streamers_room_ids_check', 'schedule_streamers_room_ids_product_check')
      ) THEN
        ALTER TABLE schedule_streamers
          ADD CONSTRAINT schedule_streamers_room_ids_check
          CHECK (
            cardinality(room_ids) BETWEEN 1 AND 5
            AND room_ids <@ ARRAY[1, 2, 3, 4, 5]::SMALLINT[]
            AND COALESCE(array_length(array_positions(room_ids, 1::SMALLINT), 1), 0) <= 1
            AND COALESCE(array_length(array_positions(room_ids, 2::SMALLINT), 1), 0) <= 1
            AND COALESCE(array_length(array_positions(room_ids, 3::SMALLINT), 1), 0) <= 1
            AND COALESCE(array_length(array_positions(room_ids, 4::SMALLINT), 1), 0) <= 1
            AND COALESCE(array_length(array_positions(room_ids, 5::SMALLINT), 1), 0) <= 1
          );
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'schedule_entries'::regclass
          AND conname = 'schedule_entries_end_minute_check'
          AND pg_get_constraintdef(oid) LIKE '%2880%'
      ) THEN
        ALTER TABLE schedule_entries
          DROP CONSTRAINT IF EXISTS schedule_entries_end_minute_check;
        ALTER TABLE schedule_entries
          ADD CONSTRAINT schedule_entries_end_minute_check
          CHECK (end_minute > 0 AND end_minute <= 2880);
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'schedule_entries'::regclass
          AND conname = 'schedule_entries_single_host_check'
      ) THEN
        ALTER TABLE schedule_entries
          ADD CONSTRAINT schedule_entries_single_host_check
          CHECK (jsonb_array_length(host_names) = 1) NOT VALID;
      END IF;
    END
    $migration$
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_scope_revisions (
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      schedule_date DATE NOT NULL,
      generation BIGINT NOT NULL DEFAULT 0 CHECK (generation >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (room_id, schedule_date)
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_share_records (
      id BIGSERIAL PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE CHECK (length(BTRIM(request_id)) BETWEEN 1 AND 200),
      schedule_date DATE NOT NULL,
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      room_name_snapshot TEXT NOT NULL,
      room_revision BIGINT NOT NULL,
      scope_generation BIGINT NOT NULL,
      schedule_snapshot JSONB NOT NULL,
      payload_snapshot JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_share_deliveries (
      id BIGSERIAL PRIMARY KEY,
      record_id BIGINT NOT NULL
        REFERENCES schedule_share_records(id) ON DELETE RESTRICT,
      attempt_no INTEGER NOT NULL CHECK (attempt_no >= 1),
      target_key TEXT NOT NULL,
      target_snapshot JSONB NOT NULL,
      payload_snapshot JSONB NOT NULL,
      idempotency_key UUID NOT NULL UNIQUE,
      dispatch_deadline_at TIMESTAMPTZ NOT NULL,
      send_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (send_status IN ('pending', 'sending', 'sent', 'failed', 'unknown')),
      message_id TEXT,
      attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
      next_attempt_at TIMESTAMPTZ,
      lease_token UUID,
      lease_until TIMESTAMPTZ,
      dispatch_token UUID,
      dispatch_granted_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      error_code TEXT,
      error_message TEXT,
      error_detail TEXT,
      retry_request_id TEXT UNIQUE
        CHECK (retry_request_id IS NULL OR length(BTRIM(retry_request_id)) BETWEEN 1 AND 200),
      revoke_status TEXT NOT NULL DEFAULT 'none'
        CHECK (revoke_status IN ('none', 'pending', 'revoking', 'revoked', 'failed', 'unknown')),
      revoke_request_id TEXT UNIQUE
        CHECK (revoke_request_id IS NULL OR length(BTRIM(revoke_request_id)) BETWEEN 1 AND 200),
      revoke_attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (revoke_attempt_count >= 0),
      revoke_lease_token UUID,
      revoke_lease_until TIMESTAMPTZ,
      revoke_dispatch_token UUID,
      revoked_at TIMESTAMPTZ,
      revoke_error_code TEXT,
      revoke_error_message TEXT,
      revoke_error_detail TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (record_id, attempt_no, target_key)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_share_records_room_created_idx
    ON schedule_share_records (room_id, created_at DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_share_deliveries_ready_claim_idx
    ON schedule_share_deliveries (next_attempt_at, id)
    WHERE send_status = 'pending'
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_share_deliveries_sending_lease_idx
    ON schedule_share_deliveries (lease_until, id)
    WHERE send_status = 'sending'
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_share_deliveries_revoke_claim_idx
    ON schedule_share_deliveries (created_at, id)
    WHERE revoke_status = 'pending'
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_share_deliveries_revoking_lease_idx
    ON schedule_share_deliveries (revoke_lease_until, id)
    WHERE revoke_status = 'revoking'
  `,
  `
    ALTER TABLE schedule_entries
      DROP CONSTRAINT IF EXISTS schedule_entries_account_required_check
  `,
  `
    UPDATE schedule_entries
    SET account_name = NULL
    WHERE BTRIM(COALESCE(account_name, '')) = ''
      AND account_name IS NOT NULL
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS cancellation_reason TEXT
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_entries_active_date_room_time_idx
    ON schedule_entries (schedule_date, room_id, start_minute, end_minute, id)
    WHERE cancelled_at IS NULL
  `,
];

// Phase 1: 将账号、房间可用账号和飞书发送配置从历史房间文本字段中拆出。
// 旧 account_names/lark_chat_id 保留给既有排班与已发送快照读取，不能作为新配置写入源。
const SCHEDULE_CONFIGURATION_MIGRATIONS = [
  `
    ALTER TABLE schedule_rooms
      ADD COLUMN IF NOT EXISTS product_name TEXT NOT NULL DEFAULT ''
  `,
  `
    ALTER TABLE schedule_rooms
      ADD COLUMN IF NOT EXISTS display_order SMALLINT
  `,
  `
    UPDATE schedule_rooms
    SET display_order = slot_index
    WHERE display_order IS NULL
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_rooms_display_order_uidx
    ON schedule_rooms (display_order)
  `,
  `
    CREATE TABLE IF NOT EXISTS live_accounts (
      id BIGSERIAL PRIMARY KEY,
      display_name TEXT NOT NULL CHECK (length(BTRIM(display_name)) BETWEEN 1 AND 30),
      normalized_name TEXT NOT NULL CHECK (length(BTRIM(normalized_name)) BETWEEN 1 AND 30),
      status TEXT NOT NULL DEFAULT 'candidate'
        CHECK (status IN ('candidate', 'confirmed')),
      source_room_id SMALLINT
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      merged_into_account_id BIGINT
        REFERENCES live_accounts(id) ON DELETE RESTRICT,
      revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (merged_into_account_id IS NULL OR merged_into_account_id <> id)
    )
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS live_accounts_legacy_source_name_uidx
    ON live_accounts (source_room_id, normalized_name)
    WHERE source_room_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS live_accounts_active_name_idx
    ON live_accounts (status, normalized_name, id)
    WHERE merged_into_account_id IS NULL
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_room_accounts (
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      account_id BIGINT NOT NULL
        REFERENCES live_accounts(id) ON DELETE RESTRICT,
      sort_order SMALLINT NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (room_id, account_id),
      UNIQUE (room_id, sort_order)
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_room_account_legacy_seed_state (
      room_id SMALLINT PRIMARY KEY
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      seeded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    WITH rooms_to_seed AS (
      SELECT room.slot_index, room.account_names
      FROM schedule_rooms AS room
      LEFT JOIN schedule_room_account_legacy_seed_state AS seeded
        ON seeded.room_id = room.slot_index
      WHERE seeded.room_id IS NULL
    ), legacy_accounts AS (
      SELECT
        room.slot_index AS room_id,
        BTRIM(account_name.value) AS display_name,
        LOWER(BTRIM(account_name.value)) AS normalized_name
      FROM rooms_to_seed AS room
      CROSS JOIN LATERAL jsonb_array_elements_text(room.account_names) AS account_name(value)
      WHERE BTRIM(account_name.value) <> ''
    )
    INSERT INTO live_accounts (
      display_name, normalized_name, status, source_room_id
    )
    SELECT display_name, normalized_name, 'candidate', room_id
    FROM legacy_accounts
    ON CONFLICT (source_room_id, normalized_name) WHERE source_room_id IS NOT NULL
    DO NOTHING
  `,
  `
    WITH rooms_to_seed AS (
      SELECT room.slot_index, room.account_names
      FROM schedule_rooms AS room
      LEFT JOIN schedule_room_account_legacy_seed_state AS seeded
        ON seeded.room_id = room.slot_index
      WHERE seeded.room_id IS NULL
    ), legacy_accounts AS (
      SELECT
        room.slot_index AS room_id,
        LOWER(BTRIM(account_name.value)) AS normalized_name,
        ROW_NUMBER() OVER (
          PARTITION BY room.slot_index
          ORDER BY account_name.ordinality
        ) - 1 AS sort_order
      FROM rooms_to_seed AS room
      CROSS JOIN LATERAL jsonb_array_elements_text(room.account_names)
        WITH ORDINALITY AS account_name(value, ordinality)
      WHERE BTRIM(account_name.value) <> ''
    )
    INSERT INTO schedule_room_accounts (room_id, account_id, sort_order)
    SELECT legacy.room_id, account.id, legacy.sort_order
    FROM legacy_accounts AS legacy
    JOIN live_accounts AS account
      ON account.source_room_id = legacy.room_id
      AND account.normalized_name = legacy.normalized_name
    ON CONFLICT (room_id, account_id) DO NOTHING
  `,
  `
    INSERT INTO schedule_room_account_legacy_seed_state (room_id)
    SELECT room.slot_index
    FROM schedule_rooms AS room
    ON CONFLICT (room_id) DO NOTHING
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_send_configs (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(BTRIM(name)) BETWEEN 1 AND 80),
      chat_id TEXT NOT NULL CHECK (length(BTRIM(chat_id)) BETWEEN 1 AND 160),
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_send_configs_name_lower_uidx
    ON schedule_send_configs (LOWER(BTRIM(name)))
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_send_config_rooms (
      config_id BIGINT NOT NULL
        REFERENCES schedule_send_configs(id) ON DELETE RESTRICT,
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      PRIMARY KEY (config_id, room_id)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_send_config_rooms_room_idx
    ON schedule_send_config_rooms (room_id, config_id)
  `,
  // 外发记录先保留旧单房字段，新增配置级快照；历史记录无需迁移或重写。
  `
    ALTER TABLE schedule_share_records
      ADD COLUMN IF NOT EXISTS send_config_id BIGINT
        REFERENCES schedule_send_configs(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS send_config_name_snapshot TEXT,
      ADD COLUMN IF NOT EXISTS send_config_revision BIGINT
  `,
  `
    ALTER TABLE schedule_share_records
      ALTER COLUMN room_id DROP NOT NULL,
      ALTER COLUMN room_name_snapshot DROP NOT NULL,
      ALTER COLUMN room_revision DROP NOT NULL,
      ALTER COLUMN scope_generation DROP NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_share_records_config_created_idx
    ON schedule_share_records (send_config_id, created_at DESC, id DESC)
    WHERE send_config_id IS NOT NULL
  `,
];

const LIVE_DATA_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS live_data_sheets (
      id BIGSERIAL PRIMARY KEY,
      schedule_entry_id BIGINT UNIQUE
        REFERENCES schedule_entries(id) ON DELETE SET NULL,
      business_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      host_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      operator_name TEXT,
      product_name TEXT,
      start_minute SMALLINT NOT NULL
        CHECK (start_minute >= 0 AND start_minute < 2880),
      end_minute SMALLINT NOT NULL
        CHECK (end_minute > start_minute AND end_minute <= 2880),
      schedule_notes TEXT,
      predecessor_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE SET NULL,
      continuation_mode TEXT NOT NULL DEFAULT 'auto'
        CHECK (continuation_mode IN ('auto', 'manual_yes', 'manual_no')),
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
          status IN (
            'pending', 'processing', 'failed', 'waiting_predecessor',
            'needs_review', 'completed', 'not_started'
          )
        ),
      current_snapshot_id BIGINT REFERENCES snapshots(id) ON DELETE SET NULL,
      raw_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      normalized_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      calculated_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      final_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      manual_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
      snapshot_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
      calculation_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
      upstream_changed BOOLEAN NOT NULL DEFAULT FALSE,
      context_overridden BOOLEAN NOT NULL DEFAULT FALSE,
      not_started_reason TEXT,
      error_message TEXT,
      notes TEXT,
      locked_at TIMESTAMPTZ,
      confirmed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS context_overridden BOOLEAN
      NOT NULL DEFAULT FALSE
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS snapshot_versions JSONB
      NOT NULL DEFAULT '{}'::jsonb
  `,
  `
    CREATE INDEX IF NOT EXISTS live_data_sheets_date_time_idx
    ON live_data_sheets (
      business_date, start_minute, room_name, id
    )
  `,
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS live_data_sheet_id BIGINT
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'snapshots'::regclass
          AND conname = 'snapshots_live_data_sheet_id_fkey'
      ) THEN
        ALTER TABLE snapshots
          ADD CONSTRAINT snapshots_live_data_sheet_id_fkey
          FOREIGN KEY (live_data_sheet_id)
          REFERENCES live_data_sheets(id)
          ON DELETE SET NULL;
      END IF;
    END
    $migration$
  `,
  `
    CREATE INDEX IF NOT EXISTS snapshots_live_data_sheet_idx
    ON snapshots (live_data_sheet_id, uploaded_at DESC, id DESC)
  `,
  `
    UPDATE snapshots AS s
    SET
      room_name = COALESCE(s.room_name, l.room_name),
      account_name = COALESCE(s.account_name, l.account_name),
      profile_type = COALESCE(s.profile_type, 'compass_live_dashboard')
    FROM live_data_sheets AS l
    WHERE s.live_data_sheet_id = l.id
      AND (
        s.room_name IS NULL OR
        s.account_name IS NULL OR
        s.profile_type IS NULL
      )
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS dashboard_import_key TEXT
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS dashboard_import_status TEXT NOT NULL DEFAULT 'pending'
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS dashboard_import_error TEXT
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS dashboard_imported_at TIMESTAMPTZ
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'live_data_sheets'::regclass
          AND conname = 'live_data_sheets_dashboard_import_status_check'
      ) THEN
        ALTER TABLE live_data_sheets
          ADD CONSTRAINT live_data_sheets_dashboard_import_status_check
          CHECK (dashboard_import_status IN ('pending', 'processing', 'imported', 'failed'));
      END IF;
    END
    $migration$
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS segment_no INTEGER NOT NULL DEFAULT 1
  `,
  `
    UPDATE live_data_sheets
    SET segment_no = 1
    WHERE segment_no IS NULL
  `,
  `
    DO $migration$
    DECLARE
      constraint_name TEXT;
    BEGIN
      FOR constraint_name IN
        SELECT constraint_row.conname
        FROM pg_constraint AS constraint_row
        WHERE constraint_row.conrelid = 'live_data_sheets'::regclass
          AND constraint_row.contype = 'u'
          AND array_length(constraint_row.conkey, 1) = 1
          AND constraint_row.conkey[1] = (
            SELECT attnum
            FROM pg_attribute
            WHERE attrelid = 'live_data_sheets'::regclass
              AND attname = 'schedule_entry_id'
              AND NOT attisdropped
          )
      LOOP
        EXECUTE format(
          'ALTER TABLE live_data_sheets DROP CONSTRAINT %I',
          constraint_name
        );
      END LOOP;
    END
    $migration$
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS live_data_sheets_schedule_segment_uidx
    ON live_data_sheets (schedule_entry_id, segment_no)
    WHERE schedule_entry_id IS NOT NULL
  `,
  `
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'live_data_sheets'::regclass
          AND conname = 'live_data_sheets_start_minute_check'
          AND pg_get_constraintdef(oid) LIKE '%1440%'
      ) THEN
        ALTER TABLE live_data_sheets
          DROP CONSTRAINT live_data_sheets_start_minute_check;
      END IF;
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'live_data_sheets'::regclass
          AND conname = 'live_data_sheets_start_minute_check'
      ) THEN
        ALTER TABLE live_data_sheets
          ADD CONSTRAINT live_data_sheets_start_minute_check
          CHECK (start_minute >= 0 AND start_minute < 2880);
      END IF;
    END
    $migration$
  `,
];

const QIANCHUAN_DATA_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS qianchuan_data_sheets (
      id BIGSERIAL PRIMARY KEY,
      schedule_entry_id BIGINT UNIQUE
        REFERENCES schedule_entries(id) ON DELETE SET NULL,
      live_data_sheet_id BIGINT UNIQUE
        REFERENCES live_data_sheets(id) ON DELETE SET NULL,
      business_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      host_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      operator_name TEXT,
      start_minute SMALLINT NOT NULL
        CHECK (start_minute >= 0 AND start_minute < 2880),
      end_minute SMALLINT NOT NULL
        CHECK (end_minute > start_minute AND end_minute <= 2880),
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
          status IN (
            'pending', 'processing', 'failed', 'needs_review',
            'completed', 'not_started'
          )
        ),
      current_snapshot_id BIGINT REFERENCES snapshots(id) ON DELETE SET NULL,
      raw_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      normalized_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      final_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      manual_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
      snapshot_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
      error_message TEXT,
      not_started_reason TEXT,
      notes TEXT,
      confirmed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_data_sheets_date_time_idx
    ON qianchuan_data_sheets (
      business_date, start_minute, room_name, id
    )
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS context_overridden BOOLEAN
      NOT NULL DEFAULT FALSE
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS snapshot_versions JSONB
      NOT NULL DEFAULT '{}'::jsonb
  `,

  // Link snapshots to qianchuan data sheets
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS qianchuan_data_sheet_id BIGINT
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'snapshots'::regclass
          AND conname = 'snapshots_qianchuan_data_sheet_id_fkey'
      ) THEN
        ALTER TABLE snapshots
          ADD CONSTRAINT snapshots_qianchuan_data_sheet_id_fkey
          FOREIGN KEY (qianchuan_data_sheet_id)
          REFERENCES qianchuan_data_sheets(id)
          ON DELETE SET NULL;
      END IF;
    END
    $migration$
  `,
  `
    CREATE INDEX IF NOT EXISTS snapshots_qianchuan_data_sheet_idx
    ON snapshots (qianchuan_data_sheet_id, uploaded_at DESC, id DESC)
  `,
  `
    UPDATE snapshots AS s
    SET
      room_name = COALESCE(s.room_name, q.room_name),
      account_name = COALESCE(s.account_name, q.account_name),
      profile_type = COALESCE(s.profile_type, 'qianchuan_dashboard')
    FROM qianchuan_data_sheets AS q
    WHERE s.qianchuan_data_sheet_id = q.id
      AND (
        s.room_name IS NULL OR
        s.account_name IS NULL OR
        s.profile_type IS NULL
      )
  `,

  // Qianchuan data sheets continuation support
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS predecessor_sheet_id BIGINT
        REFERENCES qianchuan_data_sheets(id) ON DELETE SET NULL
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS continuation_mode TEXT NOT NULL DEFAULT 'auto'
        CHECK (continuation_mode IN ('auto', 'manual_yes', 'manual_no'))
  `,
  `
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'qianchuan_data_sheets'::regclass
          AND conname = 'qianchuan_data_sheets_status_check'
      ) THEN
        ALTER TABLE qianchuan_data_sheets
          DROP CONSTRAINT qianchuan_data_sheets_status_check;
      END IF;
      ALTER TABLE qianchuan_data_sheets
        ADD CONSTRAINT qianchuan_data_sheets_status_check
        CHECK (
          status IN (
            'pending', 'processing', 'failed', 'needs_review',
            'completed', 'not_started', 'waiting_predecessor'
          )
        );
    END
    $migration$
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_data_sheets_predecessor_idx
    ON qianchuan_data_sheets (predecessor_sheet_id)
  `,

  // Qianchuan data sheets upstream tracking and warnings
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS upstream_changed BOOLEAN
      NOT NULL DEFAULT FALSE
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS calculation_warnings JSONB
      NOT NULL DEFAULT '[]'::jsonb
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_dashboard_captures (
      id BIGSERIAL PRIMARY KEY,
      qianchuan_data_sheet_id BIGINT NOT NULL
        REFERENCES qianchuan_data_sheets(id) ON DELETE CASCADE,
      fingerprint TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'qianchuan_dashboard',
      captured_at TIMESTAMPTZ NOT NULL,
      page_url TEXT,
      capture_context JSONB NOT NULL DEFAULT '{}'::jsonb,
      metrics JSONB NOT NULL,
      trend JSONB NOT NULL DEFAULT '{}'::jsonb,
      action_log JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'processing'
        CHECK (status IN ('processing', 'imported', 'failed')),
      error_message TEXT,
      imported_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (qianchuan_data_sheet_id, fingerprint)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_dashboard_captures_sheet_idx
    ON qianchuan_dashboard_captures (qianchuan_data_sheet_id, created_at DESC)
  `,
  `
    ALTER TABLE qianchuan_dashboard_captures
      ADD COLUMN IF NOT EXISTS submission_key TEXT
  `,
  `
    UPDATE qianchuan_dashboard_captures
    SET submission_key = 'legacy:' || id::text
    WHERE submission_key IS NULL OR submission_key = ''
  `,
  `
    ALTER TABLE qianchuan_dashboard_captures
      ALTER COLUMN submission_key SET NOT NULL
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'qianchuan_dashboard_captures'::regclass
          AND conname = 'qianchuan_dashboard_captures_sheet_submission_key_unique'
      ) THEN
        ALTER TABLE qianchuan_dashboard_captures
          ADD CONSTRAINT qianchuan_dashboard_captures_sheet_submission_key_unique
          UNIQUE (qianchuan_data_sheet_id, submission_key);
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    DECLARE
      constraint_name TEXT;
    BEGIN
      FOR constraint_name IN
        SELECT constraint_row.conname
        FROM pg_constraint AS constraint_row
        WHERE constraint_row.conrelid = 'qianchuan_data_sheets'::regclass
          AND constraint_row.contype = 'u'
          AND array_length(constraint_row.conkey, 1) = 1
          AND constraint_row.conkey[1] = (
            SELECT attnum
            FROM pg_attribute
            WHERE attrelid = 'qianchuan_data_sheets'::regclass
              AND attname = 'schedule_entry_id'
              AND NOT attisdropped
          )
      LOOP
        EXECUTE format(
          'ALTER TABLE qianchuan_data_sheets DROP CONSTRAINT %I',
          constraint_name
        );
      END LOOP;
    END
    $migration$
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_data_sheets_schedule_entry_idx
    ON qianchuan_data_sheets (schedule_entry_id, id)
    WHERE schedule_entry_id IS NOT NULL
  `,
  `
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'qianchuan_data_sheets'::regclass
          AND conname = 'qianchuan_data_sheets_start_minute_check'
          AND pg_get_constraintdef(oid) LIKE '%1440%'
      ) THEN
        ALTER TABLE qianchuan_data_sheets
          DROP CONSTRAINT qianchuan_data_sheets_start_minute_check;
      END IF;
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'qianchuan_data_sheets'::regclass
          AND conname = 'qianchuan_data_sheets_start_minute_check'
      ) THEN
        ALTER TABLE qianchuan_data_sheets
          ADD CONSTRAINT qianchuan_data_sheets_start_minute_check
          CHECK (start_minute >= 0 AND start_minute < 2880);
      END IF;
    END
    $migration$
  `,
];

const COLLABORATION_MIGRATIONS = [
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1
  `,
  `
    ALTER TABLE schedule_rooms
      ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1
  `,
  `
    ALTER TABLE schedule_streamers
      ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ
  `,
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS correction_count INTEGER NOT NULL DEFAULT 0
        CHECK (correction_count >= 0)
  `,
  `
    CREATE TABLE IF NOT EXISTS schedule_entry_corrections (
      id BIGSERIAL PRIMARY KEY,
      schedule_entry_id BIGINT NOT NULL
        REFERENCES schedule_entries(id) ON DELETE RESTRICT,
      base_revision BIGINT NOT NULL,
      correction_revision BIGINT NOT NULL,
      reason TEXT NOT NULL,
      before_snapshot JSONB NOT NULL,
      after_snapshot JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (schedule_entry_id, correction_revision)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_entry_corrections_entry_idx
    ON schedule_entry_corrections (schedule_entry_id, correction_revision DESC, id DESC)
  `,
  `
    CREATE TABLE IF NOT EXISTS control_shift_snapshots (
      schedule_date DATE PRIMARY KEY,
      start_minute SMALLINT NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
      end_minute SMALLINT NOT NULL CHECK (end_minute > start_minute AND end_minute <= 2880),
      handoff_minute SMALLINT NOT NULL CHECK (handoff_minute >= start_minute AND handoff_minute <= end_minute),
      early_operator TEXT NOT NULL,
      late_operator TEXT NOT NULL,
      captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS control_shift_overrides (
      schedule_date DATE PRIMARY KEY,
      start_minute SMALLINT NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
      end_minute SMALLINT NOT NULL CHECK (end_minute > start_minute AND end_minute <= 2880),
      handoff_minute SMALLINT NOT NULL CHECK (handoff_minute > start_minute AND handoff_minute < end_minute),
      early_operator TEXT NOT NULL CHECK (length(trim(early_operator)) > 0),
      late_operator TEXT NOT NULL CHECK (length(trim(late_operator)) > 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS collaboration_audit (
      id BIGSERIAL PRIMARY KEY,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      topics JSONB NOT NULL DEFAULT '[]'::jsonb,
      changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
      ip_fingerprint TEXT,
      ip_mask TEXT NOT NULL DEFAULT 'unknown',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS collaboration_audit_resource_idx
    ON collaboration_audit (resource_type, resource_id, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS collaboration_audit_created_at_idx
    ON collaboration_audit (created_at)
  `,
];
const QIANCHUAN_MATERIAL_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS qianchuan_material_capture_tasks (
      id BIGSERIAL PRIMARY KEY,
      qianchuan_data_sheet_id BIGINT NOT NULL
        REFERENCES qianchuan_data_sheets(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      requested_tabs JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'completed', 'failed', 'expired')),
      error_message TEXT,
      expires_at TIMESTAMPTZ NOT NULL,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_tasks_sheet_idx
    ON qianchuan_material_capture_tasks (
      qianchuan_data_sheet_id, created_at DESC, id DESC
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_material_batches (
      id BIGSERIAL PRIMARY KEY,
      qianchuan_data_sheet_id BIGINT NOT NULL
        REFERENCES qianchuan_data_sheets(id) ON DELETE CASCADE,
      live_data_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE SET NULL,
      capture_task_id BIGINT
        REFERENCES qianchuan_material_capture_tasks(id) ON DELETE SET NULL,
      business_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      host_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      operator_name TEXT,
      tab_type TEXT NOT NULL DEFAULT 'video'
        CHECK (tab_type IN ('video', 'live_room', 'unknown')),
      source TEXT NOT NULL DEFAULT 'manual_json'
        CHECK (source IN ('manual_json', 'manual_csv', 'extension')),
      status TEXT NOT NULL DEFAULT 'completed'
        CHECK (status IN ('completed', 'failed')),
      total_items INTEGER NOT NULL DEFAULT 0,
      summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_batches_sheet_idx
    ON qianchuan_material_batches (
      qianchuan_data_sheet_id, created_at DESC, id DESC
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_batches_scope_idx
    ON qianchuan_material_batches (
      business_date, room_name, account_name, tab_type, created_at DESC, id DESC
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_batches_capture_task_tab_idx
    ON qianchuan_material_batches (
      capture_task_id, tab_type, created_at DESC, id DESC
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_batches_import_fingerprint_idx
    ON qianchuan_material_batches ((raw_payload->>'importFingerprint'))
    WHERE raw_payload ? 'importFingerprint'
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ALTER COLUMN qianchuan_data_sheet_id DROP NOT NULL
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ALTER COLUMN host_name DROP NOT NULL
  `,
  `
    ALTER TABLE qianchuan_material_batches
      DROP CONSTRAINT IF EXISTS qianchuan_material_batches_tab_type_check
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ADD CONSTRAINT qianchuan_material_batches_tab_type_check
      CHECK (tab_type IN ('video', 'live_room', 'aigc', 'unknown'))
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ADD COLUMN IF NOT EXISTS page_url TEXT
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ADD COLUMN IF NOT EXISTS page_title TEXT
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_material_items (
      id BIGSERIAL PRIMARY KEY,
      batch_id BIGINT NOT NULL
        REFERENCES qianchuan_material_batches(id) ON DELETE CASCADE,
      tab_type TEXT NOT NULL DEFAULT 'video'
        CHECK (tab_type IN ('video', 'live_room', 'unknown')),
      material_id TEXT,
      title TEXT NOT NULL DEFAULT '',
      impressions BIGINT,
      clicks BIGINT,
      click_rate NUMERIC(10, 4),
      conversion_rate NUMERIC(10, 4),
      orders INTEGER,
      revenue NUMERIC(14, 2),
      revenue_share NUMERIC(10, 4),
      spend NUMERIC(14, 2),
      spend_share NUMERIC(10, 4),
      pay_roi NUMERIC(12, 4),
      average_order_value NUMERIC(14, 2),
      cost_per_order NUMERIC(14, 2),
      thousand_impression_revenue NUMERIC(14, 2),
      thousand_impression_orders NUMERIC(14, 4),
      net_roi NUMERIC(12, 4),
      one_hour_refund_rate NUMERIC(10, 4),
      raw_row JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD COLUMN IF NOT EXISTS revenue_share NUMERIC(10, 4)
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD COLUMN IF NOT EXISTS spend_share NUMERIC(10, 4)
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD COLUMN IF NOT EXISTS average_order_value NUMERIC(14, 2)
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD COLUMN IF NOT EXISTS cost_per_order NUMERIC(14, 2)
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD COLUMN IF NOT EXISTS thousand_impression_revenue NUMERIC(14, 2)
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD COLUMN IF NOT EXISTS thousand_impression_orders NUMERIC(14, 4)
  `,
  `
    ALTER TABLE qianchuan_material_items
      DROP CONSTRAINT IF EXISTS qianchuan_material_items_tab_type_check
  `,
  `
    ALTER TABLE qianchuan_material_items
      ADD CONSTRAINT qianchuan_material_items_tab_type_check
      CHECK (tab_type IN ('video', 'live_room', 'aigc', 'unknown'))
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_items_batch_idx
    ON qianchuan_material_items (
      batch_id, spend DESC NULLS LAST, id
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_material_tab_snapshots (
      id BIGSERIAL PRIMARY KEY,
      batch_id BIGINT NOT NULL
        REFERENCES qianchuan_material_batches(id) ON DELETE CASCADE,
      tab_type TEXT NOT NULL
        CHECK (tab_type IN ('video', 'live_room', 'aigc', 'unknown')),
      title TEXT NOT NULL DEFAULT '',
      total_items INTEGER NOT NULL DEFAULT 0,
      impressions BIGINT,
      clicks BIGINT,
      click_rate NUMERIC(10, 4),
      conversion_rate NUMERIC(10, 4),
      orders INTEGER,
      revenue NUMERIC(14, 2),
      revenue_share NUMERIC(10, 4),
      spend NUMERIC(14, 2),
      spend_share NUMERIC(10, 4),
      pay_roi NUMERIC(12, 4),
      average_order_value NUMERIC(14, 2),
      cost_per_order NUMERIC(14, 2),
      thousand_impression_revenue NUMERIC(14, 2),
      thousand_impression_orders NUMERIC(14, 4),
      net_roi NUMERIC(12, 4),
      one_hour_refund_rate NUMERIC(10, 4),
      raw_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      raw_row JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (batch_id, tab_type)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_tab_snapshots_batch_idx
    ON qianchuan_material_tab_snapshots (
      batch_id, tab_type, id
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_material_asset_snapshots (
      id BIGSERIAL PRIMARY KEY,
      batch_id BIGINT NOT NULL
        REFERENCES qianchuan_material_batches(id) ON DELETE CASCADE,
      tab_type TEXT NOT NULL
        CHECK (tab_type IN ('video', 'aigc', 'unknown')),
      asset_type TEXT NOT NULL DEFAULT 'video'
        CHECK (asset_type IN ('video', 'aigc', 'unknown')),
      material_id TEXT,
      title TEXT NOT NULL DEFAULT '',
      impressions BIGINT,
      clicks BIGINT,
      click_rate NUMERIC(10, 4),
      conversion_rate NUMERIC(10, 4),
      orders INTEGER,
      revenue NUMERIC(14, 2),
      revenue_share NUMERIC(10, 4),
      spend NUMERIC(14, 2),
      spend_share NUMERIC(10, 4),
      pay_roi NUMERIC(12, 4),
      average_order_value NUMERIC(14, 2),
      cost_per_order NUMERIC(14, 2),
      thousand_impression_revenue NUMERIC(14, 2),
      thousand_impression_orders NUMERIC(14, 4),
      net_roi NUMERIC(12, 4),
      one_hour_refund_rate NUMERIC(10, 4),
      raw_row JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_asset_snapshots_batch_idx
    ON qianchuan_material_asset_snapshots (
      batch_id, tab_type, spend DESC NULLS LAST, id
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_material_links (
      id BIGSERIAL PRIMARY KEY,
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      qianchuan_url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (room_name, account_name)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_links_room_account_idx
    ON qianchuan_material_links (room_name, account_name)
  `,
  `
    CREATE TABLE IF NOT EXISTS qianchuan_plans (
      id BIGSERIAL PRIMARY KEY,
      plan_name TEXT NOT NULL,
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      qianchuan_account_name TEXT NOT NULL DEFAULT '',
      ad_id TEXT NOT NULL UNIQUE,
      canonical_url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_plans_room_account_idx
    ON qianchuan_plans (room_name, account_name, updated_at DESC, id DESC)
  `,
];

const CAPTURE_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS capture_executors (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      executor_type TEXT NOT NULL
        CHECK (executor_type IN (
          'live_console', 'qianchuan_detail', 'qianchuan_material'
        )),
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      page_kind TEXT NOT NULL,
      capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
      secret_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'offline'
        CHECK (status IN (
          'online', 'idle', 'running', 'blocked', 'offline', 'error'
        )),
      last_seen_url TEXT,
      last_seen_title TEXT,
      last_error_code TEXT,
      heartbeat_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS capture_executors_scope_idx
    ON capture_executors (
      executor_type, room_name, account_name, heartbeat_at DESC
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS capture_tasks (
      id BIGSERIAL PRIMARY KEY,
      target_type TEXT NOT NULL
        CHECK (target_type IN (
          'live_data_sheet', 'qianchuan_data_sheet', 'qianchuan_material_sheet'
        )),
      target_id BIGINT NOT NULL,
      executor_id BIGINT REFERENCES capture_executors(id) ON DELETE SET NULL,
      business_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      host_name TEXT,
      capture_method TEXT NOT NULL
        CHECK (capture_method IN ('screenshot', 'js')),
      trigger_type TEXT NOT NULL
        CHECK (trigger_type IN ('manual', 'scheduled')),
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN (
          'pending', 'assigned', 'running', 'succeeded',
          'failed', 'expired', 'cancelled'
        )),
      run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      idempotency_key TEXT UNIQUE,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      error_code TEXT,
      error_message TEXT,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS capture_tasks_claim_idx
    ON capture_tasks (
      status, business_date, room_name, account_name, run_after, id
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS capture_tasks_target_idx
    ON capture_tasks (target_type, target_id, created_at DESC, id DESC)
  `,
  `
    CREATE TABLE IF NOT EXISTS capture_artifacts (
      id BIGSERIAL PRIMARY KEY,
      capture_task_id BIGINT NOT NULL
        REFERENCES capture_tasks(id) ON DELETE CASCADE,
      executor_id BIGINT
        REFERENCES capture_executors(id) ON DELETE SET NULL,
      artifact_type TEXT NOT NULL
        CHECK (artifact_type IN ('screenshot', 'json', 'html', 'log')),
      object_key TEXT,
      raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE qianchuan_material_batches
      ADD COLUMN IF NOT EXISTS executor_capture_task_id BIGINT
        REFERENCES capture_tasks(id) ON DELETE SET NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_batches_executor_task_idx
    ON qianchuan_material_batches (executor_capture_task_id)
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_material_batches_executor_task_tab_idx
    ON qianchuan_material_batches (
      executor_capture_task_id, tab_type, created_at DESC, id DESC
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS capture_lab_runs (
      id BIGSERIAL PRIMARY KEY,
      page_url TEXT NOT NULL,
      page_title TEXT,
      trigger_type TEXT NOT NULL
        CHECK (trigger_type IN ('manual', 'scheduled', 'initial')),
      status TEXT NOT NULL
        CHECK (status IN ('succeeded', 'failed')),
      interval_ms INTEGER,
      duration_ms INTEGER,
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ,
      tabs JSONB NOT NULL DEFAULT '[]'::jsonb,
      summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      error_code TEXT,
      error_message TEXT,
      raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS capture_lab_runs_created_idx
    ON capture_lab_runs (created_at DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS capture_lab_runs_live_monitor_scope_idx
    ON capture_lab_runs (
      (raw_payload #>> '{snapshot,session,roomName}'),
      (raw_payload #>> '{snapshot,session,accountName}'),
      (raw_payload #>> '{snapshot,session,liveStartTime}'),
      created_at DESC,
      id DESC
    )
    WHERE status = 'succeeded'
      AND raw_payload #>> '{snapshot,source}' = 'qianchuan_dashboard'
  `,
];

const BROWSER_SESSION_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS browser_session_containers (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('shared', 'isolated')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_session_devices (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      credential_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'authorized', 'revoked')),
      authorized_at TIMESTAMPTZ,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_plugin_installations (
      id TEXT PRIMARY KEY,
      container_id TEXT
        REFERENCES browser_session_containers(id) ON DELETE RESTRICT,
      extension_version TEXT NOT NULL DEFAULT '',
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE browser_plugin_installations
      ADD COLUMN IF NOT EXISTS device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE SET NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_plugin_installations_container_idx
    ON browser_plugin_installations (container_id, last_seen_at DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_plugin_installations_device_idx
    ON browser_plugin_installations (device_id, last_seen_at DESC)
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_session_connections (
      source_type TEXT NOT NULL
        CHECK (source_type IN ('compass', 'qianchuan', 'shop', 'buyin')),
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      container_id TEXT NOT NULL
        REFERENCES browser_session_containers(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (source_type, room_name, account_name)
    )
  `,
  `
    CREATE SEQUENCE IF NOT EXISTS browser_session_connections_connection_id_seq
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS connection_id BIGINT
  `,
  `
    ALTER TABLE browser_session_connections
      ALTER COLUMN connection_id
      SET DEFAULT nextval('browser_session_connections_connection_id_seq'::regclass)
  `,
  `
    UPDATE browser_session_connections
    SET connection_id = nextval('browser_session_connections_connection_id_seq'::regclass)
    WHERE connection_id IS NULL
  `,
  `
    ALTER TABLE browser_session_connections
      ALTER COLUMN connection_id SET NOT NULL
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS browser_session_connections_connection_id_uidx
      ON browser_session_connections (connection_id)
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS page_url TEXT NOT NULL DEFAULT ''
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS page_updated_at TIMESTAMPTZ
  `,
  `
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'browser_session_connections_source_type_check'
          AND conrelid = 'browser_session_connections'::regclass
          AND pg_get_constraintdef(oid) NOT LIKE '%shop%'
      ) THEN
        ALTER TABLE browser_session_connections
          DROP CONSTRAINT browser_session_connections_source_type_check;
        ALTER TABLE browser_session_connections
          ADD CONSTRAINT browser_session_connections_source_type_check
          CHECK (source_type IN ('compass', 'qianchuan', 'shop', 'buyin'));
      END IF;
    END $migration$
  `,
  `
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'browser_session_connections'
          AND column_name = 'container_id'
          AND is_nullable = 'NO'
      ) THEN
        ALTER TABLE browser_session_connections
          ALTER COLUMN container_id DROP NOT NULL;
      END IF;
    END $migration$
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connections_container_idx
    ON browser_session_connections (container_id, updated_at DESC)
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS owner_device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE SET NULL
  `,
  `
ALTER TABLE browser_session_connections
  ADD COLUMN IF NOT EXISTS reservation_token TEXT
;

ALTER TABLE browser_session_connections
  ADD COLUMN IF NOT EXISTS reservation_state TEXT NOT NULL DEFAULT 'none'
;

UPDATE browser_session_connections
SET reservation_state = 'reserved'
WHERE container_id IS NULL
  AND owner_device_id IS NOT NULL
  AND reservation_state = 'none'
`,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connections_owner_device_idx
    ON browser_session_connections (owner_device_id, updated_at DESC)
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_session_connection_leases (
      source_type TEXT NOT NULL,
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      device_id TEXT NOT NULL
        REFERENCES browser_session_devices(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (source_type, room_name, account_name),
      FOREIGN KEY (source_type, room_name, account_name)
        REFERENCES browser_session_connections(source_type, room_name, account_name)
        ON DELETE CASCADE
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connection_leases_active_idx
    ON browser_session_connection_leases (expires_at, device_id)
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_session_upload_attempts (
      id BIGSERIAL PRIMARY KEY,
      installation_id TEXT
        REFERENCES browser_plugin_installations(id) ON DELETE SET NULL,
      device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE SET NULL,
      executor_instance_id TEXT NOT NULL DEFAULT '',
      profile_id TEXT NOT NULL DEFAULT '',
      room_name TEXT NOT NULL DEFAULT '',
      account_name TEXT NOT NULL DEFAULT '',
      schedule_entry_id BIGINT,
      trigger_type TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      failure_node TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      extension_version TEXT NOT NULL DEFAULT '',
      attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_upload_attempts_scope_idx
    ON browser_session_upload_attempts (
      room_name, account_name, profile_id, attempted_at DESC
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_upload_attempts_installation_idx
    ON browser_session_upload_attempts (installation_id, attempted_at DESC)
  `,
  `
    UPDATE browser_session_connections AS connection
    SET owner_device_id = lease.device_id
    FROM browser_session_connection_leases AS lease
    WHERE connection.owner_device_id IS NULL
      AND lease.source_type = connection.source_type
      AND lease.room_name = connection.room_name
      AND lease.account_name = connection.account_name
  `,
  `
    ALTER TABLE browser_plugin_installations
      ADD COLUMN IF NOT EXISTS capabilities JSONB NOT NULL DEFAULT '[]'::jsonb
  `,
  `
    ALTER TABLE browser_plugin_installations
      ADD COLUMN IF NOT EXISTS capabilities_reported_at TIMESTAMPTZ
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS account_id BIGINT
        REFERENCES live_accounts(id) ON DELETE RESTRICT
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS rebound_at TIMESTAMPTZ
  `,
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS account_target_smoke_at TIMESTAMPTZ
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS browser_session_connections_source_account_uidx
    ON browser_session_connections (source_type, account_id)
    WHERE account_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connections_account_target_idx
    ON browser_session_connections (account_id, owner_device_id, updated_at DESC)
    WHERE account_id IS NOT NULL
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS connection_id BIGINT
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS account_id BIGINT
        REFERENCES live_accounts(id) ON DELETE SET NULL
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS target_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE SET NULL
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS target_revision INTEGER
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS match_basis TEXT
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS selection_mode TEXT
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_upload_attempts_connection_idx
    ON browser_session_upload_attempts (connection_id, attempted_at DESC)
    WHERE connection_id IS NOT NULL
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_session_account_target_rollout (
      singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      enabled_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    INSERT INTO browser_session_account_target_rollout (singleton)
    VALUES (TRUE)
    ON CONFLICT (singleton) DO NOTHING
  `,
];

// 账号级连接的规范身份与旧键别名分离。该组只建立可回滚的兼容地基；
// 2026-09-01 起的数据单账号回填由后续经审阅的显式映射步骤执行，绝不在
// 启动迁移中按显示名称猜测历史身份。
const ACCOUNT_TARGET_CONNECTION_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS browser_session_connection_aliases (
      source_type TEXT NOT NULL,
      room_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      connection_id BIGINT NOT NULL
        REFERENCES browser_session_connections(connection_id) ON DELETE RESTRICT,
      legacy_only BOOLEAN NOT NULL DEFAULT TRUE,
      source_type_snapshot TEXT NOT NULL,
      room_name_snapshot TEXT NOT NULL,
      account_name_snapshot TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      migrated_at TIMESTAMPTZ,
      PRIMARY KEY (source_type, room_name, account_name)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connection_aliases_connection_idx
    ON browser_session_connection_aliases (connection_id, legacy_only, created_at)
  `,
  `
    CREATE TABLE IF NOT EXISTS browser_session_connection_leases_v2 (
      connection_id BIGINT PRIMARY KEY
        REFERENCES browser_session_connections(connection_id) ON DELETE RESTRICT,
      device_id TEXT NOT NULL
        REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connection_leases_v2_active_idx
    ON browser_session_connection_leases_v2 (expires_at, device_id)
  `,
  `
    ALTER TABLE browser_session_upload_attempts
      ADD COLUMN IF NOT EXISTS capture_id UUID,
      ADD COLUMN IF NOT EXISTS canonical_connection_id BIGINT
        REFERENCES browser_session_connections(connection_id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS submission_key TEXT
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS browser_session_upload_attempts_canonical_capture_submission_uidx
    ON browser_session_upload_attempts (canonical_connection_id, capture_id, submission_key)
    WHERE canonical_connection_id IS NOT NULL
      AND capture_id IS NOT NULL
      AND submission_key IS NOT NULL
  `,
  `
    CREATE TABLE IF NOT EXISTS account_target_cutover_mappings (
      effective_from DATE NOT NULL,
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      legacy_account_name TEXT NOT NULL,
      account_id BIGINT NOT NULL
        REFERENCES live_accounts(id) ON DELETE RESTRICT,
      match_basis TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (effective_from, room_id, legacy_account_name),
      CHECK (length(BTRIM(legacy_account_name)) BETWEEN 1 AND 30),
      CHECK (match_basis IN ('room_exact_name', 'room_display_name_nearest_suffix', 'manual_review'))
    )
  `,
  `
    INSERT INTO browser_session_connection_aliases (
      source_type, room_name, account_name, connection_id, legacy_only,
      source_type_snapshot, room_name_snapshot, account_name_snapshot, migrated_at
    )
    SELECT
      connection.source_type,
      connection.room_name,
      connection.account_name,
      connection.connection_id,
      connection.account_id IS NULL,
      connection.source_type,
      connection.room_name,
      connection.account_name,
      CASE WHEN connection.account_id IS NULL THEN NULL ELSE NOW() END
    FROM browser_session_connections AS connection
    ON CONFLICT (source_type, room_name, account_name) DO NOTHING
  `,
  `
    INSERT INTO browser_session_connection_leases_v2 (
      connection_id, device_id, expires_at
    )
    SELECT
      connection.connection_id,
      lease.device_id,
      lease.expires_at
    FROM browser_session_connections AS connection
    JOIN browser_session_connection_leases AS lease
      ON lease.source_type = connection.source_type
     AND lease.room_name = connection.room_name
     AND lease.account_name = connection.account_name
    WHERE connection.account_id IS NOT NULL
      AND lease.expires_at > NOW()
    ON CONFLICT (connection_id) DO NOTHING
  `,
];

// A canonical account connection may be saved in more than one authorized
// browser container. Binding is not a capture lease: only one binding may
// hold the existing connection-level lease at a time.
const MULTI_SESSION_CAPTURE_MIGRATIONS = [
  `ALTER TABLE browser_session_connections
     ADD COLUMN IF NOT EXISTS capture_bindings_backfilled_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS browser_session_connection_bindings (
     connection_id BIGINT NOT NULL REFERENCES browser_session_connections(connection_id) ON DELETE RESTRICT,
     container_id TEXT NOT NULL REFERENCES browser_session_containers(id) ON DELETE RESTRICT,
     device_id TEXT NOT NULL REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
     source_type TEXT NOT NULL CHECK (source_type IN ('compass', 'qianchuan')),
     page_url TEXT NOT NULL DEFAULT '',
     page_updated_at TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     PRIMARY KEY (connection_id, container_id)
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS browser_session_connection_bindings_compass_container_uidx
     ON browser_session_connection_bindings(container_id) WHERE source_type = 'compass'`,
  `CREATE INDEX IF NOT EXISTS browser_session_connection_bindings_device_idx
     ON browser_session_connection_bindings(device_id, updated_at DESC)`,
  `INSERT INTO browser_session_connection_bindings
     (connection_id, container_id, device_id, source_type, page_url, page_updated_at)
     SELECT connection_id, container_id, owner_device_id, source_type,
            COALESCE(page_url, ''), page_updated_at
     FROM browser_session_connections
     WHERE capture_bindings_backfilled_at IS NULL
       AND container_id IS NOT NULL AND owner_device_id IS NOT NULL
       AND source_type IN ('compass', 'qianchuan')
     ON CONFLICT (connection_id, container_id) DO NOTHING`,
  `UPDATE browser_session_connections
     SET capture_bindings_backfilled_at = NOW()
     WHERE capture_bindings_backfilled_at IS NULL`,
  `ALTER TABLE browser_session_connection_leases_v2
     ADD COLUMN IF NOT EXISTS container_id TEXT`,
  `UPDATE browser_session_connection_leases_v2 AS lease
     SET container_id = connection.container_id
     FROM browser_session_connections AS connection
     WHERE lease.connection_id = connection.connection_id
       AND lease.container_id IS NULL`,
];

// 数据连接迁移中心：连接身份只认“平台 + 全局账号”。旧连接保留为隐藏
// 审计 tombstone，绝不删除 Chrome 容器、历史采集上下文或已上传数据。
const CONNECTION_IDENTITY_MIGRATIONS = [
  `
    ALTER TABLE browser_session_connections
      ADD COLUMN IF NOT EXISTS lifecycle_state TEXT NOT NULL DEFAULT 'active'
        CHECK (lifecycle_state IN ('active', 'migration_pending_rebind', 'superseded')),
      ADD COLUMN IF NOT EXISTS superseded_by_connection_id BIGINT
        REFERENCES browser_session_connections(connection_id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS migration_operation_id UUID,
      ADD COLUMN IF NOT EXISTS migration_preview_revision TEXT
  `,
  `
    ALTER TABLE browser_session_connections
      ALTER COLUMN container_id DROP NOT NULL
  `,
  `
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'browser_session_connections_superseded_target_check'
          AND conrelid = 'browser_session_connections'::regclass
      ) THEN
        ALTER TABLE browser_session_connections
          ADD CONSTRAINT browser_session_connections_superseded_target_check
          CHECK (
            superseded_by_connection_id IS NULL
            OR superseded_by_connection_id <> connection_id
          );
      END IF;
    END
    $$
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS browser_session_connections_migration_operation_uidx
    ON browser_session_connections (migration_operation_id)
    WHERE migration_operation_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS browser_session_connections_lifecycle_idx
    ON browser_session_connections (lifecycle_state, owner_device_id, updated_at DESC)
  `,
];

const COMPETITOR_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS competitor_profiles (
      uid TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      avatar TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      profile_url TEXT NOT NULL DEFAULT '',
      source_keyword TEXT NOT NULL DEFAULT '',
      manual_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      overview JSONB NOT NULL DEFAULT '{}'::jsonb,
      raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      last_scraped_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE competitor_profiles
      ADD COLUMN IF NOT EXISTS manual_tags JSONB NOT NULL DEFAULT '[]'::jsonb
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_profiles_keyword_updated_idx
    ON competitor_profiles (source_keyword, updated_at DESC)
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_live_sessions (
      id BIGSERIAL PRIMARY KEY,
      profile_uid TEXT NOT NULL
        REFERENCES competitor_profiles(uid) ON DELETE CASCADE,
      live_key TEXT NOT NULL,
      live_started_at TIMESTAMPTZ,
      duration_seconds INTEGER,
      exposed_viewers BIGINT,
      viewers BIGINT,
      transaction_users BIGINT,
      viewer_peak BIGINT,
      average_online_users BIGINT,
      products_text TEXT NOT NULL DEFAULT '',
      raw_row JSONB NOT NULL DEFAULT '{}'::jsonb,
      scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (profile_uid, live_key)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_live_sessions_profile_time_idx
    ON competitor_live_sessions (
      profile_uid, live_started_at DESC NULLS LAST, id DESC
    )
  `,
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
      WHERE live_started_at IS NOT NULL
    )
    DELETE FROM competitor_live_sessions deleted_session
    USING ranked
    WHERE deleted_session.id = ranked.id
      AND ranked.row_rank > 1
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_scrape_runs (
      id BIGSERIAL PRIMARY KEY,
      keyword TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'search_and_detail'
        CHECK (mode IN ('search_only', 'search_and_detail')),
      limit_count INTEGER NOT NULL DEFAULT 1
        CHECK (limit_count > 0 AND limit_count <= 50),
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
          status IN (
            'pending', 'running', 'login_required',
            'completed', 'failed', 'cancelled'
          )
        ),
      executor_id TEXT NOT NULL DEFAULT '',
      progress_current INTEGER NOT NULL DEFAULT 0,
      progress_total INTEGER NOT NULL DEFAULT 0,
      error_message TEXT NOT NULL DEFAULT '',
      result_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_scrape_runs_status_idx
    ON competitor_scrape_runs (status, created_at, id)
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_access_accounts (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'disabled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_access_account_categories (
      access_account_id BIGINT NOT NULL
        REFERENCES competitor_access_accounts(id) ON DELETE CASCADE,
      category_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (access_account_id, category_name)
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_watch_targets (
      id BIGSERIAL PRIMARY KEY,
      douyin_account_id TEXT NOT NULL,
      target_kind TEXT NOT NULL
        CHECK (target_kind IN ('creator', 'enterprise')),
      primary_category TEXT NOT NULL DEFAULT '',
      access_account_id BIGINT NOT NULL
        REFERENCES competitor_access_accounts(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL
        CHECK (source_type IN ('buyin', 'compass')),
      device_id TEXT NOT NULL
        REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
      container_id TEXT NOT NULL
        REFERENCES browser_session_containers(id) ON DELETE RESTRICT,
      connection_source_type TEXT NOT NULL
        CHECK (connection_source_type IN ('buyin', 'compass')),
      connection_room_name TEXT NOT NULL,
      connection_account_name TEXT NOT NULL,
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (
        (target_kind = 'creator'
          AND source_type = 'buyin'
          AND connection_source_type = 'buyin'
          AND primary_category = '')
        OR
        (target_kind = 'enterprise'
          AND source_type = 'compass'
          AND connection_source_type = 'compass'
          AND primary_category <> '')
      ),
      FOREIGN KEY (
        connection_source_type, connection_room_name, connection_account_name
      ) REFERENCES browser_session_connections(source_type, room_name, account_name)
        ON DELETE RESTRICT
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_watch_targets_active_source_idx
    ON competitor_watch_targets (
      access_account_id, device_id, container_id, updated_at DESC, id DESC
    )
    WHERE deleted_at IS NULL
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_collection_runs (
      id BIGSERIAL PRIMARY KEY,
      watch_target_id BIGINT NOT NULL
        REFERENCES competitor_watch_targets(id) ON DELETE RESTRICT,
      trigger_type TEXT NOT NULL
        CHECK (trigger_type IN ('scheduled', 'manual')),
      scheduled_for TIMESTAMPTZ NOT NULL,
      business_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued'
        CHECK (
          status IN (
            'queued', 'claimed', 'running', 'succeeded', 'failed',
            'missed', 'login_required', 'cancelled'
          )
        ),
      executor_device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE SET NULL,
      target_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      source_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      result_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      error_code TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      claimed_at TIMESTAMPTZ,
      claim_expires_at TIMESTAMPTZ,
      captured_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS competitor_collection_runs_scheduled_target_uidx
    ON competitor_collection_runs (watch_target_id, scheduled_for)
    WHERE trigger_type = 'scheduled'
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_dispatch_idx
    ON competitor_collection_runs (status, scheduled_for, id)
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_target_created_idx
    ON competitor_collection_runs (watch_target_id, created_at DESC, id DESC)
  `,
  `
    ALTER TABLE competitor_access_accounts
    ADD COLUMN IF NOT EXISTS shop_identity_fingerprint TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS identity_verified_at TIMESTAMPTZ
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_collection_sessions (
      id BIGSERIAL PRIMARY KEY,
      access_account_id BIGINT NOT NULL
        REFERENCES competitor_access_accounts(id) ON DELETE RESTRICT,
      owner_device_id TEXT NOT NULL
        REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
      container_id TEXT NOT NULL
        REFERENCES browser_session_containers(id) ON DELETE RESTRICT,
      label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ready'
        CHECK (status IN ('unbound', 'ready', 'offline', 'needs_login', 'disabled')),
      verified_at TIMESTAMPTZ,
      last_heartbeat_at TIMESTAMPTZ,
      last_success_at TIMESTAMPTZ,
      last_error_code TEXT NOT NULL DEFAULT '',
      protocol_version INTEGER NOT NULL DEFAULT 1,
      legacy_source_scope JSONB NOT NULL DEFAULT '{}'::jsonb,
      legacy_adopted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_device_id, container_id),
      UNIQUE (id, access_account_id)
    )
  `,
  `
    ALTER TABLE competitor_watch_targets
    ADD COLUMN IF NOT EXISTS collection_session_id BIGINT
      REFERENCES competitor_collection_sessions(id) ON DELETE RESTRICT
  `,
  `
    ALTER TABLE competitor_watch_targets
    ALTER COLUMN source_type DROP NOT NULL,
    ALTER COLUMN device_id DROP NOT NULL,
    ALTER COLUMN container_id DROP NOT NULL,
    ALTER COLUMN connection_source_type DROP NOT NULL,
    ALTER COLUMN connection_room_name DROP NOT NULL,
    ALTER COLUMN connection_account_name DROP NOT NULL
  `,
  `
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'competitor_watch_targets_check'
      ) THEN
        ALTER TABLE competitor_watch_targets
          DROP CONSTRAINT competitor_watch_targets_check;
      END IF;
      ALTER TABLE competitor_watch_targets
        ADD CONSTRAINT competitor_watch_targets_check
        CHECK (primary_category = '' OR BTRIM(primary_category) <> '');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$
  `,
  `
    ALTER TABLE competitor_collection_runs
    ADD COLUMN IF NOT EXISTS collection_session_id BIGINT
      REFERENCES competitor_collection_sessions(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS page_route TEXT,
    ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS retry_deadline_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS claim_token TEXT,
    ADD COLUMN IF NOT EXISTS evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS evidence_state TEXT NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS evidence_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS snapshot_state TEXT NOT NULL DEFAULT ''
  `,
  `
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'competitor_collection_runs_status_check'
      ) THEN
        ALTER TABLE competitor_collection_runs
          DROP CONSTRAINT competitor_collection_runs_status_check;
      END IF;
      ALTER TABLE competitor_collection_runs
        ADD CONSTRAINT competitor_collection_runs_status_check
        CHECK (
          status IN (
            'queued', 'claimed', 'running', 'retrying', 'succeeded', 'failed',
            'missed', 'login_required', 'paused_for_login', 'cancelled'
          )
        );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_sessions_account_idx
    ON competitor_collection_sessions (access_account_id, status, updated_at DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_watch_targets_active_session_idx
    ON competitor_watch_targets (collection_session_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL AND collection_session_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_ready_claim_idx
    ON competitor_collection_runs (collection_session_id, next_attempt_at, scheduled_for, id)
    WHERE status IN ('queued', 'retrying')
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_active_device_idx
    ON competitor_collection_runs (executor_device_id, claim_expires_at)
    WHERE status IN ('claimed', 'running')
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_target_business_date_idx
    ON competitor_collection_runs (watch_target_id, business_date, scheduled_for DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_evidence_expiry_idx
    ON competitor_collection_runs (evidence_expires_at)
    WHERE evidence_state IN ('available', 'truncated')
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS competitor_collection_runs_active_manual_uidx
    ON competitor_collection_runs (watch_target_id, collection_session_id)
    WHERE trigger_type = 'manual'
      AND status IN ('queued', 'claimed', 'running', 'retrying')
  `,
  `
    ALTER TABLE competitor_collection_runs
    ADD COLUMN IF NOT EXISTS progress TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS executor_info JSONB NOT NULL DEFAULT '{}'::jsonb
  `,
  `
    ALTER TABLE competitor_watch_targets
    ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT ''
  `,
  `
    ALTER TABLE competitor_watch_targets
    ADD COLUMN IF NOT EXISTS industry TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS sub_category TEXT NOT NULL DEFAULT ''
  `,
  `
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'competitor_watch_targets'::regclass
          AND conname = 'competitor_watch_targets_check'
      ) THEN
        ALTER TABLE competitor_watch_targets
          DROP CONSTRAINT competitor_watch_targets_check;
      END IF;
      ALTER TABLE competitor_watch_targets
        ADD CONSTRAINT competitor_watch_targets_check
        CHECK (primary_category = '' OR BTRIM(primary_category) <> '');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END
    $migration$
  `,
  `
    -- 抖音号：跨采集稳定的达人身份（buyin uid 每次会话轮换，不能作为档案归属键）
    ALTER TABLE competitor_profiles
    ADD COLUMN IF NOT EXISTS douyin_account_id TEXT
  `,
  `
    -- 从 raw_payload 回填抖音号（新版采集 payload.opened.douyinAccountId）
    UPDATE competitor_profiles
    SET douyin_account_id = COALESCE(
      NULLIF(raw_payload #>> '{opened,douyinAccountId}', ''),
      NULLIF(raw_payload #>> '{opened,douyin_account_id}', ''),
      NULLIF(raw_payload #>> '{opened,author_base,unique_id}', '')
    )
    WHERE douyin_account_id IS NULL
      AND COALESCE(
        NULLIF(raw_payload #>> '{opened,douyinAccountId}', ''),
        NULLIF(raw_payload #>> '{opened,douyin_account_id}', ''),
        NULLIF(raw_payload #>> '{opened,author_base,unique_id}', '')
      ) IS NOT NULL
  `,
  `
    -- 合并同名重复档案：buyin uid 轮换导致同一达人每天生成新档案。
    -- 防护（eng-review C2/C3）：无重复组时稳态零开销；组内抖音号冲突（同名不同人）不合并；
    -- canonical 优先持有抖音号的档案；去重只按秒级自然键（分钟级会误删断播重开的真实场次）。
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM competitor_profiles
        WHERE BTRIM(name) <> ''
        GROUP BY LOWER(BTRIM(name))
        HAVING COUNT(*) > 1
        LIMIT 1
      ) THEN
        RETURN;
      END IF;

      -- 有同名组时登记一次（启动日志可见，便于发现冲突组）
      RAISE NOTICE 'competitor_profiles: merging duplicate name groups';

      CREATE TEMPORARY TABLE IF NOT EXISTS competitor_profile_merge_map (
        dup_uid TEXT PRIMARY KEY,
        canonical_uid TEXT NOT NULL
      ) ON COMMIT DROP;
      DELETE FROM competitor_profile_merge_map;

      INSERT INTO competitor_profile_merge_map (dup_uid, canonical_uid)
      WITH groups AS (
        SELECT LOWER(BTRIM(name)) AS lname
        FROM competitor_profiles
        WHERE BTRIM(name) <> ''
        GROUP BY LOWER(BTRIM(name))
        HAVING COUNT(*) > 1
           -- 抖音号冲突（同名不同人）的组不合并，留给人工核查
           AND COUNT(DISTINCT NULLIF(BTRIM(COALESCE(douyin_account_id, '')), '')) <= 1
      ),
      canonical AS (
        SELECT DISTINCT ON (LOWER(BTRIM(p.name)))
          p.uid, LOWER(BTRIM(p.name)) AS lname
        FROM competitor_profiles p
        JOIN groups g ON g.lname = LOWER(BTRIM(p.name))
        ORDER BY
          LOWER(BTRIM(p.name)),
          (NULLIF(BTRIM(COALESCE(p.douyin_account_id, '')), '') IS NOT NULL) DESC,
          p.last_scraped_at DESC NULLS LAST,
          p.updated_at DESC
      )
      SELECT p.uid, c.uid
      FROM competitor_profiles p
      JOIN canonical c ON c.lname = LOWER(BTRIM(p.name))
      WHERE p.uid <> c.uid;

      UPDATE competitor_live_sessions s
      SET profile_uid = m.canonical_uid
      FROM competitor_profile_merge_map m
      WHERE s.profile_uid = m.dup_uid;

      -- 场次自然键去重（秒级），保留最新抓取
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
        WHERE live_started_at IS NOT NULL
      )
      DELETE FROM competitor_live_sessions deleted_session
      USING ranked
      WHERE deleted_session.id = ranked.id
        AND ranked.row_rank > 1;

      -- source_keyword 合并（输出按字典序稳定，避免每次启动重复 UPDATE）
      WITH profile_parts AS (
        SELECT m.canonical_uid, part
        FROM competitor_profile_merge_map m
        JOIN competitor_profiles p ON p.uid = m.canonical_uid OR p.uid = m.dup_uid,
        LATERAL regexp_split_to_table(COALESCE(p.source_keyword, ''), '[、,，]') AS part
        WHERE part <> ''
      ),
      merged_keywords AS (
        SELECT canonical_uid, string_agg(part, '、' ORDER BY part) AS merged
        FROM (SELECT DISTINCT canonical_uid, part FROM profile_parts) d
        GROUP BY canonical_uid
      )
      UPDATE competitor_profiles p
      SET source_keyword = k.merged, updated_at = NOW()
      FROM merged_keywords k
      WHERE p.uid = k.canonical_uid
        AND p.source_keyword IS DISTINCT FROM k.merged;

      DELETE FROM competitor_profiles p
      USING competitor_profile_merge_map m
      WHERE p.uid = m.dup_uid;
    END
    $migration$
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS competitor_profiles_douyin_account_uidx
    ON competitor_profiles (douyin_account_id)
    WHERE douyin_account_id IS NOT NULL AND douyin_account_id <> ''
  `,
  `
    -- 受控 Outcome（目标架构 §3.2）：业务结果与生命周期状态分离
    -- "无数据"是成功完成的业务结果（completed/no_data），不再伪装为失败
    ALTER TABLE competitor_collection_runs
    ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT ''
  `,
  `
    -- 存量数据回填：已成功的视为 completed，失败/登录阻塞按状态映射
    UPDATE competitor_collection_runs
    SET outcome = 'completed', snapshot_state = COALESCE(NULLIF(snapshot_state, ''), 'records')
    WHERE status = 'succeeded' AND outcome = ''
  `,
  `
    UPDATE competitor_collection_runs
    SET outcome = 'blocked', snapshot_state = 'auth_required'
    WHERE status = 'login_required' AND outcome = ''
  `,
  `
    UPDATE competitor_collection_runs
    SET outcome = 'failed', snapshot_state = COALESCE(NULLIF(snapshot_state, ''), 'parse_failed')
    WHERE status = 'failed' AND outcome = ''
  `,
  `
    -- missed 是未执行（重试窗口过期），不写 parse_failed 假证据
    UPDATE competitor_collection_runs
    SET outcome = 'failed'
    WHERE status = 'missed' AND outcome = ''
  `,
  `
    -- 真实身份指纹算法切换（目标架构 §4.3）：旧值为内部账号 ID 推导的伪指纹
    -- （sha256("doudian-access-account:" + id)），与真实身份哈希不可比。
    -- 只清明确匹配旧算法的行（幂等），下一次绑定写入真实身份指纹。
    CREATE EXTENSION IF NOT EXISTS pgcrypto
  `,
  `
    UPDATE competitor_access_accounts
    SET shop_identity_fingerprint = ''
    WHERE shop_identity_fingerprint <> ''
      AND shop_identity_fingerprint = encode(
        digest('doudian-access-account:' || id::text, 'sha256'),
        'hex'
      )
  `,
  `
    -- SLA 队列（目标架构 §7）：入队时间、会话级执行截止、投影状态
    ALTER TABLE competitor_collection_runs
    ADD COLUMN IF NOT EXISTS queue_entered_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS execution_sla_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS projection_status TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS projection_error TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS projection_lease_token TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS projection_lease_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS projection_retry_after TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS projection_attempt_count INTEGER NOT NULL DEFAULT 0
  `,
  `
    -- 存量回填：入队时间取创建时间；已成功 run 的投影视为完成，no_data 视为跳过
    UPDATE competitor_collection_runs
    SET queue_entered_at = COALESCE(queue_entered_at, created_at)
    WHERE queue_entered_at IS NULL
  `,
  `
    UPDATE competitor_collection_runs
    SET projection_status = CASE
      WHEN status = 'succeeded' AND snapshot_state = 'no_data' THEN 'skipped_no_data'
      WHEN status = 'succeeded' THEN 'succeeded'
      ELSE projection_status
    END
    WHERE projection_status = ''
      AND status IN ('succeeded', 'failed', 'missed', 'login_required')
  `,
  `
    -- 投影修复只扫描已完成且存在资料快照的候选，避免历史 run 全表扫描。
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_projection_repair_idx
    ON competitor_collection_runs (
      projection_status,
      projection_retry_after,
      projection_lease_expires_at,
      id
    )
    WHERE status = 'succeeded'
      AND projection_status IN ('pending', 'failed', 'processing')
  `,
  `
    -- run 事件时间线（目标架构 §5.1）：只追加，run 行保存当前摘要
    CREATE TABLE IF NOT EXISTS competitor_collection_run_events (
      id BIGSERIAL PRIMARY KEY,
      run_id BIGINT REFERENCES competitor_collection_runs(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      target_id BIGINT,
      collection_session_id BIGINT,
      device_id TEXT NOT NULL DEFAULT '',
      adapter TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      error_code TEXT NOT NULL DEFAULT '',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_run_events_run_idx
    ON competitor_collection_run_events (run_id, occurred_at, id)
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_run_events_target_idx
    ON competitor_collection_run_events (target_id, occurred_at DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_run_events_session_idx
    ON competitor_collection_run_events (collection_session_id, occurred_at DESC, id DESC)
  `,
  `
    -- 采集任务双截止与回传收据（状态机收敛）：
    -- 每日任务保留会话 SLA；手动补抓使用独立 claimDeadline，不会在 12:00 规则中误过期。
    -- 两个 receipt 只服务于服务端围栏，绝不经 Web 读模型返回。
    ALTER TABLE competitor_collection_runs
    ADD COLUMN IF NOT EXISTS claim_deadline_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS late_report_claim_token TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS terminal_report_claim_token TEXT NOT NULL DEFAULT ''
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_manual_claim_deadline_idx
    ON competitor_collection_runs (claim_deadline_at, id)
    WHERE trigger_type = 'manual'
      AND status IN ('queued', 'retrying')
      AND claim_deadline_at IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_collection_runs_scheduled_execution_sla_idx
    ON competitor_collection_runs (execution_sla_at, id)
    WHERE trigger_type = 'scheduled'
      AND status IN ('queued', 'claimed', 'running', 'retrying')
      AND execution_sla_at IS NOT NULL
  `,
  `
    -- 新同行采集流程以独立浏览器会话为登录态唯一事实；访问账号仅保留
    -- 历史配置兼容，不再强制参与会话或目标的创建。
    ALTER TABLE competitor_collection_sessions
      ALTER COLUMN access_account_id DROP NOT NULL
  `,
  `
    ALTER TABLE competitor_watch_targets
      ALTER COLUMN access_account_id DROP NOT NULL
  `,
  `
    ALTER TABLE competitor_collection_sessions
      ADD COLUMN IF NOT EXISTS terminal_revision BIGINT NOT NULL DEFAULT 0
  `,
  `
    -- 新终端容器都是全局 UUID。若历史数据已经违反活跃容器唯一性，迁移
    -- 显式中止而不是静默挑一条记录继续运行，避免目标被错误改绑。
    DO $migration$
    BEGIN
      IF EXISTS (
        SELECT container_id
        FROM competitor_collection_sessions
        WHERE status <> 'unbound'
        GROUP BY container_id
        HAVING COUNT(*) > 1
      ) THEN
        RAISE EXCEPTION 'competitor collection active container mapping is not unique';
      END IF;
    END
    $migration$
  `,
  `
  CREATE UNIQUE INDEX IF NOT EXISTS competitor_collection_sessions_active_container_unique_idx
    ON competitor_collection_sessions (container_id)
    WHERE status <> 'unbound'
  `,
  `
    -- v3：完整平台类目目录由精选联盟快照生成版本；电商罗盘只上报
    -- 当前店铺可用叶子范围。两种真相分别持久化，避免把权限误写成登录态。
    CREATE TABLE IF NOT EXISTS competitor_platform_category_catalogs (
      catalog_version TEXT PRIMARY KEY,
      source TEXT NOT NULL CHECK (source = 'buyin_daren_square'),
      fingerprint TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_platform_category_nodes (
      catalog_version TEXT NOT NULL
        REFERENCES competitor_platform_category_catalogs(catalog_version) ON DELETE CASCADE,
      node_id TEXT NOT NULL,
      parent_node_id TEXT,
      name TEXT NOT NULL,
      level INTEGER NOT NULL CHECK (level > 0),
      PRIMARY KEY (catalog_version, node_id)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_platform_category_nodes_parent_idx
    ON competitor_platform_category_nodes (catalog_version, parent_node_id, name, node_id)
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_collection_session_capabilities (
      collection_session_id BIGINT PRIMARY KEY
        REFERENCES competitor_collection_sessions(id) ON DELETE CASCADE,
      catalog_version TEXT
        REFERENCES competitor_platform_category_catalogs(catalog_version) ON DELETE RESTRICT,
      capability_state TEXT NOT NULL DEFAULT 'category_failed'
        CHECK (capability_state IN ('category_confirmed', 'category_unavailable', 'category_failed')),
      capability_revision BIGINT NOT NULL DEFAULT 0,
      capability_fingerprint TEXT NOT NULL DEFAULT '',
      checked_at TIMESTAMPTZ,
      supported_leaf_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      failure_code TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    ALTER TABLE competitor_collection_sessions
      ADD COLUMN IF NOT EXISTS confirmation_attempt_id TEXT NOT NULL DEFAULT ''
  `,
  `
    ALTER TABLE competitor_watch_targets
      ADD COLUMN IF NOT EXISTS canonical_platform_uid TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS platform_category_path JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS platform_category_leaf_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS platform_category_catalog_version TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS capability_revision BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS analysis_segment TEXT NOT NULL DEFAULT ''
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS competitor_watch_targets_active_canonical_uid_unique_idx
    ON competitor_watch_targets (canonical_platform_uid)
    WHERE deleted_at IS NULL AND canonical_platform_uid <> ''
  `,
  `
    CREATE TABLE IF NOT EXISTS competitor_identity_lookups (
      id BIGSERIAL PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      collection_session_id BIGINT NOT NULL
        REFERENCES competitor_collection_sessions(id) ON DELETE RESTRICT,
      account_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'claimed', 'succeeded', 'failed', 'expired')),
      candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
      error_code TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      executor_device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE SET NULL,
      claim_token TEXT,
      claimed_at TIMESTAMPTZ,
      claim_expires_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS competitor_identity_lookups_claim_idx
    ON competitor_identity_lookups (collection_session_id, status, expires_at, id)
  `,
  // 旧版达人采集只保存展示名，导致前端无法通过目标的抖音号找到分类。
  // 仅使用已完成 run 中保存的 profile UID 和仍启用的目标 UID 回填，绝不按名称猜测，
  // 因此同名账号不会串到错误的“平台类目 / 实际品类”。
  `
    WITH matched_profiles AS (
      SELECT DISTINCT ON (profile.uid)
        profile.uid,
        target.canonical_platform_uid
      FROM competitor_profiles profile
      JOIN competitor_collection_runs run
        ON COALESCE(
          run.result_snapshot #>> '{profile,uid}',
          run.result_snapshot #>> '{profile,author_base,uid}'
        ) = profile.uid
      JOIN competitor_watch_targets target
        ON target.canonical_platform_uid = run.target_snapshot ->> 'douyinAccountId'
        AND target.deleted_at IS NULL
      WHERE run.status = 'succeeded'
        AND COALESCE(profile.douyin_account_id, '') = ''
        AND target.canonical_platform_uid <> ''
      ORDER BY profile.uid, run.captured_at DESC NULLS LAST, run.id DESC
    )
    UPDATE competitor_profiles profile
    SET
      douyin_account_id = matched.canonical_platform_uid,
      source_keyword = matched.canonical_platform_uid,
      updated_at = NOW()
    FROM matched_profiles matched
    WHERE COALESCE(profile.douyin_account_id, '') = ''
      AND profile.uid = matched.uid
      AND NOT EXISTS (
        SELECT 1
        FROM competitor_profiles occupied
        WHERE occupied.uid <> profile.uid
          AND occupied.douyin_account_id = matched.canonical_platform_uid
      )
  `,
  `
    ALTER TABLE competitor_profiles
      ADD COLUMN IF NOT EXISTS account_note TEXT NOT NULL DEFAULT ''
  `,
];

const QUICK_REPLY_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS quick_replies (
      id SERIAL PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'reply'
        CHECK (kind IN ('reply', 'manual_zone')),
      category TEXT NOT NULL,
      keywords JSONB NOT NULL,
      reply_text TEXT NOT NULL,
      priority INTEGER NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS quick_reply_no_match_logs (
      id SERIAL PRIMARY KEY,
      pasted_text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS quick_replies_kind_priority_idx
    ON quick_replies (kind, enabled, priority, id)
  `,
  `
    CREATE INDEX IF NOT EXISTS quick_reply_no_match_logs_created_idx
    ON quick_reply_no_match_logs (created_at DESC, id DESC)
  `,
  // 答错样本扩展：区分 no_match / wrong_match，并记录命中上下文
  `
    ALTER TABLE quick_reply_no_match_logs
      ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'no_match'
        CHECK (type IN ('no_match', 'wrong_match'))
  `,
  `
    ALTER TABLE quick_reply_no_match_logs
      ADD COLUMN IF NOT EXISTS entry_id INTEGER
        REFERENCES quick_replies(id) ON DELETE SET NULL
  `,
  `
    ALTER TABLE quick_reply_no_match_logs
      ADD COLUMN IF NOT EXISTS matched_keyword TEXT
  `,
  `
    ALTER TABLE quick_reply_no_match_logs
      ADD COLUMN IF NOT EXISTS sent_reply TEXT
  `,
  `
    CREATE INDEX IF NOT EXISTS quick_reply_no_match_logs_type_idx
    ON quick_reply_no_match_logs (type, created_at DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS quick_reply_no_match_logs_entry_idx
    ON quick_reply_no_match_logs (entry_id, created_at DESC)
  `,
  buildQuickRepliesSeedInsert(),
];

const DAILY_HANDOFF_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS daily_handoffs (
      business_date DATE PRIMARY KEY,
      auto_handoff_minute SMALLINT NOT NULL
        CHECK (auto_handoff_minute >= 0 AND auto_handoff_minute <= 2880),
      handoff_minute SMALLINT NOT NULL
        CHECK (handoff_minute >= 0 AND handoff_minute <= 2880),
      early_operator TEXT NOT NULL DEFAULT '',
      late_operator TEXT NOT NULL DEFAULT '',
      overridden BOOLEAN NOT NULL DEFAULT FALSE,
      override_reason TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
];

// Wave 2.b: 数据单不再用直播间名称、整单覆盖标记和 JSONB 历史承担身份与版本职责。
// 本组必须在 schedule/live/qianchuan 表均创建后执行，因此单独放在末尾。
const SHEET_LIFECYCLE_MIGRATIONS = [
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS room_id SMALLINT
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS room_name_snapshot TEXT,
      ADD COLUMN IF NOT EXISTS schedule_context JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS actual_context JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS source_schedule_revision BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS source_schedule_fingerprint TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS current_version_id BIGINT,
      ADD COLUMN IF NOT EXISTS confirmed_version_id BIGINT
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ADD COLUMN IF NOT EXISTS room_id SMALLINT
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS room_name_snapshot TEXT,
      ADD COLUMN IF NOT EXISTS schedule_context JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS actual_context JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS source_schedule_revision BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS source_schedule_fingerprint TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS current_version_id BIGINT,
      ADD COLUMN IF NOT EXISTS confirmed_version_id BIGINT
  `,
  `
    UPDATE live_data_sheets AS sheet
    SET room_id = room.slot_index,
        room_name_snapshot = COALESCE(sheet.room_name_snapshot, room.name)
    FROM schedule_rooms AS room
    WHERE sheet.room_id IS NULL
      AND LOWER(BTRIM(sheet.room_name)) = LOWER(BTRIM(room.name))
  `,
  `
    UPDATE qianchuan_data_sheets AS sheet
    SET room_id = room.slot_index,
        room_name_snapshot = COALESCE(sheet.room_name_snapshot, room.name)
    FROM schedule_rooms AS room
    WHERE sheet.room_id IS NULL
      AND LOWER(BTRIM(sheet.room_name)) = LOWER(BTRIM(room.name))
  `,
  `
    DO $migration$
    DECLARE
      unresolved_rows JSONB;
    BEGIN
      SELECT jsonb_agg(to_jsonb(unresolved))
      INTO unresolved_rows
      FROM (
        SELECT id, schedule_entry_id, business_date, room_name
        FROM live_data_sheets
        WHERE room_id IS NULL
        ORDER BY id
        LIMIT 20
      ) unresolved;
      IF unresolved_rows IS NOT NULL THEN
        RAISE EXCEPTION 'live data sheet room identity preflight failed: %', unresolved_rows;
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    DECLARE
      unresolved_rows JSONB;
    BEGIN
      SELECT jsonb_agg(to_jsonb(unresolved))
      INTO unresolved_rows
      FROM (
        SELECT id, schedule_entry_id, business_date, room_name
        FROM qianchuan_data_sheets
        WHERE room_id IS NULL
        ORDER BY id
        LIMIT 20
      ) unresolved;
      IF unresolved_rows IS NOT NULL THEN
        RAISE EXCEPTION 'qianchuan data sheet room identity preflight failed: %', unresolved_rows;
      END IF;
    END
    $migration$
  `,
  `
    ALTER TABLE live_data_sheets
      ALTER COLUMN room_id SET NOT NULL,
      ALTER COLUMN room_name_snapshot SET NOT NULL
  `,
  `
    ALTER TABLE qianchuan_data_sheets
      ALTER COLUMN room_id SET NOT NULL,
      ALTER COLUMN room_name_snapshot SET NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS live_data_sheets_room_id_time_idx
    ON live_data_sheets (room_id, business_date, start_minute, end_minute, id)
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_data_sheets_room_id_time_idx
    ON qianchuan_data_sheets (room_id, business_date, start_minute, end_minute, id)
  `,
  `
    UPDATE live_data_sheets
    SET actual_context = jsonb_build_object(
      'room_id', room_id,
      'room_name', room_name,
      'host_name', host_name,
      'account_name', account_name,
      'operator_name', operator_name,
      'start_minute', start_minute,
      'end_minute', end_minute,
      'product_name', product_name,
      'notes', notes
    )
    WHERE context_overridden = TRUE
      AND actual_context = '{}'::jsonb
  `,
  `
    UPDATE qianchuan_data_sheets
    SET actual_context = jsonb_build_object(
      'room_id', room_id,
      'room_name', room_name,
      'host_name', host_name,
      'account_name', account_name,
      'operator_name', operator_name,
      'start_minute', start_minute,
      'end_minute', end_minute,
      'notes', notes
    )
    WHERE context_overridden = TRUE
      AND actual_context = '{}'::jsonb
  `,
  `
    UPDATE live_data_sheets AS sheet
    SET
      schedule_context = jsonb_build_object(
        'room_id', entry.room_id,
        'room_name', entry.room_name_snapshot,
        'host_name', COALESCE(entry.host_names ->> 0, ''),
        'account_name', COALESCE(entry.account_name, ''),
        'operator_name', COALESCE(entry.operator_name, ''),
        'start_minute', entry.start_minute,
        'end_minute', entry.end_minute,
        'schedule_notes', COALESCE(entry.notes, '')
      ),
      room_name_snapshot = entry.room_name_snapshot,
      source_schedule_revision = COALESCE(entry.revision, 0)
    FROM schedule_entries AS entry
    WHERE entry.id = sheet.schedule_entry_id
  `,
  `
    UPDATE qianchuan_data_sheets AS sheet
    SET
      schedule_context = jsonb_build_object(
        'room_id', entry.room_id,
        'room_name', entry.room_name_snapshot,
        'host_name', COALESCE(entry.host_names ->> 0, ''),
        'account_name', COALESCE(entry.account_name, ''),
        'operator_name', COALESCE(entry.operator_name, ''),
        'start_minute', entry.start_minute,
        'end_minute', entry.end_minute
      ),
      room_name_snapshot = entry.room_name_snapshot,
      source_schedule_revision = COALESCE(entry.revision, 0)
    FROM schedule_entries AS entry
    WHERE entry.id = sheet.schedule_entry_id
  `,
  `
    UPDATE live_data_sheets
    SET schedule_context = jsonb_build_object(
      'room_id', room_id,
      'room_name', room_name_snapshot,
      'host_name', host_name,
      'account_name', account_name,
      'operator_name', COALESCE(operator_name, ''),
      'start_minute', start_minute,
      'end_minute', end_minute,
      'schedule_notes', COALESCE(schedule_notes, '')
    )
    WHERE schedule_context = '{}'::jsonb
  `,
  `
    UPDATE qianchuan_data_sheets
    SET schedule_context = jsonb_build_object(
      'room_id', room_id,
      'room_name', room_name_snapshot,
      'host_name', host_name,
      'account_name', account_name,
      'operator_name', COALESCE(operator_name, ''),
      'start_minute', start_minute,
      'end_minute', end_minute
    )
    WHERE schedule_context = '{}'::jsonb
  `,
  `
    UPDATE live_data_sheets
    SET context_overridden = (actual_context <> '{}'::jsonb)
  `,
  `
    UPDATE qianchuan_data_sheets
    SET context_overridden = (actual_context <> '{}'::jsonb)
  `,
  `
    ALTER TABLE snapshots
      ADD COLUMN IF NOT EXISTS room_id SMALLINT
        REFERENCES schedule_rooms(slot_index) ON DELETE SET NULL
  `,
  `
    UPDATE snapshots AS snapshot
    SET room_id = sheet.room_id
    FROM live_data_sheets AS sheet
    WHERE snapshot.room_id IS NULL
      AND snapshot.live_data_sheet_id = sheet.id
  `,
  `
    UPDATE snapshots AS snapshot
    SET room_id = sheet.room_id
    FROM qianchuan_data_sheets AS sheet
    WHERE snapshot.room_id IS NULL
      AND snapshot.qianchuan_data_sheet_id = sheet.id
  `,
  `
    CREATE INDEX IF NOT EXISTS snapshots_room_id_scope_idx
    ON snapshots (room_id, account_name, profile_type, business_date, id DESC)
    WHERE room_id IS NOT NULL
  `,
  `
    CREATE TABLE IF NOT EXISTS sheet_metric_versions (
      id BIGSERIAL PRIMARY KEY,
      live_data_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE CASCADE,
      qianchuan_data_sheet_id BIGINT
        REFERENCES qianchuan_data_sheets(id) ON DELETE CASCADE,
      snapshot_id BIGINT
        REFERENCES snapshots(id) ON DELETE RESTRICT,
      ocr_request_id TEXT NOT NULL DEFAULT 'no_ocr',
      origin TEXT NOT NULL DEFAULT 'legacy_snapshot'
        CHECK (
          origin IN (
            'legacy_snapshot',
            'snapshot_capture',
            'recovery',
            'input_adoption',
            'continuation_recompute',
            'confirmation',
            'system_recalculation'
          )
        ),
      calculation_version TEXT NOT NULL DEFAULT 'legacy-v1',
      version_data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (num_nonnulls(live_data_sheet_id, qianchuan_data_sheet_id) = 1)
    )
  `,
  `
    ALTER TABLE sheet_metric_versions
      ALTER COLUMN snapshot_id DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'legacy_snapshot',
      ADD COLUMN IF NOT EXISTS calculation_version TEXT NOT NULL DEFAULT 'legacy-v1'
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'sheet_metric_versions'::regclass
          AND conname = 'sheet_metric_versions_origin_check'
      ) THEN
        ALTER TABLE sheet_metric_versions
          ADD CONSTRAINT sheet_metric_versions_origin_check
          CHECK (
            origin IN (
              'legacy_snapshot',
              'snapshot_capture',
              'recovery',
              'input_adoption',
              'continuation_recompute',
              'confirmation',
              'system_recalculation'
            )
          );
      END IF;
    END
    $migration$
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_metric_versions_live_snapshot_idx
    ON sheet_metric_versions (live_data_sheet_id, snapshot_id, ocr_request_id, id DESC)
    WHERE live_data_sheet_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_metric_versions_qianchuan_snapshot_idx
    ON sheet_metric_versions (qianchuan_data_sheet_id, snapshot_id, ocr_request_id, id DESC)
    WHERE qianchuan_data_sheet_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_metric_versions_live_current_idx
    ON sheet_metric_versions (live_data_sheet_id, id DESC)
    WHERE live_data_sheet_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_metric_versions_qianchuan_current_idx
    ON sheet_metric_versions (qianchuan_data_sheet_id, id DESC)
    WHERE qianchuan_data_sheet_id IS NOT NULL
  `,
  `
    INSERT INTO sheet_metric_versions (
      live_data_sheet_id, snapshot_id, ocr_request_id, origin,
      calculation_version, version_data
    )
    SELECT
      sheet.id,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM snapshots AS snapshot
          WHERE snapshot.id = COALESCE(item.value ->> 'snapshotId', split_part(item.key, ':', 1))::bigint
        ) THEN COALESCE(item.value ->> 'snapshotId', split_part(item.key, ':', 1))::bigint
      END,
      COALESCE(NULLIF(item.value ->> 'ocrRequestId', ''), NULLIF(split_part(item.key, ':', 2), ''), 'no_ocr'),
      'legacy_snapshot',
      COALESCE(NULLIF(item.value ->> 'calculationVersion', ''), 'legacy-v1'),
      item.value
    FROM live_data_sheets AS sheet
    CROSS JOIN LATERAL jsonb_each(sheet.snapshot_versions) AS item(key, value)
    WHERE COALESCE(item.value ->> 'snapshotId', split_part(item.key, ':', 1)) ~ '^\\d+$'
      AND NOT EXISTS (
        SELECT 1
        FROM sheet_metric_versions AS version
        WHERE version.live_data_sheet_id = sheet.id
          AND version.ocr_request_id = COALESCE(NULLIF(item.value ->> 'ocrRequestId', ''), NULLIF(split_part(item.key, ':', 2), ''), 'no_ocr')
          AND version.version_data = item.value
      )
    ON CONFLICT DO NOTHING
  `,
  `
    INSERT INTO sheet_metric_versions (
      qianchuan_data_sheet_id, snapshot_id, ocr_request_id, origin,
      calculation_version, version_data
    )
    SELECT
      sheet.id,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM snapshots AS snapshot
          WHERE snapshot.id = COALESCE(item.value ->> 'snapshotId', split_part(item.key, ':', 1))::bigint
        ) THEN COALESCE(item.value ->> 'snapshotId', split_part(item.key, ':', 1))::bigint
      END,
      COALESCE(NULLIF(item.value ->> 'ocrRequestId', ''), NULLIF(split_part(item.key, ':', 2), ''), 'no_ocr'),
      'legacy_snapshot',
      COALESCE(NULLIF(item.value ->> 'calculationVersion', ''), 'legacy-v1'),
      item.value
    FROM qianchuan_data_sheets AS sheet
    CROSS JOIN LATERAL jsonb_each(sheet.snapshot_versions) AS item(key, value)
    WHERE COALESCE(item.value ->> 'snapshotId', split_part(item.key, ':', 1)) ~ '^\\d+$'
      AND NOT EXISTS (
        SELECT 1
        FROM sheet_metric_versions AS version
        WHERE version.qianchuan_data_sheet_id = sheet.id
          AND version.ocr_request_id = COALESCE(NULLIF(item.value ->> 'ocrRequestId', ''), NULLIF(split_part(item.key, ':', 2), ''), 'no_ocr')
          AND version.version_data = item.value
      )
    ON CONFLICT DO NOTHING
  `,
  `
    INSERT INTO sheet_metric_versions (
      live_data_sheet_id, snapshot_id, ocr_request_id, origin,
      calculation_version, version_data
    )
    SELECT
      sheet.id,
      sheet.current_snapshot_id,
      'no_ocr',
      'legacy_snapshot',
      'legacy-v1',
      jsonb_strip_nulls(jsonb_build_object(
        'snapshotId', sheet.current_snapshot_id,
        'ocrRequestId', NULL,
        'productName', sheet.product_name,
        'rawMetrics', sheet.raw_metrics,
        'normalizedMetrics', sheet.normalized_metrics,
        'calculatedMetrics', sheet.calculated_metrics,
        'finalMetrics', sheet.final_metrics,
        'manualOverrides', sheet.manual_overrides,
        'calculationWarnings', sheet.calculation_warnings,
        'upstreamChanged', sheet.upstream_changed,
        'status', sheet.status,
        'notes', sheet.notes,
        'calculationVersion', 'legacy-v1'
      ))
    FROM live_data_sheets AS sheet
    WHERE sheet.snapshot_versions = '{}'::jsonb
      AND (
        sheet.current_snapshot_id IS NOT NULL
        OR sheet.raw_metrics <> '{}'::jsonb
        OR sheet.normalized_metrics <> '{}'::jsonb
        OR sheet.calculated_metrics <> '{}'::jsonb
        OR sheet.final_metrics <> '{}'::jsonb
        OR sheet.manual_overrides <> '{}'::jsonb
      )
      AND NOT EXISTS (
        SELECT 1
        FROM sheet_metric_versions AS version
        WHERE version.live_data_sheet_id = sheet.id
      )
  `,
  `
    INSERT INTO sheet_metric_versions (
      qianchuan_data_sheet_id, snapshot_id, ocr_request_id, origin,
      calculation_version, version_data
    )
    SELECT
      sheet.id,
      sheet.current_snapshot_id,
      'no_ocr',
      'legacy_snapshot',
      'legacy-v1',
      jsonb_strip_nulls(jsonb_build_object(
        'snapshotId', sheet.current_snapshot_id,
        'ocrRequestId', NULL,
        'rawMetrics', sheet.raw_metrics,
        'normalizedMetrics', sheet.normalized_metrics,
        'finalMetrics', sheet.final_metrics,
        'manualOverrides', sheet.manual_overrides,
        'calculationWarnings', '[]'::jsonb,
        'status', sheet.status,
        'notes', sheet.notes,
        'calculationVersion', 'legacy-v1'
      ))
    FROM qianchuan_data_sheets AS sheet
    WHERE sheet.snapshot_versions = '{}'::jsonb
      AND (
        sheet.current_snapshot_id IS NOT NULL
        OR sheet.raw_metrics <> '{}'::jsonb
        OR sheet.normalized_metrics <> '{}'::jsonb
        OR sheet.final_metrics <> '{}'::jsonb
        OR sheet.manual_overrides <> '{}'::jsonb
      )
      AND NOT EXISTS (
        SELECT 1
        FROM sheet_metric_versions AS version
        WHERE version.qianchuan_data_sheet_id = sheet.id
      )
  `,
  `
    UPDATE live_data_sheets AS sheet
    SET current_version_id = version.id
    FROM (
      SELECT DISTINCT ON (live_data_sheet_id)
        id, live_data_sheet_id
      FROM sheet_metric_versions
      WHERE live_data_sheet_id IS NOT NULL
      ORDER BY live_data_sheet_id, id DESC
    ) AS version
    WHERE sheet.id = version.live_data_sheet_id
      AND version.id IS NOT NULL
  `,
  `
    UPDATE qianchuan_data_sheets AS sheet
    SET current_version_id = version.id
    FROM (
      SELECT DISTINCT ON (qianchuan_data_sheet_id)
        id, qianchuan_data_sheet_id
      FROM sheet_metric_versions
      WHERE qianchuan_data_sheet_id IS NOT NULL
      ORDER BY qianchuan_data_sheet_id, id DESC
    ) AS version
    WHERE sheet.id = version.qianchuan_data_sheet_id
      AND version.id IS NOT NULL
  `,
  `
    UPDATE live_data_sheets
    SET confirmed_version_id = current_version_id
    WHERE current_version_id IS NOT NULL
      AND confirmed_version_id IS NULL
      AND (status = 'completed' OR confirmed_at IS NOT NULL)
  `,
  `
    UPDATE qianchuan_data_sheets
    SET confirmed_version_id = current_version_id
    WHERE current_version_id IS NOT NULL
      AND confirmed_version_id IS NULL
      AND (status = 'completed' OR confirmed_at IS NOT NULL)
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'live_data_sheets'::regclass
          AND conname = 'live_data_sheets_confirmed_version_id_fkey'
      ) THEN
        ALTER TABLE live_data_sheets
          ADD CONSTRAINT live_data_sheets_confirmed_version_id_fkey
          FOREIGN KEY (confirmed_version_id)
          REFERENCES sheet_metric_versions(id)
          ON DELETE SET NULL;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'qianchuan_data_sheets'::regclass
          AND conname = 'qianchuan_data_sheets_confirmed_version_id_fkey'
      ) THEN
        ALTER TABLE qianchuan_data_sheets
          ADD CONSTRAINT qianchuan_data_sheets_confirmed_version_id_fkey
          FOREIGN KEY (confirmed_version_id)
          REFERENCES sheet_metric_versions(id)
          ON DELETE SET NULL;
      END IF;
    END
    $migration$
  `,
  `
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'live_data_sheets'::regclass
          AND conname = 'live_data_sheets_current_version_id_fkey'
      ) THEN
        ALTER TABLE live_data_sheets
          ADD CONSTRAINT live_data_sheets_current_version_id_fkey
          FOREIGN KEY (current_version_id)
          REFERENCES sheet_metric_versions(id)
          ON DELETE SET NULL;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'qianchuan_data_sheets'::regclass
          AND conname = 'qianchuan_data_sheets_current_version_id_fkey'
      ) THEN
        ALTER TABLE qianchuan_data_sheets
          ADD CONSTRAINT qianchuan_data_sheets_current_version_id_fkey
          FOREIGN KEY (current_version_id)
          REFERENCES sheet_metric_versions(id)
          ON DELETE SET NULL;
      END IF;
    END
    $migration$
  `,
  `
    ALTER TABLE sheet_metric_versions
      DROP CONSTRAINT IF EXISTS sheet_metric_versions_origin_check,
      ADD CONSTRAINT sheet_metric_versions_origin_check
        CHECK (
          origin IN (
            'legacy_snapshot',
            'snapshot_capture',
            'recovery',
            'input_adoption',
            'continuation_recompute',
            'confirmation',
            'system_recalculation'
          )
        )
  `,
];

// Phase 2: new operational records bind the confirmed live account by ID.
// Historic name-only records stay unresolved until a user explicitly confirms them.
const LIVE_ACCOUNT_INTERVAL_MIGRATIONS = [
  `
    ALTER TABLE schedule_entries
      ADD COLUMN IF NOT EXISTS account_id BIGINT
        REFERENCES live_accounts(id) ON DELETE RESTRICT
  `,
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS account_id BIGINT
        REFERENCES live_accounts(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS actual_interval_confirmed_at TIMESTAMPTZ
  `,
  `
    CREATE INDEX IF NOT EXISTS schedule_entries_active_account_interval_idx
    ON schedule_entries (account_id, schedule_date, start_minute, end_minute, id)
    WHERE cancelled_at IS NULL AND account_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS live_data_sheets_confirmed_account_interval_idx
    ON live_data_sheets (account_id, business_date, start_minute, end_minute, id)
    WHERE account_id IS NOT NULL AND actual_interval_confirmed_at IS NOT NULL
  `,
];

const SHEET_INPUT_VERSIONING_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS sheet_input_versions (
      id BIGSERIAL PRIMARY KEY,
      sheet_type TEXT NOT NULL CHECK (sheet_type IN ('live', 'qianchuan')),
      live_data_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE RESTRICT,
      qianchuan_data_sheet_id BIGINT
        REFERENCES qianchuan_data_sheets(id) ON DELETE RESTRICT,
      parent_input_version_id BIGINT
        REFERENCES sheet_input_versions(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL CHECK (source_type IN ('plugin_auto', 'ocr_manual')),
      submission_key TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      input_schema_version TEXT NOT NULL,
      base_patch JSONB NOT NULL DEFAULT '{}'::jsonb,
      raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
      source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      actor_id TEXT,
      actor_name TEXT,
      captured_at TIMESTAMPTZ,
      review_reason_code TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (
        (live_data_sheet_id IS NULL AND qianchuan_data_sheet_id IS NULL)
        OR (
          sheet_type = 'live'
          AND live_data_sheet_id IS NOT NULL
          AND qianchuan_data_sheet_id IS NULL
        )
        OR (
          sheet_type = 'qianchuan'
          AND live_data_sheet_id IS NULL
          AND qianchuan_data_sheet_id IS NOT NULL
        )
      )
    )
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS sheet_input_versions_root_idempotency_idx
    ON sheet_input_versions (sheet_type, source_type, submission_key, payload_hash)
    WHERE parent_input_version_id IS NULL
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS sheet_input_versions_live_assignment_idx
    ON sheet_input_versions (parent_input_version_id, live_data_sheet_id)
    WHERE parent_input_version_id IS NOT NULL
      AND live_data_sheet_id IS NOT NULL
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS sheet_input_versions_qianchuan_assignment_idx
    ON sheet_input_versions (parent_input_version_id, qianchuan_data_sheet_id)
    WHERE parent_input_version_id IS NOT NULL
      AND qianchuan_data_sheet_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_input_versions_live_pending_idx
    ON sheet_input_versions (live_data_sheet_id, id DESC)
    WHERE live_data_sheet_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_input_versions_qianchuan_pending_idx
    ON sheet_input_versions (qianchuan_data_sheet_id, id DESC)
    WHERE qianchuan_data_sheet_id IS NOT NULL
  `,
  `
    CREATE OR REPLACE FUNCTION validate_sheet_input_version_parent()
    RETURNS trigger AS $migration$
    DECLARE
      parent_type TEXT;
    BEGIN
      IF NEW.parent_input_version_id IS NULL THEN
        RETURN NEW;
      END IF;
      SELECT sheet_type INTO parent_type
      FROM sheet_input_versions
      WHERE id = NEW.parent_input_version_id;
      IF parent_type IS NULL OR parent_type <> NEW.sheet_type THEN
        RAISE EXCEPTION 'sheet input parent must be in the same domain';
      END IF;
      RETURN NEW;
    END
    $migration$ LANGUAGE plpgsql
  `,
  `
    DROP TRIGGER IF EXISTS sheet_input_versions_validate_parent_trigger
    ON sheet_input_versions
  `,
  `
    CREATE TRIGGER sheet_input_versions_validate_parent_trigger
    BEFORE INSERT OR UPDATE OF parent_input_version_id, sheet_type
    ON sheet_input_versions
    FOR EACH ROW
    EXECUTE FUNCTION validate_sheet_input_version_parent()
  `,
  `
    CREATE TABLE IF NOT EXISTS sheet_input_review_events (
      id BIGSERIAL PRIMARY KEY,
      input_version_id BIGINT NOT NULL
        REFERENCES sheet_input_versions(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL CHECK (event_type = 'ignored'),
      reason TEXT NOT NULL CHECK (BTRIM(reason) <> ''),
      actor_id TEXT,
      actor_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_input_review_events_input_idx
    ON sheet_input_review_events (input_version_id, id DESC)
  `,
  `
    ALTER TABLE sheet_metric_versions
      ADD COLUMN IF NOT EXISTS input_version_id BIGINT
        REFERENCES sheet_input_versions(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS caused_by_metric_version_id BIGINT
        REFERENCES sheet_metric_versions(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS base_metrics JSONB,
      ADD COLUMN IF NOT EXISTS calculated_metrics JSONB,
      ADD COLUMN IF NOT EXISTS final_metrics JSONB,
      ADD COLUMN IF NOT EXISTS calculation_warnings JSONB NOT NULL DEFAULT '[]'::jsonb
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS sheet_metric_versions_input_adoption_idx
    ON sheet_metric_versions (input_version_id)
    WHERE input_version_id IS NOT NULL
  `,
  `
    CREATE OR REPLACE FUNCTION validate_sheet_metric_version_input_target()
    RETURNS trigger AS $migration$
    DECLARE
      input_row sheet_input_versions%ROWTYPE;
    BEGIN
      IF NEW.input_version_id IS NULL THEN
        RETURN NEW;
      END IF;
      SELECT * INTO input_row
      FROM sheet_input_versions
      WHERE id = NEW.input_version_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'sheet input version does not exist';
      END IF;
      IF input_row.sheet_type = 'live'
        AND NEW.live_data_sheet_id = input_row.live_data_sheet_id
        AND NEW.qianchuan_data_sheet_id IS NULL
        AND input_row.live_data_sheet_id IS NOT NULL THEN
        RETURN NEW;
      END IF;
      IF input_row.sheet_type = 'qianchuan'
        AND NEW.qianchuan_data_sheet_id = input_row.qianchuan_data_sheet_id
        AND NEW.live_data_sheet_id IS NULL
        AND input_row.qianchuan_data_sheet_id IS NOT NULL THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'sheet metric version input target must match its owner sheet';
    END
    $migration$ LANGUAGE plpgsql
  `,
  `
    DROP TRIGGER IF EXISTS sheet_metric_versions_validate_input_target_trigger
    ON sheet_metric_versions
  `,
  `
    CREATE TRIGGER sheet_metric_versions_validate_input_target_trigger
    BEFORE INSERT OR UPDATE OF input_version_id, live_data_sheet_id, qianchuan_data_sheet_id
    ON sheet_metric_versions
    FOR EACH ROW
    EXECUTE FUNCTION validate_sheet_metric_version_input_target()
  `,
  `
    CREATE TABLE IF NOT EXISTS sheet_ocr_previews (
      id BIGSERIAL PRIMARY KEY,
      sheet_type TEXT NOT NULL CHECK (sheet_type IN ('live', 'qianchuan')),
      live_data_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE RESTRICT,
      qianchuan_data_sheet_id BIGINT
        REFERENCES qianchuan_data_sheets(id) ON DELETE RESTRICT,
      snapshot_id BIGINT NOT NULL
        REFERENCES snapshots(id) ON DELETE RESTRICT,
      content_sha256 TEXT NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
      base_patch JSONB NOT NULL DEFAULT '{}'::jsonb,
      source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      captured_at TIMESTAMPTZ,
      submitted_input_version_id BIGINT
        REFERENCES sheet_input_versions(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (num_nonnulls(live_data_sheet_id, qianchuan_data_sheet_id) = 1),
      UNIQUE (sheet_type, snapshot_id)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_ocr_previews_owner_idx
    ON sheet_ocr_previews (live_data_sheet_id, id DESC)
    WHERE live_data_sheet_id IS NOT NULL
  `,
  `
    CREATE INDEX IF NOT EXISTS sheet_ocr_previews_qianchuan_owner_idx
    ON sheet_ocr_previews (qianchuan_data_sheet_id, id DESC)
    WHERE qianchuan_data_sheet_id IS NOT NULL
  `,
  `
    ALTER TABLE sheet_metric_versions
      DROP CONSTRAINT IF EXISTS sheet_metric_versions_origin_check,
      ADD CONSTRAINT sheet_metric_versions_origin_check
        CHECK (
          origin IN (
            'legacy_snapshot',
            'snapshot_capture',
            'recovery',
            'input_adoption',
            'continuation_recompute',
            'confirmation',
            'system_recalculation'
          )
        )
  `,
  `
    ALTER TABLE sheet_input_versions
      DROP CONSTRAINT IF EXISTS sheet_input_versions_source_type_check,
      ADD CONSTRAINT sheet_input_versions_source_type_check
      CHECK (source_type IN ('plugin_auto', 'ocr_manual', 'manual_calculated'))
  `,
  `
    WITH current_versions AS (
      SELECT
        sheet.id AS sheet_id,
        version.id AS caused_by_metric_version_id,
        version.snapshot_id,
        version.ocr_request_id,
        version.input_version_id,
        COALESCE(NULLIF(version.base_metrics, '{}'::jsonb), version.version_data -> 'baseMetrics', version.version_data -> 'rawMetrics', '{}'::jsonb) AS base_metrics,
        COALESCE(NULLIF(version.calculated_metrics, '{}'::jsonb), version.version_data -> 'calculatedMetrics', '{}'::jsonb) AS calculated_metrics,
        COALESCE(NULLIF(version.final_metrics, '{}'::jsonb), version.version_data -> 'finalMetrics', '{}'::jsonb) AS final_metrics,
        COALESCE(version.calculation_warnings, version.version_data -> 'calculationWarnings', '[]'::jsonb) AS calculation_warnings,
        COALESCE(version.version_data, '{}'::jsonb) AS version_data
      FROM live_data_sheets AS sheet
      JOIN sheet_metric_versions AS version
        ON version.id = sheet.current_version_id
      WHERE version.live_data_sheet_id = sheet.id
    ),
    normalized AS (
      SELECT
        current_versions.*,
        NULLIF(COALESCE(base_metrics -> 'qianchuanSpend' ->> 'value', base_metrics ->> 'qianchuanSpend'), '') AS spend_text,
        NULLIF(COALESCE(base_metrics -> 'exposureCount' ->> 'value', base_metrics ->> 'exposureCount'), '') AS exposure_text
      FROM current_versions
      WHERE NOT (calculated_metrics ? 'costPerThousandExposure')
        AND NOT (final_metrics ? 'costPerThousandExposure')
    ),
    recalculated AS (
      SELECT
        normalized.*,
        jsonb_set(
          calculated_metrics,
          '{costPerThousandExposure}',
          jsonb_build_object(
            'label', '千次曝光成本',
            'kind', 'currency',
            'value', ROUND((spend_text::numeric / exposure_text::numeric) * 1000, 4)
          ),
          true
        ) AS next_calculated_metrics
      FROM normalized
      WHERE spend_text ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$'
        AND exposure_text ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$'
        AND exposure_text::numeric > 0
    ),
    inserted AS (
      INSERT INTO sheet_metric_versions (
        live_data_sheet_id, snapshot_id, ocr_request_id, origin,
        calculation_version, version_data, input_version_id,
        caused_by_metric_version_id, base_metrics, calculated_metrics,
        final_metrics, calculation_warnings
      )
      SELECT
        sheet_id,
        snapshot_id,
        ocr_request_id,
        'system_recalculation',
        'live-metrics-v2',
        jsonb_set(
          jsonb_set(
            jsonb_set(
              CASE
                WHEN input_version_id IS NULL THEN version_data
                ELSE jsonb_set(version_data, '{sourceInputVersionId}', to_jsonb(input_version_id), true)
              END,
              '{calculatedMetrics}', next_calculated_metrics, true
            ),
            '{calculationVersion}', '"live-metrics-v2"'::jsonb, true
          ),
          '{systemRecalculationFromMetricVersionId}', to_jsonb(caused_by_metric_version_id), true
        ),
        NULL,
        caused_by_metric_version_id,
        base_metrics,
        next_calculated_metrics,
        final_metrics,
        calculation_warnings
      FROM recalculated
      RETURNING id, live_data_sheet_id
    )
    UPDATE live_data_sheets AS sheet
    SET current_version_id = inserted.id,
        updated_at = NOW(),
        revision = sheet.revision + 1
    FROM inserted
    WHERE sheet.id = inserted.live_data_sheet_id
  `,
];

// 插件采集的原始输入仍只保存到 sheet_input_versions；本表只保存一次采集的
// 服务端身份、选择状态和审计，避免客户端重试时把路由状态藏在可变 JSON 中。
const PLUGIN_CAPTURE_LIFECYCLE_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS plugin_capture_contexts (
      id BIGSERIAL PRIMARY KEY,
      capture_id UUID NOT NULL,
      connection_id BIGINT NOT NULL
        REFERENCES browser_session_connections(connection_id) ON DELETE RESTRICT,
      account_id BIGINT NOT NULL
        REFERENCES live_accounts(id) ON DELETE RESTRICT,
      installation_id TEXT NOT NULL,
      device_id TEXT NOT NULL
        REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
      captured_at TIMESTAMPTZ NOT NULL,
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      payload_hash TEXT NOT NULL,
      root_input_version_id BIGINT
        REFERENCES sheet_input_versions(id) ON DELETE RESTRICT,
      state TEXT NOT NULL DEFAULT 'captured'
        CHECK (state IN (
          'captured', 'resolving', 'auto_targeted', 'manual_pending',
          'uploading', 'uploaded', 'failed', 'expired'
        )),
      selected_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE RESTRICT,
      selected_revision INTEGER,
      match_basis TEXT
        CHECK (match_basis IS NULL OR match_basis IN ('schedule_projection', 'actual_confirmed')),
      submission_key TEXT,
      manual_override BOOLEAN NOT NULL DEFAULT FALSE,
      operator_device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
      reason_code TEXT,
      reason_note TEXT,
      selected_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (connection_id, capture_id),
      UNIQUE (root_input_version_id),
      CHECK ((selected_sheet_id IS NULL) = (selected_revision IS NULL)),
      CHECK (length(BTRIM(payload_hash)) = 64),
      CHECK (reason_note IS NULL OR length(reason_note) <= 500)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS plugin_capture_contexts_connection_state_idx
    ON plugin_capture_contexts (connection_id, state, captured_at DESC, id DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS plugin_capture_contexts_account_time_idx
    ON plugin_capture_contexts (account_id, captured_at DESC, id DESC)
  `,
  `
    CREATE TABLE IF NOT EXISTS plugin_capture_events (
      id BIGSERIAL PRIMARY KEY,
      capture_context_id BIGINT NOT NULL
        REFERENCES plugin_capture_contexts(id) ON DELETE CASCADE,
      from_state TEXT,
      to_state TEXT NOT NULL
        CHECK (to_state IN (
          'captured', 'resolving', 'auto_targeted', 'manual_pending',
          'uploading', 'uploaded', 'failed', 'expired'
        )),
      reason_code TEXT,
      reason_note TEXT,
      operator_device_id TEXT
        REFERENCES browser_session_devices(id) ON DELETE RESTRICT,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS plugin_capture_events_context_idx
    ON plugin_capture_events (capture_context_id, id DESC)
  `,
];

const ACTUAL_DATA_SHEET_FOUNDATION_MIGRATIONS = [
  `
    ALTER TABLE live_data_sheets
      ADD COLUMN IF NOT EXISTS occurrence_state TEXT NOT NULL DEFAULT 'waiting'
        CHECK (occurrence_state IN ('waiting', 'recorded', 'not_started')),
      ADD COLUMN IF NOT EXISTS has_actual_input BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS actual_input_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS actual_streamer_id BIGINT
        REFERENCES schedule_streamers(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS actual_streamer_name_snapshot TEXT
  `,
  `
    UPDATE live_data_sheets
    SET occurrence_state = CASE
      WHEN status = 'not_started' THEN 'not_started'
      WHEN status = 'completed' OR confirmed_at IS NOT NULL THEN 'recorded'
      ELSE 'waiting'
    END
    WHERE occurrence_state IS DISTINCT FROM CASE
      WHEN status = 'not_started' THEN 'not_started'
      WHEN status = 'completed' OR confirmed_at IS NOT NULL THEN 'recorded'
      ELSE 'waiting'
    END
  `,
  `
    UPDATE live_data_sheets AS sheet
    SET
      has_actual_input = TRUE,
      actual_input_at = COALESCE(sheet.actual_input_at, sheet.updated_at, sheet.created_at, NOW())
    WHERE NOT sheet.has_actual_input
      AND (
        sheet.current_snapshot_id IS NOT NULL
        OR sheet.current_version_id IS NOT NULL
        OR sheet.confirmed_version_id IS NOT NULL
        OR sheet.raw_metrics <> '{}'::jsonb
        OR sheet.normalized_metrics <> '{}'::jsonb
        OR sheet.calculated_metrics <> '{}'::jsonb
        OR sheet.final_metrics <> '{}'::jsonb
        OR sheet.manual_overrides <> '{}'::jsonb
        OR sheet.actual_context <> '{}'::jsonb
        OR EXISTS (
          SELECT 1
          FROM sheet_input_versions AS input
          WHERE input.live_data_sheet_id = sheet.id
        )
      )
  `,
  `
    CREATE INDEX IF NOT EXISTS live_data_sheets_recorded_scope_idx
    ON live_data_sheets (
      room_id, business_date, account_name, start_minute, end_minute, id
    )
    WHERE occurrence_state = 'recorded'
  `,
  `
    CREATE TABLE IF NOT EXISTS live_data_sheet_context_versions (
      id BIGSERIAL PRIMARY KEY,
      live_data_sheet_id BIGINT NOT NULL
        REFERENCES live_data_sheets(id) ON DELETE CASCADE,
      version_no INTEGER NOT NULL CHECK (version_no > 0),
      operation TEXT NOT NULL
        CHECK (operation IN ('migration_backfill', 'actual_info_update', 'restore')),
      reason TEXT NOT NULL DEFAULT '',
      actor_id TEXT,
      actor_name TEXT,
      before_snapshot JSONB NOT NULL,
      after_snapshot JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (live_data_sheet_id, version_no)
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS live_data_sheet_context_versions_sheet_idx
    ON live_data_sheet_context_versions (live_data_sheet_id, version_no DESC)
  `,
  `
    INSERT INTO live_data_sheet_context_versions (
      live_data_sheet_id, version_no, operation, reason,
      before_snapshot, after_snapshot, created_at
    )
    SELECT
      sheet.id,
      1,
      'migration_backfill',
      '现有实际信息基线',
      jsonb_strip_nulls(jsonb_build_object(
        'room_id', sheet.room_id,
        'room_name', sheet.room_name,
        'host_name', sheet.host_name,
        'account_name', sheet.account_name,
        'operator_name', sheet.operator_name,
        'product_name', sheet.product_name,
        'start_minute', sheet.start_minute,
        'end_minute', sheet.end_minute,
        'actual_streamer_id', sheet.actual_streamer_id,
        'actual_streamer_name_snapshot', sheet.actual_streamer_name_snapshot,
        'actual_context', sheet.actual_context
      )),
      jsonb_strip_nulls(jsonb_build_object(
        'room_id', sheet.room_id,
        'room_name', sheet.room_name,
        'host_name', sheet.host_name,
        'account_name', sheet.account_name,
        'operator_name', sheet.operator_name,
        'product_name', sheet.product_name,
        'start_minute', sheet.start_minute,
        'end_minute', sheet.end_minute,
        'actual_streamer_id', sheet.actual_streamer_id,
        'actual_streamer_name_snapshot', sheet.actual_streamer_name_snapshot,
        'actual_context', sheet.actual_context
      )),
      sheet.updated_at
    FROM live_data_sheets AS sheet
    WHERE NOT EXISTS (
      SELECT 1
      FROM live_data_sheet_context_versions AS version
      WHERE version.live_data_sheet_id = sheet.id
    )
  `,
  `
    WITH eligible AS (
      SELECT
        sheet.id,
        streamer.id AS streamer_id,
        streamer.name AS streamer_name
      FROM live_data_sheets AS sheet
      INNER JOIN schedule_entries AS entry
        ON entry.id = sheet.schedule_entry_id
      INNER JOIN schedule_streamers AS streamer
        ON streamer.id = entry.streamer_id
      WHERE sheet.occurrence_state = 'recorded'
        AND sheet.actual_streamer_id IS NULL
        AND NULLIF(BTRIM(COALESCE(sheet.actual_streamer_name_snapshot, '')), '') IS NULL
        AND NULLIF(BTRIM(COALESCE(sheet.actual_context ->> 'host_name', '')), '') IS NULL
        AND BTRIM(COALESCE(sheet.schedule_context ->> 'host_name', sheet.host_name)) =
          BTRIM(entry.host_name_snapshot)
        AND BTRIM(sheet.host_name) = BTRIM(entry.host_name_snapshot)
      FOR UPDATE OF sheet
    ),
    updated AS (
      UPDATE live_data_sheets AS sheet
      SET
        actual_streamer_id = eligible.streamer_id,
        actual_streamer_name_snapshot = eligible.streamer_name,
        updated_at = NOW(),
        revision = sheet.revision + 1
      FROM eligible
      WHERE sheet.id = eligible.id
        AND sheet.actual_streamer_id IS NULL
      RETURNING sheet.*, eligible.streamer_id AS backfilled_streamer_id,
        eligible.streamer_name AS backfilled_streamer_name
    )
    INSERT INTO live_data_sheet_context_versions (
      live_data_sheet_id, version_no, operation, reason,
      before_snapshot, after_snapshot
    )
    SELECT
      sheet.id,
      COALESCE((
        SELECT MAX(version.version_no)
        FROM live_data_sheet_context_versions AS version
        WHERE version.live_data_sheet_id = sheet.id
      ), 0) + 1,
      'migration_backfill',
      '由关联排班的稳定主播档案回填',
      jsonb_strip_nulls(jsonb_build_object(
        'room_id', sheet.room_id,
        'room_name', sheet.room_name,
        'host_name', sheet.host_name,
        'account_name', sheet.account_name,
        'operator_name', sheet.operator_name,
        'product_name', sheet.product_name,
        'start_minute', sheet.start_minute,
        'end_minute', sheet.end_minute,
        'actual_context', sheet.actual_context
      )),
      jsonb_strip_nulls(jsonb_build_object(
        'room_id', sheet.room_id,
        'room_name', sheet.room_name,
        'host_name', sheet.host_name,
        'account_name', sheet.account_name,
        'operator_name', sheet.operator_name,
        'product_name', sheet.product_name,
        'start_minute', sheet.start_minute,
        'end_minute', sheet.end_minute,
        'actual_streamer_id', sheet.backfilled_streamer_id,
        'actual_streamer_name_snapshot', sheet.backfilled_streamer_name,
        'actual_context', sheet.actual_context
      ))
    FROM updated AS sheet
  `,
  `
    WITH candidates AS (
      SELECT
        child.id,
        to_jsonb(child) AS previous_sheet,
        parent.actual_streamer_id AS inherited_streamer_id,
        parent.actual_streamer_name_snapshot AS inherited_streamer_name
      FROM live_data_sheets AS child
      INNER JOIN LATERAL (
        SELECT parent.*
        FROM live_data_sheets AS parent
        WHERE parent.schedule_entry_id = child.schedule_entry_id
          AND parent.segment_no < child.segment_no
          AND parent.actual_streamer_id IS NOT NULL
          AND NULLIF(BTRIM(COALESCE(parent.actual_streamer_name_snapshot, '')), '') IS NOT NULL
        ORDER BY parent.segment_no DESC
        LIMIT 1
      ) AS parent ON TRUE
      WHERE child.segment_no > 1
        AND child.actual_streamer_id IS NULL
        AND child.has_actual_input = TRUE
        AND BTRIM(COALESCE(child.host_name, '')) = BTRIM(COALESCE(parent.host_name, ''))
        AND (
          NULLIF(BTRIM(COALESCE(child.actual_context ->> 'host_name', '')), '') IS NULL
          OR BTRIM(child.actual_context ->> 'host_name') = BTRIM(parent.host_name)
        )
        AND (
          NULLIF(BTRIM(COALESCE(child.actual_streamer_name_snapshot, '')), '') IS NULL
          OR BTRIM(child.actual_streamer_name_snapshot) = BTRIM(parent.actual_streamer_name_snapshot)
          OR BTRIM(child.actual_streamer_name_snapshot) = BTRIM(parent.host_name)
        )
        AND EXISTS (
          SELECT 1
          FROM live_data_sheet_context_versions AS version
          WHERE version.live_data_sheet_id = child.id
            AND version.operation = 'actual_info_update'
            AND version.reason = '新增续播'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM live_data_sheet_context_versions AS version
          WHERE version.live_data_sheet_id = child.id
            AND NULLIF(BTRIM(COALESCE(version.after_snapshot ->> 'actual_streamer_id', '')), '') IS NOT NULL
        )
      FOR UPDATE OF child
    ),
    updated AS (
      UPDATE live_data_sheets AS child
      SET
        actual_streamer_id = candidates.inherited_streamer_id,
        actual_streamer_name_snapshot = candidates.inherited_streamer_name,
        updated_at = NOW(),
        revision = child.revision + 1
      FROM candidates
      WHERE child.id = candidates.id
      RETURNING child.*, candidates.previous_sheet
    )
    INSERT INTO live_data_sheet_context_versions (
      live_data_sheet_id, version_no, operation, reason,
      before_snapshot, after_snapshot
    )
    SELECT
      sheet.id,
      COALESCE((
        SELECT MAX(version.version_no)
        FROM live_data_sheet_context_versions AS version
        WHERE version.live_data_sheet_id = sheet.id
      ), 0) + 1,
      'migration_backfill',
      '由前序实际主播身份同步',
      jsonb_strip_nulls(jsonb_build_object(
        'room_id', sheet.previous_sheet -> 'room_id',
        'room_name', sheet.previous_sheet -> 'room_name',
        'host_name', sheet.previous_sheet -> 'host_name',
        'account_name', sheet.previous_sheet -> 'account_name',
        'operator_name', sheet.previous_sheet -> 'operator_name',
        'product_name', sheet.previous_sheet -> 'product_name',
        'start_minute', sheet.previous_sheet -> 'start_minute',
        'end_minute', sheet.previous_sheet -> 'end_minute',
        'actual_streamer_id', sheet.previous_sheet -> 'actual_streamer_id',
        'actual_streamer_name_snapshot', sheet.previous_sheet -> 'actual_streamer_name_snapshot',
        'actual_context', sheet.previous_sheet -> 'actual_context'
      )),
      jsonb_strip_nulls(jsonb_build_object(
        'room_id', sheet.room_id,
        'room_name', sheet.room_name,
        'host_name', sheet.host_name,
        'account_name', sheet.account_name,
        'operator_name', sheet.operator_name,
        'product_name', sheet.product_name,
        'start_minute', sheet.start_minute,
        'end_minute', sheet.end_minute,
        'actual_streamer_id', sheet.actual_streamer_id,
        'actual_streamer_name_snapshot', sheet.actual_streamer_name_snapshot,
        'actual_context', sheet.actual_context
      ))
    FROM updated AS sheet
  `,
  buildZeroDenominatorStateBackfill({
    sheetTable: "live_data_sheets",
    ownerColumn: "live_data_sheet_id",
    sheetMetricAssignments: "calculated_metrics = inserted.calculated_metrics, final_metrics = inserted.final_metrics",
    metrics: [
      { key: "revenuePerThousandViews", denominator: "cumulativeViewers", dependencyKeys: ["liveRevenue", "cumulativeViewers"] },
      { key: "gmvAverageOrderValue", denominator: "dealPeople", dependencyKeys: ["liveRevenue", "dealPeople"] },
      { key: "averageOrderValue", denominator: "dealPeople", dependencyKeys: ["netRevenue", "dealPeople"] },
      { key: "returnRate", denominator: "liveRevenue", dependencyKeys: ["refundAmount", "liveRevenue"] },
      { key: "viewConversionRate", denominator: "cumulativeViewers", dependencyKeys: ["dealPeople", "cumulativeViewers"] },
      { key: "exposureEntryRate", denominator: "exposureCount", dependencyKeys: ["cumulativeViewers", "exposureCount"] },
      { key: "paymentRoi", denominator: "qianchuanSpend", dependencyKeys: ["liveRevenue", "qianchuanSpend"] },
      { key: "netRevenueRoi", denominator: "qianchuanSpend", dependencyKeys: ["netRevenue", "qianchuanSpend"] },
      { key: "costPerThousandExposure", denominator: "exposureCount", dependencyKeys: ["qianchuanSpend", "exposureCount"] },
    ],
  }),
  buildZeroDenominatorStateBackfill({
    sheetTable: "qianchuan_data_sheets",
    ownerColumn: "qianchuan_data_sheet_id",
    sheetMetricAssignments: "final_metrics = inserted.final_metrics",
    metrics: [
      { key: "qianchuanGpm", denominator: "qianchuanViewers", dependencyKeys: ["qianchuanGmv", "qianchuanViewers"] },
      { key: "qianchuanAverageOrderValue", denominator: "qianchuanTotalDealOrders", dependencyKeys: ["qianchuanGmv", "qianchuanTotalDealOrders"] },
      { key: "qianchuanNetAverageOrderValue", denominator: "qianchuanNetDealOrders", dependencyKeys: ["qianchuanNetRevenue", "qianchuanNetDealOrders"] },
      { key: "qianchuanPaymentRoi", denominator: "qianchuanSpend", dependencyKeys: ["qianchuanGmv", "qianchuanSpend"] },
      { key: "qianchuanCostPerThousandExposure", denominator: "qianchuanExposureCount", dependencyKeys: ["qianchuanSpend", "qianchuanExposureCount"] },
      { key: "qianchuanNetRevenueRoi", denominator: "qianchuanSpend", dependencyKeys: ["qianchuanNetRevenue", "qianchuanSpend"] },
      { key: "qianchuanTotalOrderCost", denominator: "qianchuanTotalDealOrders", dependencyKeys: ["qianchuanSpend", "qianchuanTotalDealOrders"] },
      { key: "qianchuanNetOrderCost", denominator: "qianchuanNetDealOrders", dependencyKeys: ["qianchuanSpend", "qianchuanNetDealOrders"] },
      { key: "qianchuanRefundRate1h", denominator: "qianchuanGmv", dependencyKeys: ["qianchuanRefundAmount1h", "qianchuanGmv"] },
      { key: "qianchuanLiveRefundRate", denominator: "qianchuanGmv", dependencyKeys: ["qianchuanLiveRefundAmount", "qianchuanGmv"] },
      { key: "qianchuanExposureViewRate", denominator: "qianchuanExposureCount", dependencyKeys: ["qianchuanViewers", "qianchuanExposureCount"] },
      { key: "qianchuanViewConversionRate", denominator: "qianchuanViewers", dependencyKeys: ["qianchuanTotalDealOrders", "qianchuanViewers"] },
      { key: "qianchuanProductClickRate", denominator: "qianchuanProductExposure", dependencyKeys: ["qianchuanProductClicks", "qianchuanProductExposure"] },
      { key: "qianchuanFanConversionRate", denominator: "qianchuanViewers", dependencyKeys: ["qianchuanNewFans", "qianchuanViewers"] },
      { key: "qianchuanShareRate", denominator: "qianchuanViewers", dependencyKeys: ["qianchuanShares", "qianchuanViewers"] },
      { key: "qianchuanNetRevenueSettlementRate", denominator: "qianchuanGmv", dependencyKeys: ["qianchuanNetRevenue", "qianchuanGmv"] },
      { key: "qianchuanNetOrderSettlementRate", denominator: "qianchuanTotalDealOrders", dependencyKeys: ["qianchuanNetDealOrders", "qianchuanTotalDealOrders"] },
    ],
  }),
  `
    CREATE TABLE IF NOT EXISTS qianchuan_live_sheet_link_versions (
      id BIGSERIAL PRIMARY KEY,
      qianchuan_data_sheet_id BIGINT NOT NULL
        REFERENCES qianchuan_data_sheets(id) ON DELETE CASCADE,
      previous_live_data_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE SET NULL,
      next_live_data_sheet_id BIGINT
        REFERENCES live_data_sheets(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      actor_id TEXT,
      actor_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS qianchuan_live_sheet_link_versions_sheet_idx
    ON qianchuan_live_sheet_link_versions (qianchuan_data_sheet_id, id DESC)
  `,
  `
    INSERT INTO qianchuan_live_sheet_link_versions (
      qianchuan_data_sheet_id, previous_live_data_sheet_id,
      next_live_data_sheet_id, reason, created_at
    )
    SELECT
      sheet.id,
      NULL,
      sheet.live_data_sheet_id,
      '现有关联基线',
      sheet.updated_at
    FROM qianchuan_data_sheets AS sheet
    WHERE sheet.live_data_sheet_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM qianchuan_live_sheet_link_versions AS version
        WHERE version.qianchuan_data_sheet_id = sheet.id
      )
  `,
];

const SHEET_DAY_PROJECTION_MIGRATIONS = [
  `
    ALTER TABLE schedule_projection_tasks
      ADD COLUMN IF NOT EXISTS last_error_code TEXT,
      ADD COLUMN IF NOT EXISTS last_error_details JSONB
  `,
  `
    ALTER TABLE schedule_projection_tasks
      DROP CONSTRAINT IF EXISTS schedule_projection_tasks_projection_type_check
  `,
  `
    INSERT INTO schedule_projection_tasks (
      business_date, projection_type, generation, status,
      attempt_count, last_error, last_error_code, last_error_details,
      next_attempt_at, claim_token, lease_until
    )
    SELECT
      legacy.business_date,
      'data_sheets',
      MAX(legacy.generation) + 1,
      'pending',
      0,
      NULL,
      NULL,
      NULL,
      NULL,
      NULL,
      NULL
    FROM schedule_projection_tasks AS legacy
    WHERE legacy.projection_type IN ('live', 'qianchuan')
      AND NOT EXISTS (
        SELECT 1
        FROM schedule_projection_tasks AS current
        WHERE current.business_date = legacy.business_date
          AND current.projection_type = 'data_sheets'
      )
    GROUP BY legacy.business_date
  `,
  `
    DELETE FROM schedule_projection_tasks
    WHERE projection_type IN ('live', 'qianchuan')
  `,
  `
    ALTER TABLE schedule_projection_tasks
      ADD CONSTRAINT schedule_projection_tasks_projection_type_check
      CHECK (projection_type = 'data_sheets')
  `,
  `
    ALTER TABLE schedule_projection_tasks
      DROP CONSTRAINT IF EXISTS schedule_projection_tasks_status_check,
      ADD CONSTRAINT schedule_projection_tasks_status_check
      CHECK (status IN ('pending', 'claimed', 'succeeded', 'retrying', 'failed', 'blocked'))
  `,
];

// 对比页账号身份独立于展示名称。初始迁移只为已记录直播数据建立显式别名；
// 千川比较通过 live_data_sheet_id 继承该身份，绝不按名称在两个来源之间猜测合并。
const COMPARISON_ACCOUNT_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS comparison_accounts (
      id BIGSERIAL PRIMARY KEY,
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      primary_alias_key TEXT NOT NULL,
      primary_display_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (room_id, primary_alias_key)
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS comparison_account_aliases (
      account_id BIGINT NOT NULL
        REFERENCES comparison_accounts(id) ON DELETE RESTRICT,
      room_id SMALLINT NOT NULL
        REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
      source TEXT NOT NULL CHECK (source IN ('live', 'qianchuan')),
      alias_key TEXT NOT NULL,
      alias_display_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (room_id, source, alias_key),
      UNIQUE (account_id, room_id, source, alias_key)
    )
  `,
  `
    INSERT INTO comparison_accounts (
      room_id, primary_alias_key, primary_display_name
    )
    SELECT DISTINCT
      sheet.room_id,
      LOWER(BTRIM(sheet.account_name)) AS primary_alias_key,
      BTRIM(sheet.account_name) AS primary_display_name
    FROM live_data_sheets AS sheet
    WHERE sheet.room_id IS NOT NULL
      AND BTRIM(COALESCE(sheet.account_name, '')) <> ''
    ON CONFLICT (room_id, primary_alias_key) DO NOTHING
  `,
  `
    INSERT INTO comparison_account_aliases (
      account_id, room_id, source, alias_key, alias_display_name
    )
    SELECT
      account.id,
      account.room_id,
      'live',
      account.primary_alias_key,
      account.primary_display_name
    FROM comparison_accounts AS account
    ON CONFLICT (room_id, source, alias_key) DO NOTHING
  `,
  `
    CREATE OR REPLACE FUNCTION ensure_live_comparison_account_alias()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $function$
    DECLARE
      normalized_alias TEXT;
      comparison_account_id BIGINT;
    BEGIN
      IF NEW.room_id IS NULL OR BTRIM(COALESCE(NEW.account_name, '')) = '' THEN
        RETURN NEW;
      END IF;
      normalized_alias := LOWER(BTRIM(NEW.account_name));
      INSERT INTO comparison_accounts (
        room_id, primary_alias_key, primary_display_name
      ) VALUES (
        NEW.room_id, normalized_alias, BTRIM(NEW.account_name)
      )
      ON CONFLICT (room_id, primary_alias_key)
      DO UPDATE SET updated_at = NOW()
      RETURNING id INTO comparison_account_id;

      INSERT INTO comparison_account_aliases (
        account_id, room_id, source, alias_key, alias_display_name
      ) VALUES (
        comparison_account_id, NEW.room_id, 'live', normalized_alias, BTRIM(NEW.account_name)
      )
      ON CONFLICT (room_id, source, alias_key)
      DO NOTHING;
      RETURN NEW;
    END
    $function$
  `,
  `
    DROP TRIGGER IF EXISTS live_data_sheets_comparison_account_alias ON live_data_sheets
  `,
  `
    CREATE TRIGGER live_data_sheets_comparison_account_alias
    BEFORE INSERT OR UPDATE OF room_id, account_name
    ON live_data_sheets
    FOR EACH ROW
    EXECUTE FUNCTION ensure_live_comparison_account_alias()
  `,
  `
    CREATE INDEX IF NOT EXISTS comparison_account_aliases_account_idx
    ON comparison_account_aliases (account_id, room_id, source)
  `,
  `
    ALTER TABLE comparison_accounts
      ADD COLUMN IF NOT EXISTS live_account_id BIGINT
        REFERENCES live_accounts(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS merged_into_account_id BIGINT
        REFERENCES comparison_accounts(id) ON DELETE RESTRICT
  `,
  `
    DO $block$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'comparison_accounts_merged_into_account_check'
      ) THEN
        ALTER TABLE comparison_accounts
          ADD CONSTRAINT comparison_accounts_merged_into_account_check
          CHECK (
            merged_into_account_id IS NULL
            OR merged_into_account_id <> id
          );
      END IF;
    END
    $block$
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS live_accounts_active_normalized_name_uidx
    ON live_accounts (normalized_name)
    WHERE merged_into_account_id IS NULL
  `,
  `
    UPDATE comparison_accounts AS comparison
    SET live_account_id = account.id, updated_at = NOW()
    FROM schedule_room_accounts AS room_account
    JOIN live_accounts AS account ON account.id = room_account.account_id
    WHERE comparison.room_id = room_account.room_id
      AND comparison.primary_alias_key = account.normalized_name
      AND comparison.live_account_id IS NULL
      AND comparison.merged_into_account_id IS NULL
      AND account.status = 'confirmed'
      AND account.merged_into_account_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM comparison_accounts AS canonical
        WHERE canonical.room_id = comparison.room_id
          AND canonical.live_account_id = account.id
          AND canonical.merged_into_account_id IS NULL
      )
  `,
  `
    INSERT INTO comparison_accounts (
      room_id, primary_alias_key, primary_display_name, live_account_id
    )
    SELECT
      room_account.room_id,
      account.normalized_name,
      account.display_name,
      account.id
    FROM schedule_room_accounts AS room_account
    JOIN live_accounts AS account ON account.id = room_account.account_id
    WHERE account.status = 'confirmed'
      AND account.merged_into_account_id IS NULL
      -- A renamed account can already have a canonical row under its old name.
      -- Stable identity wins over the legacy name-based bootstrap key.
      AND NOT EXISTS (
        SELECT 1 FROM comparison_accounts AS canonical
        WHERE canonical.room_id = room_account.room_id
          AND canonical.live_account_id = account.id
          AND canonical.merged_into_account_id IS NULL
      )
    ON CONFLICT (room_id, primary_alias_key)
    DO UPDATE SET
      live_account_id = COALESCE(
        comparison_accounts.live_account_id,
        EXCLUDED.live_account_id
      ),
      updated_at = NOW()
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS comparison_accounts_active_room_live_account_uidx
    ON comparison_accounts (room_id, live_account_id)
    WHERE live_account_id IS NOT NULL
      AND merged_into_account_id IS NULL
  `,
  `
    WITH identity_mapping (room_id, legacy_alias_key, live_account_id) AS (
      VALUES
        (1::smallint, '大号'::text, 1::bigint),
        (1::smallint, '小号'::text, 2::bigint),
        (1::smallint, '小小号'::text, 3::bigint),
        (2::smallint, '大号'::text, 6::bigint),
        (2::smallint, '小号'::text, 7::bigint),
        (2::smallint, '小小号'::text, 8::bigint),
        (3::smallint, '大号'::text, 1::bigint),
        (3::smallint, '小号'::text, 2::bigint),
        (3::smallint, '小小号'::text, 3::bigint)
    )
    UPDATE comparison_account_aliases AS alias
    SET account_id = canonical.id, updated_at = NOW()
    FROM identity_mapping AS mapping
    JOIN comparison_accounts AS canonical
      ON canonical.room_id = mapping.room_id
     AND canonical.live_account_id = mapping.live_account_id
     AND canonical.merged_into_account_id IS NULL
    WHERE alias.room_id = mapping.room_id
      AND alias.source = 'live'
      AND alias.alias_key = mapping.legacy_alias_key
      AND alias.account_id <> canonical.id
  `,
  `
    WITH identity_mapping (room_id, legacy_alias_key, live_account_id) AS (
      VALUES
        (1::smallint, '大号'::text, 1::bigint),
        (1::smallint, '小号'::text, 2::bigint),
        (1::smallint, '小小号'::text, 3::bigint),
        (2::smallint, '大号'::text, 6::bigint),
        (2::smallint, '小号'::text, 7::bigint),
        (2::smallint, '小小号'::text, 8::bigint),
        (3::smallint, '大号'::text, 1::bigint),
        (3::smallint, '小号'::text, 2::bigint),
        (3::smallint, '小小号'::text, 3::bigint)
    )
    UPDATE comparison_accounts AS legacy
    SET merged_into_account_id = canonical.id, updated_at = NOW()
    FROM identity_mapping AS mapping
    JOIN comparison_accounts AS canonical
      ON canonical.room_id = mapping.room_id
     AND canonical.live_account_id = mapping.live_account_id
     AND canonical.merged_into_account_id IS NULL
    WHERE legacy.room_id = mapping.room_id
      AND legacy.primary_alias_key = mapping.legacy_alias_key
      AND legacy.id <> canonical.id
      AND legacy.merged_into_account_id IS NULL
  `,
  `
    CREATE OR REPLACE FUNCTION ensure_live_comparison_account_alias()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $function$
    DECLARE
      normalized_alias TEXT;
      comparison_account_id BIGINT;
      matched_live_account_id BIGINT;
    BEGIN
      IF NEW.room_id IS NULL OR BTRIM(COALESCE(NEW.account_name, '')) = '' THEN
        RETURN NEW;
      END IF;

      normalized_alias := LOWER(BTRIM(NEW.account_name));
      SELECT alias.account_id
      INTO comparison_account_id
      FROM comparison_account_aliases AS alias
      JOIN comparison_accounts AS comparison
        ON comparison.id = alias.account_id
      WHERE alias.room_id = NEW.room_id
        AND alias.source = 'live'
        AND alias.alias_key = normalized_alias
        AND comparison.merged_into_account_id IS NULL
      LIMIT 1;

      IF comparison_account_id IS NULL THEN
        SELECT account.id
        INTO matched_live_account_id
        FROM schedule_room_accounts AS room_account
        JOIN live_accounts AS account ON account.id = room_account.account_id
        WHERE room_account.room_id = NEW.room_id
          AND account.status = 'confirmed'
          AND account.merged_into_account_id IS NULL
          AND account.normalized_name = normalized_alias
        ORDER BY account.id
        LIMIT 1;

        SELECT comparison.id INTO comparison_account_id
        FROM comparison_accounts AS comparison
        WHERE comparison.room_id = NEW.room_id
          AND comparison.live_account_id = matched_live_account_id
          AND comparison.merged_into_account_id IS NULL;

        IF comparison_account_id IS NULL THEN
          INSERT INTO comparison_accounts (
            room_id, primary_alias_key, primary_display_name, live_account_id
          ) VALUES (
            NEW.room_id,
            normalized_alias,
            BTRIM(NEW.account_name),
            matched_live_account_id
          )
          ON CONFLICT (room_id, primary_alias_key)
          DO UPDATE SET
            live_account_id = COALESCE(
              comparison_accounts.live_account_id,
              EXCLUDED.live_account_id
            ),
            updated_at = NOW()
          RETURNING id INTO comparison_account_id;
        END IF;

        INSERT INTO comparison_account_aliases (
          account_id, room_id, source, alias_key, alias_display_name
        ) VALUES (
          comparison_account_id, NEW.room_id, 'live', normalized_alias, BTRIM(NEW.account_name)
        )
        ON CONFLICT (room_id, source, alias_key)
        DO UPDATE SET
          account_id = EXCLUDED.account_id,
          alias_display_name = EXCLUDED.alias_display_name,
          updated_at = NOW();
      END IF;

      RETURN NEW;
    END
    $function$
  `,
];

const ACCOUNT_PRODUCT_PERIOD_MIGRATIONS = [
  `
    CREATE TABLE IF NOT EXISTS operating_products (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL CHECK (
        char_length(name) BETWEEN 1 AND 30 AND name !~ '^[[:space:]]|[[:space:]]$'
      ),
      normalized_name TEXT GENERATED ALWAYS AS (LOWER(BTRIM(name))) STORED,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT operating_products_name_unique UNIQUE (normalized_name)
    )
  `,
  `
    ALTER TABLE live_accounts ADD COLUMN IF NOT EXISTS product_period_revision
      BIGINT NOT NULL DEFAULT 0 CHECK (product_period_revision >= 0)
  `,
  `
    CREATE TABLE IF NOT EXISTS account_product_periods (
      account_id BIGINT NOT NULL REFERENCES live_accounts(id) ON DELETE RESTRICT,
      product_id BIGINT NOT NULL REFERENCES operating_products(id) ON DELETE RESTRICT,
      start_date DATE NOT NULL CHECK (start_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
      end_date DATE CHECK (end_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
      PRIMARY KEY (account_id, start_date),
      CONSTRAINT account_product_period_dates_check CHECK (end_date IS NULL OR end_date >= start_date),
      CONSTRAINT account_product_period_no_overlap EXCLUDE USING gist
        (account_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS account_product_period_changes (
      operation_id UUID PRIMARY KEY,
      account_id BIGINT NOT NULL REFERENCES live_accounts(id) ON DELETE RESTRICT,
      request_payload JSONB NOT NULL CHECK (jsonb_typeof(request_payload) = 'object'),
      before_revision BIGINT NOT NULL CHECK (before_revision >= 0),
      after_revision BIGINT NOT NULL CHECK (after_revision = before_revision + 1),
      before_periods JSONB NOT NULL CHECK (jsonb_typeof(before_periods) = 'array'),
      after_periods JSONB NOT NULL CHECK (jsonb_typeof(after_periods) = 'array'),
      result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (account_id, after_revision)
    )
  `,
];

// Additive foundation only. Existing targets are never matched by name here.
const COMPETITOR_PROFILE_METADATA_MIGRATIONS = [
  `ALTER TABLE competitor_profiles
     ADD COLUMN IF NOT EXISTS metadata_revision BIGINT NOT NULL DEFAULT 0
       CHECK (metadata_revision >= 0)`,
  `ALTER TABLE competitor_watch_targets
     ADD COLUMN IF NOT EXISTS confirmed_profile_uid TEXT
       REFERENCES competitor_profiles(uid) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS competitor_watch_targets_confirmed_profile_idx
     ON competitor_watch_targets (confirmed_profile_uid)
     WHERE confirmed_profile_uid IS NOT NULL`,
];

const COMPETITOR_PROFILE_CONFIRMATION_MIGRATIONS = [
  `ALTER TABLE competitor_identity_lookups
     ADD COLUMN IF NOT EXISTS watch_target_id BIGINT REFERENCES competitor_watch_targets(id),
     ADD COLUMN IF NOT EXISTS confirmed_profile JSONB,
     ADD COLUMN IF NOT EXISTS profile_save_receipt JSONB`,
  `ALTER TABLE competitor_identity_lookups
     ADD COLUMN IF NOT EXISTS expected_profile_identity JSONB`,
];

const COMPETITOR_AVATAR_STORAGE_MIGRATIONS = [
  `ALTER TABLE competitor_profiles
     ADD COLUMN IF NOT EXISTS avatar_object_key TEXT,
     ADD COLUMN IF NOT EXISTS avatar_content_type TEXT`,
];

// Snapshot attribution: no backfill or cascading dependency on the employee row.
const COLLABORATION_EMPLOYEE_AUDIT_MIGRATIONS = [
  `ALTER TABLE collaboration_audit
     ADD COLUMN IF NOT EXISTS employee_user_id BIGINT CHECK (employee_user_id > 0),
     ADD COLUMN IF NOT EXISTS employee_name TEXT CHECK (char_length(employee_name) <= 200)`,
];

const SHEET_SCREENSHOT_BACKUP_MIGRATIONS = [
  // A saved original can be recognized repeatedly. Keep each preview ID and its
  // candidate references intact; do not upsert/overwrite the previous result.
  `ALTER TABLE sheet_ocr_previews
     DROP CONSTRAINT IF EXISTS sheet_ocr_previews_sheet_type_snapshot_id_key`,
  `ALTER TABLE snapshots DROP CONSTRAINT IF EXISTS snapshots_status_check;
   ALTER TABLE snapshots ADD CONSTRAINT snapshots_status_check
     CHECK (status IN ('success', 'failed', 'stored'))`,
  `ALTER TABLE snapshots
     ADD COLUMN IF NOT EXISTS backup_request_id UUID,
     ADD COLUMN IF NOT EXISTS content_sha256 TEXT`,
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'snapshots'::regclass AND conname = 'snapshots_backup_request_check') THEN
       ALTER TABLE snapshots ADD CONSTRAINT snapshots_backup_request_check CHECK (
         backup_request_id IS NULL OR (
           content_sha256 IS NOT NULL AND content_sha256 ~ '^[a-f0-9]{64}$'
           AND num_nonnulls(live_data_sheet_id, qianchuan_data_sheet_id) <= 1
         )
       );
     END IF;
   END $$`,
  `CREATE UNIQUE INDEX IF NOT EXISTS snapshots_live_backup_request_idx
     ON snapshots (live_data_sheet_id, backup_request_id) WHERE backup_request_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS snapshots_qianchuan_backup_request_idx
     ON snapshots (qianchuan_data_sheet_id, backup_request_id) WHERE backup_request_id IS NOT NULL`,
];

const SHEET_SCREENSHOT_DELETE_MIGRATIONS = [
  `ALTER TABLE snapshots ADD COLUMN IF NOT EXISTS deletion_started_at TIMESTAMPTZ`,
  // Not a recycle bin: no original bytes or restoration capability.
  // No FK: the key must outlive the permanently removed snapshot row.
  `CREATE TABLE IF NOT EXISTS snapshot_deletion_keys (
     snapshot_id BIGINT PRIMARY KEY, image_object_key TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS snapshot_deletion_keys_object_idx ON snapshot_deletion_keys(image_object_key)`,
  `ALTER TABLE snapshot_deletion_keys ADD COLUMN IF NOT EXISTS sheet_type TEXT`,
  `ALTER TABLE snapshot_deletion_keys ADD COLUMN IF NOT EXISTS sheet_id BIGINT`,
  `ALTER TABLE snapshot_deletion_keys ADD COLUMN IF NOT EXISTS backup_request_id UUID`,
  `CREATE UNIQUE INDEX IF NOT EXISTS snapshot_deletion_keys_request_idx
     ON snapshot_deletion_keys(sheet_type,sheet_id,backup_request_id) WHERE backup_request_id IS NOT NULL`,
  `INSERT INTO snapshot_deletion_keys(snapshot_id,image_object_key,sheet_type,sheet_id,backup_request_id)
     SELECT id,image_object_key,
       CASE WHEN live_data_sheet_id IS NOT NULL THEN 'live' ELSE 'qianchuan' END,
       COALESCE(live_data_sheet_id,qianchuan_data_sheet_id),backup_request_id
     FROM snapshots WHERE deletion_started_at IS NOT NULL
     ON CONFLICT(snapshot_id) DO UPDATE SET
       sheet_type=COALESCE(snapshot_deletion_keys.sheet_type,EXCLUDED.sheet_type),
       sheet_id=COALESCE(snapshot_deletion_keys.sheet_id,EXCLUDED.sheet_id),
       backup_request_id=COALESCE(snapshot_deletion_keys.backup_request_id,EXCLUDED.backup_request_id)`,
  `CREATE OR REPLACE FUNCTION snapshot_evidence_references(items JSONB, snapshot_key BIGINT, object_key TEXT)
   RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
     SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(items)='array' THEN items ELSE '[]'::jsonb END) AS item
       WHERE ltrim(btrim(COALESCE(NULLIF(item->>'snapshotId',''),item->>'snapshot_id')),'0')=snapshot_key::text
          OR btrim(COALESCE(NULLIF(item->>'objectKey',''),item->>'object_key'))=object_key)
   $$`,
  `CREATE OR REPLACE FUNCTION protect_snapshot_input_evidence() RETURNS trigger AS $$
   DECLARE item JSONB; snapshot_key TEXT; object_key TEXT; original RECORD; id_found BOOLEAN;
   BEGIN
     FOR item IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.evidence)='array' THEN NEW.evidence ELSE '[]'::jsonb END)
     LOOP
       snapshot_key := NULLIF(ltrim(btrim(COALESCE(NULLIF(item->>'snapshotId',''),item->>'snapshot_id')),'0'),'');
       object_key := NULLIF(btrim(COALESCE(NULLIF(item->>'objectKey',''),item->>'object_key')),'');
       IF snapshot_key IS NULL AND object_key IS NULL THEN CONTINUE; END IF;
       id_found := FALSE;
       -- Lock every matching original, even if evidence also carries inline data.
       -- A reference that wins the lock prevents deletion's FOR UPDATE NOWAIT.
       FOR original IN SELECT id,deletion_started_at FROM snapshots
         WHERE id::text=snapshot_key OR image_object_key=object_key ORDER BY id FOR SHARE
       LOOP
         IF original.deletion_started_at IS NOT NULL THEN
           RAISE EXCEPTION 'SNAPSHOT_DELETE_PENDING' USING ERRCODE='23514';
         END IF;
         IF original.id::text=snapshot_key THEN id_found := TRUE; END IF;
       END LOOP;
       IF (snapshot_key IS NOT NULL AND NOT id_found) OR EXISTS(
         SELECT 1 FROM snapshot_deletion_keys WHERE snapshot_id::text=snapshot_key OR image_object_key=object_key
       ) THEN
         RAISE EXCEPTION 'SNAPSHOT_EVIDENCE_UNAVAILABLE' USING ERRCODE='23503';
       END IF;
       -- Unknown independent object keys still use the existing adoption-time
       -- storage verifier. Only keys known to be deleted are rejected here.
     END LOOP;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  `DROP TRIGGER IF EXISTS protect_snapshot_input_evidence ON sheet_input_versions`,
  `CREATE TRIGGER protect_snapshot_input_evidence BEFORE INSERT OR UPDATE OF evidence
     ON sheet_input_versions FOR EACH ROW EXECUTE FUNCTION protect_snapshot_input_evidence()`,
  // FOR SHARE conflicts with the deletion transaction's FOR UPDATE lock. Every
  // persisted reference, including legacy current_snapshot_id writes, participates.
  `CREATE OR REPLACE FUNCTION protect_snapshot_deletion_reference() RETURNS trigger AS $$
   DECLARE snapshot_key BIGINT; deleting TIMESTAMPTZ;
   BEGIN
     snapshot_key := (to_jsonb(NEW)->>TG_ARGV[0])::bigint;
     IF snapshot_key IS NULL THEN RETURN NEW; END IF;
     SELECT deletion_started_at INTO deleting FROM snapshots WHERE id=snapshot_key FOR SHARE;
     IF NOT FOUND THEN RAISE EXCEPTION 'SNAPSHOT_EVIDENCE_UNAVAILABLE' USING ERRCODE='23503'; END IF;
     IF deleting IS NOT NULL THEN RAISE EXCEPTION 'SNAPSHOT_DELETE_PENDING' USING ERRCODE='23514'; END IF;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  ...[
    ['live_data_sheets', 'current_snapshot_id'],
    ['qianchuan_data_sheets', 'current_snapshot_id'],
    ['sheet_metric_versions', 'snapshot_id'],
    ['sheet_ocr_previews', 'snapshot_id'],
  ].flatMap(([table, column]) => [
    `DROP TRIGGER IF EXISTS protect_snapshot_deletion ON ${table}`,
    `CREATE TRIGGER protect_snapshot_deletion BEFORE INSERT OR UPDATE OF ${column}
       ON ${table} FOR EACH ROW EXECUTE FUNCTION protect_snapshot_deletion_reference('${column}')`,
  ]),
];

const MIGRATION_GROUPS = [
  { name: "snapshots", migrations: SNAPSHOT_MIGRATIONS },
  { name: "schedule", migrations: SCHEDULE_MIGRATIONS },
  { name: "schedule_configuration", migrations: SCHEDULE_CONFIGURATION_MIGRATIONS },
  { name: "live_data", migrations: LIVE_DATA_MIGRATIONS },
  { name: "daily_handoffs", migrations: DAILY_HANDOFF_MIGRATIONS },
  { name: "qianchuan_data", migrations: QIANCHUAN_DATA_MIGRATIONS },
  { name: "qianchuan_materials", migrations: QIANCHUAN_MATERIAL_MIGRATIONS },
  { name: "capture", migrations: CAPTURE_MIGRATIONS },
  { name: "browser_sessions", migrations: BROWSER_SESSION_MIGRATIONS },
  { name: "account_target_connections", migrations: ACCOUNT_TARGET_CONNECTION_MIGRATIONS },
  { name: "connection_identity", migrations: CONNECTION_IDENTITY_MIGRATIONS },
  { name: "multi_session_capture", migrations: MULTI_SESSION_CAPTURE_MIGRATIONS },
  { name: "competitors", migrations: COMPETITOR_MIGRATIONS },
  { name: "collaboration", migrations: COLLABORATION_MIGRATIONS },
  { name: "quick_replies", migrations: QUICK_REPLY_MIGRATIONS },
  { name: "sheet_lifecycle", migrations: SHEET_LIFECYCLE_MIGRATIONS },
  { name: "live_account_intervals", migrations: LIVE_ACCOUNT_INTERVAL_MIGRATIONS },
  { name: "sheet_input_versioning", migrations: SHEET_INPUT_VERSIONING_MIGRATIONS },
  { name: "plugin_capture_lifecycle", migrations: PLUGIN_CAPTURE_LIFECYCLE_MIGRATIONS },
  { name: "actual_data_sheet_foundation", migrations: ACTUAL_DATA_SHEET_FOUNDATION_MIGRATIONS },
  { name: "sheet_day_projection", migrations: SHEET_DAY_PROJECTION_MIGRATIONS },
  { name: "comparison_accounts", migrations: COMPARISON_ACCOUNT_MIGRATIONS },
  { name: "account_product_periods", migrations: ACCOUNT_PRODUCT_PERIOD_MIGRATIONS },
  { name: "schedule_sheet_sync", migrations: SCHEDULE_SHEET_SYNC_MIGRATIONS },
  { name: "competitor_profile_metadata", migrations: COMPETITOR_PROFILE_METADATA_MIGRATIONS },
  { name: "competitor_profile_confirmation", migrations: COMPETITOR_PROFILE_CONFIRMATION_MIGRATIONS },
  { name: "competitor_avatar_storage", migrations: COMPETITOR_AVATAR_STORAGE_MIGRATIONS },
  { name: "employee_auth", migrations: EMPLOYEE_AUTH_MIGRATIONS },
  { name: "capture_executor_auth", migrations: CAPTURE_EXECUTOR_AUTH_MIGRATIONS },
  { name: "collaboration_employee_audit", migrations: COLLABORATION_EMPLOYEE_AUDIT_MIGRATIONS },
  { name: "sheet_screenshot_backup", migrations: SHEET_SCREENSHOT_BACKUP_MIGRATIONS },
  { name: "sheet_screenshot_delete", migrations: SHEET_SCREENSHOT_DELETE_MIGRATIONS },
  { name: "streamer_lifecycle", migrations: STREAMER_LIFECYCLE_MIGRATIONS },
];

const MIGRATIONS = flattenMigrationGroups(MIGRATION_GROUPS);

module.exports = {
  MIGRATION_GROUPS,
  MIGRATIONS,
  buildQuickRepliesSeedInsert,
};
