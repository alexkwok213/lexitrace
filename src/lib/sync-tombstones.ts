export interface TombstoneRow {
  entity_type: string;
  entity_id: string;
  deleted_at: string;
}

export interface SyncDeletionsInput {
  docIds?: string[];
  highlightIds?: string[];
  vocabCardIds?: string[];
  conceptIds?: string[];
  cornellNoteIds?: string[];
  lookupIds?: string[];
  customSkillIds?: string[];
  clearedChatDocIds?: string[];
}

export interface DocRowLike {
  id: string;
  updated_at: string;
  [key: string]: unknown;
}

export interface NewTombstone {
  entity_type: string;
  entity_id: string;
  deleted_at: string;
}

export interface SafeDocMergePlan {
  docRowsToUpsert: DocRowLike[];
  docIdsToDelete: string[];
  allowedDocIds: Set<string>;
  tombstoneUpserts: NewTombstone[];
  mergedTombstones: Map<string, number>;
  clearedDocTombstoneIds: string[];
  tombstonedDocIds: string[];
  ignoredStaleDocIds: string[];
}

export function cleanIdList(list: unknown, maxItems = 1000): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || id.length > 200 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function buildTombstoneIndex(rows: TombstoneRow[] | null | undefined): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of rows || []) {
    if (!r || typeof r.entity_type !== "string" || typeof r.entity_id !== "string") continue;
    const ms = Date.parse(r.deleted_at);
    map.set(`${r.entity_type}:${r.entity_id}`, Number.isFinite(ms) ? ms : Date.now());
  }
  return map;
}

/**
 * Pure merge planner for safe multi-client writes:
 * - Only documents explicitly listed in deletions.docIds are deleted (and get tombstones).
 * - Documents missing from an incoming snapshot are NEVER deleted implicitly.
 * - Tombstoned documents are never resurrected by stale snapshots, unless the document
 *   itself was edited/recreated more than 5s after the deletion timestamp.
 * - A document row already newer in DB (>1s newer updated_at) is not overwritten by an older snapshot.
 */
export function planSafeDocumentMerge(opts: {
  incomingRows: DocRowLike[];
  dbDocIds: string[];
  dbDocUpdatedMs: Map<string, number>;
  tombstones: Map<string, number>;
  deletions?: SyncDeletionsInput;
  nowIso: string;
}): SafeDocMergePlan {
  const { incomingRows, dbDocIds, dbDocUpdatedMs, nowIso } = opts;
  const deletions = opts.deletions || {};
  const docIdsToDelete = cleanIdList(deletions.docIds);
  const removedSet = new Set(docIdsToDelete);

  const tombstones = new Map(opts.tombstones);
  const tombstoneUpserts: NewTombstone[] = [];
  const pushTombstone = (entityType: string, id: string) => {
    tombstoneUpserts.push({ entity_type: entityType, entity_id: id, deleted_at: nowIso });
    const key = `${entityType}:${id}`;
    tombstones.set(key, Date.parse(nowIso));
  };

  for (const id of docIdsToDelete) pushTombstone("document", id);
  for (const id of cleanIdList(deletions.highlightIds)) pushTombstone("highlight", id);
  for (const id of cleanIdList(deletions.vocabCardIds)) pushTombstone("vocab_card", id);
  for (const id of cleanIdList(deletions.conceptIds)) pushTombstone("concept", id);
  for (const id of cleanIdList(deletions.cornellNoteIds)) pushTombstone("cornell_note", id);
  for (const id of cleanIdList(deletions.lookupIds)) pushTombstone("lookup", id);
  for (const id of cleanIdList(deletions.customSkillIds)) pushTombstone("custom_skill", id);
  for (const id of cleanIdList(deletions.clearedChatDocIds)) pushTombstone("cleared_chat", id);

  const docRowsToUpsert: DocRowLike[] = [];
  const clearedDocTombstoneIds: string[] = [];
  const tombstonedDocIds: string[] = [];
  const ignoredStaleDocIds: string[] = [];
  const seenIncoming = new Set<string>();

  for (const row of incomingRows) {
    if (!row || typeof row.id !== "string" || !row.id) continue;
    const id = row.id;
    if (seenIncoming.has(id)) continue;
    seenIncoming.add(id);
    if (removedSet.has(id)) continue;

    const tombMs = tombstones.get(`document:${id}`);
    if (tombMs !== undefined) {
      const inMs = Date.parse(row.updated_at);
      if (Number.isFinite(inMs) && inMs > tombMs + 5000) {
        // Explicit re-creation of the same id after deletion: allow and clear stale tombstone.
        clearedDocTombstoneIds.push(id);
        tombstones.delete(`document:${id}`);
      } else {
        tombstonedDocIds.push(id);
        continue;
      }
    }

    const inMs = Date.parse(row.updated_at);
    const dbMs = dbDocUpdatedMs.get(id);
    if (dbMs !== undefined && Number.isFinite(inMs) && dbMs > inMs + 1000) {
      ignoredStaleDocIds.push(id);
      continue;
    }
    docRowsToUpsert.push(row);
  }

  // Allowed parent docs for child rows: everything that will exist in DB after this merge,
  // minus every document that has a remaining tombstone or was explicitly deleted.
  const allowedDocIds = new Set<string>(dbDocIds);
  for (const r of docRowsToUpsert) allowedDocIds.add(r.id);
  for (const id of docIdsToDelete) allowedDocIds.delete(id);
  for (const id of tombstonedDocIds) allowedDocIds.delete(id);
  for (const [key] of tombstones) {
    if (key.startsWith("document:")) {
      allowedDocIds.delete(key.slice("document:".length));
    }
  }

  return {
    docRowsToUpsert,
    docIdsToDelete,
    allowedDocIds,
    tombstoneUpserts,
    mergedTombstones: tombstones,
    clearedDocTombstoneIds,
    tombstonedDocIds,
    ignoredStaleDocIds,
  };
}

