import type {
  ArticleStudyGuide,
  GuideAdvancedWord,
  GuidePhraseAnnotation,
  HighlightItem,
  VocabCard,
} from "./types";
import { detectArticleDomain, resolveContextualGloss } from "./contextual-gloss";
import { mergeParagraphGuideAnnotations } from "./guide-annotations";

function normalizeVocabLemma(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export const KNOWN_WORDS_STORAGE_KEY = "lexitrace.knownWords";

export function loadKnownWords(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(KNOWN_WORDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .map((x) => normalizeVocabLemma(x))
    );
  } catch {
    return new Set();
  }
}

export function saveKnownWords(words: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      KNOWN_WORDS_STORAGE_KEY,
      JSON.stringify(Array.from(words).slice(0, 5000))
    );
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export interface PreReadWarmupItem {
  kind: "phrase" | "word";
  key: string;
  label: string;
  meaning: string;
  count: number;
  paragraphIndex: number;
  paragraphText: string;
  phrase?: GuidePhraseAnnotation;
  word?: GuideAdvancedWord;
}

export function buildPreReadWarmupItems(params: {
  paragraphs: string[];
  pageStart: number;
  pageEnd: number;
  dictPhrases: Record<string, GuidePhraseAnnotation[]>;
  dictAdvanced: Record<string, GuideAdvancedWord[]>;
  guideAnnotations?: ArticleStudyGuide["paragraphAnnotations"];
  savedWordSet: Set<string>;
  masteredWordSet: Set<string>;
  includeAdvancedWords: boolean;
  maxItems?: number;
}): PreReadWarmupItem[] {
  const {
    paragraphs,
    pageStart,
    pageEnd,
    dictPhrases,
    dictAdvanced,
    guideAnnotations,
    savedWordSet,
    masteredWordSet,
    includeAdvancedWords,
    maxItems = 10,
  } = params;

  const domain = detectArticleDomain(paragraphs.slice(pageStart, Math.min(pageEnd, paragraphs.length)));
  const aiNuancedByKey = new Map<string, string>();
  for (let i = pageStart; i < Math.min(pageEnd, paragraphs.length); i++) {
    for (const nw of guideAnnotations?.[String(i)]?.nuancedWords || []) {
      const nKey = normalizeVocabLemma(nw.word);
      if (nKey && nw.contextMeaning && !aiNuancedByKey.has(nKey)) {
        aiNuancedByKey.set(nKey, nw.contextMeaning.trim());
      }
    }
  }

  const phraseBuckets = new Map<string, PreReadWarmupItem>();
  const wordBuckets = new Map<string, PreReadWarmupItem>();

  for (let i = pageStart; i < Math.min(pageEnd, paragraphs.length); i++) {
    const pText = paragraphs[i] || "";
    if (!pText.trim()) continue;
    const merged = mergeParagraphGuideAnnotations(
      pText,
      dictPhrases[String(i)],
      guideAnnotations?.[String(i)],
      { includeRuleStructures: false }
    );
    for (const p of merged.phrases) {
      const key = normalizeVocabLemma(p.lemma || p.text);
      if (!key || savedWordSet.has(key) || masteredWordSet.has(key)) continue;
      const resolvedMeaning =
        aiNuancedByKey.get(key) ||
        (p.source === "ai"
          ? p.meaning
          : resolveContextualGloss(key, p.meaning || "", domain, pText));
      const existing = phraseBuckets.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.meaning && resolvedMeaning) existing.meaning = resolvedMeaning;
      } else {
        phraseBuckets.set(key, {
          kind: "phrase",
          key,
          label: p.text,
          meaning: resolvedMeaning,
          count: 1,
          paragraphIndex: i,
          paragraphText: pText,
          phrase: resolvedMeaning ? { ...p, meaning: resolvedMeaning } : p,
        });
      }
    }
    if (includeAdvancedWords) {
      for (const aw of dictAdvanced[String(i)] || []) {
        const key = normalizeVocabLemma(aw.lemma || aw.word);
        if (!key || savedWordSet.has(key) || masteredWordSet.has(key)) continue;
        const resolvedMeaning =
          aiNuancedByKey.get(key) ||
          resolveContextualGloss(key, aw.shortMeaning || "", domain, pText);
        const existing = wordBuckets.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          wordBuckets.set(key, {
            kind: "word",
            key,
            label: aw.word,
            meaning: resolvedMeaning,
            count: 1,
            paragraphIndex: i,
            paragraphText: pText,
            word: resolvedMeaning ? { ...aw, shortMeaning: resolvedMeaning } : aw,
          });
        }
      }
    }
  }

  const combined = [...phraseBuckets.values(), ...wordBuckets.values()];
  combined.sort((a, b) => {
    const scoreA = a.count * (a.kind === "phrase" ? 1.35 : 1) + (a.meaning ? 0.2 : 0);
    const scoreB = b.count * (b.kind === "phrase" ? 1.35 : 1) + (b.meaning ? 0.2 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.paragraphIndex - b.paragraphIndex;
  });

  return combined.slice(0, maxItems);
}

