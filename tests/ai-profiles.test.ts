import assert from "node:assert/strict";
import test from "node:test";
import {
  loadAIProfilesStore,
  normalizeProfile,
  profileToAISettings,
  removeProfileFromStore,
  suggestProfileName,
  uniqueProfileName,
  upsertProfileInStore,
} from "../src/lib/ai-profiles";
import type { AIProfilesStore, AISettings } from "../src/lib/types";

test("suggestProfileName recognizes popular providers from baseUrl", () => {
  assert.equal(suggestProfileName("gemini", "https://generativelanguage.googleapis.com/v1beta"), "Gemini");
  assert.equal(suggestProfileName("openai-compatible", "https://api.openai.com/v1"), "OpenAI");
  assert.equal(suggestProfileName("openai-compatible", "https://api.deepseek.com/v1"), "DeepSeek");
  assert.equal(suggestProfileName("openai-compatible", "https://api.moonshot.cn/v1"), "Kimi");
  assert.equal(suggestProfileName("openai-compatible", "https://dashscope.aliyuncs.com/compatible-mode/v1"), "通义千问");
  assert.equal(suggestProfileName("openai-compatible", "https://openrouter.ai/api/v1"), "OpenRouter");
  assert.equal(suggestProfileName("openai-compatible", "https://llm.example.org/v1"), "llm.example.org");
  assert.equal(suggestProfileName("openai-compatible", "not a url"), "自定义接口");
});

test("normalizeProfile fills defaults and rejects garbage", () => {
  assert.equal(normalizeProfile(null), null);
  assert.equal(normalizeProfile({}), null);
  const p = normalizeProfile({
    id: "p1",
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1/",
    model: "deepseek-chat",
    apiKey: "  sk-test  ",
  });
  assert.ok(p);
  assert.equal(p.baseUrl, "https://api.deepseek.com/v1");
  assert.equal(p.apiKey, "sk-test");
  assert.equal(p.name, "");

  const g = normalizeProfile({ id: "g1", provider: "gemini", baseUrl: "" });
  assert.ok(g);
  assert.equal(g.baseUrl, "https://generativelanguage.googleapis.com/v1beta");
  assert.equal(g.model, "gemini-2.5-flash");
});

test("upsertProfileInStore inserts, updates in place, deduplicates empty-name suggestions and tracks activeId", () => {
  let store: AIProfilesStore = { activeId: null, profiles: [] };
  store = upsertProfileInStore(store, {
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    apiKey: "sk-1111",
    name: "",
  });
  assert.equal(store.profiles.length, 1);
  assert.equal(store.profiles[0].name, "DeepSeek");
  assert.equal(store.activeId, null); // upsert alone never auto-activates

  const firstId = store.profiles[0].id;
  // Second blank-name DeepSeek profile gets a non-colliding suggested name
  store = upsertProfileInStore(store, {
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-reasoner",
    apiKey: "sk-2222",
    name: "",
  });
  assert.equal(store.profiles.length, 2);
  assert.notEqual(store.profiles[1].name, "DeepSeek");
  assert.equal(store.profiles[1].name, "DeepSeek 2");
  assert.equal(store.activeId, null);

  // Update the first profile in place
  store = upsertProfileInStore(store, {
    id: firstId,
    name: "我的 DeepSeek",
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-reasoner",
    apiKey: "sk-3333",
  });
  assert.equal(store.profiles.length, 2);
  assert.equal(store.profiles.find((p) => p.id === firstId)?.name, "我的 DeepSeek");
  assert.equal(store.profiles.find((p) => p.id === firstId)?.apiKey, "sk-3333");
});

test("removeProfileFromStore moves activeId to next remaining profile or null", () => {
  const s1: AIProfilesStore = {
    activeId: "a",
    profiles: [
      { id: "a", name: "A", provider: "gemini", baseUrl: "u1", model: "m1", apiKey: "k1", updatedAt: "" },
      { id: "b", name: "B", provider: "gemini", baseUrl: "u2", model: "m2", apiKey: "k2", updatedAt: "" },
    ],
  };
  const s2 = removeProfileFromStore(s1, "a");
  assert.equal(s2.profiles.length, 1);
  assert.equal(s2.activeId, "b");
  const s3 = removeProfileFromStore(s2, "b");
  assert.equal(s3.profiles.length, 0);
  assert.equal(s3.activeId, null);
});

test("profileToAISettings overrides provider/url/model/key while preserving engine settings", () => {
  const base: AISettings = {
    provider: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
    apiKey: "old-key",
    lookupEngine: "http-api",
    chatEngine: "local-cli",
    cliTool: "claude",
  };
  const merged = profileToAISettings(
    {
      id: "p1",
      name: "DeepSeek",
      provider: "openai-compatible",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
      apiKey: "sk-ds",
      updatedAt: "",
    },
    base
  );
  assert.equal(merged.provider, "openai-compatible");
  assert.equal(merged.baseUrl, "https://api.deepseek.com/v1");
  assert.equal(merged.model, "deepseek-chat");
  assert.equal(merged.apiKey, "sk-ds");
  assert.equal(merged.chatEngine, "local-cli");
  assert.equal(merged.cliTool, "claude");
});

test("uniqueProfileName appends counter while excluding self on rename", () => {
  const list = [
    { id: "1", name: "Gemini" },
    { id: "2", name: "Gemini 2" },
  ];
  assert.equal(uniqueProfileName("Gemini", list), "Gemini 3");
  assert.equal(uniqueProfileName("Gemini", list, "1"), "Gemini");
});

test("loadAIProfilesStore is safe outside browser", () => {
  assert.deepEqual(loadAIProfilesStore(), { activeId: null, profiles: [] });
});
