// Only a current, explicitly unverified summary is imported. Raw legacy fields
// remain in the audit snapshot; no past dates, stages or product ownership are inferred.
const STREAMER_LEGACY_IMPORT = `DO $legacy_import$
  DECLARE
    source schedule_streamers%ROWTYPE;
    parent_id BIGINT;
    stage_id BIGINT;
    period_state TEXT;
    current_stage TEXT;
    operation UUID;
    before_snapshot JSONB;
    after_snapshot JSONB;
  BEGIN
    -- Serialize this short startup write with both legacy and lifecycle writers.
    LOCK TABLE schedule_streamers, schedule_streamer_cooperation_periods,
      schedule_streamer_stage_periods, schedule_streamer_lifecycle_operations
      IN SHARE ROW EXCLUSIVE MODE;
    FOR source IN SELECT s.* FROM schedule_streamers s
      WHERE NOT EXISTS (SELECT 1 FROM schedule_streamer_cooperation_periods p WHERE p.streamer_id=s.id)
        AND NOT EXISTS (SELECT 1 FROM schedule_streamer_stage_periods p WHERE p.streamer_id=s.id)
        AND NOT EXISTS (SELECT 1 FROM schedule_streamer_lifecycle_operations o WHERE o.streamer_id=s.id)
      ORDER BY s.id FOR UPDATE OF s
    LOOP
      period_state := CASE WHEN source.is_active AND source.cooperation_status <> 'trial_abandoned'
        THEN 'open' ELSE 'closed' END;
      -- Same current-label normalization as serializeStreamer, not historical reconstruction.
      current_stage := CASE source.cooperation_status
        WHEN 'trial_converted_full_time' THEN 'full_time'
        WHEN 'trial_converted_part_time' THEN 'part_time'
        WHEN 'trial_abandoned' THEN 'trialing'
        ELSE source.cooperation_status END;
      before_snapshot := jsonb_build_object('streamer',to_jsonb(source),
        'cooperationPeriods','[]'::jsonb,'stagePeriods','[]'::jsonb);
      INSERT INTO schedule_streamer_cooperation_periods
        (streamer_id,start_date,end_date,state,legacy_unverified)
        VALUES (source.id,NULL,NULL,period_state,TRUE) RETURNING id INTO parent_id;
      INSERT INTO schedule_streamer_stage_periods
        (streamer_id,cooperation_id,stage,start_date,end_date,state,legacy_unverified)
        VALUES (source.id,parent_id,current_stage,NULL,NULL,period_state,TRUE) RETURNING id INTO stage_id;
      after_snapshot := jsonb_build_object('streamer',to_jsonb(source),
        'cooperationPeriods',jsonb_build_array(jsonb_build_object('id',parent_id,'streamerId',source.id,
          'startDate',NULL,'endDate',NULL,'state',period_state,'legacyUnverified',TRUE,'endType',NULL)),
        'stagePeriods',jsonb_build_array(jsonb_build_object('id',stage_id,'streamerId',source.id,
          'cooperationId',parent_id,'stage',current_stage,'startDate',NULL,'endDate',NULL,
          'state',period_state,'legacyUnverified',TRUE)));
      operation := gen_random_uuid();
      INSERT INTO schedule_streamer_lifecycle_operations
        (operation_id,streamer_id,action,request_payload,before_revision,after_revision,
          before_state,after_state,result,reason,actor)
        VALUES (operation,source.id,'legacy_import',
          jsonb_build_object('action','legacy_import','schemaVersion',1,'streamerId',source.id),
          source.revision,source.revision,before_snapshot,after_snapshot,
          jsonb_build_object('operationId',operation,'resultRevision',source.revision,'legacyUnverified',TRUE),
          '历史待核实：仅保留旧档案当前状态，期间日期未推算',jsonb_build_object('type','migration'));
    END LOOP;
  END $legacy_import$`;