export interface ArticleMasterySummary {
  totalWords: number;
  reviewedWords: number;
  unreviewedWords: number;
  sentencesCount: number;
  hasRetelling: boolean;
  completedSteps: number;
  totalSteps: number;
  nextAction: "review" | "retell" | "sentences" | "done";
}

export function computeArticleMasterySummary(params: {
  docWordCards: Array<{ card: VocabCard }>;
  docSentencesCount: number;
  hasRetelling: boolean;
}): ArticleMasterySummary {
  const totalWords = params.docWordCards.length;
  const reviewedWords = params.docWordCards.filter(
    (entry) => (entry.card.reviewCount || 0) > 0 || entry.card.status === "mastered"
  ).length;
  const unreviewedWords = Math.max(0, totalWords - reviewedWords);

  let totalSteps = 2; // Sentences + Retelling
  let completedSteps = 0;
  if (totalWords > 0) {
    totalSteps += 1;
    if (unreviewedWords === 0) completedSteps += 1;
  }
  if (params.docSentencesCount > 0) completedSteps += 1;
  if (params.hasRetelling) completedSteps += 1;

  let nextAction: ArticleMasterySummary["nextAction"] = "done";
  if (unreviewedWords > 0) {
    nextAction = "review";
  } else if (!params.hasRetelling) {
    nextAction = "retell";
  } else if (params.docSentencesCount === 0) {
    nextAction = "sentences";
  }

  return {
    totalWords,
    reviewedWords,
    unreviewedWords,
    sentencesCount: params.docSentencesCount,
    hasRetelling: params.hasRetelling,
    completedSteps,
    totalSteps,
    nextAction,
  };
}

