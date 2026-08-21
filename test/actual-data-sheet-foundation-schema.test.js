const assert = require("node:assert/strict");
const test = require("node:test");

const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("实际数据单基础 schema 记录发生状态、实际输入与两类审计版本", () => {
  const group = MIGRATION_GROUPS.find(
    (item) => item.name === "actual_data_sheet_foundation"
  );
  assert.ok(group);
  const sql = group.migrations.join("\n");

  assert.match(sql, /occurrence_state TEXT NOT NULL DEFAULT 'waiting'/i);
  assert.match(sql, /has_actual_input BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(sql, /actual_streamer_id BIGINT/i);
  assert.match(sql, /live_data_sheets_recorded_scope_idx/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS live_data_sheet_context_versions/i);
  assert.match(sql, /UNIQUE \(live_data_sheet_id, version_no\)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS qianchuan_live_sheet_link_versions/i);
  assert.match(sql, /现有实际信息基线/i);
  assert.match(sql, /由关联排班的稳定主播档案回填/i);
  assert.match(sql, /由前序实际主播身份同步/i);
  assert.match(sql, /child\.segment_no > 1/i);
  assert.match(sql, /version\.reason = '新增续播'/i);
  assert.match(sql, /sheet\.host_name\) = BTRIM\(entry\.host_name_snapshot\)/i);
  assert.match(sql, /sheet\.actual_context ->> 'host_name'/i);
  assert.match(sql, /现有关联基线/i);
});
