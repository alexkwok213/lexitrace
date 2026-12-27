import type { KnowledgeState } from "./types";
import type { LocalDataSummary } from "./store";

type SummarySource = Pick<
  KnowledgeState,
  | "documents"
  | "vocabCards"
  | "highlights"
  | "concepts"
  | "lookupHistory"
  | "chatsByDoc"
  | "cornellNotes"
  | "readingProgress"
>;

export function isStarterDocId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith("doc-starter-");
}

/**
 * Starter documents ship with pre-written `summary`, so `summary` alone is not user data.
 * A starter doc only counts once the user bookmarks/changes status/generates a study guide
 * or attaches study items (highlights, notes, chats, lookups) to it.
 */
export function isUserOwnedDoc(
  s: SummarySource,
  d: KnowledgeState["documents"][number]
): boolean {
  if (!isStarterDocId(d.id)) return true;
  if (d.bookmarked || d.status !== "unread" || Boolean(d.studyGuide)) return true;
  const id = d.id;
  return (
    s.highlights.some((h) => h.documentId === id) ||
    s.concepts.some((c) => c.documentId === id) ||
    s.cornellNotes.some((c) => c.documentId === id) ||
    s.lookupHistory.some((l) => l.documentId === id) ||
    (s.chatsByDoc?.[id]?.length || 0) > 0
  );
}

export function summarizeState(s: KnowledgeState): LocalDataSummary {
  const documents = s.documents.filter((d) => isUserOwnedDoc(s, d)).length;
  const vocabCards = s.vocabCards.length;
  const highlights = s.highlights.length;
  const concepts = s.concepts.length;
  const lookupHistory = s.lookupHistory.length;
  return {
    exists: documents + vocabCards + highlights + concepts + lookupHistory > 0,
    documents,
    vocabCards,
    highlights,
    concepts,
    lookupHistory,
  };
}

export function hasMeaningfulLocalData(s: KnowledgeState | null | undefined): boolean {
  if (!s) return false;
  return summarizeState(s).exists;
}

export function sanitizeLocalStateForMigration<T extends SummarySource>(state: T): T {
  const keepDocs = state.documents.filter((d) => isUserOwnedDoc(state, d));
  const keptIds = new Set(keepDocs.map((d) => d.id));
  const droppedIds = new Set(
    state.documents.filter((d) => !keptIds.has(d.id)).map((d) => d.id)
  );
  if (droppedIds.size === 0) return state;

  const readingProgress = Object.fromEntries(
    Object.entries(state.readingProgress || {}).filter(
      ([docId]) => !droppedIds.has(docId)
    )
  ) as T["readingProgress"];
  const chatsByDoc = Object.fromEntries(
    Object.entries(state.chatsByDoc || {}).filter(
      ([docId]) => !droppedIds.has(docId)
    )
  ) as T["chatsByDoc"];

  return { ...state, documents: keepDocs, readingProgress, chatsByDoc };
}

export function formatLocalSummaryParts(s?: LocalDataSummary | null): string[] {
  if (!s) return [];
  const parts: string[] = [];
  if (s.documents > 0) parts.push(`${s.documents} 篇文章`);
  if (s.vocabCards > 0) parts.push(`${s.vocabCards} 张词卡`);
  if (s.highlights > 0) parts.push(`${s.highlights} 条高亮`);
  if (s.concepts > 0) parts.push(`${s.concepts} 个概念`);
  if (s.lookupHistory > 0) parts.push(`${s.lookupHistory} 条查词记录`);
  return parts;
}
