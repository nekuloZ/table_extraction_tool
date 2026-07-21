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

    async insertNoMatchLog({ pastedText, type = "no_match", entryId = null, matchedKeyword = null, sentReply = null }) {
      const result = await pool.query(
        `
          INSERT INTO quick_reply_no_match_logs (
            pasted_text, type, entry_id, matched_keyword, sent_reply
          )
          VALUES ($1, $2, $3, $4, $5)
          RETURNING *
        `,
        [pastedText, type, entryId, matchedKeyword, sentReply]
      );
      return result.rows[0] || null;
    },

    async listNoMatchLogs({ limit = 200, type = null } = {}) {
      const params = [];
      let whereClause = "";
      if (type !== null) {
        params.push(String(type));
        whereClause = `WHERE type = $${params.length}`;
      }
      params.push(limit);
      const result = await pool.query(
        `
          SELECT *
          FROM quick_reply_no_match_logs
          ${whereClause}
          ORDER BY created_at DESC
          LIMIT $${params.length}
        `,
        params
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
    type: row.type || "no_match",
    entryId: row.entry_id != null ? Number(row.entry_id) : null,
    matchedKeyword: row.matched_keyword || null,
    sentReply: row.sent_reply || null,
    createdAt: row.created_at || null,
  };
}

module.exports = {
  createQuickReplyRepository,
  serializeEntry,
  serializeNoMatchLog,
};
