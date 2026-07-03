function normalizeSql(sql) {
  return String(sql).replace(/\s+/g, " ").trim();
}

function createFakePool(handler) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = normalizeSql(sql);
      calls.push({ statement, params });
      return handler(statement, params, calls);
    },
    release() {
      released = true;
      calls.push({ statement: "RELEASE", params: [] });
    },
  };
  return {
    pool: {
      async connect() {
        return client;
      },
    },
    calls,
    get released() {
      return released;
    },
  };
}

module.exports = {
  createFakePool,
  normalizeSql,
};
