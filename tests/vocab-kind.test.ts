import test from "node:test";
import assert from "node:assert/strict";
import {
  getVocabEntryKind,
  isPhraseEntry,
  isViewingPhraseInPopup,
  resolvePopupSaveTarget,
  sanitizeContextualPhrase,
} from "../src/lib/vocab-kind";

test("isPhraseEntry and getVocabEntryKind separate words from phrases cleanly", () => {
  assert.equal(isPhraseEntry({ word: "lean", pos: "adj." }), false);
  assert.equal(isPhraseEntry({ word: "well-known", pos: "adj." }), false);
  assert.equal(isPhraseEntry({ word: "deliberate plan of action" }), true);
  assert.equal(isPhraseEntry({ word: "lean startup", pos: "phrase." }), true);
  assert.equal(isPhraseEntry({ word: "outdo", pos: "phrase." }), true);
  assert.equal(getVocabEntryKind({ word: "lean" }), "word");
  assert.equal(getVocabEntryKind({ word: "plan of action" }), "phrase");
});

test("isViewingPhraseInPopup and resolvePopupSaveTarget respect active sourceTab (dict vs ai)", () => {
  const basePopup = {
    mode: "word" as const,
    selectedText: "lean",
    activeCardTab: "phrase" as const,
    result: {
      lemma: "lean",
      phrase: "lean startup",
      phraseMeaning: "精益创业",
      translation: "精简的",
    },
  };

  // Bug regression: when viewing the Dictionary tab, background AI phrase MUST NOT hijack save!
  const dictPopup = { ...basePopup, sourceTab: "dict" as const };
  assert.equal(isViewingPhraseInPopup(dictPopup), false);
  assert.deepEqual(resolvePopupSaveTarget(dictPopup, "lean"), {
    kind: "word",
    text: "lean",
    lemma: "lean",
    usePhrase: false,
  });

  // On AI tab with phrase pill active -> save as phrase
  const aiPhrasePopup = { ...basePopup, sourceTab: "ai" as const };
  assert.equal(isViewingPhraseInPopup(aiPhrasePopup), true);
  assert.deepEqual(resolvePopupSaveTarget(aiPhrasePopup, "lean"), {
    kind: "phrase",
    text: "lean startup",
    lemma: "lean startup",
    usePhrase: true,
  });

  // On AI tab with word pill active -> save as word
  const aiWordPopup = { ...basePopup, sourceTab: "ai" as const, activeCardTab: "word" as const };
  assert.equal(isViewingPhraseInPopup(aiWordPopup), false);
  assert.deepEqual(resolvePopupSaveTarget(aiWordPopup, "lean"), {
    kind: "word",
    text: "lean",
    lemma: "lean",
    usePhrase: false,
  });

  // Directly drag-selecting a multi-word phrase saves as phrase even on dict tab
  const draggedPhrasePopup = {
    mode: "word" as const,
    sourceTab: "dict" as const,
    activeCardTab: "word" as const,
    selectedText: "plan of action",
    result: undefined,
  };
  assert.deepEqual(resolvePopupSaveTarget(draggedPhrasePopup), {
    kind: "phrase",
    text: "plan of action",
    lemma: "plan of action",
    usePhrase: false,
  });
});

test("sanitizeContextualPhrase keeps real in-sentence phrases and rejects hallucinated associations", () => {
  const sent1 =
    "Founders who’ve never written a line of code are shipping production applications today, and the lean 10-person unicorn has gone from scrappy underdog story to deliberate plan of action.";

  // Real in-sentence phrase containing clicked word
  assert.equal(
    sanitizeContextualPhrase("deliberate plan of action", sent1, "deliberate"),
    "deliberate plan of action"
  );

  // Hallucinated association NOT in the sentence -> rejected!
  assert.equal(sanitizeContextualPhrase("lean startup", sent1, "lean"), null);

  // Single word is not a phrase
  assert.equal(sanitizeContextualPhrase("deliberate", sent1, "deliberate"), null);

  // Identical to already-selected multi-word phrase -> no duplicate pill needed
  assert.equal(
    sanitizeContextualPhrase("deliberate plan of action", sent1, "deliberate plan of action"),
    null
  );

  // In-sentence phrase unrelated to the clicked word -> rejected
  assert.equal(sanitizeContextualPhrase("line of code", sent1, "lean"), null);

  // Handles curly apostrophes and punctuation cleanly
  const sent2 = "Don’t take it for granted in daily life.";
  assert.equal(sanitizeContextualPhrase("take it for granted", sent2, "granted"), "take it for granted");
});
