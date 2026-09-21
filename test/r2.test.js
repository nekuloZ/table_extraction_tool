const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const test = require("node:test");

const {
  buildObjectKey,
  createR2Storage,
  decryptBuffer,
} = require("../src/storage/r2");

test('R2 permanent removal uses only the stored key and retries transport failures', async () => {
  const calls = [];
  const storage = createR2Storage({ bucket: 'private', encryptionKey: Buffer.alloc(32, 7).toString('base64') }, {
    sleep: async () => {}, client: { async removeObject(bucket, key) {
      calls.push([bucket, key]);
      if (calls.length === 1) throw Object.assign(new Error('connection reset'), { code: 'ECONNRESET' });
    } },
  });
  await storage.deleteObject('original-key');
  await storage.deleteObject('original-key'); // S3 delete on an absent object is idempotent.
  assert.deepEqual(calls, Array(3).fill(['private', 'original-key']));
  await assert.rejects(storage.deleteObject(''), /Invalid R2 object key/);
  assert.equal(calls.length, 3);
});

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

test("R2 启动校验遇到瞬时网络中断时重试", async () => {
  const delays = [];
  let attempts = 0;
  const storage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
    },
    {
      client: {
        async bucketExists() {
          attempts += 1;
          if (attempts < 3) {
            const error = new Error(
              "Client network socket disconnected before secure TLS connection was established"
            );
            error.code = "ECONNRESET";
            throw error;
          }
          return true;
        },
      },
      sleep: async (delay) => delays.push(delay),
    }
  );

  await storage.assertBucket();

  assert.equal(attempts, 3);
  assert.deepEqual(delays, [300, 600]);
});

test("R2 上传遇到瞬时网络中断时重试并复用同一个对象键", async () => {
  const delays = [];
  let attempts = 0;
  const client = {
    async putObject() {
      attempts += 1;
      if (attempts < 3) {
        const error = new Error("socket hang up");
        error.code = "ECONNRESET";
        throw error;
      }
    },
  };
  const storage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
    },
    {
      client,
      randomId: () => "stable-id",
      randomBytes: () => Buffer.alloc(12, 3),
      sleep: async (delay) => delays.push(delay),
    }
  );

  const objectKey = await storage.uploadBuffer({
    buffer: Buffer.from("image"),
    filename: "dashboard.png",
    contentType: "image/png",
  });

  assert.equal(attempts, 3);
  assert.deepEqual(delays, [300, 600]);
  assert.match(objectKey, /stable-id-dashboard.png$/);
});

test("R2 下载流中断时重新下载并恢复原图", async () => {
  const encryptionKey = Buffer.alloc(32, 7);
  let encrypted;
  const uploadClient = {
    async putObject(bucket, objectKey, buffer) {
      encrypted = buffer;
    },
  };
  const uploadStorage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      encryptionKey: encryptionKey.toString("base64"),
    },
    {
      client: uploadClient,
      randomId: () => "download-id",
      randomBytes: () => Buffer.alloc(12, 3),
    }
  );
  const objectKey = await uploadStorage.uploadBuffer({
    buffer: Buffer.from("image"),
    filename: "dashboard.png",
    contentType: "image/png",
  });
  let attempts = 0;
  const downloadStorage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      encryptionKey: encryptionKey.toString("base64"),
    },
    {
      client: {
        async getObject() {
          attempts += 1;
          if (attempts === 1) {
            return Readable.from(
              (async function* interruptedStream() {
                yield encrypted.subarray(0, 8);
                const error = new Error("read ECONNRESET");
                error.code = "ECONNRESET";
                throw error;
              })()
            );
          }
          return Readable.from([encrypted]);
        },
      },
      sleep: async () => {},
    }
  );

  const restored = await downloadStorage.downloadBuffer(objectKey);

  assert.equal(attempts, 2);
  assert.equal(restored.toString(), "image");
});

test("R2 网络重试耗尽后返回可展示的 502 错误", async () => {
  let attempts = 0;
  const storage = createR2Storage(
    {
      bucket: "private-bucket",
      prefix: "table-extraction",
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
    },
    {
      client: {
        async putObject() {
          attempts += 1;
          const error = new Error("socket hang up");
          error.code = "ECONNRESET";
          throw error;
        },
      },
      randomId: () => "failed-id",
      randomBytes: () => Buffer.alloc(12, 3),
      sleep: async () => {},
    }
  );

  await assert.rejects(
    storage.uploadBuffer({
      buffer: Buffer.from("image"),
      filename: "dashboard.png",
      contentType: "image/png",
    }),
    (error) => {
      assert.equal(error.status, 502);
      assert.equal(error.expose, true);
      assert.equal(error.message, "图片存储服务连接失败，请稍后重试");
      assert.equal(error.cause.code, "ECONNRESET");
      return true;
    }
  );
  assert.equal(attempts, 3);
});