// Startup is additive only; approved product mappings run explicitly, never here.
const STREAMER_LIFECYCLE_MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS schedule_streamer_products (
    streamer_id BIGINT NOT NULL REFERENCES schedule_streamers(id) ON DELETE RESTRICT,
    product_id BIGINT NOT NULL REFERENCES operating_products(id) ON DELETE RESTRICT,
    PRIMARY KEY (streamer_id, product_id)
  )`,
  `ALTER TABLE schedule_rooms ADD COLUMN IF NOT EXISTS product_id BIGINT
    REFERENCES operating_products(id) ON DELETE RESTRICT`,
  `CREATE TABLE IF NOT EXISTS schedule_streamer_product_mapping_runs (
    operation_id UUID PRIMARY KEY,
    manifest_hash TEXT NOT NULL CHECK (manifest_hash ~ '^[a-f0-9]{64}$'),
    source_snapshot JSONB NOT NULL,
    result JSONB NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS schedule_streamer_product_mapping_once
    ON schedule_streamer_product_mapping_runs ((TRUE))`,
  `CREATE TABLE IF NOT EXISTS schedule_streamer_cooperation_periods (
    id BIGSERIAL PRIMARY KEY,
    streamer_id BIGINT NOT NULL REFERENCES schedule_streamers(id) ON DELETE RESTRICT,
    start_date DATE,
    end_date DATE,
    state TEXT NOT NULL CHECK (state IN ('open', 'closed')),
    legacy_unverified BOOLEAN NOT NULL DEFAULT FALSE,
    end_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, streamer_id),
    CHECK (start_date IS NULL OR start_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    CHECK (end_date IS NULL OR end_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
    CHECK (state <> 'open' OR end_date IS NULL),
    CHECK (legacy_unverified OR (start_date IS NOT NULL AND (state = 'open' OR end_date IS NOT NULL))),
    CONSTRAINT streamer_cooperation_dates_excl EXCLUDE USING gist
      (streamer_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
      WHERE (start_date IS NOT NULL AND (state = 'open' OR end_date IS NOT NULL))
      DEFERRABLE INITIALLY IMMEDIATE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS streamer_cooperation_one_open
    ON schedule_streamer_cooperation_periods (streamer_id) WHERE state = 'open'`,
  `CREATE TABLE IF NOT EXISTS schedule_streamer_stage_periods (
    id BIGSERIAL PRIMARY KEY,
    cooperation_id BIGINT NOT NULL,
    streamer_id BIGINT NOT NULL REFERENCES schedule_streamers(id) ON DELETE RESTRICT,
    stage TEXT CHECK (stage IN ('trialing', 'full_time', 'part_time')),
    start_date DATE,
    end_date DATE,
    state TEXT NOT NULL CHECK (state IN ('open', 'closed')),
    legacy_unverified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (cooperation_id, streamer_id)
      REFERENCES schedule_streamer_cooperation_periods(id, streamer_id) ON DELETE RESTRICT,
    CHECK (start_date IS NULL OR start_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    CHECK (end_date IS NULL OR end_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
    CHECK (state <> 'open' OR end_date IS NULL),
    CHECK (legacy_unverified OR (stage IS NOT NULL AND start_date IS NOT NULL AND
      (state = 'open' OR end_date IS NOT NULL))),
    CONSTRAINT streamer_stage_dates_excl EXCLUDE USING gist
      (cooperation_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
      WHERE (start_date IS NOT NULL AND (state = 'open' OR end_date IS NOT NULL))
      DEFERRABLE INITIALLY IMMEDIATE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS streamer_stage_one_open
    ON schedule_streamer_stage_periods (cooperation_id) WHERE state = 'open'`,
  `CREATE TABLE IF NOT EXISTS schedule_streamer_lifecycle_operations (
    operation_id UUID PRIMARY KEY,
    streamer_id BIGINT NOT NULL REFERENCES schedule_streamers(id) ON DELETE RESTRICT,
    action TEXT NOT NULL CHECK (action IN ('create', 'change_stage', 'end_cooperation',
      'resume_cooperation', 'correct_history', 'undo_archive', 'legacy_import')),
    request_payload JSONB NOT NULL,
    before_revision BIGINT NOT NULL CHECK (before_revision >= 0),
    after_revision BIGINT NOT NULL CHECK (after_revision >= 1),
    before_state JSONB NOT NULL,
    after_state JSONB NOT NULL,
    result JSONB NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    actor JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (streamer_id, after_revision),
    CHECK ((action = 'legacy_import' AND before_revision = after_revision) OR
      (action <> 'legacy_import' AND after_revision = before_revision + 1))
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS streamer_lifecycle_legacy_import_once
    ON schedule_streamer_lifecycle_operations (streamer_id) WHERE action = 'legacy_import'`,
  `DO $migration$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid='schedule_streamers'::regclass AND conname='schedule_streamers_room_ids_product_check') THEN
        ALTER TABLE schedule_streamers DROP CONSTRAINT IF EXISTS schedule_streamers_room_ids_check;
        ALTER TABLE schedule_streamers ADD CONSTRAINT schedule_streamers_room_ids_product_check CHECK (
          cardinality(room_ids) BETWEEN 0 AND 5
          AND room_ids <@ ARRAY[1,2,3,4,5]::SMALLINT[]
          AND array_position(room_ids, NULL::SMALLINT) IS NULL
          AND COALESCE(array_length(array_positions(room_ids,1::SMALLINT),1),0) <= 1
          AND COALESCE(array_length(array_positions(room_ids,2::SMALLINT),1),0) <= 1
          AND COALESCE(array_length(array_positions(room_ids,3::SMALLINT),1),0) <= 1
          AND COALESCE(array_length(array_positions(room_ids,4::SMALLINT),1),0) <= 1
          AND COALESCE(array_length(array_positions(room_ids,5::SMALLINT),1),0) <= 1
        );
      END IF;
    END $migration$`,
  STREAMER_LEGACY_IMPORT,
];

module.exports = { STREAMER_LIFECYCLE_MIGRATIONS, STREAMER_LEGACY_IMPORT };
