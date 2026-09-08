const { withTransaction } = require("../../db/repositories/transaction");
// 只返回原始范围证据和配置。连接释放后，调用方才构建链和聚合。
function createAccountProductScopeReader({ pool, liveRepository, qianchuanRepository, productRepository }) {
  return async function readScopes(params, ranges) {
    return withTransaction(pool, async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const live = liveRepository.withClient(client);
      const qianchuan = params.source === "qianchuan" ? qianchuanRepository.withClient(client) : null;
      const products = await productRepository.listProducts({ client });
      const periods = await productRepository.listPeriodsForRanges(ranges, { client });
      const scopes = [];
      for (const range of ranges) {
        const query = { ...range, roomId: params.roomId, accountName: params.accountName };
        const evidenceIds = await live.listComparisonEvidenceIds(query);
        const topologySheets = await live.listComparisonRange({ ...query, evidenceIds });
        const sourceSheets = qianchuan ? await qianchuan.listComparisonRange({ ...query, evidenceIds }) : topologySheets;
        scopes.push({ ...range, topologySheets, sourceSheets });
      }
      return { products, periods, scopes };
    });
};
}
module.exports = { createAccountProductScopeReader };
