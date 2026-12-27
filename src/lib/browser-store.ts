import type { KnowledgeState } from "./types";

const DB_NAME = "lexitrace-browser-store";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const LS_PREFIX = "lexitrace.browser.knowledge.v1:";
const LS_MAX_CHARS = 3_200_000;

interface StoredSnapshot {
  savedAt: number;
  pendingPdfIds?: string[];
  state: KnowledgeState;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<StoredSnapshot | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    return await new Promise<StoredSnapshot | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as StoredSnapshot | undefined) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function idbPut(key: string, value: StoredSnapshot): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  } finally {
    db.close();
  }
}

function readLs(key: string): StoredSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSnapshot;
    return parsed?.state && Array.isArray(parsed.state.documents) ? parsed : null;
  } catch {
    return null;
  }
}

function isValidState(value: unknown): value is KnowledgeState {
  const s = value as KnowledgeState | null;
  return Boolean(
    s &&
      Array.isArray(s.documents) &&
      Array.isArray(s.highlights) &&
      Array.isArray(s.vocabCards) &&
      s.chatsByDoc &&
      typeof s.chatsByDoc === "object"
  );
}

function makePersistableState(state: KnowledgeState): KnowledgeState {
  return {
    ...state,
    settings: { ...state.settings, apiKey: "" },
  };
}

export async function loadBrowserKnowledgeWithMeta(
  scopeKey: string
): Promise<StoredSnapshot | null> {
  if (typeof window === "undefined") return null;
  const [idbSnap, lsSnap] = await Promise.all([idbGet(scopeKey), Promise.resolve(readLs(scopeKey))]);
  const candidates = [idbSnap, lsSnap].filter(
    (s): s is StoredSnapshot => Boolean(s && isValidState(s.state)) && Number.isFinite((s as StoredSnapshot).savedAt)
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.savedAt - a.savedAt);
  return candidates[0];
}

export async function loadBrowserKnowledge(scopeKey: string): Promise<KnowledgeState | null> {
  const snap = await loadBrowserKnowledgeWithMeta(scopeKey);
  return snap ? snap.state : null;
}

export async function saveBrowserKnowledge(
  scopeKey: string,
  state: KnowledgeState,
  pendingPdfIds?: string[]
): Promise<{ ok: boolean; savedAt: number }> {
  const savedAt = Date.now();
  const clean = makePersistableState(state);
  const snapshot: StoredSnapshot = { savedAt, state: clean, pendingPdfIds };

  const ok = await idbPut(scopeKey, snapshot);
  // Mirror a compact copy to localStorage so pagehide/unload flushes are synchronous.
  // Guard with savedAt so an older concurrent write never overwrites a newer localStorage mirror.
  try {
    const existing = readLs(scopeKey);
    const serialized = JSON.stringify(snapshot);
    if (serialized.length <= LS_MAX_CHARS) {
      if (!existing || existing.savedAt <= savedAt) {
        window.localStorage.setItem(LS_PREFIX + scopeKey, serialized);
      }
    } else {
      window.localStorage.removeItem(LS_PREFIX + scopeKey);
    }
  } catch {
    // localStorage quota full: IndexedDB copy is primary.
  }
  return { ok, savedAt };
}

export function saveBrowserKnowledgeSyncFallback(
  scopeKey: string,
  state: KnowledgeState
): void {
  if (typeof window === "undefined") return;
  try {
    const snapshot: StoredSnapshot = {
      savedAt: Date.now(),
      state: makePersistableState(state),
    };
    const serialized = JSON.stringify(snapshot);
    if (serialized.length <= LS_MAX_CHARS) {
      window.localStorage.setItem(LS_PREFIX + scopeKey, serialized);
    }
  } catch {
    // Best-effort synchronous mirror.
  }
}

export function clearBrowserKnowledge(scopeKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LS_PREFIX + scopeKey);
  } catch {
    // ignore
  }
  const cutoff = Date.now();
  void (async () => {
    const db = await openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(scopeKey);
      request.onsuccess = () => {
        if (request.result?.savedAt <= cutoff) store.delete(scopeKey);
      };
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
    }
  })();
}
