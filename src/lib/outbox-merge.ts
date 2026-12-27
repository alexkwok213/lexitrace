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

/**
 * Reconciles a locally persisted unflushed outbox snapshot with freshly loaded server state.
 *
 * Safety invariants:
 * - Never removes, reorders away, or overwrites documents already present on the server.
 * - Never resurrects built-in starter sample documents deleted from the server.
 * - Skips recovered documents whose title already exists on the server (prevents duplicate imports).
 * - For existing books, only resume a newer reading position from an interrupted save.
 * - Returns `server` by identity when nothing needs recovering.
 */
export function mergeUnflushedOutbox(
  server: KnowledgeState,
  outbox: KnowledgeState,
  excludeDocIds?: Iterable<string>
): KnowledgeState {
  if (!outbox || !Array.isArray(outbox.documents)) return server;
  const excludedIds = new Set(excludeDocIds || []);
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
    if (excludedIds.has(d.id)) continue;
    if (serverIds.has(d.id) || seenNewIds.has(d.id)) continue;
    if (d.bodyDeferred || !Array.isArray(d.paragraphs)) continue;
    const titleKey = (d.title || "").trim();
    if (titleKey && (serverTitles.has(titleKey) || seenNewTitles.has(titleKey))) continue;
    seenNewIds.add(d.id);
    if (titleKey) seenNewTitles.add(titleKey);
    recoverDocs.push(d);
  }

  const newerPositions: KnowledgeState["readingProgress"] = {};
  for (const d of outbox.documents) {
    if (!d || !serverIds.has(d.id) || excludedIds.has(d.id)) continue;
    if (d.meta?.contentType !== "book" && !/^doc-(book|pdf)-/.test(d.id)) continue;
    const position = outbox.readingProgress?.[d.id];
    if (position?.lastReadAt > (server.readingProgress[d.id]?.lastReadAt ?? "")) {
      newerPositions[d.id] = position;
    }
  }
  if (recoverDocs.length === 0) {
    if (!Object.keys(newerPositions).length) return server;
    return { ...server, readingProgress: { ...server.readingProgress, ...newerPositions } };
  }

  const recoveredIds = new Set(recoverDocs.map((d) => d.id));

  const highlights = [
    ...uniqueById(
      (outbox.highlights || []).filter((h) => h && recoveredIds.has(h.documentId))
    ),
    ...server.highlights,
  ];

  const vocabCards = uniqueById([
    ...(outbox.vocabCards || []).filter(
      (v) => v && typeof v.id === "string" && !server.vocabCards.some((sv) => sv.id === v.id) && recoveredIds.has((v as { documentId?: string }).documentId || "")
    ),
    ...server.vocabCards,
  ]);

  const concepts = [
    ...uniqueById(
      (outbox.concepts || []).filter(
        (c) => c && c.documentId && recoveredIds.has(c.documentId)
      )
    ),
    ...server.concepts,
  ];

  const cornellNotes = [
    ...uniqueById(
      (outbox.cornellNotes || []).filter(
        (n) => n && recoveredIds.has(n.documentId)
      )
    ),
    ...server.cornellNotes,
  ];

  const lookupHistory = [
    ...uniqueById(
      (outbox.lookupHistory || []).filter(
        (l) => l && recoveredIds.has(l.documentId)
      )
    ),
    ...server.lookupHistory,
  ];

  const chatsByDoc: KnowledgeState["chatsByDoc"] = { ...server.chatsByDoc };
  for (const id of recoveredIds) {
    const msgs = outbox.chatsByDoc?.[id];
    if (Array.isArray(msgs) && msgs.length > 0 && !chatsByDoc[id]) {
      chatsByDoc[id] = msgs;
    }
  }

  const readingProgress: KnowledgeState["readingProgress"] = {
    ...server.readingProgress,
    ...newerPositions,
  };
  for (const id of recoveredIds) {
    const prog = outbox.readingProgress?.[id];
    if (prog && !readingProgress[id]) {
      readingProgress[id] = prog;
    }
  }

  return {
    ...server,
    documents: [...recoverDocs, ...server.documents],
    highlights,
    vocabCards,
    concepts,
    cornellNotes,
    chatsByDoc,
    lookupHistory,
    readingProgress,
  };
}
