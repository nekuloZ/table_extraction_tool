const {
  serializeEntry,
  serializeNoMatchLog,
} = require("../db/repositories/quick-reply-repository");

const KINDS = new Set(["reply", "manual_zone"]);
const MAX_KEYWORD_COUNT = 50;
const MAX_KEYWORD_LENGTH = 50;
const MAX_CATEGORY_LENGTH = 50;
const MAX_REPLY_TEXT_LENGTH = 2000;
const MAX_NO_MATCH_TEXT_BYTES = 2048;

function quickReplyError(message, { status = 400, fields = null } = {}) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  if (fields) error.fields = fields;
  return error;
}

function textValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

// 校验并规范化条目输入；partial=true 时允许缺省字段（PUT 局部更新）
function normalizeEntryInput(input = {}, { partial = false } = {}) {
  const fields = {};
  const normalized = {};

  if (!partial || input.kind !== undefined) {
    const kind = textValue(input.kind) || "reply";
    if (!KINDS.has(kind)) {
      fields.kind = "类型必须是 reply 或 manual_zone";
    } else {
      normalized.kind = kind;
    }
  }

  if (!partial || input.category !== undefined) {
    const category = textValue(input.category);
    if (!category) {
      fields.category = "分类不能为空";
    } else if (category.length > MAX_CATEGORY_LENGTH) {
      fields.category = `分类不能超过 ${MAX_CATEGORY_LENGTH} 字`;
    } else {
      normalized.category = category;
    }
  }

  if (!partial || input.keywords !== undefined) {
    const rawKeywords = Array.isArray(input.keywords) ? input.keywords : null;
    const keywords = rawKeywords
      ? Array.from(
          new Set(
            rawKeywords
              .map((keyword) => textValue(keyword))
              .filter((keyword) => keyword)
          )
        )
      : [];
    if (!rawKeywords || keywords.length === 0) {
      fields.keywords = "至少需要 1 个关键词";
    } else if (keywords.length > MAX_KEYWORD_COUNT) {
      fields.keywords = `关键词不能超过 ${MAX_KEYWORD_COUNT} 个`;
    } else if (keywords.some((keyword) => keyword.length > MAX_KEYWORD_LENGTH)) {
      fields.keywords = `单个关键词不能超过 ${MAX_KEYWORD_LENGTH} 字`;
    } else {
      normalized.keywords = keywords;
    }
  }

  if (!partial || input.replyText !== undefined) {
    const replyText = textValue(input.replyText);
    if (!replyText) {
      fields.replyText = "回复内容不能为空";
    } else if (replyText.length > MAX_REPLY_TEXT_LENGTH) {
      fields.replyText = `回复内容不能超过 ${MAX_REPLY_TEXT_LENGTH} 字`;
    } else {
      normalized.replyText = replyText;
    }
  }

  if (input.priority !== undefined && input.priority !== null && input.priority !== "") {
    const priority = Number(input.priority);
    if (!Number.isInteger(priority)) {
      fields.priority = "优先级必须是整数";
    } else {
      normalized.priority = priority;
    }
  }

  if (!partial || input.enabled !== undefined) {
    normalized.enabled = input.enabled === undefined ? true : Boolean(input.enabled);
  }

  if (Object.keys(fields).length > 0) {
    throw quickReplyError("快捷回复字段校验失败", { fields });
  }
  return normalized;
}

// warnings 只算同 kind 条目共享关键词（跨 kind 不算冲突，计划 §7）
function computeKeywordWarnings(entries, candidate, { excludeId = null } = {}) {
  const candidateKeywords = new Set(candidate.keywords || []);
  if (!candidateKeywords.size) return [];
  return (entries || [])
    .filter(
      (entry) =>
        entry &&
        entry.kind === candidate.kind &&
        Number(entry.id) !== Number(excludeId)
    )
    .map((entry) => ({
      entryId: Number(entry.id),
      category: entry.category || "",
      sharedKeywords: (entry.keywords || []).filter((keyword) =>
        candidateKeywords.has(keyword)
      ),
    }))
    .filter((warning) => warning.sharedKeywords.length > 0);
}

