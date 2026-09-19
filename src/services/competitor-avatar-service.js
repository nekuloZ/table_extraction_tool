const https = require("node:https");
const dns = require("node:dns");
const { BlockList } = require("node:net");
const { imageSize } = require("image-size");
const sharp = require("sharp");

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_TIMEOUT_MS = 10000;
const TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const blocked = new BlockList();
for (const [address, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) blocked.addSubnet(address, prefix);

function avatarError(code = "AVATAR_SAVE_FAILED", status = 502) {
  return Object.assign(new Error("头像保存失败，原资料未更改。请重新确认资料后重试。"), { code, status, expose: true });
}

function validateAvatarUrl(value) {
  let url;
  try { url = new URL(value); } catch (_) { throw avatarError("AVATAR_URL_REJECTED"); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash || (url.port && url.port !== "443")
    || !/^(?:[a-z0-9-]+\.)+(?:douyinpic\.com|douyincdn\.com|byteimg\.com)$/.test(url.hostname)) {
    throw avatarError("AVATAR_URL_REJECTED");
  }
  return url;
}

// Use the checked DNS result for this socket; do not re-resolve after validation.
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { family: 4, all: true }, (error, addresses) => {
    if (error) return callback(avatarError("AVATAR_DOWNLOAD_FAILED"));
    if (!addresses.length || addresses.some(({ address }) => blocked.check(address, "ipv4"))) {
      return callback(avatarError("AVATAR_URL_REJECTED"));
    }
    if (options?.all) return callback(null, addresses);
    callback(null, addresses[0].address, 4);
  });
}

async function inspectAvatar(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_AVATAR_BYTES) throw avatarError("AVATAR_IMAGE_REJECTED");
  let dimensions;
  try { dimensions = imageSize(buffer); } catch (_) { throw avatarError("AVATAR_IMAGE_REJECTED"); }
  const contentType = TYPES[dimensions.type];
  if (!contentType || !dimensions.width || !dimensions.height || dimensions.width > 4096 || dimensions.height > 4096) {
    throw avatarError("AVATAR_IMAGE_REJECTED");
  }
  try {
    // Dimensions alone accept truncated or corrupt pixel data. Decode every
    // frame before saving while retaining the original image bytes and format.
    await sharp(buffer, { failOn: "warning", limitInputPixels: 4096 * 4096, animated: true })
      .raw().toBuffer();
  } catch (_) { throw avatarError("AVATAR_IMAGE_REJECTED"); }
  return { buffer, contentType, extension: dimensions.type };
}

async function downloadAvatar(value, { get = https.get, timeoutMs = AVATAR_TIMEOUT_MS } = {}) {
  const deadline = Date.now() + timeoutMs;
  let url = validateAvatarUrl(value);
  for (let redirects = 0; redirects <= 2; redirects++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw avatarError("AVATAR_DOWNLOAD_TIMEOUT");
    const result = await new Promise((resolve, reject) => {
      let request;
      const timer = setTimeout(() => request?.destroy(avatarError("AVATAR_DOWNLOAD_TIMEOUT")), remaining);
      const fail = error => { clearTimeout(timer); reject(avatarError(error?.code?.startsWith("AVATAR_") ? error.code : "AVATAR_DOWNLOAD_FAILED")); };
      try {
        request = get(url, { lookup: publicLookup, family: 4, headers: { Accept: "image/png,image/jpeg,image/webp" } }, response => {
          response.on("error", fail);
          if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
            clearTimeout(timer);
            response.destroy();
            try { resolve({ redirect: validateAvatarUrl(new URL(response.headers.location, url).href) }); }
            catch (_) { reject(avatarError("AVATAR_URL_REJECTED")); }
            return;
          }
          const contentType = String(response.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
          if (response.statusCode !== 200 || !Object.values(TYPES).includes(contentType)
            || Number(response.headers["content-length"]) > MAX_AVATAR_BYTES) {
            clearTimeout(timer); response.destroy(); reject(avatarError("AVATAR_DOWNLOAD_FAILED")); return;
          }
          const chunks = [];
          let size = 0;
          response.on("data", chunk => {
            size += chunk.length;
            if (size > MAX_AVATAR_BYTES) { response.destroy(); request.destroy(); fail(avatarError("AVATAR_IMAGE_REJECTED")); }
            else chunks.push(chunk);
          });
          response.on("aborted", () => fail(avatarError("AVATAR_DOWNLOAD_FAILED")));
          response.on("end", async () => {
            clearTimeout(timer);
            try {
              const image = await inspectAvatar(Buffer.concat(chunks));
              if (image.contentType !== contentType) throw avatarError("AVATAR_IMAGE_REJECTED");
              resolve(image);
            } catch (error) { fail(error); }
          });
        });
        request.on("error", fail);
      } catch (error) { fail(error); }
    });
    if (!result.redirect) return result;
    url = result.redirect;
  }
  throw avatarError("AVATAR_REDIRECT_LIMIT");
}

function createCompetitorAvatarService({ storage, download = downloadAvatar }) {
  return {
    async prepare(sourceUrl) {
      if (!sourceUrl) return null;
      try {
        validateAvatarUrl(sourceUrl);
        const image = await download(sourceUrl);
        const verified = await inspectAvatar(image.buffer);
        const objectKey = await storage.uploadBuffer({ buffer: verified.buffer,
          filename: `competitor-avatar.${verified.extension}`, contentType: verified.contentType });
        if (typeof objectKey !== "string" || !objectKey) throw avatarError();
        return { sourceUrl, objectKey, contentType: verified.contentType };
      } catch (error) {
        // Never leak the signed source URL, storage configuration or provider error.
        throw avatarError(error?.code?.startsWith("AVATAR_") ? error.code : "AVATAR_SAVE_FAILED");
      }
    },
    async read(asset) {
      if (!asset?.avatar_object_key) {
        throw Object.assign(new Error("尚未保存头像文件，请更新资料"), { status: 404, code: "AVATAR_NOT_FOUND", expose: true });
      }
      try {
        const image = await inspectAvatar(await storage.downloadBuffer(asset.avatar_object_key));
        if (image.contentType !== asset.avatar_content_type) throw avatarError();
        return image;
      } catch (_) {
        throw Object.assign(new Error("头像读取失败，请稍后重试"), { status: 502, code: "AVATAR_READ_FAILED", expose: true });
      }
    },
  };
}

module.exports = { createCompetitorAvatarService, downloadAvatar, validateAvatarUrl, inspectAvatar, publicLookup, MAX_AVATAR_BYTES };
