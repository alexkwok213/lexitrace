/**
 * Two-tier client cache (L1 in-memory LRU + L2 IndexedDB) for deferred cloud book paragraphs.
 * Eliminates repeated multi-MB Supabase fetches on tab switches (0ms) and page reloads (~20ms).
 * Entries are invalidated automatically when `updatedAt` changes or when a book is deleted.
 */

export interface CachedBookBody {
  updatedAt: string;
  paragraphs: string[];
}

export interface BookVersionSource {
  meta?: {
    paragraphCount?: number;
    revisions?: { at: string }[];
  };
}

/**
 * Stable version key that changes only when a book's text revisions or paragraph count change,
 * NOT when the user merely toggles bookmark, tags, status, or highlight marks.
 */
export function bookBodyVersion(doc: BookVersionSource | null | undefined): string {
  const revCount = doc?.meta?.revisions?.length || 0;
  const latestRevAt = doc?.meta?.revisions?.[0]?.at || "";
  const paraCount = doc?.meta?.paragraphCount || 0;
  return `${revCount}:${latestRevAt}:${paraCount}`;
}

const DB_NAME = "lexitrace-book-bodies";
const STORE_NAME = "bodies";
const MAX_MEM_ENTRIES = 4;

const memoryCache = new Map<string, CachedBookBody>();

export function makeBookBodyCacheKey(userId: string, bookId: string): string {
  return `${userId}:${bookId}`;
}

export function getMemoryBookBody(
  userId: string,
  bookId: string,
  expectedUpdatedAt?: string
): string[] | null {
  const key = makeBookBodyCacheKey(userId, bookId);
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (expectedUpdatedAt && hit.updatedAt !== expectedUpdatedAt) return null;
  // Refresh LRU order
  memoryCache.delete(key);
  memoryCache.set(key, hit);
  return hit.paragraphs;
}

export function setMemoryBookBody(
  userId: string,
  bookId: string,
  updatedAt: string,
  paragraphs: string[]
): void {
  const key = makeBookBodyCacheKey(userId, bookId);
  memoryCache.delete(key);
  memoryCache.set(key, { updatedAt, paragraphs });
  while (memoryCache.size > MAX_MEM_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
    else break;
  }
}

export function clearMemoryBookBody(userId?: string, bookId?: string): void {
  if (!userId || !bookId) {
    memoryCache.clear();
    return;
  }
  memoryCache.delete(makeBookBodyCacheKey(userId, bookId));
}

function openBodyDb(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readCachedBookBody(
  userId: string,
  bookId: string,
  expectedUpdatedAt?: string
): Promise<string[] | null> {
  const mem = getMemoryBookBody(userId, bookId, expectedUpdatedAt);
  if (mem) return mem;

  try {
    const db = await openBodyDb();
    try {
      const record = await new Promise<CachedBookBody | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(makeBookBodyCacheKey(userId, bookId));
        tx.oncomplete = () => resolve(req.result as CachedBookBody | undefined);
        tx.onabort = () => reject(tx.error);
        tx.onerror = () => reject(tx.error);
      });
      if (!record || !Array.isArray(record.paragraphs)) return null;
      if (expectedUpdatedAt && record.updatedAt !== expectedUpdatedAt) return null;
      setMemoryBookBody(userId, bookId, record.updatedAt, record.paragraphs);
      return record.paragraphs;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function writeCachedBookBody(
  userId: string,
  bookId: string,
  updatedAt: string,
  paragraphs: string[]
): Promise<void> {
  setMemoryBookBody(userId, bookId, updatedAt, paragraphs);
  try {
    const db = await openBodyDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(
          { updatedAt, paragraphs } satisfies CachedBookBody,
          makeBookBodyCacheKey(userId, bookId)
        );
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore IDB quota/privacy mode failures; memory cache still works
  }
}

export async function deleteCachedBookBody(userId: string, bookId: string): Promise<void> {
  clearMemoryBookBody(userId, bookId);
  try {
    const db = await openBodyDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(makeBookBodyCacheKey(userId, bookId));
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}
