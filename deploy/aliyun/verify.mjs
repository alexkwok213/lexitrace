// Run inside the web container, or from the server with BASE_URL pointing at its loopback port.
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
async function check(path, init, status = 200) {
  const res = await fetch(base + path, { ...init, redirect: "error", signal: AbortSignal.timeout(40000) });
  assert.equal(res.status, status, path + " HTTP " + res.status);
  return res;
}
const health = await (await check("/api/health")).json();
assert.ok(health.ok && health.hosted && health.configured && health.relay, "Hosted settings missing");
const state = await (await check("/api/state")).json();
assert.equal(state._meta.storage, "browser", "Guests must not share disk storage");
const headers = { "Content-Type": "application/json" };
await check("/api/state", { method: "PUT", headers, body: JSON.stringify({ documents: [] }) }, 401);
await check("/api/relay/import-url", { method: "POST", headers, body: "{}" }, 404);
await check("/api/import-url", { method: "POST", headers, body: JSON.stringify({ url: "http://localhost" }) }, 400);
const authURL = new URL("/auth/v1/settings", process.env.NEXT_PUBLIC_SUPABASE_URL);
const auth = await fetch(authURL, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
  redirect: "error", signal: AbortSignal.timeout(12000) });
assert.ok(auth.ok, "Supabase Auth unreachable or project key mismatch");
const start = Date.now();
const page = await (await check("/api/import-url", { method: "POST", headers,
  body: JSON.stringify({ url: "https://www.paulgraham.com/avg.html" }) })).json();
assert.ok(page.via === "relay" && page.paragraphs.length > 0, "Relay did not return a readable article");
console.log("Health, guest isolation, Supabase Auth and overseas extraction passed.", { version: health.version, relayMs: Date.now() - start });
