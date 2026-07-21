const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const seed = require(path.join(root, "src", "db", "quick-replies-seed.json"));
const matcherFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "comment-analysis",
  "commentMatcher.js"
);
const fixtures = [
  "live-comments-20260719-1629.md",
  "live-comments-20260720-1718.md",
  "live-comments-20260721-1128.md",
];

async function loadMatcher() {
  return import(pathToFileURL(matcherFile).href);
}

test("匹配引擎按 priority 顺序返回第一个命中条目", async () => {
  const { createMatcher } = await loadMatcher();
  const matcher = createMatcher([
    { id: 1, category: "后", keywords: ["后"], priority: 2, kind: "reply" },
    { id: 2, category: "先", keywords: ["先"], priority: 1, kind: "reply" },
  ]);

  assert.equal(matcher.findBest("先 hit").entry.category, "先");
  assert.equal(matcher.findBest("后 hit").entry.category, "后");
  assert.equal(matcher.findBest("无命中"), null);
});

test("匹配引擎识别 manual_zone 条目", async () => {
  const { createMatcher } = await loadMatcher();
  const matcher = createMatcher([
    { id: 1, category: "斜坡", keywords: ["陡坡"], priority: 108, kind: "manual_zone" },
    { id: 2, category: "扬程", keywords: ["多远"], priority: 5, kind: "reply" },
  ]);

  const result = matcher.classify("陡坡能抽多远");
  assert.equal(result.hit.category, "扬程");
  assert.equal(result.isManual, false);

  const manual = matcher.classify("陡坡送不到");
  assert.equal(manual.hit.category, "斜坡");
  assert.equal(manual.isManual, true);
});

test("解析评论时排除商家回复", async () => {
  const { parseLiveComments } = await loadMatcher();
  const messages = parseLiveComments(
    `- [12:00:00] 买家：多少钱\n- [12:00:01] 无线水泵厂商：@买家 1号256\n- [12:00:02] 无线水泵工厂：@买家 2号338`
  );
  assert.equal(messages.length, 1);
  assert.equal(messages[0].user, "买家");
});

test("三场真实评论回归：覆盖率、无匹配、撞车符合 v3 基线", async () => {
  const { parseLiveComments, matchMessages, createMatcher } = await loadMatcher();

  let total = 0;
  let covered = 0;
  let noMatch = 0;
  let manual = 0;
  let replyCollisions = 0;

  for (const fixture of fixtures) {
    const markdown = fs.readFileSync(
      path.join(root, "test", "fixtures", fixture),
      "utf8"
    );
    const messages = parseLiveComments(markdown);
    const result = matchMessages(messages, seed);

    total += result.total;
    covered += result.covered;
    noMatch += result.noMatch;
    manual += result.manual;

    for (const detail of result.details) {
      const matcher = createMatcher(seed);
      const all = matcher.allMatches(detail.text);
      const replyHits = all.filter((h) => h.entry.kind === "reply");
      if (replyHits.length > 1) {
        replyCollisions++;
        // 撞车时 best 必须是 reply 条目中 priority 最低（最靠前）的那一个
        const expectedBest = replyHits
          .slice()
          .sort((a, b) => a.entry.priority - b.entry.priority)[0].entry;
        assert.equal(
          detail.hitCategory,
          expectedBest.category,
          `撞车未按优先级排序: ${detail.text}`
        );
      }
    }
  }

  assert.ok(total >= 180, `提问总数 ${total} 低于预期`);
  assert.ok(
    covered / total >= 0.94,
    `覆盖率 ${(covered / total).toFixed(3)} 低于 94%`
  );
  assert.equal(
    manual + noMatch,
    11,
    `应人工处理（manual_zone + 无匹配）应为 11 条，实际 ${manual + noMatch}`
  );
  assert.ok(noMatch <= 2, `无匹配 ${noMatch} 超过预期`);
  assert.equal(replyCollisions, 37, `reply-only 撞车应为 37 条，实际 ${replyCollisions}`);
});
