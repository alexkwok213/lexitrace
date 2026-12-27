import type { KnowledgeState } from "./types";

// React state is immutable. Compare row identities to avoid serializing all book text on each scroll.
function changedRows<T extends { id: string }>(previous: T[], current: T[]) {
  if (previous === current) return [];
  const known = new Map(previous.map(row => [row.id, row]));
  return current.filter(row => known.get(row.id) !== row);
}

function changedEntries<T>(previous: Record<string, T>, current: Record<string, T>) {
  return Object.fromEntries(Object.entries(current).filter(([id, value]) => previous[id] !== value));
}

// Omissions never mean deletions. The existing explicit tombstones travel alongside the delta.
export function cloudDelta(previous: KnowledgeState, current: KnowledgeState): KnowledgeState {
  return {
    documents: changedRows(previous.documents, current.documents),
    highlights: changedRows(previous.highlights, current.highlights),
    concepts: changedRows(previous.concepts, current.concepts),
    lookupHistory: changedRows(previous.lookupHistory, current.lookupHistory),
    vocabCards: changedRows(previous.vocabCards, current.vocabCards),
    cornellNotes: changedRows(previous.cornellNotes, current.cornellNotes),
    readingProgress: changedEntries(previous.readingProgress, current.readingProgress),
    chatsByDoc: changedEntries(previous.chatsByDoc, current.chatsByDoc),
    customSkills: previous.customSkills === current.customSkills ? [] : current.customSkills,
    settings: { ...current.settings, apiKey: "" },
  };
}

export function confirmsCloudSave(value: unknown, expectedUserId: string | undefined) {
  const reply = value as { ok?: boolean; storage?: string; userId?: string } | null;
  return Boolean(expectedUserId && reply?.ok && reply.storage === "supabase" && reply.userId === expectedUserId);
}
