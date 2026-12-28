/**
 * Lightweight, memory-bounded sliding-window rate limiter for API routes.
 * Protects single-instance ECS and serverless workers against burst abuse
 * without adding external dependencies.
 */

interface Bucket {
  timestamps: number[];
}

const MAX_BUCKETS = 4096;
const buckets = new Map<string, Bucket>();

function pruneBuckets(now: number, maxAgeMs: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, bucket] of buckets) {
    if (bucket.timestamps.length === 0 || now - bucket.timestamps[bucket.timestamps.length - 1] > maxAgeMs) {
      buckets.delete(k);
    }
    if (buckets.size < MAX_BUCKETS * 0.75) break;
  }
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey !== undefined) buckets.delete(oldestKey);
    else break;
  }
}

export function clientIpFromRequest(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

export function checkRateLimit(
  key: string,
  options: { limit: number; windowMs: number; now?: number }
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = options.now ?? Date.now();
  const { limit, windowMs } = options;
  pruneBuckets(now, windowMs);

  const cutoff = now - windowMs;
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(key, bucket);
  } else {
    // Refresh insertion order for LRU eviction
    buckets.delete(key);
    buckets.set(key, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  bucket.timestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSec: 0,
  };
}

export function resetRateLimitBuckets(): void {
  buckets.clear();
}