export function collectDocTargetExpressions(
  docId: string,
  vocabCards: VocabCard[],
  highlights: HighlightItem[],
  maxItems = 8
): Array<{ key: string; label: string; meaning: string }> {
  if (!docId) return [];
  const docLemmas = new Set<string>();
  for (const h of highlights) {
    if (h.documentId !== docId || h.type !== "word") continue;
    const key = normalizeVocabLemma(h.lemma || h.selectedText);
    if (key) docLemmas.add(key);
  }
  if (docLemmas.size === 0) return [];

  const matched: Array<{ key: string; label: string; meaning: string; priority: number }> = [];
  const seen = new Set<string>();
  for (const c of vocabCards) {
    const key = normalizeVocabLemma(c.lemma || c.word);
    if (!key || seen.has(key) || !docLemmas.has(key)) continue;
    seen.add(key);
    const priority = c.status === "mastered" ? 0 : c.reviewCount === 0 ? 2 : 1;
    matched.push({
      key,
      label: c.word,
      meaning: c.meaning || "",
      priority,
    });
  }
  matched.sort((a, b) => b.priority - a.priority);
  return matched.slice(0, maxItems).map(({ key, label, meaning }) => ({ key, label, meaning }));
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isExpressionUsedInText(text: string, expression: string): boolean {
  const cleanText = text.trim();
  const cleanExpr = expression.trim();
  if (!cleanText || !cleanExpr) return false;
  const wordInflectionPattern = (token: string): string => {
    const low = token.toLowerCase();
    const esc = escapeRegex(token);
    if (token.length >= 4 && /[^aeiou]y$/i.test(low)) {
      const stem = escapeRegex(token.slice(0, -1));
      return `(?:${esc}|${stem}(?:ies|ied|ying))`;
    }
    if (token.length >= 4 && low.endsWith("e") && !low.endsWith("ee")) {
      const base = escapeRegex(token.slice(0, -1));
      return `(?:${esc}|${base}(?:ed|ing|es|s|d))`;
    }
    if (token.length >= 3 && /[aeiou][bcdfghlmnprstvwz]$/i.test(low) && !/[aeiou]{2}[bcdfghlmnprstvwz]$/i.test(low)) {
      const last = escapeRegex(token.slice(-1));
      return `(?:${esc}(?:s|es|ed|ing)?|${esc}${last}(?:ed|ing))`;
    }
    return `${esc}(?:s|es|ed|ing|d)?`;
  };
  // Multi-word phrase: exact word-boundary phrase match (preserves Phase 31 contract)
  if (/\s/.test(cleanExpr)) {
    const phrasePattern = cleanExpr
      .split(/\s+/)
      .filter(Boolean)
      .map(escapeRegex)
      .join("\\s+");
    return new RegExp(`\\b${phrasePattern}\\b`, "i").test(cleanText);
  }
  return new RegExp(`\\b${wordInflectionPattern(cleanExpr)}\\b`, "i").test(cleanText);
}

export function formatClozeMask(word: string): string {
  const clean = word.trim();
  if (clean.length <= 2) return "··";
  const dots = "·".repeat(Math.min(7, Math.max(2, clean.length - 1)));
  return `${clean[0]}${dots}`;
}

export function findHardParagraphIndices(params: {
  paragraphs: string[];
  pageStart: number;
  pageEnd: number;
  dictAdvanced: Record<string, GuideAdvancedWord[]>;
  masteredWordSet: Set<string>;
  guideAnnotations?: ArticleStudyGuide["paragraphAnnotations"];
}): number[] {
  const { paragraphs, pageStart, pageEnd, dictAdvanced, masteredWordSet, guideAnnotations } = params;
  const hard: number[] = [];
  for (let i = pageStart; i < Math.min(pageEnd, paragraphs.length); i++) {
    const p = (paragraphs[i] || "").trim();
    if (!p || p.length < 40) continue;
    const advCount = (dictAdvanced[String(i)] || []).filter(
      (aw) => !masteredWordSet.has(normalizeVocabLemma(aw.lemma || aw.word))
    ).length;
    const aiStructCount = guideAnnotations?.[String(i)]?.structures?.length || 0;
    const wordCount = p.split(/\s+/).filter(Boolean).length;
    if (advCount >= 2 || aiStructCount >= 1 || wordCount >= 55) {
      hard.push(i);
    }
  }
  return hard;
}

export interface HardParagraphBreakdown {
  totalHard: number;
  byAdvancedWords: number;
  byLongSentence: number;
  byAiStructure: number;
}

export function countHardParagraphBreakdown(params: {
  paragraphs: string[];
  pageStart: number;
  pageEnd: number;
  dictAdvanced: Record<string, GuideAdvancedWord[]>;
  masteredWordSet: Set<string>;
  guideAnnotations?: ArticleStudyGuide["paragraphAnnotations"];
}): HardParagraphBreakdown {
  const { paragraphs, pageStart, pageEnd, dictAdvanced, masteredWordSet, guideAnnotations } = params;
  let totalHard = 0;
  let byAdvancedWords = 0;
  let byLongSentence = 0;
  let byAiStructure = 0;

  for (let i = pageStart; i < Math.min(pageEnd, paragraphs.length); i++) {
    const p = (paragraphs[i] || "").trim();
    if (!p || p.length < 40) continue;
    const advHit =
      (dictAdvanced[String(i)] || []).filter(
        (aw) => !masteredWordSet.has(normalizeVocabLemma(aw.lemma || aw.word))
      ).length >= 2;
    const aiHit = (guideAnnotations?.[String(i)]?.structures?.length || 0) >= 1;
    const longHit = p.split(/\s+/).filter(Boolean).length >= 55;
    if (advHit || aiHit || longHit) {
      totalHard += 1;
      if (advHit) byAdvancedWords += 1;
      if (longHit) byLongSentence += 1;
      if (aiHit) byAiStructure += 1;
    }
  }
  return { totalHard, byAdvancedWords, byLongSentence, byAiStructure };
}

export interface ReadingRhythmSnapshot {
  totalWords: number;
  remainingWords: number;
  remainingMinutes: number;
  currentProgressPct: number;
  masteredRatioPct: number;
}

export function computeReadingRhythmSnapshot(params: {
  paragraphs: string[];
  currentParagraphIndex: number;
  masteredWordSet: Set<string>;
  dictAdvanced?: Record<string, GuideAdvancedWord[]>;
  wpm?: number;
}): ReadingRhythmSnapshot {
  const { paragraphs, currentParagraphIndex, masteredWordSet, dictAdvanced = {}, wpm = 160 } = params;
  let totalWords = 0;
  let remainingWords = 0;
  let totalAdvanced = 0;
  let masteredAdvanced = 0;

  for (let i = 0; i < paragraphs.length; i++) {
    const p = (paragraphs[i] || "").trim();
    if (!p || p.startsWith("[图片]") || p.startsWith("[代码块]")) continue;
    const wc = (p.match(/[A-Za-z][A-Za-z'-]*/g) || []).length;
    totalWords += wc;
    if (i >= Math.max(0, currentParagraphIndex)) {
      remainingWords += wc;
    }
    for (const aw of dictAdvanced[String(i)] || []) {
      totalAdvanced += 1;
      if (masteredWordSet.has(normalizeVocabLemma(aw.lemma || aw.word))) {
        masteredAdvanced += 1;
      }
    }
  }

  const remainingMinutes = remainingWords === 0 ? 0 : Math.max(1, Math.round(remainingWords / Math.max(60, wpm)));
  const currentProgressPct =
    totalWords > 0
      ? Math.max(0, Math.min(100, Math.round(((totalWords - remainingWords) / totalWords) * 100)))
      : 0;
  const masteredRatioPct =
    totalAdvanced > 0 ? Math.round((masteredAdvanced / totalAdvanced) * 100) : 100;

  return {
    totalWords,
    remainingWords,
    remainingMinutes,
    currentProgressPct,
    masteredRatioPct,
  };
}

export interface VocabRetentionHint {
  leechCount: number;
  leechIds: string[];
  masteredRatioPct: number;
}

export function computeVocabRetentionHint(cards: VocabCard[]): VocabRetentionHint {
  if (cards.length === 0) {
    return { leechCount: 0, leechIds: [], masteredRatioPct: 0 };
  }
  const leechIds: string[] = [];
  let mastered = 0;
  for (const c of cards) {
    if (c.status === "mastered" || c.srsStage >= 5) {
      mastered += 1;
    } else if ((c.reviewCount || 0) >= 3 && (c.srsStage || 0) <= 1) {
      leechIds.push(c.id);
    }
  }
  return {
    leechCount: leechIds.length,
    leechIds,
    masteredRatioPct: Math.round((mastered / cards.length) * 100),
  };
}

/**
 * Phase 112 (Bret Victor): Instant 0ms local structural anchor check between a sentence skeleton
 * and a learner's imitation draft. Zero AI latency.
 */
export function matchSkeletonAnchors(
  skeleton: string,
  draft: string
): { matched: number; total: number; missingTokens: string[] } {
  const stopWords = new Set([
    "a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "with", "as",
    "is", "are", "was", "were", "be", "been", "being", "it", "that", "this",
    "and", "or", "but", "not", "s", "v", "o", "sb", "sth", "clause",
  ]);
  const rawTokens = skeleton
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  const uniqueAnchors = Array.from(new Set(rawTokens));
  if (uniqueAnchors.length === 0) {
    return { matched: 0, total: 0, missingTokens: [] };
  }
  const draftLower = draft.toLowerCase();
  const draftWords = new Set(draftLower.split(/[^a-z]+/).filter(Boolean));
  const missingTokens: string[] = [];
  let matched = 0;
  for (const token of uniqueAnchors) {
    if (draftWords.has(token) || draftLower.includes(token)) {
      matched += 1;
    } else {
      missingTokens.push(token);
    }
  }
  return { matched, total: uniqueAnchors.length, missingTokens };
}
