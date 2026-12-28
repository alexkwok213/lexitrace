import test from "node:test";
import assert from "node:assert/strict";
import {
  checkRateLimit,
  clientIpFromRequest,
  resetRateLimitBuckets,
} from "@/lib/rate-limit";
import { isAllowedExtensionOrigin } from "@/lib/security";
import { sanitizeAssetFilename, sanitizeSegment } from "@/lib/asset-storage";

test("checkRateLimit enforces sliding window and computes retryAfterSec", () => {
  resetRateLimitBuckets();
  const key = "test:bucket:1";
  const t0 = 1_700_000_000_000;

  const r1 = checkRateLimit(key, { limit: 2, windowMs: 10_000, now: t0 });
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);

  const r2 = checkRateLimit(key, { limit: 2, windowMs: 10_000, now: t0 + 1000 });
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  const r3 = checkRateLimit(key, { limit: 2, windowMs: 10_000, now: t0 + 2000 });
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.equal(r3.retryAfterSec, 8);

  // After oldest entry (t0) slides out at t0 + 10_001, one slot frees up
  const r4 = checkRateLimit(key, { limit: 2, windowMs: 10_000, now: t0 + 10_001 });
  assert.equal(r4.allowed, true);
  assert.equal(r4.remaining, 0);
});

test("clientIpFromRequest extracts x-forwarded-for, x-real-ip, or unknown", () => {
  const reqXff = new Request("https://example.com/api/ai", {
    headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
  });
  assert.equal(clientIpFromRequest(reqXff), "203.0.113.5");

  const reqReal = new Request("https://example.com/api/ai", {
    headers: { "x-real-ip": "198.51.100.7" },
  });
  assert.equal(clientIpFromRequest(reqReal), "198.51.100.7");

  const reqNone = new Request("https://example.com/api/ai");
  assert.equal(clientIpFromRequest(reqNone), "unknown");
});

test("isAllowedExtensionOrigin enforces LEXITRACE_EXTENSION_IDS allowlist when configured", () => {
  const prev = process.env.LEXITRACE_EXTENSION_IDS;
  const extA = "a".repeat(32);
  const extB = "b".repeat(32);
  try {
    delete process.env.LEXITRACE_EXTENSION_IDS;
    assert.equal(isAllowedExtensionOrigin(`chrome-extension://${extA}`), true);
    assert.equal(isAllowedExtensionOrigin("chrome-extension://invalid-id"), false);
    assert.equal(isAllowedExtensionOrigin("https://evil.example"), false);

    process.env.LEXITRACE_EXTENSION_IDS = `${extA}, ${"c".repeat(32)}`;
    assert.equal(isAllowedExtensionOrigin(`chrome-extension://${extA}`), true);
    assert.equal(isAllowedExtensionOrigin(`chrome-extension://${extB}`), false);
  } finally {
    if (prev === undefined) delete process.env.LEXITRACE_EXTENSION_IDS;
    else process.env.LEXITRACE_EXTENSION_IDS = prev;
  }
});

test("sanitizeAssetFilename and sanitizeSegment neutralize path traversal payloads", () => {
  assert.notEqual("../../etc/passwd", sanitizeAssetFilename("../../etc/passwd"));
  assert.notEqual("..%2fsecret.png", sanitizeAssetFilename("..%2fsecret.png"));
  assert.equal("abc123-cover.png", sanitizeAssetFilename("abc123-cover.png"));
  assert.notEqual("../../../doc", sanitizeSegment("../../../doc"));
});
