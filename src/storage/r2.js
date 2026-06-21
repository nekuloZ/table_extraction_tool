const crypto = require("node:crypto");
const path = require("node:path");
const { Client: MinioClient } = require("minio");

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

function createR2Storage(config, dependencies = {}) {
  const client = dependencies.client || createMinioClient(config);
  const randomId =
    dependencies.randomId ||
    (() => crypto.randomUUID().replaceAll("-", ""));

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
      await client.putObject(
        config.bucket,
        objectKey,
        buffer,
        buffer.length,
        { "Content-Type": contentType }
      );
      return objectKey;
    },

    getSignedUrl(objectKey) {
      return client.presignedGetObject(
        config.bucket,
        objectKey,
        config.signedUrlExpirySeconds
      );
    },
  };
}

module.exports = {
  buildObjectKey,
  createR2Storage,
  sanitizeFilename,
};
