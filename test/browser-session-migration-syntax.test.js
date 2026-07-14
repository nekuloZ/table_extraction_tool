const assert = require("node:assert/strict");
const test = require("node:test");

const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("浏览器会话迁移的匿名代码块使用有效 PostgreSQL dollar quote", () => {
  const browserSessionGroup = MIGRATION_GROUPS.find(
    (group) => group.name === "browser_sessions"
  );
  const browserSessionSql = browserSessionGroup.migrations.join("\n");

  assert.match(browserSessionSql, /DO \$migration\$/);
  assert.doesNotMatch(browserSessionSql, /DO \$\s*\n/);
  assert.doesNotMatch(browserSessionSql, /END \$\s*\n/);
});
