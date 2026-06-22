const MIGRATIONS = [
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
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'manual'
        CHECK (source IN ('manual', 'import')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (end_minute > start_minute)
    )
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
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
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
    CREATE TABLE IF NOT EXISTS schedule_streamers (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  `
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_streamers_name_lower_uidx
    ON schedule_streamers (LOWER(name))
  `,
  `
    INSERT INTO schedule_streamers (name)
    SELECT DISTINCT BTRIM(host.value)
    FROM schedule_entries
    CROSS JOIN LATERAL jsonb_array_elements_text(host_names) AS host(value)
    WHERE BTRIM(host.value) <> ''
    ON CONFLICT DO NOTHING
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
];

module.exports = {
  MIGRATIONS,
};
