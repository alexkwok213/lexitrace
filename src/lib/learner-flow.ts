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
  // Multi-word phrase: flexible whitespace match
  if (/\s/.test(cleanExpr)) {
    const parts = cleanExpr.split(/\s+/).filter(Boolean).map(escapeRegex);
    const re = new RegExp(`\\b${parts.join("\\s+")}(?:s|es|ed|ing)?\\b`, "i");
    return re.test(cleanText);
  }
  // Single word: match base or common English inflections
  const base = cleanExpr.replace(/e$/i, "");
  const re =
    cleanExpr.length >= 4 && cleanExpr.toLowerCase().endsWith("e")
      ? new RegExp(`\\b(?:${escapeRegex(cleanExpr)}|${escapeRegex(base)}(?:ed|ing|es|s|d))\\b`, "i")
      : new RegExp(`\\b${escapeRegex(cleanExpr)}(?:s|es|ed|ing|d)?\\b`, "i");
  return re.test(cleanText);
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
