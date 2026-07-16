const crypto = require("node:crypto");
const fsPromises = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

function browserSessionWorkstationIdentityPath({
  localAppData = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
} = {}) {
  return path.join(localAppData, "BrowserSessionAgent", "workstation-identity.json");
}

function workstationIdentityError(message) {
  const error = new Error(message);
  error.code = "browser_session_workstation_identity_invalid";
  return error;
}

function normalizeWorkstationIdentity(value = {}) {
  const identity = {
    id: String(value.id || "").trim(),
    label: String(value.label || "").trim(),
    credential: String(value.credential || "").trim(),
    createdAt: String(value.createdAt || "").trim(),
  };
  if (!identity.id || !identity.label || !identity.credential) {
    throw workstationIdentityError("浏览器会话代理电脑身份文件损坏，请重新安装或联系管理员");
  }
  return identity;
}

async function readWorkstationIdentity(identityPath, fileSystem) {
  let parsed;
  try {
    parsed = JSON.parse(await fileSystem.readFile(identityPath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") throw error;
    throw workstationIdentityError("浏览器会话代理电脑身份文件损坏，请重新安装或联系管理员");
  }
  return normalizeWorkstationIdentity(parsed);
}

async function loadOrCreateBrowserSessionWorkstationIdentity({
  identityPath = browserSessionWorkstationIdentityPath(),
  fileSystem = fsPromises,
  hostname = os.hostname,
  randomUUID = crypto.randomUUID,
  randomBytes = crypto.randomBytes,
  now = () => new Date(),
} = {}) {
  await fileSystem.mkdir(path.dirname(identityPath), { recursive: true });
  try {
    return await readWorkstationIdentity(identityPath, fileSystem);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const identity = normalizeWorkstationIdentity({
    id: `workstation-${randomUUID()}`,
    label: String(hostname() || "运营电脑").trim() || "运营电脑",
    credential: randomBytes(16).toString("hex"),
    createdAt: now().toISOString(),
  });
  try {
    await fileSystem.writeFile(
      identityPath,
      JSON.stringify(identity, null, 2) + "\n",
      { encoding: "utf8", flag: "wx" }
    );
    return identity;
  } catch (error) {
    if (error?.code === "EEXIST") {
      return readWorkstationIdentity(identityPath, fileSystem);
    }
    throw error;
  }
}

module.exports = {
  browserSessionWorkstationIdentityPath,
  loadOrCreateBrowserSessionWorkstationIdentity,
  normalizeWorkstationIdentity,
};
