/**
 * Safe localStorage wrapper that prevents uncaught QuotaExceededError / SecurityError
 * in private browsing modes or full storage buckets, and logs structured diagnostics.
 */
export function safeStorageGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch (err) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[safeStorage] read failed for "${key}":`, err);
    }
    return null;
  }
}

export function safeStorageSet(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === "QuotaExceededError" ||
        err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
        err.code === 22 ||
        err.code === 1014);
    console.warn(
      `[safeStorage] write failed for "${key}" (${isQuota ? "quota_exceeded" : "storage_error"}):`,
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}

export function safeStorageRemove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
