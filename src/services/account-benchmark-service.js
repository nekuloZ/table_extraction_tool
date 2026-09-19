const { normalizeBenchmarkScope, normalizeBenchmarkOptionsScope, buildAccountBenchmark } = require("../domain/account-benchmark");

function named(row) {
  return { id: Number(row.id), name: row.name };
}
function targetMetadata(row) {
  return {
    targetId: Number(row.id), name: row.profile_name || row.name || String(row.id),
    targetKind: row.target_kind,
    analysisSegment: row.analysis_segment?.trim() || null,
    profileStatus: row.profile_uid ? "confirmed" : "unavailable",
    metadataRevision: row.metadata_revision == null ? null : String(row.metadata_revision),
    avatarUrl: row.profile_uid && row.has_avatar
      ? "/api/competitors/collection/avatars/" + encodeURIComponent(row.profile_uid)
        + "?v=" + encodeURIComponent(String(row.metadata_revision ?? 0)) : null,
  };
}
function createAccountBenchmarkService({ repository, now = () => new Date() }) {
  return {
    async getOptions(input) {
      const scope = normalizeBenchmarkOptionsScope(input);
      const rows = await repository.readOptions(scope);
      return { scope, products: rows.products.map(named), ownAccounts: rows.ownAccounts.map(named),
        competitors: rows.targets.map(row => ({ ...targetMetadata(row),
          hasSamples: row.profile_uid && typeof row.has_samples === "boolean" ? row.has_samples : null })) };
    },
    async getOverview(input) {
      const scope = normalizeBenchmarkScope(input);
      const rows = await repository.readOverview(scope);
      // The repository has committed/released its read-only snapshot before computation.
      const result = buildAccountBenchmark({ scope, ownSheets: rows.ownSheets,
        periods: rows.periods, competitors: rows.competitors });
      const targets = new Map(rows.targets.map(row => [Number(row.id), targetMetadata(row)]));
      const sources = new Map(rows.competitors.map(row => [row.targetId, new Map(
        row.sessions.map(session => [Number(session.id), session.scraped_at]))]));
      const names=new Map((rows.ownAccounts||[rows.own]).map(row=>[Number(row.id),row.name]));
      const enrichOwn=row=>({...row,name:row.isSummary?"自家汇总 · "+scope.ownAccountIds.length+" 个账号":names.get(row.accountId),
        evidence:row.evidence.map(source=>({...source,accountName:names.get(source.accountId)}))});
      return { ...result, product: named(rows.product), generatedAt: now().toISOString(),
        own:enrichOwn(result.own),ownAccounts:result.ownAccounts.map(enrichOwn),ownSummary:enrichOwn(result.ownSummary),
        competitors: result.competitors.map(row => ({ ...row, ...targets.get(row.targetId),
          evidence: row.evidence.map(source => ({ ...source,
            scrapedAt: sources.get(row.targetId).get(Number(source.sourceId))?.toISOString() || null })),
        })),
      };
    },
  };
}
module.exports = { createAccountBenchmarkService };
