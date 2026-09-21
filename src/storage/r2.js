const crypto = require("node:crypto");
const path = require("node:path");
const { Client: MinioClient } = require("minio");

const ENCRYPTION_MAGIC = Buffer.from("R2E1");
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

function getDateParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
}

function sanitizeFilename(filename) {
  const basename = path.basename(String(filename || "upload.png"));
  return (
    basename
      .normalize("NFKC")
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}._-]+/gu, "-")
      .replace(/-+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "") || "upload.png"
  );
}

function buildObjectKey({
  prefix = "table-extraction",
  filename,
  now = new Date(),
  randomId = crypto.randomUUID(),
}) {
  const { year, month, day } = getDateParts(now);
  const cleanPrefix = String(prefix).replace(/^\/+|\/+$/g, "");
  const cleanFilename = sanitizeFilename(filename);
  return `${cleanPrefix}/${year}/${month}/${day}/${randomId}-${cleanFilename}`;
}

function createMinioClient(config) {
  const endpoint = new URL(config.endpoint);
  return new MinioClient({
    endPoint: endpoint.hostname,
    port: endpoint.port
      ? Number(endpoint.port)
      : endpoint.protocol === "https:"
        ? 443
        : 80,
    useSSL: endpoint.protocol === "https:",
    accessKey: config.accessKeyId,
    secretKey: config.secretAccessKey,
  });
}

function decodeEncryptionKey(value) {
  const key = Buffer.from(String(value || ""), "base64");
  if (key.length !== 32) {
    throw new Error("R2_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  return key;
}

function encryptBuffer(buffer, key, randomBytes = crypto.randomBytes) {
  const iv = randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([ENCRYPTION_MAGIC, iv, authTag, ciphertext]);
}

function decryptBuffer(buffer, key) {
  const minimumLength =
    ENCRYPTION_MAGIC.length + IV_BYTES + AUTH_TAG_BYTES;
  if (
    buffer.length < minimumLength ||
    !buffer.subarray(0, ENCRYPTION_MAGIC.length).equals(ENCRYPTION_MAGIC)
  ) {
    throw new Error("Invalid encrypted R2 object");
  }
  const ivStart = ENCRYPTION_MAGIC.length;
  const tagStart = ivStart + IV_BYTES;
  const dataStart = tagStart + AUTH_TAG_BYTES;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    buffer.subarray(ivStart, tagStart)
  );
  decipher.setAuthTag(buffer.subarray(tagStart, dataStart));
  return Buffer.concat([
    decipher.update(buffer.subarray(dataStart)),
    decipher.final(),
  ]);
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
const RETRYABLE_STORAGE_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "ESOCKETTIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
]);

function isRetryableStorageError(error) {
  const code = String(error?.code || error?.cause?.code || "");
  const message = String(error?.message || "").toLowerCase();
  return (
    RETRYABLE_STORAGE_CODES.has(code) ||
    message.includes("socket hang up") ||
    message.includes("timeout") ||
    message.includes("disconnected before secure tls connection")
  );
}

function publicStorageError(error) {
  const wrapped = new Error("图片存储服务连接失败，请稍后重试");
  wrapped.status = 502;
  wrapped.expose = true;
  wrapped.cause = error;
  return wrapped;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withStorageRetry(
  operation,
  { sleep = wait, maxAttempts = 3, retryDelayMs = 300 } = {}
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableStorageError(error)) throw error;
      if (attempt === maxAttempts) throw publicStorageError(error);
      await sleep(retryDelayMs * 2 ** (attempt - 1));
    }
  }
}


function createR2Storage(config, dependencies = {}) {
  const client = dependencies.client || createMinioClient(config);
  const encryptionKey = decodeEncryptionKey(config.encryptionKey);
  const randomId =
    dependencies.randomId ||
    (() => crypto.randomUUID().replaceAll("-", ""));
  const randomBytes = dependencies.randomBytes || crypto.randomBytes;
  const sleep = dependencies.sleep || wait;

  return {
    async assertBucket() {
      const exists = await withStorageRetry(
        () => client.bucketExists(config.bucket),
        { sleep }
      );
      if (!exists) {
        throw new Error(`R2 bucket "${config.bucket}" does not exist`);
      }
    },

    async uploadBuffer({ buffer, filename, contentType, now = new Date() }) {
      const objectKey = buildObjectKey({
        prefix: config.prefix,
        filename,
        now,
        randomId: randomId(),
      });
      const encrypted = encryptBuffer(
        buffer,
        encryptionKey,
        randomBytes
      );
      await withStorageRetry(
        async () => {
          await client.putObject(
            config.bucket,
            objectKey,
            encrypted,
            encrypted.length,
            {
              "Content-Type": "application/octet-stream",
              "X-Amz-Meta-Original-Content-Type": contentType,
            }
          );
        },
        { sleep }
      );
      return objectKey;
    },

    async deleteObject(objectKey) {
      if (!objectKey || typeof objectKey !== 'string') throw new Error('Invalid R2 object key');
      await withStorageRetry(() => client.removeObject(config.bucket, objectKey), { sleep });
    },

    async downloadBuffer(objectKey) {
      return withStorageRetry(
        async () => {
          const stream = await client.getObject(config.bucket, objectKey);
          return decryptBuffer(
            await streamToBuffer(stream),
            encryptionKey
          );
        },
        { sleep }
      );
    },
  };
}

module.exports = {
  buildObjectKey,
  createR2Storage,
  decodeEncryptionKey,
  decryptBuffer,
  encryptBuffer,
  sanitizeFilename,
};
