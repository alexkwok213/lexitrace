"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Loader2, Menu, PanelLeftOpen, AlertCircle, RotateCw } from "lucide-react";
import { Sidebar, type NavTab } from "@/components/Sidebar";
import { reviseText } from "@/lib/reader-edits";
import { HomeDashboardView } from "@/components/HomeDashboardView";
import {
  bookBodyVersion,
  deleteCachedBookBody,
  getMemoryBookBody,
  readCachedBookBody,
  writeCachedBookBody,
} from "@/lib/book-body-cache";
import { ReaderView } from "@/components/ReaderView";
import { LibraryView } from "@/components/LibraryView";
import { VocabView } from "@/components/VocabView";
import { SentencesView } from "@/components/SentencesView";
import { ConceptsView, CornellNotesView } from "@/components/ConceptsNotesView";
import { ReviewView } from "@/components/ReviewView";
import { StudyHistoryView } from "@/components/StudyHistoryView";
import { SettingsModal } from "@/components/SettingsModal";
import { CloudSyncModal } from "@/components/CloudSyncModal";
import { AccountView } from "@/components/AccountView";
import { GlobalSearchModal } from "@/components/GlobalSearchModal";
import { buildAskNotePayload, type GlobalSearchResult } from "@/lib/global-search";
import {
  AI_PROFILE_ACTIVATE_EVENT,
  loadAIProfilesStore,
  mergeAIProfilesStore,
  profileToAISettings,
  sanitizeAIProfilesStore,
  saveAIProfilesStore,
} from "@/lib/ai-profiles";
import { APP_VERSION } from "@/lib/changelog";
import { isDueForReview } from "@/lib/srs";
import { findDuplicateHighlight } from "@/lib/anchors";
import { mergeHighlightMarksRecord } from "@/lib/highlight-marks";
import { normalizeVocabLemma } from "@/lib/oxford-ui";
import {
  clearBrowserKnowledge,
  loadBrowserKnowledge,
  loadBrowserKnowledgeWithMeta,
  saveBrowserKnowledge,
  saveBrowserKnowledgeSyncFallback,
} from "@/lib/browser-store";
import { cloudDelta, confirmsCloudSave } from "@/lib/cloud-delta";
import { cleanupLegacyDocuments } from "@/lib/doc-cleanup";
import { mergeUnflushedOutbox } from "@/lib/outbox-merge";
import {
  createEmptyPendingDeletions,
  mergePendingDeletionSets,
  parsePendingDeletionRecord,
  removeSentDeletions,
  serializePendingDeletionSets,
  snapshotDeletionPayload,
} from "@/lib/sync-tombstones";
import type { PendingDeletionSets } from "@/lib/sync-tombstones";
import type { LocalDataSummary } from "@/lib/store";
import {
  hasMeaningfulLocalData,
  summarizeState,
  sanitizeLocalStateForMigration,
} from "@/lib/local-data-summary";
import type {
  AIProfilesStore,
  AISettings,
  ArticleStudyGuide,
  ChatMessage,
  ConceptCard,
  CornellNote,
  DocumentItem,
  HighlightItem,
  HighlightMark,
  JumpTarget,
  KnowledgeState,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

interface StorageMeta {
  storage: "supabase" | "local" | "browser";
  configured: boolean;
  durable?: boolean;
  userEmail: string | null;
  username?: string | null;
  userId?: string;
  localSummary?: LocalDataSummary;
}

const DEVICE_SETTINGS_KEY = "lexitrace.deviceAISettings.v1";
const LEGACY_SETTINGS_PREFIX = "lexitrace.aiSettings.v1:";
const GUEST_SCOPE = "guest";
const SESSION_SNAPSHOT_KEY = "lexitrace.cloudSnapshot.v1";
function getUnflushedScopeKey(meta: StorageMeta): string {
  if (meta.storage === "supabase" && meta.userId) {
    return `unflushed:supabase:${meta.userId}`;
  }
  return "unflushed:guest";
}

const OUTBOX_RECOVER_MAX_AGE_MS = 10 * 60 * 1000;

function getPendingDeletionsStorageKey(meta: StorageMeta): string {
  if (meta.storage === "supabase" && meta.userId) {
    return `lexitrace.pendingDeletions.v1:${meta.userId}`;
  }
  return "lexitrace.pendingDeletions.v1:guest";
}

function hasPendingDeletions(sets: PendingDeletionSets): boolean {
  return (
    sets.docIds.size > 0 ||
    sets.highlightIds.size > 0 ||
    sets.vocabIds.size > 0 ||
    sets.conceptIds.size > 0 ||
    sets.lookupIds.size > 0 ||
    sets.customSkillIds.size > 0 ||
    sets.clearedChatDocIds.size > 0
  );
}

function readPersistedPendingDeletions(meta: StorageMeta): PendingDeletionSets {
  if (typeof window === "undefined") return createEmptyPendingDeletions();
  try {
    return (
      parsePendingDeletionRecord(window.localStorage.getItem(getPendingDeletionsStorageKey(meta))) ||
      createEmptyPendingDeletions()
    );
  } catch {
    return createEmptyPendingDeletions();
  }
}

function persistPendingDeletions(meta: StorageMeta, sets: PendingDeletionSets): void {
  if (typeof window === "undefined") return;
  try {
    const key = getPendingDeletionsStorageKey(meta);
    const serialized = serializePendingDeletionSets(sets);
    if (serialized) window.localStorage.setItem(key, serialized);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage quota or private mode: in-memory ref still covers the current session.
  }
}

function getVocabLinkedHighlightIds(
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
const VALID_TABS: NavTab[] = [
  "home",
  "read",
  "library",
  "words",
  "sentences",
  "review",
  "history",
  "concepts",
  "notes",
  "account",
];

const CLIENT_DEFAULT_SETTINGS: AISettings = {
  provider: "openai-compatible",
  apiKey: "",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  lookupEngine: "http-api",
  chatEngine: "http-api",
  cliTool: "claude",
};

function emptyState(): KnowledgeState {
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

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeLemma(raw: string): string {
  return normalizeVocabLemma(raw);
}

function readDeviceSettings(): Partial<AISettings> | null {
  if (typeof window === "undefined") return null;
  try {
    const direct = window.localStorage.getItem(DEVICE_SETTINGS_KEY);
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
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<AISettings>;
      if (parsed && typeof parsed === "object") {
        // Migrate first usable settings object to the unified device-level key.
        window.localStorage.setItem(DEVICE_SETTINGS_KEY, JSON.stringify(parsed));
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeDeviceSettings(settings: AISettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEVICE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // quota errors ignored
  }
}


function normalizeServerState(raw: Record<string, unknown>, fallback: KnowledgeState): KnowledgeState {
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

export default function HomePage() {
  const [state, setState] = useState<KnowledgeState>(() => emptyState());
  const stateRef = useRef<KnowledgeState>(state);
  const [storageMeta, setStorageMeta] = useState<StorageMeta>({
    storage: "local",
    configured: false,
    userEmail: null,
  });
  const storageMetaRef = useRef<StorageMeta>(storageMeta);

  const [loading, setLoading] = useState(true);
  const [hydratedOnce, setHydratedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"saved" | "saving" | "error">("saved");

  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const activeTabRef = useRef<NavTab>("home");
  const [libraryImportSignal, setLibraryImportSignal] = useState(0);
  const [libraryCategoryFilter, setLibraryCategoryFilter] = useState<{
    category: string;
    nonce: number;
  } | null>(null);
  const [vocabBandFilter, setVocabBandFilter] = useState<{
    id: string;
    label: string;
    shortLabel: string;
    words: string[];
    nonce: number;
  } | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const activeDocIdRef = useRef<string | null>(null);
  const [selectedLemma, setSelectedLemma] = useState<string | null>(null);
  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchInitialMode, setGlobalSearchInitialMode] = useState<"search" | "ask">("search");
  const [reviewDocFilter, setReviewDocFilter] = useState<{ docId: string; nonce: number } | null>(null);
  const [notesDocId, setNotesDocId] = useState<string | null>(null);
  const [conceptSearchFilter, setConceptSearchFilter] = useState<{ q: string; nonce: number } | null>(null);
  const [cloudSyncOpen, setCloudSyncOpen] = useState(false);
  const [cloudSyncInitialMode, setCloudSyncInitialMode] = useState<"signin" | "signup">("signin");
  const [pendingImportState, setPendingImportState] = useState<KnowledgeState | null>(null);
  const [hasUnreadChangelog, setHasUnreadChangelog] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialUrlAppliedRef = useRef(false);
  const loadSeqRef = useRef(0);
  const loadInFlightRef = useRef<Promise<boolean> | null>(null);
  const localRevisionRef = useRef(0);
  const cloudBaseRef = useRef<{ userId: string; state: KnowledgeState } | null>(null);
  const lastPullRef = useRef(0);
  const pendingDocParamRef = useRef<string | null>(null);

  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPdfIds = useRef<string[]>([]);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSnapshotRef = useRef<KnowledgeState | null>(null);
  const pendingDeletionsRef = useRef<PendingDeletionSets>(createEmptyPendingDeletions());
  const pendingDeletionsScopeRef = useRef<string>("");
  const outboxRecoveredRef = useRef(false);
  const profilesPutChainRef = useRef<Promise<void>>(Promise.resolve());
  const profilesLastPutJsonRef = useRef<string | null>(null);
  const profilesPullInflightRef = useRef<Promise<void> | null>(null);
  const profilesPulledUserRef = useRef<string | null>(null);

  // Track non-cloud state for optional cloud import after login
  const lastNonCloudStateRef = useRef<KnowledgeState | null>(null);

  useEffect(() => {
    storageMetaRef.current = storageMeta;
  }, [storageMeta]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    activeDocIdRef.current = activeDocId;
  }, [activeDocId]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Push AI profiles (including API keys) to the signed-in user's cloud row (RLS-protected).
  const pushAIProfilesToCloud = useCallback(
    async (store: AIProfilesStore, force = false): Promise<boolean> => {
      if (typeof window === "undefined") return false;
      const meta = storageMetaRef.current;
      if (meta.storage !== "supabase" || !meta.userId) return false;

      const clean = sanitizeAIProfilesStore(store);
      const fingerprint = JSON.stringify({
        activeId: clean.activeId,
        profiles: clean.profiles,
      });
      if (!force && profilesLastPutJsonRef.current === fingerprint) return true;

      let ok = false;
      const task = profilesPutChainRef.current
        .catch(() => undefined)
        .then(async () => {
          try {
            const res = await fetch("/api/ai-profiles", {
              method: "PUT",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ store: clean }),
            });
            if (res.ok) {
              profilesLastPutJsonRef.current = fingerprint;
              ok = true;
            }
          } catch {
            // Network hiccup: local profiles remain intact in localStorage.
          }
        });
      profilesPutChainRef.current = task;
      await task;
      return ok;
    },
    []
  );

  // Pull cloud profiles, merge with local ones (never losing local-only configs), push union back.
  const pullAIProfilesFromCloud = useCallback(
    async (opts?: { applyActive?: boolean }): Promise<void> => {
      if (typeof window === "undefined") return;
      const meta = storageMetaRef.current;
      if (meta.storage !== "supabase" || !meta.userId) return;
      if (profilesPullInflightRef.current) return profilesPullInflightRef.current;

      const uid = meta.userId;
      const run = (async () => {
        try {
          const res = await fetch("/api/ai-profiles", {
            method: "GET",
            credentials: "include",
            cache: "no-store",
          });
          if (!res.ok) return;
          const j = (await res.json()) as { store?: unknown };
          if (
            storageMetaRef.current.storage !== "supabase" ||
            storageMetaRef.current.userId !== uid
          ) {
            return;
          }

          const remoteStore = sanitizeAIProfilesStore(j.store || {});
          const localStore = loadAIProfilesStore(stateRef.current.settings);
          const merged = mergeAIProfilesStore(localStore, remoteStore);
          saveAIProfilesStore(merged);

          // Baseline fingerprint is remote state, so local-only contributions get pushed right away.
          profilesLastPutJsonRef.current = JSON.stringify({
            activeId: remoteStore.activeId,
            profiles: remoteStore.profiles,
          });
          void pushAIProfilesToCloud(merged);

          const activeProfile =
            merged.profiles.find((p) => p.id === merged.activeId) || null;
          if (activeProfile && (opts?.applyActive ?? true)) {
            const cur = stateRef.current.settings;
            const differs =
              cur.apiKey !== activeProfile.apiKey ||
              cur.baseUrl !== activeProfile.baseUrl ||
              cur.model !== activeProfile.model ||
              cur.provider !== activeProfile.provider;
            if (differs) {
              const nextSettings = profileToAISettings(activeProfile, cur);
              writeDeviceSettings(nextSettings);
              stateRef.current = { ...stateRef.current, settings: nextSettings };
              setState(stateRef.current);
            }
          }
        } catch {
          // Silent fallback: local profiles continue working offline.
        }
      })();

      profilesPullInflightRef.current = run;
      void run.finally(() => {
        if (profilesPullInflightRef.current === run) {
          profilesPullInflightRef.current = null;
        }
      });
      return run;
    },
    [pushAIProfilesToCloud]
  );

  const handleProfilesChange = useCallback(
    (store: AIProfilesStore) => {
      void pushAIProfilesToCloud(store);
    },
    [pushAIProfilesToCloud]
  );

  const recordPendingDeletions = useCallback(
    (mutator: (sets: PendingDeletionSets) => void) => {
      const meta = storageMetaRef.current;
      const scopeKey = getPendingDeletionsStorageKey(meta);
      if (pendingDeletionsScopeRef.current !== scopeKey) {
        pendingDeletionsScopeRef.current = scopeKey;
        pendingDeletionsRef.current = readPersistedPendingDeletions(meta);
      }
      mutator(pendingDeletionsRef.current);
      persistPendingDeletions(meta, pendingDeletionsRef.current);
    },
    []
  );

  const flushPersistNow = useCallback((): Promise<void> => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }

    const run = async () => {
      while (pendingSnapshotRef.current) {
        const snapshot = pendingSnapshotRef.current;
        pendingSnapshotRef.current = null;
        const meta = storageMetaRef.current;
        const clean: KnowledgeState = {
          ...snapshot,
          settings: { ...snapshot.settings, apiKey: "" },
        };

        try {
          if (meta.storage === "browser") {
            const r = await saveBrowserKnowledge(GUEST_SCOPE, clean);
            if (!r.ok) throw new Error("浏览器本地存储空间不足，未能完整保存");
          } else {
            const delSnapshot = snapshotDeletionPayload(pendingDeletionsRef.current);
            const base = cloudBaseRef.current;
            const delta = meta.storage === "supabase" && base && base.userId === meta.userId
              ? cloudDelta(base.state, clean) : null;
            const res = await fetch("/api/state", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                state: delta || clean,
                expectedUserId: meta.storage === "supabase" ? meta.userId : undefined,
                ...(delta ? { deltaVersion: 1, documentOrder: clean.documents.map(d => d.id) } : {}),
                removedDocIds: delSnapshot.docIds,
                removedHighlightIds: delSnapshot.highlightIds,
                removedVocabIds: delSnapshot.vocabCardIds,
                removedConceptIds: delSnapshot.conceptIds,
                removedLookupIds: delSnapshot.lookupIds,
                removedCustomSkillIds: delSnapshot.customSkillIds,
                clearedChatDocIds: delSnapshot.clearedChatDocIds,
              }),
            });
            if (!res.ok) {
              const d = (await res.json().catch(() => ({}))) as { error?: string };
              throw new Error(d.error || `保存失败 (${res.status})`);
            }
            if (meta.storage === "supabase") {
              if (!confirmsCloudSave(await res.json(), meta.userId)) throw new Error("云端未确认保存");
              if (storageMetaRef.current.userId !== meta.userId) return;
              if (delta && meta.userId) cloudBaseRef.current = { userId: meta.userId, state: snapshot };
            }
            removeSentDeletions(pendingDeletionsRef.current, delSnapshot);
            persistPendingDeletions(meta, pendingDeletionsRef.current);
          }
        } catch {
          if (storageMetaRef.current.userId !== meta.userId) return;
          if (!pendingSnapshotRef.current) pendingSnapshotRef.current = snapshot;
          // Keep failed snapshot in the durable outbox for recovery on next launch.
          await saveBrowserKnowledge(getUnflushedScopeKey(meta), pendingSnapshotRef.current, pendingPdfIds.current).catch(() => undefined);
          setSyncStatus("error");
          return;
        }
      }
      // Only clear the outbox once every queued snapshot was confirmed saved.
      pendingPdfIds.current = [];
      clearBrowserKnowledge(getUnflushedScopeKey(storageMetaRef.current));
      setSyncStatus("saved");
    };

    persistQueueRef.current = persistQueueRef.current.then(run).catch(() => undefined);
    return persistQueueRef.current;
  }, []);

  const schedulePersist = useCallback(
    (immediate = false) => {
      pendingSnapshotRef.current = stateRef.current;
      // Write an unflushed outbox copy immediately so tab close/reload never drops imports.
      void saveBrowserKnowledge(
        getUnflushedScopeKey(storageMetaRef.current),
        stateRef.current,
        pendingPdfIds.current
      ).catch(() => undefined);
      setSyncStatus("saving");
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      persistTimerRef.current = setTimeout(() => {
        persistTimerRef.current = null;
        void flushPersistNow();
      }, immediate ? 0 : 350);
    },
    [flushPersistNow]
  );

  const commitState = useCallback(
    (
      updater: (prev: KnowledgeState) => KnowledgeState,
      options?: { persist?: boolean; immediate?: boolean }
    ) => {
      const prev = stateRef.current;
      const next = updater(prev);
      if (next === prev) return;
      stateRef.current = next;
      localRevisionRef.current += 1;
      setState(next);
      if (options?.persist !== false) {
        schedulePersist(Boolean(options?.immediate));
      }
    },
    [schedulePersist]
  );

  // Flush on pagehide / backgrounding without oversized keepalive payloads
  useEffect(() => {
    const flushOnHide = () => {
      const meta = storageMetaRef.current;
      if (!meta) return;
      // Only mirror genuinely unsaved changes. Writing stateRef.current when there is
      // nothing pending (or before initial load has hydrated) would store a stale
      // snapshot that could later overwrite newer cloud data on the next launch.
      const pending = pendingSnapshotRef.current;
      if (!pending) return;
      saveBrowserKnowledgeSyncFallback(meta.storage === "browser" ? GUEST_SCOPE : getUnflushedScopeKey(meta), pending);
      void flushPersistNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushOnHide();
    };
    window.addEventListener("pagehide", flushOnHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushOnHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flushPersistNow]);

  // Load knowledge from appropriate backend for current auth/storage mode
  const loadState = useCallback(async (opts?: { silent?: boolean; force?: boolean }): Promise<boolean> => {
    if (!opts?.force && loadInFlightRef.current) {
      return loadInFlightRef.current;
    }

    const run = (async (): Promise<boolean> => {
      const seq = ++loadSeqRef.current;
      const startRevision = localRevisionRef.current;
      setPulling(true);
      if (!opts?.silent) setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch("/api/state?catalog=1", { cache: "no-store" });
        const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (seq !== loadSeqRef.current) return false;

        if (!res.ok || !data) {
          const msg =
            (data && typeof data.error === "string" && data.error) ||
            (res.status === 503
              ? "云端数据暂时读取失败，请稍后重试。你的本地数据未被修改。"
              : "无法加载数据，请检查网络后重试。");
          setLoadError(msg);
          return false;
        }

        const rawMeta = (data._meta || {}) as Partial<StorageMeta> & { persistenceTarget?: string; deltaVersion?: number };
        const meta: StorageMeta = {
          storage:
            rawMeta.storage === "supabase" || rawMeta.storage === "local" || rawMeta.storage === "browser"
              ? rawMeta.storage
              : "local",
          configured: Boolean(rawMeta.configured),
          durable: rawMeta.durable !== false,
          userEmail: rawMeta.userEmail || null,
          username: rawMeta.username || null,
          userId: rawMeta.userId,
          localSummary: rawMeta.localSummary,
        };

        const deviceSettings = readDeviceSettings();
        const serverState = normalizeServerState(data, stateRef.current);
        let next: KnowledgeState;

        if (meta.storage === "browser") {
          let browserSaved: KnowledgeState | null = null;
          try {
            browserSaved = await loadBrowserKnowledge(GUEST_SCOPE);
          } catch {
            browserSaved = null;
          }
          if (seq !== loadSeqRef.current) return false;
          if (browserSaved && typeof browserSaved === "object") {
            next = {
              ...normalizeServerState(
                browserSaved as unknown as Record<string, unknown>,
                serverState
              ),
              settings: { ...serverState.settings, ...(deviceSettings || {}) },
            };
          } else {
            next = {
              ...serverState,
              settings: { ...serverState.settings, ...(deviceSettings || {}) },
            };
          }
        } else {
          next = {
            ...serverState,
            settings: { ...serverState.settings, ...(deviceSettings || {}) },
          };
        }

        // Do not switch persistence targets or clear a pending write during background revalidation.
        if (opts?.silent && localRevisionRef.current !== startRevision) return false;
        if (opts?.silent && !opts.force && (pendingSnapshotRef.current ||
            storageMetaRef.current.userId !== meta.userId || meta.storage !== "supabase")) return false;
        cloudBaseRef.current = meta.storage === "supabase" && meta.userId && rawMeta.deltaVersion === 1
          ? { userId: meta.userId, state: next } : null;
        lastPullRef.current = Date.now();
        storageMetaRef.current = meta;
        setStorageMeta(meta);
        const deletionScope = getPendingDeletionsStorageKey(meta);
        if (pendingDeletionsScopeRef.current !== deletionScope) {
          pendingDeletionsScopeRef.current = deletionScope;
          pendingDeletionsRef.current = readPersistedPendingDeletions(meta);
        }
        setHydratedOnce(true);
        setSyncStatus("saved");

        let recoveredUnflushed = false;
        if (!opts?.silent && !outboxRecoveredRef.current) {
          outboxRecoveredRef.current = true;
          const outboxScope = getUnflushedScopeKey(meta);
          try {
            const unflushedSnap = await loadBrowserKnowledgeWithMeta(outboxScope);
            if (seq !== loadSeqRef.current) return false;
            if (
              unflushedSnap &&
              (unflushedSnap.pendingPdfIds?.length || Date.now() - unflushedSnap.savedAt <= OUTBOX_RECOVER_MAX_AGE_MS) &&
              unflushedSnap.state &&
              Array.isArray(unflushedSnap.state.documents)
            ) {
              const normalizedOutbox = normalizeServerState(
                unflushedSnap.state as unknown as Record<string, unknown>,
                next
              );
              if (Date.now() - unflushedSnap.savedAt > OUTBOX_RECOVER_MAX_AGE_MS) {
                const imports = new Set(unflushedSnap.pendingPdfIds);
                normalizedOutbox.documents = normalizedOutbox.documents.filter(d => imports.has(d.id));
              }
              const excluded =
                meta.storage === "supabase"
                  ? {
                      docIds: pendingDeletionsRef.current.docIds,
                      highlightIds: pendingDeletionsRef.current.highlightIds,
                      vocabIds: pendingDeletionsRef.current.vocabIds,
                      conceptIds: pendingDeletionsRef.current.conceptIds,
                      lookupIds: pendingDeletionsRef.current.lookupIds,
                    }
                  : undefined;
              const mergedOutbox = mergeUnflushedOutbox(next, normalizedOutbox, excluded);
              if (mergedOutbox !== next) {
                next = mergedOutbox;
                pendingPdfIds.current = unflushedSnap.pendingPdfIds ?? [];
                recoveredUnflushed = true;
              }
            }
          } catch {
            // Ignore unreadable local outbox backups.
          } finally {
            if (seq === loadSeqRef.current) {
              if (!recoveredUnflushed) clearBrowserKnowledge(outboxScope);
            }
          }
        }

        let autoCleanedDocs = 0;
        if (!opts?.silent) {
          const cleaned = cleanupLegacyDocuments(next);
          if (cleaned.cleanedDocCount > 0) {
            next = cleaned.state;
            autoCleanedDocs = cleaned.cleanedDocCount;
          }
        }

        stateRef.current = next;
        setState(next);
        pendingSnapshotRef.current = null;
        const hasUnsyncedDeletions =
          meta.storage === "supabase" && hasPendingDeletions(pendingDeletionsRef.current);
        if (recoveredUnflushed || autoCleanedDocs > 0 || hasUnsyncedDeletions) {
          if (recoveredUnflushed || autoCleanedDocs > 0) localRevisionRef.current += 1;
          schedulePersist(true);
        }
        if (autoCleanedDocs > 0) {
          showToast(`已自动更新 ${autoCleanedDocs} 篇旧文章（清洗杂项/补齐发布日期）`);
        }

        const currentActive = activeDocIdRef.current;
        const stillExists = currentActive && next.documents.some((d) => d.id === currentActive);
        if (!stillExists) {
          const mostRecent = [...next.documents].sort((a, b) => {
            const pa = next.readingProgress[a.id]?.lastReadAt || "";
            const pb = next.readingProgress[b.id]?.lastReadAt || "";
            if (pa !== pb) return pb.localeCompare(pa);
            return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
          })[0];
          const firstId = mostRecent?.id || null;
          activeDocIdRef.current = firstId;
          setActiveDocId(firstId);
        }

        const pendingDocParam = pendingDocParamRef.current;
        if (pendingDocParam && next.documents.some((d) => d.id === pendingDocParam)) {
          pendingDocParamRef.current = null;
          activeDocIdRef.current = pendingDocParam;
          setActiveDocId(pendingDocParam);
          activeTabRef.current = "read";
          setActiveTab("read");
        }

        if (meta.storage === "supabase" && meta.userId) {
          if (profilesPulledUserRef.current !== meta.userId) {
            profilesPulledUserRef.current = meta.userId;
            void pullAIProfilesFromCloud({ applyActive: true });
          }
        } else {
          profilesPulledUserRef.current = null;
        }

        return true;
      } catch {
        if (seq !== loadSeqRef.current) return false;
        setLoadError("网络连接异常，暂时无法加载数据。");
        return false;
      } finally {
        if (seq === loadSeqRef.current) { setLoading(false); setPulling(false); }
      }
    })();

    loadInFlightRef.current = run;
    void run.finally(() => {
      if (loadInFlightRef.current === run) loadInFlightRef.current = null;
    });
    return run;
  }, [pullAIProfilesFromCloud, schedulePersist, showToast]);

  // Pull the shared account after returning to the tab or library, without polling during reading.
  useEffect(() => {
    if (!hydratedOnce || storageMeta.storage !== "supabase" || syncStatus !== "saved") return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastPullRef.current < 15000 ||
          loadInFlightRef.current || pendingSnapshotRef.current || hasPendingDeletions(pendingDeletionsRef.current)) return;
      lastPullRef.current = Date.now();
      void loadState({ silent: true });
    };
    if (activeTab === "library" || activeTab === "home") refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [activeTab, hydratedOnce, storageMeta.storage, syncStatus, loadState]);

  // Initial mount load + preferences
  useEffect(() => {
    // Apply URL tab intent up front so a late response never overrides tab clicks made while loading
    let docParam: string | null = null;
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab") as NavTab | null;
      docParam = params.get("doc");
      if (tabParam && VALID_TABS.includes(tabParam)) {
        activeTabRef.current = tabParam;
        setActiveTab(tabParam);
      } else if (docParam) {
        activeTabRef.current = "read";
        setActiveTab("read");
      }
      initialUrlAppliedRef.current = true;
    } catch {
      initialUrlAppliedRef.current = true;
    }

    pendingDocParamRef.current = docParam;
    void loadState().then(() => loadAIProfilesStore(stateRef.current.settings));

    try {
      if (typeof indexedDB !== "undefined") {
        // Reclaim browser storage from legacy local original-PDF cache
        indexedDB.deleteDatabase("lexitrace-pdf-sources");
      }
    } catch {
      // ignore
    }
    try {
      const seen = window.localStorage.getItem("lexitrace.lastSeenVersion");
      if (seen === APP_VERSION) setHasUnreadChangelog(false);
      else if (seen) setHasUnreadChangelog(true);
      else {
        window.localStorage.setItem("lexitrace.lastSeenVersion", APP_VERSION);
        setHasUnreadChangelog(false);
      }
      const collapsed = window.localStorage.getItem("lexitrace.sidebarCollapsed");
      if (collapsed === "1") setSidebarCollapsed(true);
    } catch {
      // ignore storage errors
    }

    // Handle ?auth=login|register|confirmed and ?auth_error= deep links
    try {
      const url = new URL(window.location.href);
      const authParam = url.searchParams.get("auth");
      const authErrorParam = url.searchParams.get("auth_error");
      if (authParam || authErrorParam) {
        if (authParam === "login") {
          setCloudSyncInitialMode("signin");
          setCloudSyncOpen(true);
        } else if (authParam === "register") {
          setCloudSyncInitialMode("signup");
          setCloudSyncOpen(true);
        } else if (authParam === "confirmed") {
          showToast("邮箱已确认，可以开始阅读了");
        } else if (authErrorParam) {
          setCloudSyncInitialMode("signin");
          setCloudSyncOpen(true);
          showToast("登录或邮箱确认未完成，请重试");
        }
        url.searchParams.delete("auth");
        url.searchParams.delete("auth_error");
        window.history.replaceState(
          window.history.state,
          "",
          url.pathname + url.search + url.hash
        );
      }
    } catch {
      // ignore URL errors
    }
  }, [loadState, showToast]);

  useEffect(() => {
    const onActivate = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (!id) return;
      const store = loadAIProfilesStore(stateRef.current.settings);
      const profile = store.profiles.find((p) => p.id === id);
      if (!profile) return;
      const nextSettings = profileToAISettings(profile, stateRef.current.settings);
      writeDeviceSettings(nextSettings);
      stateRef.current = { ...stateRef.current, settings: nextSettings };
      setState(stateRef.current);
      void pushAIProfilesToCloud(store);
      showToast(`已切换到「${profile.name}」`);
    };
    window.addEventListener(AI_PROFILE_ACTIVATE_EVENT, onActivate);
    return () => window.removeEventListener(AI_PROFILE_ACTIVATE_EVENT, onActivate);
  }, [showToast, pushAIProfilesToCloud]);

  // Refresh profiles from account whenever the settings modal opens while signed in.
  useEffect(() => {
    if (settingsOpen && storageMeta.storage === "supabase" && storageMeta.userId) {
      void pullAIProfilesFromCloud({ applyActive: false });
    }
  }, [settingsOpen, storageMeta.storage, storageMeta.userId, pullAIProfilesFromCloud]);

  // Track non-cloud snapshots continuously so login flow can offer merging
  useEffect(() => {
    if (storageMeta.storage !== "supabase" && !loading) {
      lastNonCloudStateRef.current = state;
    }
  }, [state, storageMeta.storage, loading]);

  // Keep lightweight URL params (?tab=, ?doc=) in sync without Next router navigation
  useEffect(() => {
    if (!initialUrlAppliedRef.current || loading) return;
    try {
      const url = new URL(window.location.href);
      if (activeTab === "read" && activeDocId) {
        url.searchParams.set("doc", activeDocId);
      } else {
        url.searchParams.delete("doc");
      }
      if (activeTab === "home" || (activeTab === "read" && activeDocId)) url.searchParams.delete("tab");
      else url.searchParams.set("tab", activeTab);
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    } catch {
      // ignore URL errors
    }
  }, [activeTab, activeDocId, loading]);

  // Back/forward support for ?tab= / ?doc=
  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const docParam = params.get("doc");
      const tabParam = params.get("tab") as NavTab | null;
      if (docParam && stateRef.current.documents.some((d) => d.id === docParam)) {
        setActiveDocId(docParam);
        setActiveTab("read");
      } else if (tabParam && VALID_TABS.includes(tabParam)) {
        setActiveTab(tabParam);
      } else {
        setActiveTab("home");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Cmd/Ctrl + K opens global search; Cmd/Ctrl + \ toggles sidebar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (e.shiftKey) {
          setGlobalSearchInitialMode("ask");
          setGlobalSearchOpen(true);
        } else {
          setGlobalSearchInitialMode("search");
          setGlobalSearchOpen((v) => !v);
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        if (window.innerWidth >= 1024) {
          setSidebarCollapsed((v) => {
            const next = !v;
            try {
              window.localStorage.setItem("lexitrace.sidebarCollapsed", next ? "1" : "0");
            } catch {
              // ignore
            }
            return next;
          });
        } else {
          setMobileNavOpen((v) => !v);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleToggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed((v) => {
      const next = !v;
      try {
        window.localStorage.setItem("lexitrace.sidebarCollapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
  }, []);

  // Fallback to browser-local persistence when cloud read fails
  const handleUseBrowserFallback = useCallback(async () => {
    loadSeqRef.current++;
    const fallbackMeta: StorageMeta = {
      storage: "browser",
      configured: storageMeta.configured,
      durable: true,
      userEmail: null,
      username: null,
    };
    storageMetaRef.current = fallbackMeta;
    setStorageMeta(fallbackMeta);
    setLoading(true);
    setLoadError(null);
    try {
      const snap = await loadBrowserKnowledge(GUEST_SCOPE);
      let next: KnowledgeState;
      if (snap) {
        next = {
          ...normalizeServerState(snap as unknown as Record<string, unknown>, emptyState()),
          settings: { ...CLIENT_DEFAULT_SETTINGS, ...(readDeviceSettings() || {}) },
        };
      } else {
        const res = await fetch("/api/state", { cache: "no-store" }).catch(() => null);
        if (res && res.ok) {
          const d = (await res.json()) as Record<string, unknown>;
          next = normalizeServerState(d, emptyState());
        } else {
          next = emptyState();
        }
        next.settings = { ...next.settings, ...(readDeviceSettings() || {}) };
      }
      stateRef.current = next;
      setState(next);
      setActiveDocId(next.documents[0]?.id || null);
      setSyncStatus("saved");
      schedulePersist(true);
    } finally {
      setLoading(false);
    }
  }, [storageMeta.configured, schedulePersist]);

  const handleAuthChanged = useCallback(async () => {
    cloudBaseRef.current = null;
    const prevMeta = storageMetaRef.current;
    const prevState = stateRef.current;

    try {
      window.sessionStorage.removeItem(SESSION_SNAPSHOT_KEY);
    } catch {
      // ignore
    }
    pendingDocParamRef.current = null;

    if (prevMeta.storage !== "supabase" && hasMeaningfulLocalData(prevState)) {
      // Save unsaved guest changes first, then capture snapshot for optional cloud import
      stateRef.current = prevState;
      await saveBrowserKnowledge(GUEST_SCOPE, prevState).catch(() => null);
      setPendingImportState(sanitizeLocalStateForMigration(prevState));
    }

    pendingSnapshotRef.current = null;
    profilesPulledUserRef.current = null;
    profilesLastPutJsonRef.current = null;

    const ok = await loadState({ silent: true, force: true });
    if (ok) {
      if (storageMetaRef.current.storage !== "supabase") {
        // Logged out: do not re-offer import until a fresh non-cloud session accumulates data
        setPendingImportState(null);
      }
    }
  }, [loadState]);

  const handleMigratedState = useCallback((cloudState: KnowledgeState) => {
    const currentSettings = stateRef.current.settings;
    const merged: KnowledgeState = {
      ...normalizeServerState(cloudState as unknown as Record<string, unknown>, stateRef.current),
      settings: currentSettings,
    };
    cloudBaseRef.current = null;
    stateRef.current = merged;
    setState(merged);
    setPendingImportState(null);
    clearBrowserKnowledge(GUEST_SCOPE);
    lastNonCloudStateRef.current = null;
    showToast("本机数据已合并到云端");
  }, [showToast]);

  // --- State mutation callbacks (all ref-based, never stale) ---

  const handleAddDoc = useCallback(
    (doc: DocumentItem) => {
      commitState(
        (curr) => ({
          ...curr,
          documents: [doc, ...curr.documents.filter((d) => d.id !== doc.id)],
        }),
        { immediate: true }
      );
    },
    [commitState]
  );

  const handleImportPdf = useCallback(
    async (docs: DocumentItem[], _file?: File) => {
      void _file;
      const scope = getUnflushedScopeKey(storageMetaRef.current);
      pendingPdfIds.current = [...pendingPdfIds.current, ...docs.map(d => d.id)];
      commitState(
        (curr) => {
          const existingIds = new Set(curr.documents.map((d) => d.id));
          const fresh = docs.filter((d) => !existingIds.has(d.id));
          return { ...curr, documents: [...fresh, ...curr.documents] };
        },
        { immediate: true }
      );
      await flushPersistNow();
      const uid = storageMetaRef.current.userId;
      if (uid) {
        for (const d of docs) {
          if (d.id.startsWith("doc-book-") && d.paragraphs.length > 0) {
            void writeCachedBookBody(uid, d.id, bookBodyVersion(d), d.paragraphs);
          }
        }
      }
      return scope === getUnflushedScopeKey(storageMetaRef.current) &&
        !pendingSnapshotRef.current && docs.every(d => stateRef.current.documents.some(item => item.id === d.id));
    },
    [commitState, flushPersistNow]
  );

  const handleMergeImported = useCallback(
    ({
      imported = [],
      updated = [],
    }: {
      imported?: DocumentItem[];
      updated?: DocumentItem[];
    }) => {
      commitState(
        (curr) => {
          const updatedMap = new Map(updated.map((d) => [d.id, d]));
          const currentIds = new Set(curr.documents.map((d) => d.id));

          const mergedExisting = curr.documents.map((d) => {
            const u = updatedMap.get(d.id);
            if (!u) return d;
            updatedMap.delete(d.id);
            return {
              ...u,
              id: d.id,
              status: d.status,
              bookmarked: d.bookmarked,
              createdAt: d.createdAt,
              studyGuide: u.studyGuide || d.studyGuide,
              summary: u.summary || d.summary,
            };
          });

          const newDocs = imported.filter((d) => !currentIds.has(d.id) && !updatedMap.has(d.id));
          const extraUpdated = Array.from(updatedMap.values()).filter(
            (d) => !currentIds.has(d.id)
          );
          return {
            ...curr,
            documents: [...newDocs, ...extraUpdated, ...mergedExisting],
          };
        },
        { immediate: true }
      );
    },
    [commitState]
  );

  const handleDeleteDocs = useCallback(
    (ids: string[]) => {
      const removed = new Set(ids);
      const uid = storageMetaRef.current.userId;
      for (const id of removed) {
        if (/^doc-(book|pdf)-/.test(id)) {
          if (uid) void deleteCachedBookBody(uid, id);
        }
      }
      recordPendingDeletions((sets) => {
        removed.forEach(id => sets.docIds.add(id));
      });
      commitState(
        (curr) => {
          const nextReadingProgress = { ...curr.readingProgress };
          const nextChats = { ...curr.chatsByDoc };
          for (const id of removed) {
            delete nextReadingProgress[id];
            delete nextChats[id];
          }

          const nextDocs = curr.documents.filter((d) => !removed.has(d.id));
          if (activeDocIdRef.current && removed.has(activeDocIdRef.current)) {
            const fallbackId = nextDocs[0]?.id || null;
            activeDocIdRef.current = fallbackId;
            setActiveDocId(fallbackId);
          }

          return {
            ...curr,
            documents: nextDocs,
            highlights: curr.highlights.filter((h) => !removed.has(h.documentId)),
            cornellNotes: curr.cornellNotes.filter((n) => !removed.has(n.documentId)),
            lookupHistory: curr.lookupHistory.filter((l) => !removed.has(l.documentId)),
            readingProgress: nextReadingProgress,
            chatsByDoc: nextChats,
            concepts: curr.concepts.map((c) =>
              c.documentId && removed.has(c.documentId) ? { ...c, documentId: undefined } : c
            ),
          };
        },
        { immediate: true }
      );
    },
    [commitState, recordPendingDeletions]
  );

  const handleBookmarkDocs = useCallback(
    (ids: string[], bookmarked: boolean) => {
      const selected = new Set(ids);
      const updatedAt = new Date().toISOString();
      commitState(curr => ({
        ...curr,
        documents: curr.documents.map(doc =>
          selected.has(doc.id) && doc.bookmarked !== bookmarked ? { ...doc, bookmarked, updatedAt } : doc
        ),
      }), { immediate: true });
    },
    [commitState]
  );

  const handleToggleBookmark = useCallback(
    (docId: string) => {
      commitState((curr) => ({
        ...curr,
        documents: curr.documents.map((d) =>
          d.id === docId ? { ...d, bookmarked: !d.bookmarked, updatedAt: new Date().toISOString() } : d
        ),
      }));
    },
    [commitState]
  );

  const handleUpdateDoc = useCallback(
    (docId: string, patch: Partial<DocumentItem>) => {
      commitState(
        (curr) => ({
          ...curr,
          documents: curr.documents.map((d) =>
            d.id === docId ? { ...d, ...patch, id: d.id, updatedAt: new Date().toISOString() } : d
          ),
        }),
        { immediate: true }
      );
    },
    [commitState]
  );

  const handleUpdateDocStatus = useCallback(
    (docId: string, status: DocumentItem["status"]) => {
      commitState((curr) => ({
        ...curr,
        documents: curr.documents.map((d) =>
          d.id === docId ? { ...d, status, updatedAt: new Date().toISOString() } : d
        ),
      }));
    },
    [commitState]
  );

  const handleUpdateStudyGuide = useCallback(
    (docId: string, guide: ArticleStudyGuide) => {
      commitState((curr) => ({
        ...curr,
        documents: curr.documents.map((d) =>
          d.id === docId ? { ...d, studyGuide: guide } : d
        ),
      }));
    },
    [commitState]
  );

  const handleRecordLookup = useCallback(
    (item: LookupHistoryItem) => {
      commitState((curr) => ({
        ...curr,
        lookupHistory: [
          { ...item, id: curr.lookupHistory.some((l) => l.id === item.id) ? genId("lk") : item.id },
          ...curr.lookupHistory,
        ].slice(0, 6000),
      }));
    },
    [commitState]
  );

  const handleUpdateReadingProgress = useCallback(
    (
      docId: string,
      payload: {
        paragraphIndex?: number;
        maxParagraphIndex?: number;
        addSeconds?: number;
        bumpOpen?: boolean;
        totalParagraphs: number;
        scrollPercent?: number;
      }
    ) => {
      commitState((curr) => {
        const prev = curr.readingProgress[docId];
        const now = new Date().toISOString();
        const paragraphIndex = payload.paragraphIndex ?? prev?.lastParagraphIndex ?? 0;
        const maxParagraphIndex = Math.max(
          prev?.maxParagraphIndex || 0,
          payload.maxParagraphIndex ?? paragraphIndex,
          paragraphIndex
        );

        let progressPercent = prev?.progressPercent || 0;
        if (typeof payload.scrollPercent === "number" && Number.isFinite(payload.scrollPercent)) {
          progressPercent = Math.min(100, Math.max(0, Math.round(payload.scrollPercent)));
        } else if (payload.paragraphIndex !== undefined && payload.totalParagraphs > 1) {
          progressPercent = Math.min(
            100,
            Math.max(0, Math.round((paragraphIndex / (payload.totalParagraphs - 1)) * 100))
          );
        }

        const addSec = Math.max(0, Math.min(60, Math.round(payload.addSeconds || 0)));
        const bump = payload.bumpOpen ? 1 : 0;

        if (
          prev &&
          addSec === 0 &&
          bump === 0 &&
          prev.lastParagraphIndex === paragraphIndex &&
          prev.maxParagraphIndex === maxParagraphIndex &&
          prev.progressPercent === progressPercent
        ) {
          return curr;
        }

        return {
          ...curr,
          readingProgress: {
            ...curr.readingProgress,
            [docId]: {
              documentId: docId,
              lastParagraphIndex: paragraphIndex,
              maxParagraphIndex,
              progressPercent,
              totalReadingSeconds: (prev?.totalReadingSeconds || 0) + addSec,
              lastReadAt: now,
              openCount: (prev?.openCount || 0) + bump,
            },
          },
        };
      }, { immediate: payload.paragraphIndex !== undefined });
    },
    [commitState]
  );

  const upsertVocabCard = useCallback(
    (
      list: VocabCard[],
      input: {
        word: string;
        lemma: string;
        phonetic?: string;
        pos?: string;
        meaning: string;
        collocations?: string[];
      }
    ): { cards: VocabCard[]; lemma: string } => {
      const lemma = normalizeLemma(input.lemma) || normalizeLemma(input.word) || input.word.toLowerCase();
      const now = new Date().toISOString();
      const idx = list.findIndex((c) => c.lemma.toLowerCase() === lemma);
      if (idx >= 0) {
        const prev = list[idx];
        const mergedCollocations = Array.from(
          new Set([...(prev.collocations || []), ...(input.collocations || [])])
        ).slice(0, 12);
        const updated: VocabCard = {
          ...prev,
          meaning: prev.meaning?.trim() ? prev.meaning : input.meaning,
          phonetic: prev.phonetic || input.phonetic,
          pos: prev.pos || input.pos,
          collocations: mergedCollocations.length > 0 ? mergedCollocations : prev.collocations,
        };
        const copy = list.slice();
        copy[idx] = updated;
        return { cards: copy, lemma };
      }
      const card: VocabCard = {
        id: genId("vc"),
        word: input.word,
        lemma,
        phonetic: input.phonetic,
        pos: input.pos,
        meaning: input.meaning || "",
        collocations: input.collocations || [],
        personalNote: "",
        bookmarked: false,
        status: "new",
        srsStage: 0,
        nextReviewAt: now,
        reviewCount: 0,
        createdAt: now,
      };
      return { cards: [card, ...list], lemma };
    },
    []
  );

  const handleSaveWordHighlight = useCallback(
    (payload: {
      documentId: string;
      selectedText: string;
      lemma: string;
      phonetic?: string;
      pos?: string;
      meaning: string;
      grammarNote?: string;
      explainNote?: string;
      phrase?: string;
      phraseMeaning?: string;
      collocations?: string[];
      contextSentence: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
    }) => {
      commitState(
        (curr) => {
          const { cards, lemma: savedLemma } = upsertVocabCard(curr.vocabCards, {
            word: payload.selectedText,
            lemma: payload.lemma,
            phonetic: payload.phonetic,
            pos: payload.pos,
            meaning: payload.meaning,
            collocations: payload.collocations,
          });
          const lemmaKey =
            savedLemma ||
            normalizeLemma(payload.lemma) ||
            normalizeLemma(payload.selectedText) ||
            payload.selectedText.trim().toLowerCase();

          const existingSameAnchor = curr.highlights.find(
            (h) =>
              h.type === "word" &&
              h.documentId === payload.documentId &&
              h.paragraphIndex === payload.paragraphIndex &&
              h.startOffset === payload.startOffset &&
              h.endOffset === payload.endOffset
          );
          const candidate = {
            documentId: payload.documentId,
            type: "word" as const,
            paragraphIndex: payload.paragraphIndex,
            startOffset: payload.startOffset,
            endOffset: payload.endOffset,
            selectedText: payload.selectedText,
          };
          const dup = findDuplicateHighlight(curr.highlights, candidate);

          let nextHighlights = curr.highlights;
          if (!existingSameAnchor && !dup) {
            const newHl: HighlightItem = {
              id: genId("hl"),
              documentId: payload.documentId,
              type: "word",
              selectedText: payload.selectedText,
              lemma: lemmaKey,
              contextSentence: payload.contextSentence,
              paragraphIndex: payload.paragraphIndex,
              startOffset: payload.startOffset,
              endOffset: payload.endOffset,
              translation: payload.meaning || undefined,
              grammarNote: payload.grammarNote,
              explainNote: payload.explainNote,
              phrase: payload.phrase,
              phraseMeaning: payload.phraseMeaning,
              createdAt: new Date().toISOString(),
            };
            nextHighlights = [...curr.highlights, newHl];
          } else {
            const targetId = (existingSameAnchor || dup)!.id;
            nextHighlights = curr.highlights.map((h) =>
              h.id === targetId
                ? {
                    ...h,
                    translation: payload.meaning || h.translation,
                    grammarNote: payload.grammarNote || h.grammarNote,
                    explainNote: payload.explainNote || h.explainNote,
                    phrase: payload.phrase || h.phrase,
                    phraseMeaning: payload.phraseMeaning || h.phraseMeaning,
                  }
                : h
            );
          }

          return { ...curr, vocabCards: cards, highlights: nextHighlights };
        },
        { immediate: true }
      );
    },
    [commitState, upsertVocabCard]
  );

  const handleSaveSentenceHighlight = useCallback(
    (payload: {
      documentId: string;
      selectedText: string;
      contextSentence: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
      translation?: string;
      grammarNote?: string;
    }) => {
      commitState(
        (curr) => {
          const exists = curr.highlights.some(
            (h) =>
              h.type === "sentence" &&
              h.documentId === payload.documentId &&
              h.paragraphIndex === payload.paragraphIndex &&
              h.startOffset === payload.startOffset &&
              h.endOffset === payload.endOffset
          );
          if (exists) return curr;
          const newHl: HighlightItem = {
            id: genId("hl"),
            documentId: payload.documentId,
            type: "sentence",
            selectedText: payload.selectedText,
            contextSentence: payload.contextSentence,
            paragraphIndex: payload.paragraphIndex,
            startOffset: payload.startOffset,
            endOffset: payload.endOffset,
            translation: payload.translation,
            grammarNote: payload.grammarNote,
            createdAt: new Date().toISOString(),
          };
          return { ...curr, highlights: [...curr.highlights, newHl] };
        },
        { immediate: true }
      );
    },
    [commitState]
  );

  const handleUpdateHighlight = useCallback(
    (id: string, patch: Partial<HighlightItem>) => {
      commitState((curr) => ({
        ...curr,
        highlights: curr.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)),
      }));
    },
    [commitState]
  );

  const handleDeleteHighlight = useCallback(
    (id: string) => {
      recordPendingDeletions((sets) => {
        sets.highlightIds.add(id);
      });
      const nowIso = new Date().toISOString();
      commitState(
        (curr) => {
          const target = curr.highlights.find((h) => h.id === id);
          let nextDocs = curr.documents;
          if (target) {
            const doc = curr.documents.find((d) => d.id === target.documentId);
            const prevMarks = doc?.meta?.highlightMarks;
            if (doc && prevMarks && Object.prototype.hasOwnProperty.call(prevMarks, id)) {
              const nextMarks = { ...prevMarks };
              delete nextMarks[id];
              nextDocs = curr.documents.map((d) =>
                d.id === doc.id
                  ? {
                      ...d,
                      updatedAt: nowIso,
                      meta: {
                        ...(d.meta || {}),
                        highlightMarks: Object.keys(nextMarks).length > 0 ? nextMarks : undefined,
                      },
                    }
                  : d
              );
            }
          }
          return {
            ...curr,
            highlights: curr.highlights.filter((h) => h.id !== id),
            documents: nextDocs,
          };
        },
        { immediate: true }
      );
    },
    [commitState, recordPendingDeletions]
  );

  // Atomic create-or-restyle for reading marks: resolves the highlight id up front, then
  // commits highlights + documents.meta.highlightMarks in a single immediate cloud sync.
  // Passing mark === undefined preserves any existing mark color/style untouched.
  const handleCreateStyledHighlight = useCallback(
    (
      payload: {
        documentId: string;
        selectedText: string;
        contextSentence: string;
        paragraphIndex: number;
        startOffset: number;
        endOffset: number;
        translation?: string;
        grammarNote?: string;
        explainNote?: string;
        userNote?: string;
      },
      mark?: HighlightMark | null
    ): string => {
      const existing = stateRef.current.highlights.find(
        (h) =>
          h.type === "sentence" &&
          h.documentId === payload.documentId &&
          h.paragraphIndex === payload.paragraphIndex &&
          h.startOffset === payload.startOffset &&
          h.endOffset === payload.endOffset
      );
      const resolvedId = existing ? existing.id : genId("hl");
      const nowIso = new Date().toISOString();

      commitState(
        (curr) => {
          let nextHighlights = curr.highlights;
          if (existing) {
            nextHighlights = curr.highlights.map((h) =>
              h.id === resolvedId
                ? {
                    ...h,
                    ...(payload.translation !== undefined ? { translation: payload.translation } : {}),
                    ...(payload.grammarNote !== undefined ? { grammarNote: payload.grammarNote } : {}),
                    ...(payload.explainNote !== undefined ? { explainNote: payload.explainNote } : {}),
                    ...(payload.userNote !== undefined ? { userNote: payload.userNote } : {}),
                  }
                : h
            );
          } else {
            const newHl: HighlightItem = {
              id: resolvedId,
              documentId: payload.documentId,
              type: "sentence",
              selectedText: payload.selectedText,
              contextSentence: payload.contextSentence,
              paragraphIndex: payload.paragraphIndex,
              startOffset: payload.startOffset,
              endOffset: payload.endOffset,
              translation: payload.translation,
              grammarNote: payload.grammarNote,
              explainNote: payload.explainNote,
              userNote: payload.userNote,
              createdAt: nowIso,
            };
            nextHighlights = [...curr.highlights, newHl];
          }

          let nextDocuments = curr.documents;
          const targetDoc = curr.documents.find((d) => d.id === payload.documentId);
          if (targetDoc) {
            const merged = mergeHighlightMarksRecord(
              targetDoc.meta?.highlightMarks,
              resolvedId,
              mark
            );
            if (merged.changed) {
              nextDocuments = curr.documents.map((d) =>
                d.id === payload.documentId
                  ? {
                      ...d,
                      updatedAt: nowIso,
                      meta: {
                        ...(d.meta || {}),
                        highlightMarks: merged.nextMarks,
                      },
                    }
                  : d
              );
            }
          }

          if (nextHighlights === curr.highlights && nextDocuments === curr.documents) return curr;
          return { ...curr, highlights: nextHighlights, documents: nextDocuments };
        },
        { immediate: true }
      );

      return resolvedId;
    },
    [commitState]
  );

  const handleUpdateHighlightMark = useCallback(
    (docId: string, hlId: string, mark: HighlightMark | null) => {
      const nowIso = new Date().toISOString();
      commitState(
        (curr) => {
          const doc = curr.documents.find((d) => d.id === docId);
          if (!doc) return curr;
          const prevMarks = doc.meta?.highlightMarks || {};
          const nextMarks: Record<string, HighlightMark> = { ...prevMarks };
          if (mark) {
            nextMarks[hlId] = { style: mark.style, color: mark.color.toLowerCase() };
          } else {
            delete nextMarks[hlId];
          }
          return {
            ...curr,
            documents: curr.documents.map((d) =>
              d.id === docId
                ? {
                    ...d,
                    updatedAt: nowIso,
                    meta: {
                      ...(d.meta || {}),
                      highlightMarks: Object.keys(nextMarks).length > 0 ? nextMarks : undefined,
                    },
                  }
                : d
            ),
          };
        },
        { immediate: true }
      );
    },
    [commitState]
  );

  const handleDeleteVocab = useCallback(
    (id: string) => {
      const target = stateRef.current.vocabCards.find((c) => c.id === id);
      if (!target) return;
      const linkedHlIds = getVocabLinkedHighlightIds(stateRef.current, target);
      recordPendingDeletions((sets) => {
        sets.vocabIds.add(id);
        for (const hlId of linkedHlIds) sets.highlightIds.add(hlId);
      });
      commitState(
        (curr) => {
          const lemma = target.lemma.toLowerCase();
          const wordLow = target.word.toLowerCase();
          return {
            ...curr,
            vocabCards: curr.vocabCards.filter((c) => c.id !== id),
            highlights: curr.highlights.filter(
              (h) =>
                !(
                  h.type === "word" &&
                  ((h.lemma && h.lemma.toLowerCase() === lemma) ||
                    h.selectedText.toLowerCase() === lemma ||
                    h.selectedText.toLowerCase() === wordLow)
                )
            ),
          };
        },
        { immediate: true }
      );
    },
    [commitState, recordPendingDeletions]
  );

  const handleUpdateVocab = useCallback(
    (id: string, patch: Partial<VocabCard>) => {
      commitState((curr) => ({
        ...curr,
        vocabCards: curr.vocabCards.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
    },
    [commitState]
  );

  const handlePromoteWord = useCallback(
    (item: LookupHistoryItem) => {
      handleSaveWordHighlight({
        documentId: item.documentId,
        selectedText: item.selectedText,
        lemma: item.lemma || item.selectedText,
        phonetic: item.phonetic,
        pos: item.pos,
        meaning: item.translation,
        grammarNote: item.grammarNote,
        explainNote: item.explainText,
        phrase: item.phrase || undefined,
        phraseMeaning: item.phraseMeaning || undefined,
        collocations: item.collocations || [],
        contextSentence: item.contextSentence,
        paragraphIndex: item.paragraphIndex,
        startOffset: item.startOffset,
        endOffset: item.endOffset,
      });
    },
    [handleSaveWordHighlight]
  );

  const handlePromoteSentence = useCallback(
    (item: LookupHistoryItem) => {
      handleSaveSentenceHighlight({
        documentId: item.documentId,
        selectedText: item.selectedText,
        contextSentence: item.contextSentence,
        paragraphIndex: item.paragraphIndex,
        startOffset: item.startOffset,
        endOffset: item.endOffset,
        translation: item.translation,
        grammarNote: item.grammarNote,
      });
    },
    [handleSaveSentenceHighlight]
  );

  const handleDeleteLookup = useCallback(
    (id: string) => {
      recordPendingDeletions((sets) => {
        sets.lookupIds.add(id);
      });
      commitState((curr) => ({
        ...curr,
        lookupHistory: curr.lookupHistory.filter((l) => l.id !== id),
      }), { immediate: true });
    },
    [commitState, recordPendingDeletions]
  );

  const handleAddConcept = useCallback(
    (concept: ConceptCard) => {
      commitState((curr) => ({
        ...curr,
        concepts: [concept, ...curr.concepts.filter((c) => c.id !== concept.id)],
      }));
    },
    [commitState]
  );

  const handleUpdateConcept = useCallback(
    (id: string, patch: Partial<ConceptCard>) => {
      commitState((curr) => ({
        ...curr,
        concepts: curr.concepts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
    },
    [commitState]
  );

  const handleDeleteConcept = useCallback(
    (id: string) => {
      recordPendingDeletions((sets) => {
        sets.conceptIds.add(id);
      });
      commitState((curr) => ({
        ...curr,
        concepts: curr.concepts.filter((c) => c.id !== id),
      }), { immediate: true });
    },
    [commitState, recordPendingDeletions]
  );

  const handleSaveCornell = useCallback(
    (note: CornellNote) => {
      commitState((curr) => {
        const idx = curr.cornellNotes.findIndex(
          (n) => n.id === note.id || n.documentId === note.documentId
        );
        if (idx >= 0) {
          const next = curr.cornellNotes.slice();
          next[idx] = { ...note, id: curr.cornellNotes[idx].id };
          return { ...curr, cornellNotes: next };
        }
        return { ...curr, cornellNotes: [note, ...curr.cornellNotes] };
      });
    },
    [commitState]
  );

  // Full-array replace per chat contract (passed as onReplaceChat to AICompanionSidebar)
  const handleReplaceChat = useCallback(
    (docId: string, messages: ChatMessage[]) => {
      recordPendingDeletions((sets) => {
        if (messages.length === 0) sets.clearedChatDocIds.add(docId);
        else sets.clearedChatDocIds.delete(docId);
      });
      commitState(
        (curr) => ({
          ...curr,
          chatsByDoc: { ...curr.chatsByDoc, [docId]: messages },
        }),
        { immediate: messages.length === 0 }
      );
    },
    [commitState, recordPendingDeletions]
  );

  const handleSaveSingleMessageAsNote = useCallback(
    (docTitle: string, message: ChatMessage) => {
      const now = new Date().toISOString();
      const plain = message.content.replace(/\n{3,}/g, "\n\n").trim();
      const paragraphs = plain.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
      const shortTitle =
        plain.replace(/[#*`]/g, "").replace(/\s+/g, " ").slice(0, 32) ||
        `${docTitle} 笔记`;
      const newDoc: DocumentItem = {
        id: genId("doc-note"),
        title: shortTitle,
        subtitle: `来自《${docTitle}》的伴读对话`,
        author: "伴读笔记",
        kind: "ai_note",
        status: "unread",
        bookmarked: false,
        tags: ["笔记"],
        paragraphs: paragraphs.length > 0 ? paragraphs : [plain || message.content],
        createdAt: now,
        updatedAt: now,
      };
      commitState(
        (curr) => ({ ...curr, documents: [newDoc, ...curr.documents] }),
        { immediate: true }
      );
      showToast("已保存到文库");
    },
    [commitState, showToast]
  );

  const handleApplyAISummary = useCallback(
    (
      docId: string,
      payload: {
        summary: string;
        noteTitle: string;
        noteParagraphs: string[];
        cues?: { question: string; answer: string }[];
        concept?: { title: string; englishTerm?: string; summary: string; example?: string };
      }
    ) => {
      const now = new Date().toISOString();
      commitState(
        (curr) => {
          const newDoc: DocumentItem = {
            id: genId("doc-summary"),
            title: payload.noteTitle || "阅读总结",
            subtitle: "文章总结",
            kind: "ai_note",
            status: "unread",
            bookmarked: false,
            tags: ["总结"],
            paragraphs: (payload.noteParagraphs || []).filter(Boolean),
            createdAt: now,
            updatedAt: now,
          };

          const nextDocuments = curr.documents.map((d) =>
            d.id === docId ? { ...d, summary: payload.summary || d.summary } : d
          );

          let nextCornell = curr.cornellNotes;
          if ((payload.cues && payload.cues.length > 0) || payload.summary) {
            const existing = curr.cornellNotes.find((n) => n.documentId === docId);
            const updatedNote: CornellNote = {
              id: existing?.id || `cn-${docId}`,
              documentId: docId,
              cues: payload.cues && payload.cues.length > 0 ? payload.cues : existing?.cues || [],
              summary: payload.summary || existing?.summary || "",
              retelling: existing?.retelling || "",
              updatedAt: now,
            };
            nextCornell = existing
              ? curr.cornellNotes.map((n) => (n.documentId === docId ? updatedNote : n))
              : [updatedNote, ...curr.cornellNotes];
          }

          let nextConcepts = curr.concepts;
          if (payload.concept && payload.concept.title) {
            const nc: ConceptCard = {
              id: genId("concept"),
              documentId: docId,
              title: payload.concept.title,
              englishTerm: payload.concept.englishTerm,
              summary: payload.concept.summary,
              example: payload.concept.example,
              relatedWords: [],
              createdAt: now,
            };
            nextConcepts = [nc, ...curr.concepts];
          }

          return {
            ...curr,
            documents: [newDoc, ...nextDocuments],
            cornellNotes: nextCornell,
            concepts: nextConcepts,
          };
        },
        { immediate: true }
      );
    },
    [commitState]
  );

  const handleAppendChat = useCallback(
    (docId: string, messages: ChatMessage[]) => {
      handleReplaceChat(docId, messages);
    },
    [handleReplaceChat]
  );

  const handleJumpToSource = useCallback(
    (docId: string, paragraphIndex: number, highlightId: string, selectedText: string) => {
      setActiveDocId(docId);
      setActiveTab("read");
      setJumpTarget({
        documentId: docId,
        paragraphIndex,
        highlightId: highlightId || undefined,
        selectedText: selectedText || undefined,
        nonce: Date.now(),
      });
    },
    []
  );

  const handleOpenWordInVocab = useCallback((lemma: string) => {
    setSelectedLemma(lemma);
    setActiveTab("words");
  }, []);

  const handleOpenConcept = useCallback((title: string) => {
    setConceptSearchFilter({ q: title, nonce: Date.now() });
    setActiveTab("concepts");
    setMobileNavOpen(false);
  }, []);

  const handleSelectDoc = useCallback((docId: string) => {
    setActiveDocId(docId);
  }, []);

  const handleOpenDocFromLibrary = useCallback((docId: string) => {
    setActiveDocId(docId);
    setActiveTab("read");
    setMobileNavOpen(false);
  }, []);

  const handleSaveSettings = useCallback((nextSettings: AISettings) => {
    writeDeviceSettings(nextSettings);
    stateRef.current = { ...stateRef.current, settings: nextSettings };
    setState(stateRef.current);
  }, []);

  const handleImportBackup = useCallback(
    (imported: KnowledgeState) => {
      commitState(
        (curr) => {
          const merged = mergeUnflushedOutbox(curr, imported);
          return merged === curr ? curr : merged;
        },
        { immediate: true }
      );
      showToast("备份已安全合并导入知识库");
    },
    [commitState, showToast]
  );

  const handleSelectSearchResult = useCallback(
    (item: GlobalSearchResult) => {
      setGlobalSearchOpen(false);
      if (item.type === "document" && item.docId) {
        if (typeof item.paragraphIndex === "number") {
          handleJumpToSource(item.docId, item.paragraphIndex, "", "");
        } else {
          handleOpenDocFromLibrary(item.docId);
        }
      } else if (item.type === "vocab" && item.word) {
        handleOpenWordInVocab(item.word);
      } else if (item.type === "sentence" && item.docId) {
        handleJumpToSource(item.docId, item.paragraphIndex || 0, item.highlightId || "", item.title);
      } else if (item.type === "concept") {
        handleOpenConcept(item.title);
      } else if (item.type === "cornell") {
        if (item.docId) {
          setActiveDocId(item.docId);
          setNotesDocId(item.docId);
        }
        setActiveTab("notes");
      } else if (item.type === "chat" && item.docId) {
        handleOpenDocFromLibrary(item.docId);
      }
    },
    [handleJumpToSource, handleOpenDocFromLibrary, handleOpenWordInVocab, handleOpenConcept]
  );

  const handleMarkChangelogRead = useCallback(() => {
    setHasUnreadChangelog(false);
    try {
      window.localStorage.setItem("lexitrace.lastSeenVersion", APP_VERSION);
    } catch {
      // ignore
    }
  }, []);

  // Derived data
  const selectedDoc = useMemo(
    () => state.documents.find((d) => d.id === activeDocId) || state.documents[0] || null,
    [state.documents, activeDocId]
  );

  // Two-tier cache (L1 memory + L2 IndexedDB) for deferred cloud book paragraphs:
  // switching tabs back to 阅读 is 0ms, and page reloads reuse IDB (~20ms) unless text revisions changed.
  const bookId = activeTab === "read" && selectedDoc?.bodyDeferred ? selectedDoc.id : null;
  const bookVersion = selectedDoc?.bodyDeferred ? bookBodyVersion(selectedDoc) : "";
  const userId = storageMeta.userId;
  const memBody = bookId && userId ? getMemoryBookBody(userId, bookId, bookVersion) : null;
  const [body, setBody] = useState<{ id: string; userId: string; version: string; paragraphs: string[] } | null>(null);
  const [bodyError, setBodyError] = useState(false);
  const [retryBody, setRetryBody] = useState(0);

  useEffect(() => {
    setBodyError(false);
    if (!bookId || !userId) return;
    if (getMemoryBookBody(userId, bookId, bookVersion)) return;

    const controller = new AbortController();
    const signal = controller.signal;
    let settled = false;
    (async () => {
      const cached = await readCachedBookBody(userId, bookId, bookVersion);
      if (signal.aborted) return;
      if (cached) {
        settled = true;
        setBody({ id: bookId, userId, version: bookVersion, paragraphs: cached });
        return;
      }
      const res = await fetch("/api/state?book=" + encodeURIComponent(bookId), { cache: "no-store", signal });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data.userId !== userId || !Array.isArray(data.paragraphs)) throw new Error();
      if (signal.aborted) return;
      settled = true;
      setBody({ id: bookId, userId, version: bookVersion, paragraphs: data.paragraphs });
      void writeCachedBookBody(userId, bookId, bookVersion, data.paragraphs);
    })().catch(() => {
      if (!signal.aborted && !settled) setBodyError(true);
    });
    return () => controller.abort();
  }, [bookId, userId, bookVersion, retryBody]);

  const activeDoc = useMemo(() => {
    if (!selectedDoc?.bodyDeferred) return selectedDoc;
    const paragraphs =
      memBody ||
      (body?.id === selectedDoc.id && body.userId === userId && body.version === bookVersion
        ? body.paragraphs
        : null);
    if (!paragraphs) return null;
    return { ...selectedDoc, bodyDeferred: undefined, paragraphs };
  }, [selectedDoc, memBody, body, userId, bookVersion]);

  const dueCount = useMemo(
    () => state.vocabCards.filter((v) => isDueForReview(v.nextReviewAt)).length,
    [state.vocabCards]
  );

  const sentenceCount = useMemo(
    () => state.highlights.filter((h) => h.type === "sentence").length,
    [state.highlights]
  );

  const localImportSummary = useMemo(() => {
    if (storageMeta.storage !== "supabase" || !pendingImportState) return undefined;
    return summarizeState(pendingImportState);
  }, [storageMeta.storage, pendingImportState]);

  const sidebarCommon = {
    activeTab,
    onSelectTab: handleSelectTab,
    counts: {
      docs: state.documents.length,
      words: state.vocabCards.length,
      sentences: sentenceCount,
      lookups: state.lookupHistory.length,
      concepts: state.concepts.length,
      dueReview: dueCount,
    },
    syncStatus,
    storageMode: storageMeta.storage,
    userEmail: storageMeta.userEmail,
    userUsername: storageMeta.username || null,
    onOpenGlobalSearch: () => {
      setMobileNavOpen(false);
      setGlobalSearchInitialMode("search");
      setGlobalSearchOpen(true);
    },
    onOpenSettings: () => setSettingsOpen(true),
    onOpenCloudSync: () => {
      setMobileNavOpen(false);
      setCloudSyncInitialMode("signin");
      setCloudSyncOpen(true);
    },
    hasUnreadChangelog,
    onMarkChangelogRead: handleMarkChangelogRead,
  };

  const showNonReaderTopBar = activeTab !== "read";
  const sectionTitle =
    activeTab === "home"
      ? "主页"
      : activeTab === "library"
      ? "文库"
      : activeTab === "words"
      ? "单词"
      : activeTab === "sentences"
      ? "句子"
      : activeTab === "review"
      ? "复习"
      : activeTab === "history"
      ? "记录"
      : activeTab === "concepts"
      ? "概念"
      : activeTab === "account"
      ? "账号"
      : "笔记";

  const readerHostsDesktopSidebar = activeTab === "read" && Boolean(activeDoc);

  return (
    <div className="flex h-[100dvh] w-screen overflow-hidden bg-[#F5F5F7] text-[#1d1d1f]">
      {/* Desktop Sidebar (on Reader with an active doc, ReaderView renders the unified [导航 | 目录 | 标注] sidebar) */}
      {!readerHostsDesktopSidebar && (
        <Sidebar
          {...sidebarCommon}
          collapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleSidebarCollapse}
        />
      )}

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <Sidebar
          {...sidebarCommon}
          mobileOpen
          collapsed={false}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
      )}

      <main className="flex-1 min-w-0 h-[100dvh] flex flex-col overflow-hidden relative">
        {/* Compact top bar on non-reader views (mobile always, desktop only when sidebar collapsed) */}
        {showNonReaderTopBar && (
          <div
            className={`relative shrink-0 h-12 px-3 items-center justify-between gap-2 bg-[#F5F5F7] border-b border-black/[0.05] z-20 flex ${
              sidebarCollapsed ? "lg:flex" : "lg:hidden"
            }`}
          >
            <div className="flex items-center gap-2">
              {sidebarCollapsed && (
                <button
                  onClick={handleToggleSidebarCollapse}
                  className="hidden lg:inline-flex apple-icon-btn !w-8 !h-8"
                  title="展开侧边栏"
                  aria-label="展开侧边栏"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden apple-icon-btn !w-8 !h-8"
                aria-label="打开菜单"
              >
                <Menu className="w-4 h-4" />
              </button>
              <span className="text-[13px] font-medium text-[#3a3a3e]">{sectionTitle}</span>
            </div>
          </div>
        )}

        {hydratedOnce && pulling && (
          <div role="status" className="text-xs text-center py-1 text-[#6e6e73]">正在同步云端文库…</div>
        )}
        {syncStatus === "error" && (
          <div className="mx-4 mt-2 px-3.5 py-2 rounded-xl bg-white border border-black/[0.08] text-[12px] text-[#3a3a3e] flex items-center justify-between gap-3 shadow-xs z-10 shrink-0">
            <span>更改尚未保存成功。</span>
            <button
              onClick={() => void flushPersistNow()}
              className="text-[#0071E3] font-medium shrink-0"
            >
              重试保存
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {loadError && hydratedOnce && (
            <div className="mx-4 mt-2 px-3.5 py-2 rounded-xl bg-white border border-black/[0.08] text-[12px] text-[#3a3a3e] flex items-center justify-between gap-3 z-10 shrink-0">
              <span>云端暂时未同步成功，当前显示最近内容。</span>
              <button onClick={() => void loadState({ force: true })} className="text-[#0071E3] font-medium shrink-0">
                重试
              </button>
            </div>
          )}

          {loading && !hydratedOnce ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2.5 text-[12.5px] text-[#86868b]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在加载文库目录…</span>
            </div>
          ) : loadError && !hydratedOnce ? (
            <div className="flex-1 flex items-center justify-center p-4">
              <div className="apple-surface max-w-md w-full p-7 text-center space-y-4">
                <AlertCircle className="w-8 h-8 text-[#ff3b30] mx-auto" />
                <div className="space-y-1.5">
                  <h1 className="text-[17px] font-semibold text-[#1d1d1f]">暂时无法加载数据</h1>
                  <p className="text-[13px] text-[#6e6e73] leading-relaxed">{loadError}</p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button onClick={() => void loadState({ force: true })} className="apple-btn-primary">
                    <RotateCw className="w-3.5 h-3.5" /> 重试
                  </button>
                  <button onClick={() => void handleUseBrowserFallback()} className="apple-btn">
                    使用浏览器本地存储
                  </button>
                </div>
              </div>
            </div>
          ) : (
          <>
          {activeTab === "home" && (
            <HomeDashboardView
              state={state}
              userEmail={storageMeta.userEmail}
              userUsername={storageMeta.username || null}
              storageMode={storageMeta.storage}
              onOpenDoc={handleOpenDocFromLibrary}
              onNavigateTab={handleSelectTab}
              onQuickImport={() => {
                setActiveTab("library");
                setMobileNavOpen(false);
                setLibraryImportSignal((n) => n + 1);
              }}
              onOpenCategory={(category) => {
                setLibraryCategoryFilter({ category, nonce: Date.now() });
                setActiveTab("library");
                setMobileNavOpen(false);
              }}
              onJumpToSource={handleJumpToSource}
              onOpenConcept={handleOpenConcept}
              onOpenGlobalSearch={() => {
                setGlobalSearchInitialMode("search");
                setGlobalSearchOpen(true);
              }}
              onOpenAskLibrary={() => {
                setGlobalSearchInitialMode("ask");
                setGlobalSearchOpen(true);
              }}
              onOpenExamBand={(band) => {
                setVocabBandFilter({ ...band, nonce: Date.now() });
                setActiveTab("words");
                setMobileNavOpen(false);
              }}
            />
          )}

          {activeTab === "read" && bookId && !activeDoc && (
            <div role="status" className="flex-1 flex items-center justify-center gap-3 text-sm">
              {bodyError ? <>正文加载失败<button className="apple-btn" onClick={() => setRetryBody(n => n + 1)}>重试</button></> : "正在加载本书正文…"}
            </div>
          )}
          {activeTab === "read" && (!bookId || activeDoc) && (
            <ReaderView
              documents={state.documents}
              activeDoc={activeDoc}
              highlights={state.highlights}
              vocabCards={state.vocabCards}
              lookupHistory={state.lookupHistory}
              readingProgress={activeDoc ? state.readingProgress[activeDoc.id] : undefined}
              cornellNote={activeDoc ? state.cornellNotes.find((n) => n.documentId === activeDoc.id) : undefined}
              concepts={state.concepts}
              customSkills={state.customSkills}
              chatMessages={activeDoc ? state.chatsByDoc[activeDoc.id] || [] : []}
              settings={state.settings}
              jumpTarget={jumpTarget}
              onSelectDoc={handleSelectDoc}
              onToggleBookmark={handleToggleBookmark}
              onReviseText={(doc, changes, restored) => {
                const prev = stateRef.current;
                const next = reviseText(prev, doc, changes, restored);
                if (next === prev) return false;
                commitState(() => next, { immediate: true });
                const revisedDoc = next.documents.find((d) => d.id === doc.id);
                if (userId && revisedDoc && revisedDoc.id.startsWith("doc-book-")) {
                  void writeCachedBookBody(
                    userId,
                    revisedDoc.id,
                    bookBodyVersion(revisedDoc),
                    revisedDoc.paragraphs
                  );
                }
                return true;
              }}
              onUpdateDocStatus={handleUpdateDocStatus}
              onUpdateStudyGuide={handleUpdateStudyGuide}
              onRecordLookup={handleRecordLookup}
              onUpdateReadingProgress={handleUpdateReadingProgress}
              onAddCustomSkill={(skill) =>
                commitState((curr) => ({
                  ...curr,
                  customSkills: [skill, ...curr.customSkills],
                }))
              }
              onDeleteCustomSkill={(id) => {
                recordPendingDeletions((sets) => {
                  sets.customSkillIds.add(id);
                });
                commitState(
                  (curr) => ({
                    ...curr,
                    customSkills: curr.customSkills.filter((s) => s.id !== id),
                  }),
                  { immediate: true }
                );
              }}
              onSaveSingleMessageAsNote={handleSaveSingleMessageAsNote}
              onOpenSettings={() => setSettingsOpen(true)}
              onNavigateTab={handleSelectTab}
              onOpenNotesForDoc={(docId) => {
                setNotesDocId(docId);
                handleSelectTab("notes");
              }}
              onOpenReviewForDoc={(docId) => {
                setReviewDocFilter({ docId, nonce: Date.now() });
                handleSelectTab("review");
              }}
              leftSidebarCollapsed={sidebarCollapsed}
              onToggleLeftSidebar={handleToggleSidebarCollapse}
              onSetLeftSidebarCollapsed={(nextCollapsed) => {
                setSidebarCollapsed(nextCollapsed);
                try {
                  window.localStorage.setItem("lexitrace.sidebarCollapsed", nextCollapsed ? "1" : "0");
                } catch {}
              }}
              renderUnifiedLeftSidebar={({ headerTabs, altContent }) => (
                <Sidebar
                  {...sidebarCommon}
                  collapsed={sidebarCollapsed}
                  onToggleCollapse={handleToggleSidebarCollapse}
                  headerTabs={headerTabs}
                  altContent={altContent}
                />
              )}
              onOpenMobileNav={() => setMobileNavOpen(true)}
              onSaveWordHighlight={handleSaveWordHighlight}
              onSaveSentenceHighlight={handleSaveSentenceHighlight}
              onUpdateHighlight={handleUpdateHighlight}
              onDeleteHighlight={handleDeleteHighlight}
              onCreateStyledHighlight={handleCreateStyledHighlight}
              onUpdateHighlightMark={handleUpdateHighlightMark}
              onAppendChat={handleAppendChat}
              onApplyAISummary={handleApplyAISummary}
              onOpenWordInVocab={handleOpenWordInVocab}
              onJumpToSource={handleJumpToSource}
            />
          )}

          {activeTab === "library" && (
            <LibraryView
              documents={state.documents}
              highlights={state.highlights}
              vocabCards={state.vocabCards}
              lookupHistory={state.lookupHistory}
              readingProgress={state.readingProgress}
              onOpenDoc={handleOpenDocFromLibrary}
              onAddDoc={handleAddDoc}
              onImportPdf={handleImportPdf}
              onMergeImported={handleMergeImported}
              onUpdateDoc={handleUpdateDoc}
              onDeleteDocs={handleDeleteDocs}
              onBookmarkDocs={handleBookmarkDocs}
              onToggleBookmark={handleToggleBookmark}
              onRefreshCloud={storageMeta.storage === "supabase" ? async () => {
                if (pendingSnapshotRef.current) await flushPersistNow();
                await persistQueueRef.current;
                if (pendingSnapshotRef.current) return showToast("请先重试保存本地更改");
                const ok = await loadState({ silent: true });
                showToast(ok ? "已同步云端文库" : "同步未完成，请检查登录状态或稍后重试");
              } : undefined}
              canSyncLocalFolder={storageMeta.storage === "local"}
              openImportSignal={libraryImportSignal}
              initialCategoryFilter={libraryCategoryFilter}
            />
          )}

          {activeTab === "words" && (
            <VocabView
              vocabCards={state.vocabCards}
              highlights={state.highlights}
              documents={state.documents}
              concepts={state.concepts}
              settings={state.settings}
              selectedLemma={selectedLemma}
              onSelectLemma={setSelectedLemma}
              onJumpToSource={handleJumpToSource}
              onUpdateVocab={handleUpdateVocab}
              onUpdateHighlight={handleUpdateHighlight}
              onDeleteVocab={handleDeleteVocab}
              onGoToReview={(docId) => {
                if (docId) setReviewDocFilter({ docId, nonce: Date.now() });
                handleSelectTab("review");
              }}
              onOpenConcept={handleOpenConcept}
              onOpenSettings={() => setSettingsOpen(true)}
              onGoToLibrary={() => handleSelectTab("library")}
              initialBandFilter={vocabBandFilter}
            />
          )}

          {activeTab === "sentences" && (
            <SentencesView
              highlights={state.highlights}
              documents={state.documents}
              vocabCards={state.vocabCards}
              settings={state.settings}
              onJumpToSource={handleJumpToSource}
              onOpenWord={handleOpenWordInVocab}
              onOpenSettings={() => setSettingsOpen(true)}
              onUpdateHighlight={handleUpdateHighlight}
              onDeleteHighlight={handleDeleteHighlight}
              onGoToLibrary={() => handleSelectTab("library")}
            />
          )}

          {activeTab === "review" && (
            <ReviewView
              vocabCards={state.vocabCards}
              highlights={state.highlights}
              documents={state.documents}
              onUpdateVocab={handleUpdateVocab}
              onJumpToSource={handleJumpToSource}
              initialDocFilter={reviewDocFilter}
              onGoToVocab={() => handleSelectTab("words")}
              onGoToLibrary={() => handleSelectTab("library")}
            />
          )}

          {activeTab === "history" && (
            <StudyHistoryView
              documents={state.documents}
              lookupHistory={state.lookupHistory}
              readingProgress={state.readingProgress}
              vocabCards={state.vocabCards}
              highlights={state.highlights}
              onPromoteWord={handlePromoteWord}
              onPromoteSentence={handlePromoteSentence}
              onDeleteLookup={handleDeleteLookup}
              onJumpToSource={handleJumpToSource}
              onOpenVocab={(word) => (word ? handleOpenWordInVocab(word) : handleSelectTab("words"))}
            />
          )}

          {activeTab === "concepts" && (
            <ConceptsView
              concepts={state.concepts}
              documents={state.documents}
              initialQuery={conceptSearchFilter}
              onOpenWord={handleOpenWordInVocab}
              onOpenDoc={handleOpenDocFromLibrary}
              onAddConcept={handleAddConcept}
              onUpdateConcept={handleUpdateConcept}
              onDeleteConcept={handleDeleteConcept}
            />
          )}

          {activeTab === "notes" && (
            <CornellNotesView
              documents={state.documents}
              cornellNotes={state.cornellNotes}
              settings={state.settings}
              initialDocId={notesDocId || activeDocId}
              onSaveCornell={handleSaveCornell}
              onOpenDoc={handleOpenDocFromLibrary}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}

          {activeTab === "account" && (
            <AccountView
              configured={storageMeta.configured}
              storageMode={storageMeta.storage}
              userEmail={storageMeta.userEmail}
              userUsername={storageMeta.username || null}
              syncStatus={syncStatus}
              localSummary={localImportSummary}
              localStateToImport={pendingImportState}
              onAuthChanged={handleAuthChanged}
              onMigratedState={handleMigratedState}
              onOpenLogin={(mode) => {
                setCloudSyncInitialMode(mode);
                setCloudSyncOpen(true);
              }}
              onToast={showToast}
            />
          )}
          </>
          )}
        </div>
      </main>

      {settingsOpen && (
        <SettingsModal
          settings={state.settings}
          fullState={state}
          onSaveSettings={handleSaveSettings}
          onImportBackup={handleImportBackup}
          onClose={() => setSettingsOpen(false)}
          onProfilesChange={handleProfilesChange}
          cloudSyncSignedIn={storageMeta.storage === "supabase" && Boolean(storageMeta.userId)}
        />
      )}

      {cloudSyncOpen && (
        <CloudSyncModal
          configured={storageMeta.configured}
          storage={storageMeta.storage}
          userEmail={storageMeta.userEmail}
          userUsername={storageMeta.username}
          localSummary={localImportSummary}
          localStateToImport={pendingImportState}
          initialMode={cloudSyncInitialMode}
          onAuthChanged={handleAuthChanged}
          onMigratedState={handleMigratedState}
          onClose={() => setCloudSyncOpen(false)}
        />
      )}

      <GlobalSearchModal
        open={globalSearchOpen}
        initialMode={globalSearchInitialMode}
        state={state}
        onClose={() => setGlobalSearchOpen(false)}
        onSelectResult={handleSelectSearchResult}
        onOpenSettings={() => {
          setGlobalSearchOpen(false);
          setSettingsOpen(true);
        }}
        onSaveAnswerAsNote={(question, answer, citations) => {
          const { title, summary, paragraphs } = buildAskNotePayload(question, answer, citations);
          const now = new Date().toISOString();
          handleAddDoc({
            id: `doc-note-${Date.now().toString(36)}`,
            kind: "ai_note",
            title,
            author: "问知识库 AI",
            summary,
            tags: ["知识库问答"],
            status: "done",
            bookmarked: false,
            paragraphs,
            createdAt: now,
            updatedAt: now,
          });
          showToast("已存为知识笔记，可在文库与全库搜索中随时回看");
        }}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-[#1d1d1f] text-white text-[12.5px] px-4 py-2 rounded-full shadow-lg pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}
