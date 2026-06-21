const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const test = require("node:test");

const {
  buildObjectKey,
  createR2Storage,
  decryptBuffer,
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

test("R2 中只保存 AES-GCM 密文，读取时恢复原图", async () => {
  const calls = [];
  let storedBuffer;
  const encryptionKey = Buffer.alloc(32, 7);
  const client = {
    async putObject(bucket, objectKey, buffer, size, metadata) {
      calls.push({ type: "put", bucket, objectKey, size, metadata });
      storedBuffer = buffer;
      assert.notEqual(buffer.toString(), "image");
    },
    async getObject(bucket, objectKey) {
      calls.push({ type: "get", bucket, objectKey });
      return Readable.from([storedBuffer]);
    },
  };
  const storage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      encryptionKey: encryptionKey.toString("base64"),
    },
    {
      client,
      randomId: () => "id1",
      randomBytes: () => Buffer.alloc(12, 3),
    }
  );

  const objectKey = await storage.uploadBuffer({
    buffer: Buffer.from("image"),
    filename: "dashboard.png",
    contentType: "image/png",
    now: new Date("2026-06-21T06:30:00.000Z"),
  });
  const restored = await storage.downloadBuffer(objectKey);

  assert.equal(
    objectKey,
    "table-extraction/2026/06/21/id1-dashboard.png"
  );
  assert.equal(restored.toString(), "image");
  assert.equal(calls[0].metadata["Content-Type"], "application/octet-stream");
  assert.equal(decryptBuffer(storedBuffer, encryptionKey).toString(), "image");
});
