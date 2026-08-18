const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const {
  assertInputEvidenceAvailable,
} = require("../src/services/sheet-input-evidence");
const { stableStringify } = require("../src/services/sheet-input-token");

const buffer = Buffer.from("evidence-content");
const contentSha256 = crypto.createHash("sha256").update(buffer).digest("hex");

test("有对象证据的候选采用前必须重新读取并校验摘要", async () => {
  const result = await assertInputEvidenceAvailable(
    {
      source_type: "ocr_manual",
      evidence: [{ object_key: "gate/evidence.png", content_sha256: contentSha256 }],
    },
    { downloadObject: async () => buffer }
  );
  assert.deepEqual(result, { checked: 1 });

  await assert.rejects(
    () =>
      assertInputEvidenceAvailable(
        {
          source_type: "ocr_manual",
          evidence: [{ object_key: "gate/evidence.png", content_sha256: contentSha256 }],
        },
        { downloadObject: async () => Buffer.from("tampered") }
      ),
    { code: "EVIDENCE_UNAVAILABLE" }
  );
});

test("证据读取失败会阻断采用，但无截图人工核算不伪造证据", async () => {
  await assert.rejects(
    () =>
      assertInputEvidenceAvailable(
        {
          source_type: "plugin_auto",
          evidence: [{ object_key: "gate/missing.png", content_sha256: contentSha256 }],
        },
        { downloadObject: async () => { throw new Error("missing"); } }
      ),
    { code: "EVIDENCE_UNAVAILABLE" }
  );
  assert.deepEqual(
    await assertInputEvidenceAvailable({ source_type: "manual_calculated", evidence: [] }),
    { checked: 0 }
  );
});

test("插件内联证据使用已持久化原始载荷重新计算摘要", async () => {
  const rawPayload = {
    capturedAt: "2026-08-18T03:50:39.077Z",
    metrics: { liveRevenue: 3000, qianchuanSpend: 394.71 },
  };
  const inlineHash = crypto
    .createHash("sha256")
    .update(stableStringify(rawPayload))
    .digest("hex");
  const input = {
    source_type: "plugin_auto",
    raw_payload: rawPayload,
    evidence: [{ inlinePayload: true, contentSha256: inlineHash }],
  };

  assert.deepEqual(await assertInputEvidenceAvailable(input), { checked: 1 });

  await assert.rejects(
    () =>
      assertInputEvidenceAvailable({
        ...input,
        evidence: [{ inlinePayload: true, contentSha256 }],
      }),
    { code: "EVIDENCE_UNAVAILABLE" }
  );
});
