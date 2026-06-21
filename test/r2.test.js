const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildObjectKey,
  createR2Storage,
} = require("../src/storage/r2");

test("R2 object key 使用独立前缀并清理文件名", () => {
  const key = buildObjectKey({
    prefix: "table-extraction",
    filename: "../直播 看板.png",
    now: new Date("2026-06-21T06:30:00.000Z"),
    randomId: "abc123",
  });

  assert.equal(
    key,
    "table-extraction/2026/06/21/abc123-直播-看板.png"
  );
});

test("私有 R2 上传只返回 object key，查看时生成短期签名地址", async () => {
  const calls = [];
  const client = {
    async putObject(bucket, objectKey, buffer, size, metadata) {
      calls.push({ type: "put", bucket, objectKey, size, metadata });
      assert.equal(buffer.toString(), "image");
    },
    async presignedGetObject(bucket, objectKey, expiry) {
      calls.push({ type: "sign", bucket, objectKey, expiry });
      return "https://signed.example/image";
    },
  };
  const storage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      signedUrlExpirySeconds: 900,
    },
    { client, randomId: () => "id1" }
  );

  const objectKey = await storage.uploadBuffer({
    buffer: Buffer.from("image"),
    filename: "dashboard.png",
    contentType: "image/png",
    now: new Date("2026-06-21T06:30:00.000Z"),
  });
  const url = await storage.getSignedUrl(objectKey);

  assert.equal(
    objectKey,
    "table-extraction/2026/06/21/id1-dashboard.png"
  );
  assert.equal(url, "https://signed.example/image");
  assert.equal(calls[0].metadata["Content-Type"], "image/png");
  assert.equal(calls[1].expiry, 900);
});
