import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_AI_PROFILES,
  mergeAIProfilesStore,
  sanitizeAIProfilesStore,
} from "../src/lib/ai-profiles";
import type { AIProviderProfile, AIProfilesStore } from "../src/lib/types";

function mkProfile(partial: Partial<AIProviderProfile> & { id: string }): AIProviderProfile {
  return {
    id: partial.id,
    name: partial.name ?? partial.id,
    provider: partial.provider ?? "openai-compatible",
    baseUrl: partial.baseUrl ?? "https://api.openai.com/v1",
    model: partial.model ?? "gpt-4o-mini",
    apiKey: partial.apiKey ?? "",
    updatedAt: partial.updatedAt ?? "2026-12-26T00:00:00.000Z",
  };
}

test("sanitizeAIProfilesStore rejects malformed items, dedupes ids and strips extra fields", () => {
  const out = sanitizeAIProfilesStore({
    activeId: "a",
    profiles: [
      null,
      "bad",
      { baseUrl: 123 },
      { id: "a", baseUrl: "https://api.deepseek.com/v1/", apiKey: "  sk-abc  ", extra: "evil", model: "deepseek-chat" },
      { id: "a", baseUrl: "https://duplicate.example/v1", apiKey: "dup-key" },
      { id: "b", provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
    ],
  });
  assert.equal(out.profiles.length, 2);
  assert.deepEqual(out.profiles[0], {
    id: "a",
    name: "",
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    apiKey: "sk-abc",
    updatedAt: out.profiles[0].updatedAt,
  });
  assert.ok(!("extra" in out.profiles[0]));
  assert.equal(out.profiles[1].provider, "gemini");
  assert.equal(out.activeId, "a");

  // Invalid activeId falls back to null
  const noActive = sanitizeAIProfilesStore({ activeId: "missing", profiles: [{ id: "x", baseUrl: "https://x.test" }] });
  assert.equal(noActive.activeId, null);

  // Caps count
  const many = Array.from({ length: 150 }, (_, i) => ({ id: `p${i}`, baseUrl: "https://x.test" }));
  assert.equal(sanitizeAIProfilesStore({ profiles: many }).profiles.length, MAX_AI_PROFILES);
});

test("mergeAIProfilesStore unions local-only and cloud-only profiles without losing either", () => {
  const local: AIProfilesStore = {
    activeId: "local-only",
    profiles: [
      mkProfile({ id: "local-only", name: "Local Only", apiKey: "sk-local" }),
      mkProfile({ id: "shared", name: "Shared Local" }),
    ],
  };
  const remote: AIProfilesStore = {
    activeId: "remote-only",
    profiles: [
      mkProfile({ id: "remote-only", name: "Remote Only", apiKey: "sk-remote" }),
    ],
  };
  const merged = mergeAIProfilesStore(local, remote);
  assert.deepEqual(merged.profiles.map((p) => p.id), ["local-only", "shared", "remote-only"]);
  // remote activeId preferred when valid
  assert.equal(merged.activeId, "remote-only");

  // When remote activeId invalid, fall back to local activeId
  const mergedLocalActive = mergeAIProfilesStore(local, { activeId: null, profiles: [] });
  assert.equal(mergedLocalActive.activeId, "local-only");
});

test("mergeAIProfilesStore resolves conflicts by updatedAt and prefers non-empty key on timestamp tie", () => {
  const older = mkProfile({ id: "p1", apiKey: "sk-old", updatedAt: "2026-12-20T00:00:00.000Z" });
  const newer = mkProfile({ id: "p1", apiKey: "sk-new", updatedAt: "2026-12-26T00:00:00.000Z" });
  assert.equal(mergeAIProfilesStore({ activeId: "p1", profiles: [older] }, { activeId: "p1", profiles: [newer] }).profiles[0].apiKey, "sk-new");
  assert.equal(mergeAIProfilesStore({ activeId: "p1", profiles: [newer] }, { activeId: "p1", profiles: [older] }).profiles[0].apiKey, "sk-new");

  // Equal timestamp: non-empty key wins
  const sameTs = "2026-12-26T00:00:00.000Z";
  const withKey = mkProfile({ id: "p1", apiKey: "sk-real", updatedAt: sameTs });
  const emptyKey = mkProfile({ id: "p1", apiKey: "", updatedAt: sameTs });
  assert.equal(mergeAIProfilesStore({ activeId: "p1", profiles: [emptyKey] }, { activeId: "p1", profiles: [withKey] }).profiles[0].apiKey, "sk-real");
  assert.equal(mergeAIProfilesStore({ activeId: "p1", profiles: [withKey] }, { activeId: "p1", profiles: [emptyKey] }).profiles[0].apiKey, "sk-real");

  // Inputs are not mutated
  const localBefore = JSON.stringify([withKey]);
  mergeAIProfilesStore({ activeId: "p1", profiles: [withKey] }, { activeId: "p1", profiles: [emptyKey] });
  assert.equal(JSON.stringify([withKey]), localBefore);
});
