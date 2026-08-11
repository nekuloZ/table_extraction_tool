const {
  createCollectionSessionRepository,
} = require("./collection-session-repository");
const {
  createWatchTargetRepository,
} = require("./watch-target-repository");
const {
  createCollectionRunRepository,
} = require("./collection-run-repository");
const {
  createIdentityLookupRepository,
} = require("./identity-lookup-repository");
const {
  createCollectionDashboardRepository,
} = require("./collection-dashboard-repository");

// 服务层只依赖这一处 façade；持久化实现按实体拆分，避免运行记录变更牵连会话或目标查询。
function createCompetitorCollectionRepository(pool) {
  return {
    ...createCollectionSessionRepository(pool),
    ...createWatchTargetRepository(pool),
    ...createCollectionRunRepository(pool),
    ...createIdentityLookupRepository(pool),
    ...createCollectionDashboardRepository(pool),
  };
}

module.exports = {
  createCompetitorCollectionRepository,
};
