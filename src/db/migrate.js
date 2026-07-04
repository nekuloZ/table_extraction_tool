const { MIGRATIONS } = require("./migrations");
const { withTransaction } = require("./repositories/transaction");

async function migrate(pool) {
  return withTransaction(pool, async (client) => {
    for (const migration of MIGRATIONS) {
      await client.query(migration);
    }
  });
}

module.exports = {
  migrate,
};
