const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createQuickRepliesRouter } = require("../src/routes/quick-replies");

function entryFixture(overrides = {}) {
  return {
    id: 1,
    kind: "reply",
    category: "扬程",
    keywords: ["扬程", "多高", "多远"],
    replyText: "垂直扬程十多米，平地送水100多米",
    priority: 5,
    enabled: true,
    createdAt: "2026-07-21T00:00:00Z",
    updatedAt: "2026-07-21T00:00:00Z",
    ...overrides,
  };
}

test("快捷回复 API 支持列表、创建、更新、删除和无匹配日志", async () => {
  const calls = [];
  const service = {
    async listEntries(query = {}) {
      calls.push(["list", query]);
      return [entryFixture()];
    },
    async createEntry(input) {
      calls.push(["create", input]);
      return { entry: entryFixture({ id: 2, ...input }), warnings: [] };
    },
    async updateEntry(id, input) {
      calls.push(["update", id, input]);
      return { entry: entryFixture({ id: Number(id), ...input }), warnings: [] };
    },
    async deleteEntry(id) {
      calls.push(["delete", id]);
      return { id: Number(id) };
    },
    async logNoMatch(input) {
      calls.push(["logNoMatch", input]);
      return {
        id: 1,
        pastedText: input.pastedText,
        type: input.type || "no_match",
        entryId: input.entryId || null,
        matchedKeyword: input.matchedKeyword || null,
        sentReply: input.sentReply || null,
        createdAt: "2026-07-21T00:00:00Z",
      };
    },
    async listNoMatchLogs(query = {}) {
      calls.push(["listNoMatchLogs", query]);
      return [{ id: 1, pastedText: "不知道怎么用", createdAt: "2026-07-21T00:00:00Z" }];
    },
    async deleteNoMatchLog(id) {
      calls.push(["deleteNoMatchLog", id]);
      return { id: Number(id) };
    },
  };

  const app = createApp({
    config: { trustProxy: false },
    quickRepliesRouter: createQuickRepliesRouter({ service }),
  });

  const listRes = await request(app)
    .get("/api/quick-replies?enabled=true")
    .expect(200);
  assert.equal(listRes.body.data.length, 1);
  assert.equal(listRes.body.data[0].category, "扬程");
  assert.equal(calls[0][0], "list");
  assert.equal(calls[0][1].enabled, "true");

  const createRes = await request(app)
    .post("/api/quick-replies")
    .send({
      kind: "reply",
      category: "续航",
      keywords: ["续航", "小时"],
      replyText: "续航1号1个小时左右",
      priority: 9,
    })
    .expect(201);
  assert.equal(createRes.body.data.entry.category, "续航");
  assert.equal(calls[1][0], "create");

  const updateRes = await request(app)
    .put("/api/quick-replies/1")
    .send({ replyText: "更新后的回复" })
    .expect(200);
  assert.equal(updateRes.body.data.entry.replyText, "更新后的回复");
  assert.deepEqual(calls[2], ["update", "1", { replyText: "更新后的回复" }]);

  const deleteRes = await request(app).delete("/api/quick-replies/1").expect(200);
  assert.deepEqual(calls[3], ["delete", "1"]);
  assert.equal(deleteRes.body.data.id, 1);

  const logRes = await request(app)
    .post("/api/quick-replies/no-match-log")
    .send({ pastedText: "不知道怎么用" })
    .expect(201);
  assert.equal(logRes.body.data.pastedText, "不知道怎么用");
  assert.deepEqual(calls[4], ["logNoMatch", { pastedText: "不知道怎么用" }]);

  const wrongMatchRes = await request(app)
    .post("/api/quick-replies/no-match-log")
    .send({
      pastedText: "能抽多远",
      type: "wrong_match",
      entryId: 5,
      matchedKeyword: "多远",
      sentReply: "垂直扬程十多米",
    })
    .expect(201);
  assert.equal(wrongMatchRes.body.data.type, "wrong_match");
  assert.deepEqual(calls[5], [
    "logNoMatch",
    {
      pastedText: "能抽多远",
      type: "wrong_match",
      entryId: 5,
      matchedKeyword: "多远",
      sentReply: "垂直扬程十多米",
    },
  ]);

  const noMatchListRes = await request(app)
    .get("/api/quick-replies/no-match-log")
    .expect(200);
  assert.equal(noMatchListRes.body.data.length, 1);
  assert.equal(noMatchListRes.body.data[0].pastedText, "不知道怎么用");
  assert.deepEqual(calls[6], ["listNoMatchLogs", {}]);

  const wrongMatchListRes = await request(app)
    .get("/api/quick-replies/no-match-log?type=wrong_match")
    .expect(200);
  assert.equal(wrongMatchListRes.body.data.length, 1);
  assert.deepEqual(calls[7], ["listNoMatchLogs", { type: "wrong_match" }]);

  const noMatchDeleteRes = await request(app)
    .delete("/api/quick-replies/no-match-log/1")
    .expect(200);
  assert.equal(noMatchDeleteRes.body.data.id, 1);
  assert.deepEqual(calls[8], ["deleteNoMatchLog", "1"]);
});

test("快捷回复 API 把 service 异常透传给错误处理中间件", async () => {
  const service = {
    async listEntries() {
      const error = new Error("数据库连接失败");
      error.status = 503;
      error.expose = true;
      throw error;
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    quickRepliesRouter: createQuickRepliesRouter({ service }),
  });

  await request(app)
    .get("/api/quick-replies")
    .expect(503)
    .expect(({ body }) => {
      assert.equal(body.error, "数据库连接失败");
    });
});
