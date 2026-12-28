import type { LocalDataSummary } from "@/lib/store";
import { normalizeVocabLemma } from "@/lib/oxford-ui";
import {
  createEmptyPendingDeletions,
  parsePendingDeletionRecord,
  serializePendingDeletionSets,
  type PendingDeletionSets,
} from "@/lib/sync-tombstones";
import { safeStorageGet, safeStorageRemove, safeStorageSet } from "@/lib/safe-storage";
import type {
  AISettings,
  ChatMessage,
  ConceptCard,
  CornellNote,
  DocumentItem,
  HighlightItem,
  KnowledgeState,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

export interface StorageMeta {
  storage: "supabase" | "local" | "browser";
  configured: boolean;
  durable?: boolean;
  userEmail: string | null;
  username?: string | null;
  userId?: string;
  localSummary?: LocalDataSummary;
}

export const DEVICE_SETTINGS_KEY = "lexitrace.deviceAISettings.v1";
export const LEGACY_SETTINGS_PREFIX = "lexitrace.aiSettings.v1:";
export const GUEST_SCOPE = "guest";
export const SESSION_SNAPSHOT_KEY = "lexitrace.cloudSnapshot.v1";
export const OUTBOX_RECOVER_MAX_AGE_MS = 10 * 60 * 1000;
export const SYNC_BROADCAST_CHANNEL = "lexitrace-sync-v1";

export const CLIENT_DEFAULT_SETTINGS: AISettings = {
  provider: "openai-compatible",
  apiKey: "",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  lookupEngine: "http-api",
  chatEngine: "http-api",
  cliTool: "claude",
};

export function getUnflushedScopeKey(meta: StorageMeta): string {
  if (meta.storage === "supabase" && meta.userId) {
    return `unflushed:supabase:${meta.userId}`;
  }
  return "unflushed:guest";
}

export function getPendingDeletionsStorageKey(meta: StorageMeta): string {
  if (meta.storage === "supabase" && meta.userId) {
    return `lexitrace.pendingDeletions.v1:${meta.userId}`;
  }
  return "lexitrace.pendingDeletions.v1:guest";
}

export function hasPendingDeletions(sets: PendingDeletionSets): boolean {
  return (
    sets.docIds.size > 0 ||
    sets.highlightIds.size > 0 ||
    sets.vocabIds.size > 0 ||
    sets.conceptIds.size > 0 ||
    sets.cornellNoteIds.size > 0 ||
    sets.lookupIds.size > 0 ||
    sets.customSkillIds.size > 0 ||
    sets.clearedChatDocIds.size > 0
  );
}

export function readPersistedPendingDeletions(meta: StorageMeta): PendingDeletionSets {
  if (typeof window === "undefined") return createEmptyPendingDeletions();
  return (
    parsePendingDeletionRecord(safeStorageGet(getPendingDeletionsStorageKey(meta))) ||
    createEmptyPendingDeletions()
  );
}

export function persistPendingDeletions(meta: StorageMeta, sets: PendingDeletionSets): void {
  if (typeof window === "undefined") return;
  const key = getPendingDeletionsStorageKey(meta);
  const serialized = serializePendingDeletionSets(sets);
  if (serialized) safeStorageSet(key, serialized);
  else safeStorageRemove(key);
}

export function getVocabLinkedHighlightIds(
  state: KnowledgeState,
  target: KnowledgeState["vocabCards"][number]
): string[] {
  const lemma = target.lemma.toLowerCase();
  const wordLow = target.word.toLowerCase();
  return state.highlights
    .filter(
      (h) =>
        h.type === "word" &&
        ((h.lemma && h.lemma.toLowerCase() === lemma) ||
          h.selectedText.toLowerCase() === lemma ||
          h.selectedText.toLowerCase() === wordLow)
    )
    .map((h) => h.id);
}

export function emptyState(): KnowledgeState {
  return {
    documents: [],
    highlights: [],
    vocabCards: [],
    concepts: [],
    cornellNotes: [],
    chatsByDoc: {},
    lookupHistory: [],
    readingProgress: {},
    customSkills: [],
    settings: { ...CLIENT_DEFAULT_SETTINGS },
  };
}

export function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeLemma(raw: string): string {
  return normalizeVocabLemma(raw);
}

export function readDeviceSettings(): Partial<AISettings> | null {
  if (typeof window === "undefined") return null;
  try {
    const direct = safeStorageGet(DEVICE_SETTINGS_KEY);
    if (direct) {
      const parsed = JSON.parse(direct) as Partial<AISettings>;
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    // fall through to legacy keys
  }

  try {
    const legacyKeys = Object.keys(window.localStorage).filter((k) =>
      k.startsWith(LEGACY_SETTINGS_PREFIX)
    );
    legacyKeys.sort((a, b) => {
      const aLocal = a.endsWith(":local") ? 0 : 1;
      const bLocal = b.endsWith(":local") ? 0 : 1;
      return aLocal - bLocal;
    });
    for (const key of legacyKeys) {
      const raw = safeStorageGet(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<AISettings>;
      if (parsed && typeof parsed === "object") {
        // Migrate first usable settings object to the unified device-level key.
        safeStorageSet(DEVICE_SETTINGS_KEY, JSON.stringify(parsed));
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function writeDeviceSettings(settings: AISettings): void {
  if (typeof window === "undefined") return;
  safeStorageSet(DEVICE_SETTINGS_KEY, JSON.stringify(settings));
}

export function normalizeServerState(
  raw: Record<string, unknown>,
  fallback: KnowledgeState
): KnowledgeState {
  const arr = <T,>(v: unknown, fb: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fb);
  const obj = <T,>(v: unknown, fb: Record<string, T>): Record<string, T> =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : fb;

  return {
    documents: arr<DocumentItem>(raw.documents, fallback.documents),
    highlights: arr<HighlightItem>(raw.highlights, fallback.highlights),
    vocabCards: arr<VocabCard>(raw.vocabCards, fallback.vocabCards),
    concepts: arr<ConceptCard>(raw.concepts, fallback.concepts),
    cornellNotes: arr<CornellNote>(raw.cornellNotes, fallback.cornellNotes),
    chatsByDoc: obj<ChatMessage[]>(raw.chatsByDoc, fallback.chatsByDoc),
    lookupHistory: arr<LookupHistoryItem>(raw.lookupHistory, fallback.lookupHistory),
    readingProgress: obj<ReadingProgress>(raw.readingProgress, fallback.readingProgress),
    customSkills: arr<KnowledgeState["customSkills"][number]>(
      raw.customSkills,
      fallback.customSkills
    ),
    settings: {
      ...CLIENT_DEFAULT_SETTINGS,
      ...(raw.settings && typeof raw.settings === "object"
        ? (raw.settings as Partial<AISettings>)
        : {}),
    },
  };
}

export function notifyCloudSaveAcrossTabs(userId: string): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(SYNC_BROADCAST_CHANNEL);
    ch.postMessage({ type: "cloud-saved", userId, at: Date.now() });
    ch.close();
  } catch {
    // BroadcastChannel unavailable or blocked in private context
  }
}
