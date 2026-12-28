import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { encryptSecret, decryptSecret } from "../src/lib/secret-crypto";
import { exportVocabToAnkiTsv } from "../src/lib/knowledge-export";
import { computeNextReview, describeNextReview } from "../src/lib/srs";
import { planSafeDocumentMerge, createEmptyPendingDeletions, serializePendingDeletionSets, parsePendingDeletionRecord } from "../src/lib/sync-tombstones";
import type { VocabCard } from "../src/lib/types";

describe("Phase 22: secret-crypto AES-256-GCM at-rest encryption (#16)", () => {
  it("encrypts and decrypts secrets roundtrip when key is configured", () => {
    const prevKey = process.env.LEXITRACE_SECRETS_KEY;
    process.env.LEXITRACE_SECRETS_KEY = "unit-test-master-secret-key-2026";
    try {
      const secret = "sk-proj-test-1234567890abcdef";
      const enc = encryptSecret(secret);
      assert.ok(enc.startsWith("enc:v1:"), "encrypted value should carry enc:v1: prefix");
      assert.notEqual(enc, secret);
      // Idempotency: re-encrypting an already encrypted string returns it unchanged
      assert.equal(encryptSecret(enc), enc);
      // Roundtrip decryption
      assert.equal(decryptSecret(enc), secret);
    } finally {
      if (prevKey === undefined) delete process.env.LEXITRACE_SECRETS_KEY;
      else process.env.LEXITRACE_SECRETS_KEY = prevKey;
    }
  });

  it("rejects tampered ciphertext and passes through legacy plaintext", () => {
    const prevKey = process.env.LEXITRACE_SECRETS_KEY;
    process.env.LEXITRACE_SECRETS_KEY = "unit-test-master-secret-key-2026";
    try {
      // Legacy plaintext passthrough
      assert.equal(decryptSecret("sk-legacy-plain-key"), "sk-legacy-plain-key");

      // Tampered ciphertext returns empty string instead of throwing
      const enc = encryptSecret("sk-tamper-check");
      const parts = enc.split(":");
      // Flip last char of ciphertext
      const last = parts[4];
      parts[4] = last.slice(0, -1) + (last.endsWith("A") ? "B" : "A");
      assert.equal(decryptSecret(parts.join(":")), "");
    } finally {
      if (prevKey === undefined) delete process.env.LEXITRACE_SECRETS_KEY;
      else process.env.LEXITRACE_SECRETS_KEY = prevKey;
    }
  });

  it("falls back to plaintext passthrough when no server secret key is set", () => {
    const prevSecret = process.env.LEXITRACE_SECRETS_KEY;
    const prevRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.LEXITRACE_SECRETS_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      assert.equal(encryptSecret("sk-local-dev"), "sk-local-dev");
      assert.equal(decryptSecret("sk-local-dev"), "sk-local-dev");
    } finally {
      if (prevSecret !== undefined) process.env.LEXITRACE_SECRETS_KEY = prevSecret;
      if (prevRole !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevRole;
    }
  });
});

describe("Phase 22: TSV formula injection protection (#23)", () => {
  it("prefixes dangerous leading spreadsheet formula characters with apostrophe", () => {
    const baseCard: VocabCard = {
      id: "vc-1",
      word: "=HYPERLINK(\"http://evil\",\"click\")",
      lemma: "test",
      meaning: "+CMD|' /C calc'!A0",
      personalNote: "@SUM(1+1)",
      collocations: [],
      bookmarked: false,
      status: "learning",
      srsStage: 1,
      nextReviewAt: "2026-12-28T00:00:00.000Z",
      reviewCount: 1,
      createdAt: "2026-12-28T00:00:00.000Z",
    };
    const tsv = exportVocabToAnkiTsv([baseCard], []);
    const dataLine = tsv.split("\n").find((l) => !l.startsWith("#") && l.trim().length > 0)!;
    const cols = dataLine.split("\t");
    assert.ok(cols[0].startsWith("'="), "word starting with = should be escaped");
    assert.ok(cols[3].startsWith("'+"), "meaning starting with + should be escaped");
    assert.ok(cols[4].startsWith("'@"), "note starting with @ should be escaped");
  });
});

describe("Phase 22: adaptive SM-2/FSRS-lite SRS scheduling (#11)", () => {
  const fixedNow = Date.parse("2026-12-28T00:00:00.000Z");

  it("applies soft lapse (stage - 2) for mature cards instead of resetting to 0", () => {
    const matureLapse = computeNextReview(4, false, { nowMs: fixedNow });
    assert.equal(matureLapse.srsStage, 2);
    assert.equal(matureLapse.status, "learning");
    assert.equal(matureLapse.intervalDays, 1);

    const earlyLapse = computeNextReview(2, false, { nowMs: fixedNow });
    assert.equal(earlyLapse.srsStage, 0);
    assert.equal(earlyLapse.status, "new");
  });

  it("expands post-mastery intervals smoothly and caps at 180 days", () => {
    const mastered1 = computeNextReview(5, true, { reviewCount: 5, nowMs: fixedNow });
    assert.equal(mastered1.status, "mastered");
    assert.equal(mastered1.intervalDays, 45); // 30 * 1.5^1

    const masteredHigh = computeNextReview(5, true, { reviewCount: 20, nowMs: fixedNow });
    assert.equal(masteredHigh.intervalDays, 180); // capped at 180d
  });

  it("supports hard and easy ratings and human-readable labels", () => {
    const hard = computeNextReview(3, true, { quality: "hard", nowMs: fixedNow });
    assert.equal(hard.srsStage, 3);
    assert.ok(hard.intervalDays < 7 && hard.intervalDays >= 1);

    const easy = computeNextReview(1, true, { quality: "easy", nowMs: fixedNow });
    assert.equal(easy.srsStage, 3);
    assert.ok(easy.intervalDays >= 7);

    assert.equal(describeNextReview(2, false), "明天");
    assert.ok(describeNextReview(5, true, { reviewCount: 5 }).includes("45 天后"));
  });
});

describe("Phase 22: cornellNoteIds & clearedChatDocIds tombstones (#12)", () => {
  it("records cornell_note and cleared_chat tombstones in planSafeDocumentMerge", () => {
    const nowIso = "2026-12-28T00:00:00.000Z";
    const plan = planSafeDocumentMerge({
      incomingRows: [],
      dbDocIds: ["doc-1"],
      dbDocUpdatedMs: new Map([["doc-1", Date.parse(nowIso)]]),
      tombstones: new Map(),
      deletions: {
        cornellNoteIds: ["cn-1"],
        clearedChatDocIds: ["doc-1"],
      },
      nowIso,
    });
    assert.ok(plan.mergedTombstones.has("cornell_note:cn-1"));
    assert.ok(plan.mergedTombstones.has("cleared_chat:doc-1"));
    assert.equal(
      plan.tombstoneUpserts.some((t) => t.entity_type === "cornell_note" && t.entity_id === "cn-1"),
      true
    );
    assert.equal(
      plan.tombstoneUpserts.some((t) => t.entity_type === "cleared_chat" && t.entity_id === "doc-1"),
      true
    );
  });

  it("serializes and parses cornellNoteIds in PendingDeletionSets", () => {
    const sets = createEmptyPendingDeletions();
    sets.cornellNoteIds.add("cn-42");
    const raw = serializePendingDeletionSets(sets);
    assert.ok(raw);
    const parsed = parsePendingDeletionRecord(raw);
    assert.ok(parsed);
    assert.equal(parsed.cornellNoteIds.has("cn-42"), true);
  });
});
