const test = require("node:test");
const assert = require("node:assert/strict");

const LiveCommentStore = require("../extensions/qianchuan-material-capture/live-comment-store.js");

test("normalizeComment 归一化字段并过滤非法记录", () => {
  const comment = LiveCommentStore.normalizeComment({
    comment_id: "c-1",
    uid: "u-1",
    nick_name: "小明",
    content: "这个多少钱",
    type: 1,
  });
  assert.deepEqual(comment, {
    commentId: "c-1",
    uid: "u-1",
    nickName: "小明",
    content: "这个多少钱",
    type: 1,
    receivedAt: "",
  });

  // 缺 commentId / content 的记录被过滤 (invalid dropped)
  assert.equal(LiveCommentStore.normalizeComment({ content: "没有ID" }), null);
  assert.equal(LiveCommentStore.normalizeComment({ comment_id: "c-2" }), null);
  assert.equal(LiveCommentStore.normalizeComment(null), null);
  assert.equal(LiveCommentStore.normalizeComment("not-an-object"), null);

  // 昵称为空时兜底匿名 (fallback nickname)
  assert.equal(
    LiveCommentStore.normalizeComment({ comment_id: "c-3", content: "hi" }).nickName,
    "匿名"
  );
});

test("appendBatch 按 commentId 去重、保序并返回新 session", () => {
  const session = LiveCommentStore.createSession();
  const first = LiveCommentStore.appendBatch(session, {
    receivedAt: "2026-07-19T12:00:00.000Z",
    comments: [
      { comment_id: "c-1", nick_name: "甲", content: "第一条" },
      { comment_id: "c-2", nick_name: "乙", content: "第二条" },
      { comment_id: "c-1", nick_name: "甲", content: "第一条" }, // 批内重复 (dup in batch)
      { comment_id: "", nick_name: "丙", content: "缺ID被过滤" },
    ],
  });

  assert.deepEqual(
    first.comments.map((comment) => comment.commentId),
    ["c-1", "c-2"]
  );
  assert.deepEqual(first.seenIds, ["c-1", "c-2"]);
  // 到达时间用批次 receivedAt 补齐 (arrival time from batch)
  assert.equal(first.comments[0].receivedAt, "2026-07-19T12:00:00.000Z");
  // 原 session 不被修改 (immutable)
  assert.equal(session.comments.length, 0);

  const second = LiveCommentStore.appendBatch(first, {
    receivedAt: "2026-07-19T12:00:03.000Z",
    comments: [
      { comment_id: "c-2", nick_name: "乙", content: "第二条" }, // 跨批重复 (dup across batches)
      { comment_id: "c-3", nick_name: "丙", content: "第三条" },
    ],
  });
  assert.deepEqual(
    second.comments.map((comment) => comment.commentId),
    ["c-1", "c-2", "c-3"]
  );
  assert.equal(second.comments.length, 3);
});

test("appendBatch 新增评论时更新 lastReceivedAt，空批次不更新", () => {
  const session = LiveCommentStore.createSession();
  const first = LiveCommentStore.appendBatch(session, {
    receivedAt: "2026-07-19T12:00:00.000Z",
    comments: [{ comment_id: "c-1", nick_name: "甲", content: "第一条" }],
  });
  assert.equal(first.lastReceivedAt, "2026-07-19T12:00:00.000Z");

  // 空批次不写 (empty batch keeps lastReceivedAt)
  const empty = LiveCommentStore.appendBatch(first, {
    receivedAt: "2026-07-19T12:00:03.000Z",
    comments: [],
  });
  assert.equal(empty.lastReceivedAt, "2026-07-19T12:00:00.000Z");

  // 全部重复的批次不写 (all-duplicated batch keeps lastReceivedAt)
  const duplicated = LiveCommentStore.appendBatch(first, {
    receivedAt: "2026-07-19T12:00:05.000Z",
    comments: [{ comment_id: "c-1", nick_name: "甲", content: "第一条" }],
  });
  assert.equal(duplicated.lastReceivedAt, "2026-07-19T12:00:00.000Z");

  // 有新评论的批次更新 (new comments update lastReceivedAt)
  const second = LiveCommentStore.appendBatch(first, {
    receivedAt: "2026-07-19T12:00:06.000Z",
    comments: [{ comment_id: "c-2", nick_name: "乙", content: "第二条" }],
  });
  assert.equal(second.lastReceivedAt, "2026-07-19T12:00:06.000Z");
});

test("renderMarkdown 输出头部和逐行评论", () => {
  const session = LiveCommentStore.appendBatch(
    { ...LiveCommentStore.createSession(), startedAt: "2026-07-19T12:00:00.000Z" },
    {
      receivedAt: "2026-07-19T12:00:01.000Z",
      comments: [{ comment_id: "c-1", nick_name: "小明", content: "你好" }],
    }
  );
  const markdown = LiveCommentStore.renderMarkdown(session);

  assert.match(markdown, /^# 直播评论采集/);
  assert.match(markdown, /- 来源：百应直播中控台/);
  assert.match(markdown, /- 开始时间：2026-07-19 \d{2}:\d{2}:\d{2}/);
  assert.match(markdown, /- 评论数：1/);
  assert.match(markdown, /- \[\d{2}:\d{2}:\d{2}\] 小明：你好/);
});

test("renderText 输出无 Markdown 标记的纯文本", () => {
  const session = LiveCommentStore.appendBatch(
    { ...LiveCommentStore.createSession(), startedAt: "2026-07-19T12:00:00.000Z" },
    {
      receivedAt: "2026-07-19T12:00:01.000Z",
      comments: [
        { comment_id: "c-1", nick_name: "小明", content: "第一行\n第二行" },
      ],
    }
  );
  const text = LiveCommentStore.renderText(session);
  const lines = text.split("\n");

  assert.equal(lines[0], "直播评论采集");
  assert.ok(!text.includes("#"));
  assert.ok(lines.some((line) => line.startsWith("来源：百应直播中控台")));
  assert.ok(lines.some((line) => line.startsWith("评论数：1")));
  // 评论内容换行被压成一行 (one line per comment)
  assert.ok(lines.some((line) => /^\[\d{2}:\d{2}:\d{2}\] 小明：第一行 第二行$/.test(line)));
});

test("空 session 渲染不报错", () => {
  const empty = LiveCommentStore.createSession();
  assert.match(LiveCommentStore.renderMarkdown(empty), /评论数：0/);
  assert.match(LiveCommentStore.renderText(empty), /评论数：0/);
  assert.match(LiveCommentStore.renderMarkdown(null), /评论数：0/);
});
