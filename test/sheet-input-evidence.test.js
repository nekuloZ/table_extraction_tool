const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const {
  assertInputEvidenceAvailable,
} = require("../src/services/sheet-input-evidence");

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
