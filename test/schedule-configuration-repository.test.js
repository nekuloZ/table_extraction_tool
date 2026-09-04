const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleConfigurationRepository,
} = require("../src/db/repositories/schedule-configuration-repository");

function duplicateLiveAccountNameError() {
  const error = new Error("duplicate key value violates unique constraint");
  error.code = "23505";
  error.constraint = "live_accounts_active_normalized_name_uidx";
  return error;
}

test("账号管理将活跃同名约束转换为可处理的稳定冲突", async () => {
  const repository = createScheduleConfigurationRepository({
    async query() {
      throw duplicateLiveAccountNameError();
    },
  });

  for (const operation of [
    () => repository.createLiveAccount({
      displayName: "吹风机小号",
      normalizedName: "吹风机小号",
    }),
    () => repository.renameLiveAccount({
      accountId: 8,
      displayName: "吹风机小号",
      normalizedName: "吹风机小号",
    }),
  ]) {
    await assert.rejects(operation, (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "LIVE_ACCOUNT_NAME_CONFLICT");
      assert.equal(error.message, "账号名称已存在，请复用现有账号");
      return true;
    });
  }
});
