const { runLocalPostgresGate } = require("./postgres-gate-harness");

const verifyScript = process.argv[2] || "scripts/verify-wave-0-postgres-gate.js";

runLocalPostgresGate({ verifyScript }).catch((error) => {
  process.stderr.write(`PostgreSQL gate bootstrap failed: ${error.message}\n`);
  process.exitCode = 1;
});
