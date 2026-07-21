function createQuickReplyRepository(pool) {
  return {
    async listEntries({ enabled = null } = {}) {
      const params = [];
      let whereClause = "";
      if (enabled !== null) {
        params.push(Boolean(enabled));
        whereClause = `WHERE enabled = $${params.length}`;
      }
      const result = await pool.query(
        `
          SELECT *
          FROM quick_replies
          ${whereClause}
          ORDER BY priority, id
        `,
        params
      );
      return result.rows;
    },

    async getEntry(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM quick_replies
          WHERE id = $1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async createEntry({ kind, category, keywords, replyText, priority, enabled }) {
      const result = await pool.query(
        `
          INSERT INTO quick_replies (
            kind, category, keywords, reply_text, priority, enabled
          )
          VALUES ($1, $2, $3::jsonb, $4, $5, $6)
          RETURNING *
        `,
        [kind, category, JSON.stringify(keywords), replyText, priority, enabled]
      );
      return result.rows[0] || null;
    },

    async updateEntry(id, { kind, category, keywords, replyText, priority, enabled }) {
      const result = await pool.query(
        `
          UPDATE quick_replies
          SET
            kind = $2,
            category = $3,
            keywords = $4::jsonb,
            reply_text = $5,
            priority = $6,
            enabled = $7,
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [
          id,
          kind,
          category,
          JSON.stringify(keywords),
          replyText,
          priority,
          enabled,
        ]
      );
      return result.rows[0] || null;
    },

    async deleteEntry(id) {
      const result = await pool.query(
        `
          DELETE FROM quick_replies
          WHERE id = $1
          RETURNING id
        `,
        [id]
      );
      return result.rowCount > 0;
    },

    async insertNoMatchLog({ pastedText }) {
      const result = await pool.query(
        `
          INSERT INTO quick_reply_no_match_logs (pasted_text)
          VALUES ($1)
          RETURNING *
        `,
        [pastedText]
      );
      return result.rows[0] || null;
    },

    async listNoMatchLogs({ limit = 200 } = {}) {
      const result = await pool.query(
        `
          SELECT *
          FROM quick_reply_no_match_logs
          ORDER BY created_at DESC
          LIMIT $1
        `,
        [limit]
      );
      return result.rows;
    },

    async deleteNoMatchLog(id) {
      const result = await pool.query(
        `
          DELETE FROM quick_reply_no_match_logs
          WHERE id = $1
          RETURNING id
        `,
        [id]
      );
      return result.rowCount > 0;
    },
  };
}

function serializeEntry(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    kind: row.kind,
    category: row.category || "",
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    replyText: row.reply_text || "",
    priority: Number(row.priority),
    enabled: Boolean(row.enabled),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function serializeNoMatchLog(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    pastedText: row.pasted_text || "",
    createdAt: row.created_at || null,
  };
}

module.exports = {
  createQuickReplyRepository,
  serializeEntry,
  serializeNoMatchLog,
};
