const SCHEDULE_SHEET_SYNC_MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS schedule_sheet_sync_targets (
    room_id SMALLINT NOT NULL REFERENCES schedule_rooms(slot_index) ON DELETE RESTRICT,
    product_id BIGINT NOT NULL REFERENCES operating_products(id) ON DELETE RESTRICT,
    month TEXT NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND left(month,4) <> '0000'),
    spreadsheet_token TEXT NOT NULL CHECK (length(btrim(spreadsheet_token)) > 0),
    sheet_id TEXT NOT NULL CHECK (length(btrim(sheet_id)) > 0),
    region TEXT NOT NULL CHECK (region IN ('left','right')),
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY(room_id,product_id,month)
  )`,
  `CREATE TABLE IF NOT EXISTS schedule_sheet_sync_activation (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    baseline_max_id BIGINT NOT NULL CHECK (baseline_max_id >= 0),
    activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  // No FK cascade to schedule_entries: deletion must preserve the external-write audit.
  `CREATE TABLE IF NOT EXISTS schedule_sheet_sync_attempts (
    operation_id UUID PRIMARY KEY,
    schedule_id BIGINT NOT NULL CHECK (schedule_id > 0),
    region_key TEXT NOT NULL CHECK (length(region_key) > 0),
    draft JSONB NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
    state TEXT NOT NULL DEFAULT 'running' CHECK (state IN ('running','unknown','succeeded','not_written')),
    receipt JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS schedule_sheet_sync_region_active
    ON schedule_sheet_sync_attempts(region_key) WHERE state IN ('running','unknown')`,
  `CREATE UNIQUE INDEX IF NOT EXISTS schedule_sheet_sync_schedule_active
    ON schedule_sheet_sync_attempts(schedule_id) WHERE state IN ('running','unknown')`,
  `CREATE INDEX IF NOT EXISTS schedule_sheet_sync_history
    ON schedule_sheet_sync_attempts(schedule_id, created_at DESC)`
];
module.exports = { SCHEDULE_SHEET_SYNC_MIGRATIONS };
