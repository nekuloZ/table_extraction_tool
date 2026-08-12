const { runLocalPostgresGate } = require("./postgres-gate-harness");

runLocalPostgresGate({
  verifyScript: "scripts/verify-competitor-collection-postgres.js",
}).catch((error) => {
  process.stderr.write(`PostgreSQL gate bootstrap failed: ${error.message}\n`);
  process.exitCode = 1;
});
