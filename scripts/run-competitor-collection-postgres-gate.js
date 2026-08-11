const { randomBytes } = require("node:crypto");
const { spawn } = require("node:child_process");

const IMAGE = "postgres:16-alpine";
const DATABASE = "table_extraction_gate";
const USER = "gate_user";
const STARTUP_TIMEOUT_MS = 60_000;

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

async function waitForGate(containerName) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const port = firstPublishedPort((await run("docker", ["port", containerName, "5432"], { output: "capture" })).stdout);
      if (!port) throw new Error("Docker has not published a local PostgreSQL port yet");
      await run("docker", ["exec", containerName, "pg_isready", "-U", USER, "-d", DATABASE], { output: "capture" });
      return port;
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }
  throw new Error(`local PostgreSQL gate did not become ready within ${STARTUP_TIMEOUT_MS}ms: ${lastError?.message || "unknown error"}`);
}

async function main() {
  const suffix = `${process.pid}-${Date.now()}`;
  const containerName = `table-extraction-gate-${suffix}`;
  const password = randomBytes(18).toString("hex");
  let started = false;
  let failure = null;

  try {
    await run("docker", [
      "run", "-d", "--rm", "--name", containerName,
      "-e", `POSTGRES_DB=${DATABASE}`,
      "-e", `POSTGRES_USER=${USER}`,
      "-e", `POSTGRES_PASSWORD=${password}`,
      "-P", IMAGE,
    ], { output: "capture" });
    started = true;
    const port = await waitForGate(containerName);
    const gateUrl = `postgresql://${USER}:${password}@127.0.0.1:${port}/${DATABASE}`;
    await run(process.execPath, ["scripts/verify-competitor-collection-postgres.js"], {
      env: { ...process.env, POSTGRES_GATE_URL: gateUrl },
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
        process.stderr.write(`\nPostgreSQL gate cleanup failed for ${containerName}: ${cleanupError.message}\n`);
      }
    }
  }
}

main().catch((error) => {
  process.stderr.write(`PostgreSQL gate bootstrap failed: ${error.message}\n`);
  process.exitCode = 1;
});
