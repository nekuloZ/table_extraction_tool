const { MIGRATIONS } = require("./migrations");

async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const migration of MIGRATIONS) {
      await client.query(migration);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


module.exports = {
  migrate,
};
