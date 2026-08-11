import { collectionSessionLabel } from "./collectionPresentation.js";

export const COLLECTION_TARGET_DRAFT_STORAGE_KEY =
  "table-extraction.competitor-collection-draft.v2";
const COLLECTION_TARGET_DRAFT_VERSION = 5;

function platformCategoryNodes(value = {}) {
  return Array.isArray(value?.nodes) ? value.nodes : [];
}

function legacyClassification(target = {}) {
  const industry = String(target.industry || "").trim();
  const primaryCategory = String(target.primaryCategory || "").trim();
  const subCategory = String(target.subCategory || "").trim();
  const values = [industry, primaryCategory, subCategory]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  if (!values.length) return "待归类";
  return industry ? values.join(" / ") : ["待归类", ...values].join(" / ");
}

export function collectionClassificationLabel(target = {}) {
  const names = platformCategoryNodes(target.platformCategoryPath)
    .map((node) => String(node?.name || "").trim())
    .filter(Boolean);
  return names.length ? names.join(" / ") : legacyClassification(target);
}

export function collectionCategoryOptions(catalog = {}) {
  const nodes = platformCategoryNodes(catalog);
  const byId = new Map(nodes.map((node) => [String(node?.id || ""), node]));
  const parentIds = new Set(nodes.map((node) => String(node?.parentId || "")).filter(Boolean));
  return nodes
    .filter((node) => node?.id && !parentIds.has(String(node.id)))
    .map((leaf) => {
      const path = [];
      const seen = new Set();
      let node = leaf;
      while (node?.id && !seen.has(String(node.id))) {
        path.unshift(node);
        seen.add(String(node.id));
        node = node.parentId ? byId.get(String(node.parentId)) : null;
      }
      return { leafId: String(leaf.id), label: path.map((item) => item.name).join(" / "), nodes: path };
    })
    .sort((left, right) => left.label.localeCompare(right.label, "zh-CN"));
}

export function platformCategoryPathFromLeaf(catalog = {}, leafId = "") {
  const option = collectionCategoryOptions(catalog).find((item) => item.leafId === String(leafId));
  if (!option) return null;
  return {
    catalogVersion: String(catalog.catalogVersion || ""),
    nodes: option.nodes.map((node) => ({ id: String(node.id), parentId: node.parentId ? String(node.parentId) : null, name: String(node.name), level: Number(node.level) })),
    leafId: option.leafId,
    confirmedAt: catalog.checkedAt || catalog.confirmedAt || "",
  };
}

export function refreshPlatformCategoryPath(path = null, catalog = {}) {
  const leafId = String(path?.leafId || "").trim();
  if (!leafId) return path;
  return platformCategoryPathFromLeaf(catalog, leafId) || path;
}

export function normalizeCategories(value) {
  const seen = new Set();
  return String(value || "")
    .split(/[\n,，]/)
    .map((item) => item.trim())
    .filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function filterCollectionSessions(sessions = []) {
  return sessions.filter((session) =>
    Number(session?.id) > 0 &&
    String(session?.containerId || "").trim()
  );
}

export function isCollectionSessionReady(session = {}) {
  return session?.status === "ready" && session?.readiness?.isReady !== false;
}

export function createCollectionTargetDraft(
  target = null,
  {
    douyinAccountId = "",
    name = "",
    targetKind = "creator",
    platformCategoryPath = null,
    analysisSegment = "",
    collectionSessionId = "",
  } = {}
) {
  const resolvedTargetKind = target?.targetKind || (targetKind === "enterprise" ? "enterprise" : "creator");
  return {
    id: target?.id || null,
    douyinAccountId: target?.canonicalPlatformUid || target?.douyinAccountId || String(douyinAccountId || "").trim(),
    name: target?.name || String(name || "").trim(),
    targetKind: resolvedTargetKind,
    platformCategoryPath: target?.platformCategoryPath || platformCategoryPath || null,
    analysisSegment: target?.analysisSegment || String(analysisSegment || "").trim(),
    collectionSessionId: target?.collectionSessionId
      ? String(target.collectionSessionId)
      : String(collectionSessionId || ""),
  };
}

function collectionTargetDraftPayload(draft = {}) {
  return {
    douyinAccountId: String(draft.douyinAccountId || "").trim(),
    name: String(draft.name || "").trim(),
    targetKind: draft.targetKind === "enterprise" ? "enterprise" : "creator",
    platformCategoryPath: draft.platformCategoryPath && typeof draft.platformCategoryPath === "object" ? draft.platformCategoryPath : null,
    analysisSegment: String(draft.analysisSegment || "").trim(),
    collectionSessionId: String(draft.collectionSessionId || "").trim(),
  };
}

function removeStoredTargetDraft(storage) {
  try {
    storage?.removeItem?.(COLLECTION_TARGET_DRAFT_STORAGE_KEY);
  } catch {
    // 浏览器隐私模式不应阻断未提交草稿。
  }
}

export function readCollectionTargetDraft(storage) {
  try {
    const raw = storage?.getItem?.(COLLECTION_TARGET_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    if (stored?.version !== COLLECTION_TARGET_DRAFT_VERSION || !stored?.draft) {
      removeStoredTargetDraft(storage);
      return null;
    }
    const draft = collectionTargetDraftPayload(stored.draft);
    if (!draft.douyinAccountId && !draft.name) {
      removeStoredTargetDraft(storage);
      return null;
    }
    return createCollectionTargetDraft(null, draft);
  } catch {
    removeStoredTargetDraft(storage);
    return null;
  }
}

export function writeCollectionTargetDraft(storage, draft) {
  try {
    const payload = collectionTargetDraftPayload(draft);
    if (!payload.douyinAccountId && !payload.name) {
      removeStoredTargetDraft(storage);
      return false;
    }
    storage?.setItem?.(
      COLLECTION_TARGET_DRAFT_STORAGE_KEY,
      JSON.stringify({ version: COLLECTION_TARGET_DRAFT_VERSION, draft: payload })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearCollectionTargetDraft(storage) {
  removeStoredTargetDraft(storage);
}

export function validateCollectionTargetDraft(draft, sessions = []) {
  const douyinAccountId = String(draft?.douyinAccountId || "").trim();
  const targetKind = draft?.targetKind === "enterprise" ? "enterprise" : "creator";
  const collectionSessionId = Number(draft?.collectionSessionId);
  const session = filterCollectionSessions(sessions).find((item) => Number(item.id) === collectionSessionId);

  if (!douyinAccountId) throw new Error("请填写要监控的抖音号");
  const name = String(draft?.name || "").trim();
  if (targetKind === "enterprise" && !name) {
    throw new Error("企业号需要填写与罗盘达人榜单完全一致的账号名");
  }
  if (!session) throw new Error("请选择可用的抖店同行采集会话");
  if (!isCollectionSessionReady(session)) {
    throw new Error("所选同行采集会话当前" + collectionSessionLabel(session.status) + "，请先在采集电脑处理");
  }

  const platformCategoryPath = draft?.platformCategoryPath;
  if (!platformCategoryPath?.leafId || !platformCategoryNodes(platformCategoryPath).length) {
    throw new Error("所选抖店会话尚未确认可搜索的平台类目");
  }

  return {
    canonicalPlatformUid: douyinAccountId,
    name,
    targetKind,
    platformCategoryPath,
    analysisSegment: String(draft?.analysisSegment || "").trim(),
    collectionSessionId,
  };
}