function parseEntryId(id) {
  const entryId = Number(id);
  if (!Number.isInteger(entryId) || entryId <= 0) {
    throw quickReplyError("条目 ID 不正确");
  }
  return entryId;
}

function createQuickReplyService({ repository }) {
  if (!repository) throw new Error("quick reply repository is required");

  return {
    async listEntries({ enabled } = {}) {
      let enabledFilter = null;
      if (enabled === "true" || enabled === true) enabledFilter = true;
      if (enabled === "false" || enabled === false) enabledFilter = false;
      const rows = await repository.listEntries({ enabled: enabledFilter });
      return rows.map(serializeEntry);
    },

    async createEntry(input = {}) {
      const normalized = normalizeEntryInput(input);
      const existing = (await repository.listEntries({})).map(serializeEntry);
      if (normalized.priority === undefined) {
        const sameKindPriorities = existing
          .filter((entry) => entry.kind === normalized.kind)
          .map((entry) => entry.priority);
        normalized.priority = sameKindPriorities.length
          ? Math.max(...sameKindPriorities) + 1
          : 1;
      }
      const row = await repository.createEntry(normalized);
      const entry = serializeEntry(row);
      return {
        entry,
        warnings: computeKeywordWarnings(existing, entry, {
          excludeId: entry.id,
        }),
      };
    },

    async updateEntry(id, input = {}) {
      const entryId = parseEntryId(id);
      const existingRow = await repository.getEntry(entryId);
      if (!existingRow) {
        throw quickReplyError("快捷回复不存在", { status: 404 });
      }
      const current = serializeEntry(existingRow);
      const patch = normalizeEntryInput(input, { partial: true });
      const merged = { ...current, ...patch };
      const row = await repository.updateEntry(entryId, merged);
      const entry = serializeEntry(row);
      const existing = (await repository.listEntries({})).map(serializeEntry);
      return {
        entry,
        warnings: computeKeywordWarnings(existing, entry, {
          excludeId: entry.id,
        }),
      };
    },

    async deleteEntry(id) {
      const entryId = parseEntryId(id);
      const deleted = await repository.deleteEntry(entryId);
      if (!deleted) {
        throw quickReplyError("快捷回复不存在", { status: 404 });
      }
      return { id: entryId };
    },

    async logNoMatch({ pastedText, type = "no_match", entryId = null, matchedKeyword = null, sentReply = null } = {}) {
      const text = typeof pastedText === "string" ? pastedText.trim() : "";
      if (!text) {
        throw quickReplyError("无匹配文本不能为空", {
          fields: { pastedText: "无匹配文本不能为空" },
        });
      }
      if (Buffer.byteLength(text, "utf8") > MAX_NO_MATCH_TEXT_BYTES) {
        throw quickReplyError("无匹配文本超过 2KB 限制", {
          fields: { pastedText: "无匹配文本超过 2KB 限制" },
        });
      }

      const normalizedType = type === "wrong_match" ? "wrong_match" : "no_match";
      let normalizedEntryId = null;
      if (normalizedType === "wrong_match") {
        if (entryId == null || entryId === "") {
          throw quickReplyError("答错样本必须关联话术条目", {
            fields: { entryId: "答错样本必须关联话术条目" },
          });
        }
        normalizedEntryId = parseEntryId(entryId);
      }

      const row = await repository.insertNoMatchLog({
        pastedText: text,
        type: normalizedType,
        entryId: normalizedEntryId,
        matchedKeyword: matchedKeyword ? String(matchedKeyword).trim() : null,
        sentReply: sentReply ? String(sentReply).trim() : null,
      });
      return serializeNoMatchLog(row);
    },

    async listNoMatchLogs({ limit, type } = {}) {
      const rows = await repository.listNoMatchLogs({ limit, type });
      return rows.map(serializeNoMatchLog);
    },

    async deleteNoMatchLog(id) {
      const entryId = parseEntryId(id);
      const deleted = await repository.deleteNoMatchLog(entryId);
      if (!deleted) {
        throw quickReplyError("无匹配日志不存在", { status: 404 });
      }
      return { id: entryId };
    },
  };
}

module.exports = {
  computeKeywordWarnings,
  createQuickReplyService,
  normalizeEntryInput,
};
