const { randomBytes } = require("node:crypto");
const { spawn } = require("node:child_process");
const path = require("node:path");

const IMAGE = "postgres:16-alpine";
const DEFAULT_DATABASE = "table_extraction_gate";
const DEFAULT_USER = "gate_user";
const STARTUP_TIMEOUT_MS = 60_000;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function assertGateConnectionString(value, { databasePrefix = DEFAULT_DATABASE } = {}) {
  const connectionString = String(value || "").trim();
  if (!connectionString) throw new Error("POSTGRES_GATE_URL is required");

  const url = new URL(connectionString);
  const database = url.pathname.replace(/^\//, "");
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error("POSTGRES_GATE_URL must point to a local isolated database");
  }
  if (!database.startsWith(databasePrefix)) {
    throw new Error(`POSTGRES_GATE_URL database must start with ${databasePrefix}`);
  }
  return connectionString;
}

function resolveVerifyScript(relativePath, { root = process.cwd() } = {}) {
  const normalizedRoot = path.resolve(root);
  const scriptsDirectory = path.join(normalizedRoot, "scripts");
  const candidate = String(relativePath || "").trim();
  if (!candidate) throw new Error("A verifier script is required");

  const resolved = path.resolve(normalizedRoot, candidate);
  if (
    path.extname(resolved) !== ".js" ||
    !resolved.startsWith(`${scriptsDirectory}${path.sep}`)
  ) {
    throw new Error("Verifier script must be a JavaScript file inside scripts/");
  }
  return resolved;
}

function run(command, args, { env = process.env, output = "inherit" } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env,
      stdio: output === "inherit" ? "inherit" : ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    if (output !== "inherit") {
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
    }
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) return resolve({ stdout, stderr });
      const error = new Error(`${command} ${args.join(" ")} failed with exit code ${code}`);
      error.stdout = stdout;
      error.stderr = stderr;
      reject(error);
    });
  });
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function firstPublishedPort(output) {
  const match = String(output || "").match(/:(\d+)\s*$/m);
  return match ? Number(match[1]) : null;
}

async function waitForGate(containerName, { user, database }) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const port = firstPublishedPort(
        (await run("docker", ["port", containerName, "5432"], { output: "capture" })).stdout
      );
      if (!port) throw new Error("Docker has not published a local PostgreSQL port yet");
      await run("docker", ["exec", containerName, "pg_isready", "-U", user, "-d", database], {
        output: "capture",
      });
      // Docker Desktop 在首次接受连接后仍可能短暂重启 Postgres；二次探测后再交给 verifier。
      await sleep(500);
      await run("docker", ["exec", containerName, "pg_isready", "-U", user, "-d", database], {
        output: "capture",
      });
      return port;
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }
  throw new Error(
    `local PostgreSQL gate did not become ready within ${STARTUP_TIMEOUT_MS}ms: ${
      lastError?.message || "unknown error"
    }`
  );
}

async function runLocalPostgresGate({
  verifyScript,
  database = DEFAULT_DATABASE,
  user = DEFAULT_USER,
  image = IMAGE,
  env = process.env,
} = {}) {
  const resolvedVerifyScript = resolveVerifyScript(verifyScript);
  const databaseName = String(database || "").trim();
  if (!databaseName.startsWith(DEFAULT_DATABASE)) {
    throw new Error(`Gate database must start with ${DEFAULT_DATABASE}`);
  }

  const suffix = `${process.pid}-${Date.now()}`;
  const containerName = `table-extraction-gate-${suffix}`;
  const password = randomBytes(18).toString("hex");
  let started = false;
  let failure = null;

  try {
    await run(
      "docker",
      [
        "run",
        "-d",
        "--rm",
        "--name",
        containerName,
        "-e",
        `POSTGRES_DB=${databaseName}`,
        "-e",
        `POSTGRES_USER=${user}`,
        "-e",
        `POSTGRES_PASSWORD=${password}`,
        "-P",
        image,
      ],
      { output: "capture" }
    );
    started = true;
    const port = await waitForGate(containerName, { user, database: databaseName });
    const gateUrl = `postgresql://${user}:${password}@127.0.0.1:${port}/${databaseName}`;
    await run(process.execPath, [resolvedVerifyScript], {
      env: { ...env, POSTGRES_GATE_URL: gateUrl },
    });
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (started) {
      try {
        await run("docker", ["stop", containerName], { output: "capture" });
      } catch (cleanupError) {
        if (!failure) throw cleanupError;
        process.stderr.write(
          `\nPostgreSQL gate cleanup failed for ${containerName}: ${cleanupError.message}\n`
        );
      }
    }
  }
}

module.exports = {
  DEFAULT_DATABASE,
  assertGateConnectionString,
  resolveVerifyScript,
  runLocalPostgresGate,
};
