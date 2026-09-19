// Append after browser-session identity migrations. Never infer old executor ownership.
const CAPTURE_EXECUTOR_AUTH_MIGRATIONS = [
  `ALTER TABLE capture_executors
    ADD COLUMN IF NOT EXISTS device_id TEXT REFERENCES browser_session_devices(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS connection_id BIGINT REFERENCES browser_session_connections(connection_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS container_id TEXT REFERENCES browser_session_containers(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS capture_executors_device_connection_idx
    ON capture_executors(device_id, connection_id)`,
];
module.exports = { CAPTURE_EXECUTOR_AUTH_MIGRATIONS };
