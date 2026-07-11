const { withTransaction } = require("./transaction");

function createBrowserSessionContainerRepository(pool) {
  return {
    async registerInstallation({ container, installation }) {
      const savedContainer = await pool.query(
        `
          INSERT INTO browser_session_containers (id, label, mode)
          VALUES ($1, $2, $3)
          ON CONFLICT (id)
          DO UPDATE SET
            label = EXCLUDED.label,
            mode = EXCLUDED.mode,
            updated_at = NOW()
          RETURNING *
        `,
        [container.id, container.label, container.mode]
      );
      const savedInstallation = await pool.query(
        `
          INSERT INTO browser_plugin_installations (
            id, container_id, extension_version, last_seen_at
          )
          VALUES ($1, $2, $3, NOW())
          ON CONFLICT (id)
          DO UPDATE SET
            container_id = EXCLUDED.container_id,
            extension_version = EXCLUDED.extension_version,
            last_seen_at = NOW(),
            updated_at = NOW()
          RETURNING *
        `,
        [
          installation.id,
          installation.containerId,
          installation.extensionVersion,
        ]
      );
      return {
        container: savedContainer.rows[0] || null,
        installation: savedInstallation.rows[0] || null,
      };
    },

    async getInstallation(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_plugin_installations
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async getConnection({ sourceType, roomName, accountName }) {
      const result = await pool.query(
        `
          SELECT *
          FROM browser_session_connections
          WHERE source_type = $1
            AND room_name = $2
            AND account_name = $3
          LIMIT 1
        `,
        [sourceType, roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async claimConnection({ sourceType, roomName, accountName, containerId }) {
      return withTransaction(pool, async (client) => {
        const existingResult = await client.query(
          `
            SELECT *
            FROM browser_session_connections
            WHERE source_type = $1
              AND room_name = $2
              AND account_name = $3
            FOR UPDATE
          `,
          [sourceType, roomName, accountName]
        );
        const existing = existingResult.rows[0] || null;
        if (existing && existing.container_id !== containerId) {
          return { status: "conflict", connection: existing };
        }

        if (existing) {
          const refreshed = await client.query(
            `
              UPDATE browser_session_connections
              SET updated_at = NOW()
              WHERE source_type = $1
                AND room_name = $2
                AND account_name = $3
              RETURNING *
            `,
            [sourceType, roomName, accountName]
          );
          return { status: "claimed", connection: refreshed.rows[0] || existing };
        }

        const inserted = await client.query(
          `
            INSERT INTO browser_session_connections (
              source_type, room_name, account_name, container_id
            )
            VALUES ($1, $2, $3, $4)
            RETURNING *
          `,
          [sourceType, roomName, accountName, containerId]
        );
        return { status: "claimed", connection: inserted.rows[0] || null };
      });
    },
  };
}

module.exports = {
  createBrowserSessionContainerRepository,
};