export function filterRowsByTombstones<T>(
  rows: T[],
  entityType: string,
  tombstones: Map<string, number>
): T[] {
  return rows.filter((r) => {
    const id = r && typeof r === "object" ? (r as { id?: unknown }).id : undefined;
    return typeof id === "string" && !tombstones.has(`${entityType}:${id}`);
  });
}

export interface PendingDeletionSets {
  docIds: Set<string>;
  highlightIds: Set<string>;
  vocabIds: Set<string>;
  conceptIds: Set<string>;
  cornellNoteIds: Set<string>;
  lookupIds: Set<string>;
  customSkillIds: Set<string>;
  clearedChatDocIds: Set<string>;
}

export function createEmptyPendingDeletions(): PendingDeletionSets {
  return {
    docIds: new Set(),
    highlightIds: new Set(),
    vocabIds: new Set(),
    conceptIds: new Set(),
    cornellNoteIds: new Set(),
    lookupIds: new Set(),
    customSkillIds: new Set(),
    clearedChatDocIds: new Set(),
  };
}

export function parsePendingDeletionRecord(raw: string | null): PendingDeletionSets | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== "object") return null;
    return {
      docIds: new Set(cleanIdList(obj.docIds)),
      highlightIds: new Set(cleanIdList(obj.highlightIds)),
      vocabIds: new Set(cleanIdList(obj.vocabIds)),
      conceptIds: new Set(cleanIdList(obj.conceptIds)),
      cornellNoteIds: new Set(cleanIdList(obj.cornellNoteIds)),
      lookupIds: new Set(cleanIdList(obj.lookupIds)),
      customSkillIds: new Set(cleanIdList(obj.customSkillIds)),
      clearedChatDocIds: new Set(cleanIdList(obj.clearedChatDocIds)),
    };
  } catch {
    return null;
  }
}

export function serializePendingDeletionSets(sets: PendingDeletionSets): string | null {
  const payload = {
    v: 1,
    docIds: Array.from(sets.docIds),
    highlightIds: Array.from(sets.highlightIds),
    vocabIds: Array.from(sets.vocabIds),
    conceptIds: Array.from(sets.conceptIds),
    cornellNoteIds: Array.from(sets.cornellNoteIds),
    lookupIds: Array.from(sets.lookupIds),
    customSkillIds: Array.from(sets.customSkillIds),
    clearedChatDocIds: Array.from(sets.clearedChatDocIds),
  };
  if (
    payload.docIds.length === 0 &&
    payload.highlightIds.length === 0 &&
    payload.vocabIds.length === 0 &&
    payload.conceptIds.length === 0 &&
    payload.cornellNoteIds.length === 0 &&
    payload.lookupIds.length === 0 &&
    payload.customSkillIds.length === 0 &&
    payload.clearedChatDocIds.length === 0
  ) {
    return null;
  }
  return JSON.stringify(payload);
}

export function mergePendingDeletionSets(target: PendingDeletionSets, source: PendingDeletionSets): void {
  for (const id of source.docIds) target.docIds.add(id);
  for (const id of source.highlightIds) target.highlightIds.add(id);
  for (const id of source.vocabIds) target.vocabIds.add(id);
  for (const id of source.conceptIds) target.conceptIds.add(id);
  for (const id of source.cornellNoteIds) target.cornellNoteIds.add(id);
  for (const id of source.lookupIds) target.lookupIds.add(id);
  for (const id of source.customSkillIds) target.customSkillIds.add(id);
  for (const id of source.clearedChatDocIds) target.clearedChatDocIds.add(id);
}

export interface SentDeletionPayload {
  docIds: string[];
  highlightIds: string[];
  vocabCardIds: string[];
  conceptIds: string[];
  cornellNoteIds: string[];
  lookupIds: string[];
  customSkillIds: string[];
  clearedChatDocIds: string[];
}

export function snapshotDeletionPayload(sets: PendingDeletionSets): SentDeletionPayload {
  return {
    docIds: Array.from(sets.docIds),
    highlightIds: Array.from(sets.highlightIds),
    vocabCardIds: Array.from(sets.vocabIds),
    conceptIds: Array.from(sets.conceptIds),
    cornellNoteIds: Array.from(sets.cornellNoteIds),
    lookupIds: Array.from(sets.lookupIds),
    customSkillIds: Array.from(sets.customSkillIds),
    clearedChatDocIds: Array.from(sets.clearedChatDocIds),
  };
}

export function removeSentDeletions(sets: PendingDeletionSets, sent: SentDeletionPayload): void {
  for (const id of sent.docIds) sets.docIds.delete(id);
  for (const id of sent.highlightIds) sets.highlightIds.delete(id);
  for (const id of sent.vocabCardIds) sets.vocabIds.delete(id);
  for (const id of sent.conceptIds) sets.conceptIds.delete(id);
  for (const id of sent.cornellNoteIds) sets.cornellNoteIds.delete(id);
  for (const id of sent.lookupIds) sets.lookupIds.delete(id);
  for (const id of sent.customSkillIds) sets.customSkillIds.delete(id);
  for (const id of sent.clearedChatDocIds) sets.clearedChatDocIds.delete(id);
}
