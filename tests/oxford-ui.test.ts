import assert from "node:assert/strict";
import test from "node:test";
import {
  OXFORD_EDITION_LABELS,
  extractOxfordVocabFields,
  getVisibleOxfordEditions,
  groupSensesByLabel,
  normalizeVocabLemma,
  oxfordAudioAccent,
  oxfordMediaUrl,
} from "../src/lib/oxford-ui";
import type { OxfordEntry } from "../src/lib/hkoup";

test("groupSensesByLabel groups consecutive senses sharing a POS label while preserving indices", () => {
  const groups = groupSensesByLabel([
    { label: "noun", zh: "过去", en: "time before the present", examples: [] },
    { label: "ADJECTIVE", zh: "", en: "immediate", examples: [] },
    { label: "ADJECTIVE", zh: "刚刚过去的时间", en: "recent", examples: [] },
    { label: "preposition", zh: "经过", en: "further than", examples: [] },
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, "noun");
  assert.deepEqual(groups[0].items.map((x) => x.index), [1]);
  assert.equal(groups[1].label, "ADJECTIVE");
  assert.deepEqual(groups[1].items.map((x) => x.index), [2, 3]);
  assert.equal(groups[2].label, "preposition");
  assert.deepEqual(groups[2].items.map((x) => x.index), [4]);
});

test("extractOxfordVocabFields prefers active Oxford entry and falls back to English when zh is absent", () => {
  const obedEntry: OxfordEntry = {
    word: "run",
    editions: ["OALD10", "OBED"],
    edition: "OBED",
    audio: [],
    images: [],
    senses: [
      { label: "verb", zh: "经营；管理", en: "to manage a company", examples: [] },
      { label: "noun", zh: "连续生产期", en: "a period of production", examples: [] },
    ],
    more: false,
    brPhonetic: "/rʌn/",
    amPhonetic: "/rʌn/",
    posSummary: "verb · noun",
  };
  const saved = extractOxfordVocabFields(obedEntry, null, "running");
  assert.equal(saved.matchedWord, "run");
  assert.equal(saved.meaning, "经营；管理；连续生产期");
  assert.equal(saved.phonetic, "/rʌn/");
  assert.equal(saved.pos, "verb · noun");

  // Oxford-only English-only sense with null builtin must never return empty meaning
  const enOnlyEntry: OxfordEntry = {
    word: "past",
    editions: ["OCD"],
    edition: "OCD",
    audio: [],
    images: [],
    senses: [{ label: "ADJECTIVE", zh: "", en: "immediate", examples: [] }],
    more: false,
    posSummary: "adjective",
  };
  const savedEn = extractOxfordVocabFields(enOnlyEntry, null, "past");
  assert.equal(savedEn.meaning, "immediate");
  assert.equal(savedEn.pos, "adjective");

  // Idiom labels on senses must NOT leak into saved pos when posSummary is absent
  const idiomEntry: OxfordEntry = {
    word: "run",
    editions: ["OID"],
    edition: "OID",
    audio: [],
    images: [],
    senses: [{ label: "on the run", zh: "在逃", en: "escaping", examples: [] }],
    more: false,
  };
  assert.equal(extractOxfordVocabFields(idiomEntry, null, "run").pos, undefined);
});

test("normalizeVocabLemma preserves digits, symbols, and abbreviation dots consistently", () => {
  assert.equal(normalizeVocabLemma("3-D"), "3-d");
  assert.equal(normalizeVocabLemma("5G"), "5g");
  assert.equal(normalizeVocabLemma("24/7"), "24/7");
  assert.equal(normalizeVocabLemma("a.m."), "a.m.");
  assert.equal(normalizeVocabLemma("C++"), "c++");
  assert.equal(normalizeVocabLemma("“Apple,”"), "apple");
});

test("getVisibleOxfordEditions hides OALD8 and OALD9 when OALD10 is present", () => {
  assert.deepEqual(
    getVisibleOxfordEditions(["OALD10", "OALD9", "OALD8", "OAD", "OCD", "OID"], "OALD10"),
    ["OALD10", "OAD", "OCD", "OID"]
  );
  // Fallback: keep legacy edition if OALD10 is absent
  assert.deepEqual(
    getVisibleOxfordEditions(["OALD9", "OALD8", "OAD"], "OALD9"),
    ["OALD9", "OALD8", "OAD"]
  );
});

test("oxford edition labels, media URLs, and audio accents format cleanly", () => {
  assert.equal(OXFORD_EDITION_LABELS.OALD10.short, "高阶10");
  assert.equal(OXFORD_EDITION_LABELS.OCD.short, "搭配");
  assert.equal(oxfordMediaUrl("audio/past__gb_1.mp3"), "/api/dictionary?asset=audio%2Fpast__gb_1.mp3");
  assert.equal(oxfordAudioAccent("audio/past__gb_1.mp3"), "英");
  assert.equal(oxfordAudioAccent("audio/past__us_1.mp3"), "美");
});
