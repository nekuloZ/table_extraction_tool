const { EventEmitter } = require("node:events");
const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createCollaborationEventHub,
} = require("../src/realtime/collaboration-events");
const { createAuditContext, maskIp } = require("../src/collaboration/audit-context");
const { createCollaborationNotifier } = require("../src/collaboration/notifier");
const { MIGRATION_GROUPS } = require("../src/db/migrations");
const { createLiveDataSheetRepository } = require("../src/db/repositories/live-data-sheet-repository");
const { createQianchuanDataSheetRepository } = require("../src/db/repositories/qianchuan-data-sheet-repository");

class FakeResponse {
  constructor() {
    this.headers = {};
    this.chunks = [];
    this.writableEnded = false;
  }

  status(code) {
    this.statusCode = code;
    return this;
  }

  set(headers) {
    Object.assign(this.headers, headers);
    return this;
  }

  flushHeaders() {}

  write(value) {
    this.chunks.push(String(value));
  }

  end() {
    this.writableEnded = true;
  }
}

test("协作 SSE 发布变更并在客户端关闭后释放连接", () => {
  const hub = createCollaborationEventHub({ heartbeatMs: 60_000 });
  const request = new EventEmitter();
  const response = new FakeResponse();

  hub.connect(request, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["Content-Type"], "text/event-stream");
  assert.match(response.chunks.join(""), /event: ready/);

  assert.equal(
    hub.publish({
      topics: ["schedule", "schedule", "live-data"],
      resourceType: "schedule_entry",
      resourceId: 42,
      operation: "apply_operations",
    }),
    1
  );
  const output = response.chunks.join("");
  assert.match(output, /event: changed/);
  assert.match(output, /"topics":\["schedule","live-data"\]/);
  assert.match(output, /"resourceId":42/);

  request.emit("close");
  assert.equal(hub.getClientCount(), 0);
  hub.close();
});

test("协作审计只保留 IP 掩码和 HMAC 指纹", () => {
  const request = { ip: "203.0.113.72" };
  const first = createAuditContext(request, "audit-secret");
  const second = createAuditContext(request, "audit-secret");

  assert.equal(maskIp(request.ip), "203.0.113.*");
  assert.equal(maskIp("2001:db8:abcd:42::9"), "2001:db8:abcd::*");
  assert.equal(first.ipMask, "203.0.113.*");
  assert.equal(first.ipFingerprint, second.ipFingerprint);
  assert.notEqual(first.ipFingerprint, request.ip);
  assert.equal(first.ipFingerprint.length, 64);
});

test("协作通知先写审计，再广播规范化变更主题", async () => {
  const calls = [];
  const notifier = createCollaborationNotifier({
    auditRepository: {
      async record(input) {
        calls.push(["audit", input]);
      },
    },
    eventHub: {
      publish(input) {
        calls.push(["event", input]);
        return 2;
      },
    },
    logger: { info() {}, error() {} },
  });

  await notifier.recordChange({
    topics: ["live-data", "comparison"],
    resourceType: "live_data_sheet",
    resourceId: 17,
    operation: "confirm",
    changedFields: ["finalMetrics"],
    auditContext: { ipFingerprint: "hash", ipMask: "203.0.113.*" },
  });

  assert.deepEqual(calls, [
    [
      "audit",
      {
        topics: ["live-data", "comparison"],
        resourceType: "live_data_sheet",
        resourceId: 17,
        operation: "confirm",
        changedFields: ["finalMetrics"],
        auditContext: { ipFingerprint: "hash", ipMask: "203.0.113.*" },
      },
    ],
    [
      "event",
      {
        topics: ["live-data", "comparison"],
        resourceType: "live_data_sheet",
        resourceId: 17,
        operation: "confirm",
      },
    ],
  ]);
});

test("协作迁移包含版本号和 90 天可清理审计表", () => {
  const collaboration = MIGRATION_GROUPS.find(
    (group) => group.name === "collaboration"
  );
  const sql = collaboration.migrations.join("\n");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS collaboration_audit/i);
  assert.match(sql, /ip_fingerprint TEXT/i);
  assert.match(sql, /ip_mask TEXT NOT NULL DEFAULT 'unknown'/i);
});

test("数据单确认和实际信息写入携带完整版本条件", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [{ id: 7 }] };
    },
  };
  const live = createLiveDataSheetRepository(pool);
  const qianchuan = createQianchuanDataSheetRepository(pool);

  await live.confirmSheet(7, {
    manual_overrides: {},
    final_metrics: {},
    calculated_metrics: {},
    expected_revision: 4,
  });
  await live.updateContext(7, {
    room_name: "水泵直播间",
    host_name: "kimi",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
    expected_revision: 5,
  });
  await qianchuan.confirmWithRawMetrics(7, {
    raw_metrics: {},
    normalized_metrics: {},
    final_metrics: {},
    manual_overrides: {},
    calculation_warnings: [],
    expected_revision: 6,
  });

  assert.match(
    calls[0].sql,
    /WHERE id = \$7[\s\S]*AND occurrence_state IN \('waiting', 'recorded'\)[\s\S]*AND status = 'needs_review'[\s\S]*AND \(\$8::bigint IS NULL OR revision = \$8\)/
  );
  assert.equal(calls[0].params.at(-1), 4);
  assert.match(calls[1].sql, /WHERE id = \$10 AND \(\$11::bigint IS NULL OR revision = \$11\)/);
  assert.equal(calls[1].params[10], 5);
  assert.match(calls[2].sql, /WHERE id = \$6 AND \(\$7::bigint IS NULL OR revision = \$7\)/);
  assert.equal(calls[2].params.at(-1), 6);
});
