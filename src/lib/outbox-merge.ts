import type { KnowledgeState } from "./types";
import { isStarterDocId } from "./local-data-summary";

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = item && typeof item.id === "string" ? item.id : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

export interface OutboxExcludeIds {
  docIds?: Iterable<string>;
  highlightIds?: Iterable<string>;
  vocabIds?: Iterable<string>;
  conceptIds?: Iterable<string>;
  lookupIds?: Iterable<string>;
}

function toSet(iter?: Iterable<string>): Set<string> {
  return iter ? new Set(iter) : new Set();
}

function normalizeExclude(
  exclude?: Iterable<string> | OutboxExcludeIds
): {
  docIds: Set<string>;
  highlightIds: Set<string>;
  vocabIds: Set<string>;
  conceptIds: Set<string>;
  lookupIds: Set<string>;
} {
  if (!exclude) {
    return {
      docIds: new Set(),
      highlightIds: new Set(),
      vocabIds: new Set(),
      conceptIds: new Set(),
      lookupIds: new Set(),
    };
  }
  if (Symbol.iterator in Object(exclude)) {
    return {
      docIds: new Set(exclude as Iterable<string>),
      highlightIds: new Set(),
      vocabIds: new Set(),
      conceptIds: new Set(),
      lookupIds: new Set(),
    };
  }
  const obj = exclude as OutboxExcludeIds;
  return {
    docIds: toSet(obj.docIds),
    highlightIds: toSet(obj.highlightIds),
    vocabIds: toSet(obj.vocabIds),
    conceptIds: toSet(obj.conceptIds),
    lookupIds: toSet(obj.lookupIds),
  };
}

/**
 * Reconciles a locally persisted unflushed outbox snapshot with freshly loaded server state.
 *
 * Safety invariants:
 * - Never removes, reorders away, or overwrites documents already present on the server.
 * - Never resurrects built-in starter sample documents deleted from the server.
 * - Never resurrects items listed in pending deletions (`exclude`).
 * - Skips recovered documents whose title already exists on the server (prevents duplicate imports).
 * - Recovers unflushed vocab cards, highlights, concepts, cornell notes, lookups, chats, and
 *   newer reading progress for BOTH newly recovered documents AND existing alive server documents.
 * - Returns `server` by identity when nothing needs recovering.
 */
