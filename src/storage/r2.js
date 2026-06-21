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

function createR2Storage(config, dependencies = {}) {
  const client = dependencies.client || createMinioClient(config);
  const encryptionKey = decodeEncryptionKey(config.encryptionKey);
  const randomId =
    dependencies.randomId ||
    (() => crypto.randomUUID().replaceAll("-", ""));
  const randomBytes = dependencies.randomBytes || crypto.randomBytes;

  return {
    async assertBucket() {
      const exists = await client.bucketExists(config.bucket);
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
      return objectKey;
    },

    async downloadBuffer(objectKey) {
      const stream = await client.getObject(config.bucket, objectKey);
      return decryptBuffer(
        await streamToBuffer(stream),
        encryptionKey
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
