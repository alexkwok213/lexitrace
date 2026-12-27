import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { importPage, normalizePageUrl, routeFor, signature, validSignature } from "../src/lib/import-routing";
import { WebImportError } from "../src/lib/web-fetch";
import { fetchSafeBuffer } from "../src/lib/url-safety";
import { createSeedState, readRawLocalState, writeState } from "../src/lib/store";
import { isLocalCliAllowed } from "../src/lib/security";
import { siteOrigin, isHostedDeployment } from "../src/lib/deployment";
import { confirmsCloudSave, cloudDelta } from "../src/lib/cloud-delta";
import { writeCloudKnowledge } from "../src/lib/supabase/knowledge";
import { POST as receiveRelay } from "../src/app/api/relay/import-url/route";

const secret = "unit-test-only-".repeat(3);
const env = { ...process.env, LEXITRACE_HOSTED: "1", LEXITRACE_RELAY_ORIGIN: "https://test.vercel.app", LEXITRACE_RELAY_SECRET: secret };
const signal = new AbortController().signal;
const sample = { title: "Test", paragraphs: ["Hello"], meta: {}, sourceUrl: "https://openai.com/" };

test("ECS isolates guest storage, blocks CLI and uses the public login callback origin", () => {
  const previous = { ...process.env };
  try {
    process.env.LEXITRACE_HOSTED = "1";
    process.env.LEXITRACE_SITE_ORIGIN = "https://read.example.org";
    const request = new Request("http://localhost:3000");
    assert.equal(isHostedDeployment(), true);
    assert.equal(siteOrigin(request), "https://read.example.org");
    assert.equal(isLocalCliAllowed(request), false);
    assert.equal(readRawLocalState(), null);
    assert.throws(() => writeState(createSeedState()), /托管/);
  } finally { process.env = previous; }
});

test("routing handles exact domains, subdomains, custom rules and credentials", () => {
  assert.equal(routeFor(normalizePageUrl("https://platform.openai.com/docs#abc")), "relay");
  assert.equal(routeFor(normalizePageUrl("mp.weixin.qq.com/s/123")), "direct");
  assert.equal(routeFor(normalizePageUrl("https://www.gov.cn/")), "direct");
  assert.equal(routeFor(normalizePageUrl("notopenai.com")), "auto");
  assert.equal(routeFor(normalizePageUrl("https://openai.com/?access_token=test")), "direct");
  assert.equal(routeFor(normalizePageUrl("blog.example.org"), "example.org"), "relay");
  for (const url of ["http://localhost", "https://user:pw@example.org", "file:///a", "http://100.100.100.200", "http://[::1]", "http://[::ffff:127.0.0.1]", "http://192.168.1.2"]) {
    assert.throws(() => normalizePageUrl(url));
  }
});

test("only transient connectivity failures on unknown domains trigger a single overseas retry", async () => {
  let calls = 0;
  const relay = async () => { calls++; return sample; };
  const timeout = async () => { throw new WebImportError("timeout", 502, true); };
  const blocked = async () => { throw new WebImportError("forbidden", 403); };
  assert.equal((await importPage(new URL("https://example.org"), signal, env, timeout, relay)).via, "relay");
  await assert.rejects(importPage(new URL("https://example.cn"), signal, env, timeout, relay), /timeout/);
  await assert.rejects(importPage(new URL("https://example.org"), signal, env, blocked, relay), /forbidden/);
  assert.equal(calls, 1);
  assert.equal((await importPage(new URL("https://openai.com"), signal, { ...env, LEXITRACE_HOSTED: "" }, async () => sample, relay)).via, "direct");
});

test("signed relay sends only the public URL and rejects changes, old requests and missing credentials", async t => {
  t.mock.method(globalThis, "fetch", async (target: URL, init: RequestInit) => {
    assert.equal(target.href, "https://test.vercel.app/api/relay/import-url");
    const headers = new Headers(init.headers);
    const body = String(init.body);
    assert.deepEqual(JSON.parse(body), { url: "https://openai.com/" });
    assert.equal(headers.has("cookie") || headers.has("authorization"), false);
    assert.equal(init.redirect, "error");
    assert.ok(validSignature(body, headers, secret));
    assert.equal(validSignature(body + " ", headers, secret), false);
    assert.equal(validSignature(body, headers, secret, Date.now() + 65000), false);
    return Response.json(sample);
  });
  const page = await importPage(normalizePageUrl("https://openai.com/#private"), signal, env);
  assert.equal(page.via, "relay");
  const prior = { ...process.env };
  try {
    process.env.VERCEL = "1";
    process.env.LEXITRACE_RELAY_SECRET = secret;
    const url = "https://test.vercel.app/api/relay/import-url";
    const body = JSON.stringify({ url: "http://127.0.0.1" });
    const stamp = String(Date.now());
    const headers = new Headers({ "Content-Type": "application/json" });
    assert.equal((await receiveRelay(new Request(url, { method: "POST", headers, body }))).status, 401);
    headers.set("X-Lexi-Time", stamp);
    headers.set("X-Lexi-Signature", signature(body, stamp, secret));
    assert.equal((await receiveRelay(new Request(url, { method: "POST", headers, body }))).status, 400);
  } finally { process.env = prior; }
});

test("redirect destination is validated before the next connection", async () => {
  let calls = 0;
  await assert.rejects(fetchSafeBuffer("https://93.184.216.34", {
    publicGet: async (_url, address) => {
      calls++;
      assert.equal(address, "93.184.216.34");
      return Response.redirect("http://169.254.169.254/", 302);
    }
  }), /保留网段/);
  assert.equal(calls, 1);
});

test("cloud acknowledgement is bound to the current account and real cloud storage", () => {
  const reply = { ok: true, storage: "supabase", userId: "alice" };
  assert.ok(confirmsCloudSave(reply, "alice"));
  assert.equal(confirmsCloudSave(reply, "bob"), false);
  assert.equal(confirmsCloudSave({ ...reply, storage: "browser" }, "alice"), false);
  assert.equal(confirmsCloudSave(null, "alice"), false);
});

test("progress-only delta persists against existing document without sending other content", async () => {
  const base = createSeedState();
  const id = base.documents[0].id;
  const progress = { documentId: id, lastParagraphIndex: 2, maxParagraphIndex: 3, progressPercent: 20,
    totalReadingSeconds: 58, lastReadAt: new Date().toISOString(), openCount: 1 };
  const next = { ...base, readingProgress: { [id]: progress }, settings: { ...base.settings, apiKey: "ignored" } };
  const delta = cloudDelta(base, next);
  assert.equal(delta.documents.length, 0);
  assert.equal(delta.settings.apiKey, "");
  const writes: string[] = [];
  const client = { from(table: string) { return {
    select() { return { eq: async () => ({ data: table === "documents" ? [{ id, updated_at: base.documents[0].updatedAt }] : [] }) }; },
    async upsert(rows: Record<string, unknown>[]) {
      writes.push(table);
      assert.equal(rows[0].user_id, "alice");
      assert.equal(rows[0].document_id, id);
      assert.equal(rows[0].progress_percent, 20);
      return {};
    }
  }; } } as unknown as SupabaseClient;
  await writeCloudKnowledge(client, "alice", delta);
  assert.deepEqual(writes, ["reading_progress"]);
  const edited = { ...base.documents[0], title: "updated" };
  assert.deepEqual(cloudDelta(base, { ...base, documents: [edited, ...base.documents.slice(1)] }).documents, [edited]);
});
