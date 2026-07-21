/**
 * 快捷短语匹配引擎
 *
 * 规则（与对照表 v3 一致）：
 * - 按 priority 升序遍历条目，第一个关键词命中即返回；
 * - 关键词为子串匹配，不做分词；
 * - manual_zone 类条目 priority 在 100 以上，用于识别应转人工的场景。
 */

export const DEFAULT_QUESTION_MARK =
  /[?？吗呢吧]|多少|怎么|怎样|能不能|有没有|是不是|可不可以|行吗|可以吗|几|啥|哪|多久|多高|多远|什么时候/;

export const DEFAULT_MERCHANT_USER_MARKERS = ["无线水泵厂商", "无线水泵工厂"];

/**
 * 判断一段文本是否像买家提问。
 */
export function isQuestionLike(text, questionMark = DEFAULT_QUESTION_MARK) {
  return questionMark.test(String(text || ""));
}

/**
 * 解析百应直播中控台导出的评论 Markdown。
 * 每行格式：- [HH:MM:SS] 用户名：评论内容
 */
export function parseLiveComments(
  markdown,
  { merchantMarkers = DEFAULT_MERCHANT_USER_MARKERS } = {}
) {
  const lines = String(markdown || "").split(/\r?\n/);
  const pattern = /^-\s*\[(\d{2}:\d{2}:\d{2})\]\s*(.+?)：(.*)$/;
  const messages = [];
  for (const line of lines) {
    const match = line.match(pattern);
    if (!match) continue;
    const [, time, user, text] = match;
    if (merchantMarkers.some((marker) => user.includes(marker))) continue;
    messages.push({ time, user, text: text.trim() });
  }
  return messages;
}

function compareEntries(a, b) {
  const pa = Number(a.priority ?? 0);
  const pb = Number(b.priority ?? 0);
  if (pa !== pb) return pa - pb;
  return Number(a.id ?? 0) - Number(b.id ?? 0);
}

function normalizeEntries(entries) {
  return (entries || [])
    .map((entry) => ({
      ...entry,
      id: entry.id ?? 0,
      priority: entry.priority ?? 0,
      keywords: Array.isArray(entry.keywords)
        ? entry.keywords
        : Array.isArray(entry.keyword)
          ? entry.keyword
          : [],
    }))
    .sort(compareEntries);
}

/**
 * 创建匹配器。
 */
export function createMatcher(entries) {
  const sorted = normalizeEntries(entries);

  function findBest(text) {
    const raw = String(text || "");
    for (const entry of sorted) {
      const keywords = entry.keywords || [];
      for (const keyword of keywords) {
        if (raw.includes(String(keyword))) {
          return { entry, matchedKeyword: String(keyword) };
        }
      }
    }
    return null;
  }

  function classify(text) {
    const hit = findBest(text);
    if (!hit) return { hit: null, matchedKeyword: null, isManual: false };
    return {
      hit: hit.entry,
      matchedKeyword: hit.matchedKeyword,
      isManual: hit.entry.kind === "manual_zone",
    };
  }

  function allMatches(text) {
    const raw = String(text || "");
    const hits = [];
    for (const entry of sorted) {
      const matched = (entry.keywords || []).find((k) => raw.includes(String(k)));
      if (matched !== undefined) {
        hits.push({ entry, matchedKeyword: String(matched) });
      }
    }
    return hits;
  }

  return { findBest, classify, allMatches, entries: sorted };
}

/**
 * 对一组评论做批量匹配，返回统计与明细。
 */
export function matchMessages(messages, entries, options = {}) {
  const {
    questionMark = DEFAULT_QUESTION_MARK,
    merchantMarkers = DEFAULT_MERCHANT_USER_MARKERS,
  } = options;

  const matcher = createMatcher(entries);
  const questions = messages.filter((m) => isQuestionLike(m.text, questionMark));

  const total = questions.length;
  let covered = 0;
  let noMatch = 0;
  let manual = 0;
  let collisions = 0;
  const details = [];
  const noMatchList = [];
  const collisionList = [];
  const manualList = [];

  for (const q of questions) {
    const all = matcher.allMatches(q.text);
    const best = all[0] || null;
    const hitEntry = best?.entry || null;
    const isManual = hitEntry?.kind === "manual_zone";
    const isCovered = hitEntry && !isManual;

    if (isCovered) covered++;
    if (isManual) manual++;
    if (!hitEntry) noMatch++;
    if (all.length > 1) collisions++;

    const record = {
      ...q,
      hitCategory: hitEntry?.category || null,
      hitKind: hitEntry?.kind || null,
      hitPriority: hitEntry?.priority ?? null,
      matchedKeyword: best?.matchedKeyword || null,
      isManual,
      collisionCount: all.length,
      allCategories: all.map((h) => h.entry.category),
    };
    details.push(record);

    if (!hitEntry) noMatchList.push(record);
    if (all.length > 1) collisionList.push(record);
    if (isManual) manualList.push(record);
  }

  const coverage = total > 0 ? covered / total : 0;

  return {
    total,
    covered,
    noMatch,
    manual,
    collisions,
    coverage,
    details,
    noMatchList,
    collisionList,
    manualList,
  };
}

/**
 * 直接从 Markdown 文本运行完整回归测试。
 */
export function runQuickReplyRegression(markdown, entries, options = {}) {
  const messages = parseLiveComments(markdown, options);
  return matchMessages(messages, entries, options);
}
