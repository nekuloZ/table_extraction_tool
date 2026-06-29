const { spawnSync } = require("node:child_process");
const path = require("node:path");

const args = process.argv.slice(2);
const dashboardDir = path.join(__dirname, "..", "frontend", "dashboard");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

const result = spawnSync(npmCommand, args.length ? args : ["run", "build"], {
  cwd: dashboardDir,
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (result.error) {
  console.error(result.error);
}

process.exit(result.status ?? 1);
