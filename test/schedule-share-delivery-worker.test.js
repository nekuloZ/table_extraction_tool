const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleShareDeliveryWorker,
} = require("../src/services/schedule-share-delivery-worker");

const NOW = new Date("2026-08-12T08:00:00.000Z");

function delivery(overrides = {}) {
  return {
    id: 83,
    recordId: 41,
    targetSnapshot: { chatId: "oc_room_2", receiveIdType: "chat_id" },
    payloadSnapshot: { card: { header: { title: { content: "排班" } } } },
    idempotencyKey: "a99578c0-fefe-4e0e-b006-49c4a4c5d0b1",
    dispatchDeadlineAt: "2026-08-12T08:30:00.000Z",
    attemptCount: 1,
    messageId: "om_sent",
    ...overrides,
  };
}

function createRepository(overrides = {}) {
  return {
    async recoverExpiredDeliveries() {
      return { unknown: [], recovered: [], revokeUnknown: [] };
    },
    async claimNextDelivery() {
      return null;
    },
    async acquireDispatchToken() {
      return null;
    },
    async verifyDeliveryDispatch() {
      return null;
    },
    async completeDelivery() {
      return null;
    },
    async failDelivery() {
      return null;
    },
    async claimNextRevoke() {
      return null;
    },
    async acquireRevokeDispatchToken() {
      return null;
    },
    async verifyRevokeDispatch() {
      return null;
    },
    async completeRevoke() {
      return null;
    },
    async failRevoke() {
      return null;
    },
    ...overrides,
  };
}

test("外发 worker 在持久化 dispatch token 生效后才发送，并复用已持久化 UUID", async () => {
  const calls = [];
  const claimed = delivery();
  const repository = createRepository({
    async claimNextDelivery(input) {
      calls.push(["claim", input]);
      return claimed;
    },
    async acquireDispatchToken(input) {
      calls.push(["dispatch", input]);
      return { ...claimed, dispatchGrantedAt: NOW.toISOString() };
    },
    async verifyDeliveryDispatch(input) {
      calls.push(["verify", input]);
      return { ...claimed, dispatchGrantedAt: NOW.toISOString() };
    },
    async completeDelivery(input) {
      calls.push(["complete", input]);
      return delivery({ sendStatus: "sent", messageId: input.messageId });
    },
  });
  const sent = [];
  const worker = createScheduleShareDeliveryWorker({
    repository,
    messenger: {
      async sendInteractiveMessage(input) {
        sent.push(input);
        return { messageId: "om_123" };
      },
      async revokeMessage() {},
    },
    now: () => NOW,
    createClaimToken: () => "11111111-1111-4111-8111-111111111111",
    createDispatchToken: () => "22222222-2222-4222-8222-222222222222",
  });

  const result = await worker.processDelivery({ recordId: 41 });
  assert.deepEqual(result, { id: 83, status: "sent" });
  assert.equal(calls[0][1].recordId, 41);
  assert.equal(calls[1][1].leaseToken, "11111111-1111-4111-8111-111111111111");
  assert.equal(sent[0].chatId, "oc_room_2");
  assert.equal(sent[0].idempotencyKey, claimed.idempotencyKey);
  assert.ok(sent[0].signal instanceof AbortSignal);
  assert.equal(calls[2][0], "verify");
  assert.equal(calls[3][1].dispatchToken, "22222222-2222-4222-8222-222222222222");
});

test("外发 worker 在最后一次 token 或截止校验失败时不触发外部副作用", async () => {
  let sent = false;
  const claimed = delivery();
  const worker = createScheduleShareDeliveryWorker({
    repository: createRepository({
      async claimNextDelivery() {
        return claimed;
      },
      async acquireDispatchToken() {
        return claimed;
      },
      async verifyDeliveryDispatch() {
        return null;
      },
    }),
    messenger: {
      async sendInteractiveMessage() {
        sent = true;
      },
      async revokeMessage() {},
    },
    now: () => NOW,
  });

  assert.deepEqual(await worker.processDelivery(), { id: 83, status: "stale" });
  assert.equal(sent, false);
});

test("外发 worker 在安全窗口内排队重试，窗口结束或结果不完整则标记 unknown", async () => {
  const calls = [];
  const claimed = delivery();
  const repository = createRepository({
    async claimNextDelivery() {
      return claimed;
    },
    async acquireDispatchToken() {
      return claimed;
    },
    async verifyDeliveryDispatch() {
      return claimed;
    },
    async failDelivery(input) {
      calls.push(input);
      return delivery({ sendStatus: input.status });
    },
  });
  const worker = createScheduleShareDeliveryWorker({
    repository,
    messenger: {
      async sendInteractiveMessage() {
        const error = new Error("temporary upstream failure");
        error.upstreamStatus = 503;
        throw error;
      },
      async revokeMessage() {},
    },
    now: () => NOW,
    createClaimToken: () => "11111111-1111-4111-8111-111111111111",
    createDispatchToken: () => "22222222-2222-4222-8222-222222222222",
    baseRetryMs: 1_000,
  });

  const result = await worker.processDelivery();
  assert.equal(result.status, "pending");
  assert.equal(calls[0].status, "pending");
  assert.equal(calls[0].errorCode, "LARK_DELIVERY_RETRYABLE");
  assert.equal(calls[0].nextAttemptAt.toISOString(), "2026-08-12T08:00:01.000Z");

  const expiredCalls = [];
  const expiredRepository = createRepository({
    async claimNextDelivery() {
      return delivery({ dispatchDeadlineAt: "2026-08-12T07:59:00.000Z" });
    },
    async acquireDispatchToken() {
      return delivery({ dispatchDeadlineAt: "2026-08-12T07:59:00.000Z" });
    },
    async verifyDeliveryDispatch() {
      return delivery({ dispatchDeadlineAt: "2026-08-12T07:59:00.000Z" });
    },
    async failDelivery(input) {
      expiredCalls.push(input);
      return delivery({ sendStatus: input.status });
    },
  });
  const expiredWorker = createScheduleShareDeliveryWorker({
    repository: expiredRepository,
    messenger: {
      async sendInteractiveMessage() {
        throw new Error("aborted request");
      },
      async revokeMessage() {},
    },
    now: () => NOW,
  });
  const expired = await expiredWorker.processDelivery();
  assert.equal(expired.status, "unknown");
  assert.equal(expiredCalls[0].errorCode, "LARK_DISPATCH_WINDOW_EXPIRED");
});

test("撤回 worker 仅对明确 4xx 标记失败，其余结果留为 unknown", async () => {
  const calls = [];
  const claimed = delivery();
  const repository = createRepository({
    async claimNextRevoke() {
      return claimed;
    },
    async acquireRevokeDispatchToken() {
      return claimed;
    },
    async verifyRevokeDispatch() {
      return claimed;
    },
    async failRevoke(input) {
      calls.push(input);
      return { ...claimed, revokeStatus: input.status };
    },
  });
  const worker = createScheduleShareDeliveryWorker({
    repository,
    messenger: {
      async sendInteractiveMessage() {},
      async revokeMessage() {
        const error = new Error("network failed");
        error.upstreamStatus = 503;
        throw error;
      },
    },
    now: () => NOW,
    createClaimToken: () => "11111111-1111-4111-8111-111111111111",
    createDispatchToken: () => "22222222-2222-4222-8222-222222222222",
  });

  const result = await worker.processRevoke({ recordId: 41 });
  assert.deepEqual(result, { id: 83, status: "unknown" });
  assert.equal(calls[0].status, "unknown");
  assert.equal(calls[0].errorCode, "LARK_REVOKE_RESULT_UNKNOWN");
});
