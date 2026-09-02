const assert = require("node:assert/strict");
const test = require("node:test");

const {
  bindingWizardFacts,
  completePairing,
} = require("../extensions/qianchuan-material-capture/browser-session-binding-orchestrator");

test("独立会话完成配对后自动认领预留连接并记录中间状态", async () => {
  const calls = [];
  const client = {
    async verifyPairing(input) { calls.push(["verify", input]); return { id: input.containerId, label: "水泵小号" }; },
    async getBindingWizardStatus() {
      calls.push(["status"]);
      return { bindingIntent: { sourceType: "compass", roomName: "水泵直播间", accountName: "小号" } };
    },
    async updateBindingIntent(input) { calls.push(["intent", input.status]); return input; },
  };
  const result = await completePairing({
    input: { containerId: "session-pump-small", code: "once" },
    targetUrl: "https://compass.jinritemai.com/",
    client,
    async saveContainerContext(container) { calls.push(["save", container.id]); return container; },
    async claimConnection(source) { calls.push(["claim", source]); return { connection: { pageUrl: "" } }; },
    async updateTab(url) { calls.push(["tab", url]); },
  });

  assert.equal(result.container.id, "session-pump-small");
  assert.deepEqual(calls.map((item) => item[0]), ["verify", "save", "status", "intent", "claim", "intent", "tab"]);
  assert.deepEqual(calls[4][1], {
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "小号",
    reservationRequired: true,
  });
  assert.equal(calls[3][1], "claiming");
  assert.equal(calls[5][1], "claimed");
});

test("账号级预留无需直播间名，仍以 accountId 和 connectionId 认领", async () => {
  const calls = [];
  await completePairing({
    input: { containerId: "session-fan-small", code: "once" },
    targetUrl: "https://compass.jinritemai.com/",
    client: {
      async verifyPairing(input) { return { id: input.containerId, label: "吹风机小号" }; },
      async getBindingWizardStatus() {
        return {
          bindingIntent: {
            sourceType: "compass",
            accountName: "小号",
            accountId: 2,
            connectionId: 43,
            reservationToken: "reservation-current",
          },
        };
      },
      async updateBindingIntent(input) { calls.push(["intent", input.status]); },
    },
    async saveContainerContext(container) { return container; },
    async claimConnection(source) { calls.push(["claim", source]); return { connection: { pageUrl: "" } }; },
    async updateTab() {},
  });

  assert.deepEqual(calls, [
    ["intent", "claiming"],
    ["claim", {
      sourceType: "compass",
      roomName: "",
      accountName: "小号",
      accountId: 2,
      connectionId: 43,
      reservationRequired: true,
      reservationToken: "reservation-current",
    }],
    ["intent", "claimed"],
  ]);
});

test("配对认领将预留围栏传给服务端，已取消的预留不会被重新认领", async () => {
  const updates = [];
  const expired = Object.assign(new Error("本次数据连接预留已失效，请重新开始绑定"), {
    code: "connection_reservation_expired",
  });
  await assert.rejects(() => completePairing({
    input: { containerId: "session-one", code: "once" },
    targetUrl: "https://compass.jinritemai.com/",
    client: {
      async verifyPairing() { return { id: "session-one" }; },
      async getBindingWizardStatus() {
        return {
          bindingIntent: {
            sourceType: "compass",
            roomName: "吹风机直播间",
            accountName: "大号",
            reservationToken: "reservation-current",
          },
        };
      },
      async updateBindingIntent(input) { updates.push(input); },
    },
    async saveContainerContext(container) { return container; },
    async claimConnection(source) {
      assert.equal(source.reservationToken, "reservation-current");
      assert.equal(source.reservationRequired, true);
      throw expired;
    },
    async updateTab() { throw new Error("cancelled reservation must not open the platform page"); },
    normalizeErrorCode(error) { return error.code; },
  }), expired);
  assert.equal(updates.at(-1).status, "claim_failed");
  assert.equal(updates.at(-1).errorCode, "connection_reservation_expired");
});

test("认领失败保留会话和意图，并写入可重试错误", async () => {
  const updates = [];
  const expected = Object.assign(new Error("connection conflict"), { code: "connection_already_bound" });
  await assert.rejects(() => completePairing({
    input: { containerId: "session-one", code: "once" },
    targetUrl: "https://compass.jinritemai.com/",
    client: {
      async verifyPairing() { return { id: "session-one" }; },
      async getBindingWizardStatus() {
        return { bindingIntent: { sourceType: "compass", roomName: "吹风机直播间", accountName: "大号" } };
      },
      async updateBindingIntent(input) { updates.push(input); },
    },
    async saveContainerContext(container) { return container; },
    async claimConnection() { throw expected; },
    async updateTab() { throw new Error("should not update tab"); },
    normalizeErrorCode() { return "connection_conflict"; },
  }), expected);
  assert.equal(updates.at(-1).status, "claim_failed");
  assert.equal(updates.at(-1).errorCode, "connection_conflict");
});

test("状态查询用服务端最终连接事实覆盖 Native 中间事实", async () => {
  const facts = await bindingWizardFacts({
    containerId: "session-one",
    client: {
      async getBindingWizardStatus() {
        return {
          pairing: { status: "verified" },
          bindingIntent: { sourceType: "compass", roomName: "水泵直播间", accountName: "小号", status: "claiming" },
        };
      },
    },
    async listConnections() {
      return [
        { sourceType: "compass", roomName: "其他直播间", accountName: "小号", bindingStatus: "bound" },
        { sourceType: "compass", roomName: "水泵直播间", accountName: "小号", bindingStatus: "bound", pageUrl: "https://compass.jinritemai.com/screen/live" },
      ];
    },
  });
  assert.equal(facts.connection.pageUrl, "https://compass.jinritemai.com/screen/live");
});