export function mergeUnflushedOutbox(
  server: KnowledgeState,
  outbox: KnowledgeState,
  exclude?: Iterable<string> | OutboxExcludeIds
): KnowledgeState {
  if (!outbox || !Array.isArray(outbox.documents)) return server;
  const ex = normalizeExclude(exclude);
  const serverIds = new Set(server.documents.map((d) => d.id));
  const serverTitles = new Set(
    server.documents
      .map((d) => (d.title || "").trim())
      .filter(Boolean)
  );

  const recoverDocs: KnowledgeState["documents"] = [];
  const seenNewIds = new Set<string>();
  const seenNewTitles = new Set<string>();
  for (const d of outbox.documents) {
    if (!d || typeof d.id !== "string" || !d.id) continue;
    if (isStarterDocId(d.id)) continue;
    if (ex.docIds.has(d.id)) continue;
    if (serverIds.has(d.id) || seenNewIds.has(d.id)) continue;
    if (d.bodyDeferred || !Array.isArray(d.paragraphs)) continue;
    const titleKey = (d.title || "").trim();
    if (titleKey && (serverTitles.has(titleKey) || seenNewTitles.has(titleKey))) continue;
    seenNewIds.add(d.id);
    if (titleKey) seenNewTitles.add(titleKey);
    recoverDocs.push(d);
  }

  const aliveDocIds = new Set<string>(serverIds);
  for (const d of recoverDocs) aliveDocIds.add(d.id);
  for (const id of ex.docIds) aliveDocIds.delete(id);

  let changed = recoverDocs.length > 0;

  // 1. Reading progress: recover newer reading positions for any alive document (books & articles)
  const readingProgress: KnowledgeState["readingProgress"] = { ...server.readingProgress };
  for (const [docId, prog] of Object.entries(outbox.readingProgress || {})) {
    if (!prog || !aliveDocIds.has(docId)) continue;
    const prev = server.readingProgress[docId];
    if (!prev || (prog.lastReadAt && prog.lastReadAt > (prev.lastReadAt ?? ""))) {
      readingProgress[docId] = prog;
      changed = true;
    }
  }

  // 2. Vocab cards: VocabCard has no documentId — recover any non-deleted card missing on server
  //    (by id & lemma), and keep newer review progress when outbox has more reviews.
  const serverVocabById = new Map(server.vocabCards.map((v) => [v.id, v]));
  const serverVocabByLemma = new Map(
    server.vocabCards.map((v) => [(v.lemma || v.word || "").toLowerCase(), v])
  );
  const recoveredVocab: KnowledgeState["vocabCards"] = [];
  const upgradedVocabById = new Map<string, KnowledgeState["vocabCards"][number]>();
  for (const v of outbox.vocabCards || []) {
    if (!v || typeof v.id !== "string" || !v.id || ex.vocabIds.has(v.id)) continue;
    const lemmaKey = (v.lemma || v.word || "").toLowerCase();
    const existing = serverVocabById.get(v.id) || (lemmaKey ? serverVocabByLemma.get(lemmaKey) : undefined);
    if (!existing) {
      recoveredVocab.push(v);
      if (lemmaKey) serverVocabByLemma.set(lemmaKey, v);
      changed = true;
    } else if (
      (v.reviewCount || 0) > (existing.reviewCount || 0) ||
      ((v.personalNote || "").trim() && !(existing.personalNote || "").trim())
    ) {
      upgradedVocabById.set(existing.id, { ...v, id: existing.id });
      changed = true;
    }
  }
  const vocabCards = uniqueById([
    ...recoveredVocab,
    ...server.vocabCards.map((v) => upgradedVocabById.get(v.id) || v),
  ]);

  // 3. Highlights: recover unflushed highlights for any alive document (dedup by id & anchor)
  const serverHlIds = new Set(server.highlights.map((h) => h.id));
  const hlAnchor = (h: KnowledgeState["highlights"][number]) =>
    `${h.documentId}|${h.type}|${h.paragraphIndex}|${h.startOffset}|${h.endOffset}`;
  const serverHlAnchors = new Set(server.highlights.map(hlAnchor));
  const recoveredHighlights: KnowledgeState["highlights"] = [];
  for (const h of outbox.highlights || []) {
    if (!h || typeof h.id !== "string" || !h.id) continue;
    if (ex.highlightIds.has(h.id) || !aliveDocIds.has(h.documentId)) continue;
    if (serverHlIds.has(h.id) || serverHlAnchors.has(hlAnchor(h))) continue;
    serverHlIds.add(h.id);
    serverHlAnchors.add(hlAnchor(h));
    recoveredHighlights.push(h);
    changed = true;
  }
  const highlights = recoveredHighlights.length
    ? [...uniqueById(recoveredHighlights), ...server.highlights]
    : server.highlights;

  // 4. Concepts: recover unflushed concepts (linked to alive doc or standalone)
  const serverConceptIds = new Set(server.concepts.map((c) => c.id));
  const recoveredConcepts: KnowledgeState["concepts"] = [];
  for (const c of outbox.concepts || []) {
    if (!c || typeof c.id !== "string" || !c.id) continue;
    if (ex.conceptIds.has(c.id) || serverConceptIds.has(c.id)) continue;
    if (c.documentId && !aliveDocIds.has(c.documentId)) continue;
    serverConceptIds.add(c.id);
    recoveredConcepts.push(c);
    changed = true;
  }
  const concepts = recoveredConcepts.length
    ? [...uniqueById(recoveredConcepts), ...server.concepts]
    : server.concepts;

  // 5. Cornell notes: recover missing or newer updatedAt notes for alive documents
  const serverCornellByDoc = new Map(server.cornellNotes.map((n) => [n.documentId, n]));
  const updatedCornellByDoc = new Map<string, KnowledgeState["cornellNotes"][number]>();
  const addedCornell: KnowledgeState["cornellNotes"] = [];
  for (const n of outbox.cornellNotes || []) {
    if (!n || typeof n.id !== "string" || !aliveDocIds.has(n.documentId)) continue;
    const existing = serverCornellByDoc.get(n.documentId);
    if (!existing) {
      addedCornell.push(n);
      serverCornellByDoc.set(n.documentId, n);
      changed = true;
    } else if (n.updatedAt && n.updatedAt > (existing.updatedAt || "")) {
      updatedCornellByDoc.set(n.documentId, { ...n, id: existing.id });
      changed = true;
    }
  }
  const cornellNotes =
    addedCornell.length || updatedCornellByDoc.size
      ? uniqueById([
          ...addedCornell,
          ...server.cornellNotes.map((n) => updatedCornellByDoc.get(n.documentId) || n),
        ])
      : server.cornellNotes;

  // 6. Lookup history: recover unflushed lookups for alive documents
  const serverLookupIds = new Set(server.lookupHistory.map((l) => l.id));
  const recoveredLookups: KnowledgeState["lookupHistory"] = [];
  for (const l of outbox.lookupHistory || []) {
    if (!l || typeof l.id !== "string" || !l.id) continue;
    if (ex.lookupIds.has(l.id) || serverLookupIds.has(l.id)) continue;
    if (l.documentId && !aliveDocIds.has(l.documentId)) continue;
    serverLookupIds.add(l.id);
    recoveredLookups.push(l);
    changed = true;
  }
  const lookupHistory = recoveredLookups.length
    ? [...uniqueById(recoveredLookups), ...server.lookupHistory]
    : server.lookupHistory;

  // 7. Chats: recover unflushed chat messages for alive documents
  const chatsByDoc: KnowledgeState["chatsByDoc"] = { ...server.chatsByDoc };
  for (const [docId, msgs] of Object.entries(outbox.chatsByDoc || {})) {
    if (!aliveDocIds.has(docId) || !Array.isArray(msgs) || msgs.length === 0) continue;
    const existing = chatsByDoc[docId] || [];
    const existingIds = new Set(existing.map((m) => m.id));
    const missing = msgs.filter((m) => m && m.id && !existingIds.has(m.id));
    if (missing.length > 0) {
      chatsByDoc[docId] = [...existing, ...missing];
      changed = true;
    }
  }

  if (!changed) return server;

  return {
    ...server,
    documents: recoverDocs.length ? [...recoverDocs, ...server.documents] : server.documents,
    highlights,
    vocabCards,
    concepts,
    cornellNotes,
    chatsByDoc,
    lookupHistory,
    readingProgress,
  };
}
