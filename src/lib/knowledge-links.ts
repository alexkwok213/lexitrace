import { getDocCategory } from "./doc-meta";
import type {
  ConceptCard,
  DocumentItem,
  HighlightItem,
  KnowledgeState,
  LookupHistoryItem,
  VocabCard,
} from "./types";

export interface ClozeResult {
  masked: string;
  matched: boolean;
  answer: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildInflectionVariants(raw: string): string[] {
  const clean = raw.trim().toLowerCase();
  if (!clean) return [];
  const variants = new Set<string>([clean]);

  // Only inflect single alphabetic words (phrases match directly or with trailing s)
  if (/^[a-z][a-z'-]*$/.test(clean)) {
    variants.add(`${clean}s`);
    variants.add(`${clean}es`);
    variants.add(`${clean}ed`);
    variants.add(`${clean}ing`);
    if (clean.endsWith("e") && clean.length > 2) {
      const stem = clean.slice(0, -1);
      variants.add(`${stem}ed`);
      variants.add(`${stem}ing`);
      variants.add(`${stem}d`);
    }
    if (clean.endsWith("y") && clean.length > 2) {
      const stem = clean.slice(0, -1);
      variants.add(`${stem}ies`);
      variants.add(`${stem}ied`);
    }
    if (clean.endsWith("f") && clean.length > 2) {
      variants.add(`${clean.slice(0, -1)}ves`);
    }
    if (clean.endsWith("fe") && clean.length > 3) {
      variants.add(`${clean.slice(0, -2)}ves`);
    }
    // Common doubled final consonant for short CVC words (e.g. stop -> stopped/stopping)
    if (/[bcdfghjklmnpqrstvwxyz]$/.test(clean) && clean.length >= 3) {
      const last = clean[clean.length - 1];
      variants.add(`${clean}${last}ed`);
      variants.add(`${clean}${last}ing`);
    }
  } else {
    variants.add(`${clean}s`);
  }

  return Array.from(variants).sort((a, b) => b.length - a.length);
}

function maskToken(matchedText: string, showFirstLetterHint: boolean): string {
  if (!showFirstLetterHint) return "____";
  const parts = matchedText.trim().split(/\s+/);
  if (parts.length <= 1) {
    const first = matchedText.trim().slice(0, 1);
    return first ? `${first}____` : "____";
  }
  return parts
    .map((p) => {
      const ch = p.slice(0, 1);
      return ch ? `${ch}____` : "____";
    })
    .join(" ");
}

/**
 * Masks the target word (or its lemma / common inflections) in a context sentence
 * for active cloze recall.
 */
export function buildClozeSentence(
  sentence: string,
  targetWord: string,
  lemma?: string,
  showFirstLetterHint = false
): ClozeResult {
  const cleanSentence = sentence.trim();
  const candidates = new Set<string>();
  for (const v of buildInflectionVariants(targetWord)) candidates.add(v);
  if (lemma && lemma.trim().toLowerCase() !== targetWord.trim().toLowerCase()) {
    for (const v of buildInflectionVariants(lemma)) candidates.add(v);
  }

  const sorted = Array.from(candidates).sort((a, b) => b.length - a.length);
  if (!cleanSentence || sorted.length === 0) {
    return { masked: cleanSentence, matched: false, answer: targetWord };
  }

  const pattern = sorted.map((c) => escapeRegExp(c)).join("|");
  const regex = new RegExp(`(?<![A-Za-z])(?:${pattern})(?![A-Za-z])`, "gi");

  let matched = false;
  let firstAnswer = targetWord;
  const masked = cleanSentence.replace(regex, (m) => {
    if (!matched) {
      matched = true;
      firstAnswer = m;
    }
    return maskToken(m, showFirstLetterHint);
  });

  return { masked, matched, answer: firstAnswer };
}

export type ClozeCheckStatus = "exact" | "close" | "wrong";

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

/**
 * Evaluates a typed Cloze spelling response against the exact sentence form, base word,
 * and lemma, allowing small typo tolerance ("close") so genuine recall isn't penalized.
 */
export function checkClozeAnswer(
  rawInput: string,
  expectedAnswer: string,
  cardWord: string,
  cardLemma?: string
): ClozeCheckStatus {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const input = norm(rawInput);
  if (!input) return "wrong";

  const targets = Array.from(
    new Set([expectedAnswer, cardWord, cardLemma || ""].map(norm).filter(Boolean))
  );
  if (targets.includes(input)) return "exact";

  for (const t of targets) {
    const maxDist = t.length >= 8 ? 2 : t.length >= 4 ? 1 : 0;
    if (maxDist > 0 && levenshteinDistance(input, t) <= maxDist) {
      return "close";
    }
  }
  return "wrong";
}

export interface RelatedDocumentMatch {
  doc: DocumentItem;
  score: number;
  sharedWords: string[];
  sharedConcepts: string[];
  sharedTags: string[];
  sameCategory: boolean;
  category: string;
  reason: string;
}

/**
 * Computes knowledge-graph links between the active document and other documents
 * in the library using shared highlighted vocab lemmas, shared concepts, shared tags,
 * and shared domain category.
 */
export function findRelatedDocuments(opts: {
  activeDoc: DocumentItem;
  documents: DocumentItem[];
  highlights: HighlightItem[];
  concepts?: ConceptCard[];
  limit?: number;
}): RelatedDocumentMatch[] {
  const { activeDoc, documents, highlights, concepts = [], limit = 3 } = opts;

  const wordsByDoc = new Map<string, Set<string>>();
  for (const h of highlights) {
    if (h.type !== "word") continue;
    const key = (h.lemma || h.selectedText || "").trim().toLowerCase();
    if (!key) continue;
    let set = wordsByDoc.get(h.documentId);
    if (!set) {
      set = new Set<string>();
      wordsByDoc.set(h.documentId, set);
    }
    set.add(key);
  }

  const conceptsByDoc = new Map<string, Set<string>>();
  for (const c of concepts) {
    if (!c.documentId) continue;
    let set = conceptsByDoc.get(c.documentId);
    if (!set) {
      set = new Set<string>();
      conceptsByDoc.set(c.documentId, set);
    }
    if (c.title.trim()) set.add(c.title.trim().toLowerCase());
    if (c.englishTerm?.trim()) set.add(c.englishTerm.trim().toLowerCase());
    for (const rw of c.relatedWords ?? []) {
      if (rw.trim()) set.add(rw.trim().toLowerCase());
    }
  }

  const activeWords = wordsByDoc.get(activeDoc.id) ?? new Set<string>();
  const activeConcepts = conceptsByDoc.get(activeDoc.id) ?? new Set<string>();
  const activeTags = new Set(
    (activeDoc.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
  );
  const activeCategory = getDocCategory(activeDoc);

  const matches: RelatedDocumentMatch[] = [];

  for (const doc of documents) {
    if (doc.id === activeDoc.id) continue;

    const docWords = wordsByDoc.get(doc.id) ?? new Set<string>();
    const sharedWords: string[] = [];
    for (const w of docWords) {
      if (activeWords.has(w)) sharedWords.push(w);
    }

    const docConcepts = conceptsByDoc.get(doc.id) ?? new Set<string>();
    const sharedConcepts: string[] = [];
    for (const c of docConcepts) {
      if (activeConcepts.has(c) || activeWords.has(c)) {
        sharedConcepts.push(c);
      }
    }

    const sharedTags: string[] = [];
    for (const t of doc.tags ?? []) {
      const low = t.trim().toLowerCase();
      if (low && activeTags.has(low)) sharedTags.push(t.trim());
    }

    const docCategory = getDocCategory(doc);
    const sameCategory =
      Boolean(activeCategory) &&
      activeCategory !== "其他" &&
      docCategory === activeCategory;

    const score =
      sharedWords.length * 3 +
      sharedConcepts.length * 3 +
      sharedTags.length * 2 +
      (sameCategory ? 1.5 : 0);

    if (score <= 0) continue;

    const reasonParts: string[] = [];
    if (sharedWords.length > 0) {
      reasonParts.push(`共现 ${sharedWords.length} 个生词`);
    }
    if (sharedConcepts.length > 0) {
      reasonParts.push(`关联 ${sharedConcepts.length} 个概念`);
    }
    if (sharedTags.length > 0) {
      reasonParts.push(`同标签 #${sharedTags[0]}`);
    } else if (sameCategory) {
      reasonParts.push(`同领域 · ${docCategory}`);
    }

    matches.push({
      doc,
      score,
      sharedWords: sharedWords.slice(0, 4),
      sharedConcepts: sharedConcepts.slice(0, 3),
      sharedTags: sharedTags.slice(0, 3),
      sameCategory,
      category: docCategory,
      reason: reasonParts.join(" · "),
    });
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.doc.updatedAt || b.doc.createdAt).localeCompare(
      a.doc.updatedAt || a.doc.createdAt
    );
  });

  return matches.slice(0, limit);
}

export type DailyResurfaceItem =
  | {
      kind: "sentence";
      id: string;
      highlight: HighlightItem;
      docTitle: string;
      priority: number;
    }
  | {
      kind: "concept";
      id: string;
      concept: ConceptCard;
      docTitle?: string;
      priority: number;
    };

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically picks a Readwise-style daily resurface set of annotated
 * sentences and concept cards, rotating cleanly when `seedOffset` increments.
 */
export function pickDailyResurfaceItems(
  state: Pick<KnowledgeState, "documents" | "highlights" | "concepts">,
  dateKey?: string,
  seedOffset = 0,
  limit = 4
): DailyResurfaceItem[] {
  const effectiveDate = dateKey || new Date().toISOString().slice(0, 10);
  const docTitleMap = new Map<string, string>();
  for (const d of state.documents) {
    docTitleMap.set(d.id, d.title);
  }

  const sentencePool: DailyResurfaceItem[] = [];
  for (const h of state.highlights) {
    if (h.type !== "sentence") continue;
    if (!h.selectedText.trim()) continue;
    const priority =
      (h.userNote?.trim() ? 3 : 0) +
      (h.explainNote?.trim() ? 2 : 0) +
      (h.translation?.trim() || h.grammarNote?.trim() ? 1 : 0);
    sentencePool.push({
      kind: "sentence",
      id: `hl:${h.id}`,
      highlight: h,
      docTitle: docTitleMap.get(h.documentId) ?? "未知文章",
      priority,
    });
  }

  const conceptPool: DailyResurfaceItem[] = [];
  for (const c of state.concepts) {
    if (!c.title.trim()) continue;
    const priority =
      (c.summary?.trim() ? 2 : 0) +
      (c.example?.trim() ? 1 : 0) +
      ((c.relatedWords?.length ?? 0) > 0 ? 1 : 0);
    conceptPool.push({
      kind: "concept",
      id: `concept:${c.id}`,
      concept: c,
      docTitle: c.documentId ? docTitleMap.get(c.documentId) : undefined,
      priority,
    });
  }

  const allPool = [...sentencePool, ...conceptPool];
  if (allPool.length === 0) return [];

  // Deterministic seeded score that respects priority while allowing rotation across batches
  const scoreItem = (item: DailyResurfaceItem) => {
    const h = hashString(`${effectiveDate}:${seedOffset}:${item.id}`);
    // Keep priority meaningful on the first batch, and rotate smoothly on subsequent clicks
    const priorityBoost = seedOffset === 0 ? item.priority * 0.22 : item.priority * 0.08;
    return (h % 1000) / 1000 + priorityBoost;
  };

  const sortedSentences = [...sentencePool].sort((a, b) => scoreItem(b) - scoreItem(a));
  const sortedConcepts = [...conceptPool].sort((a, b) => scoreItem(b) - scoreItem(a));

  // Aim for a balanced mix when both pools exist
  const picked: DailyResurfaceItem[] = [];
  const seen = new Set<string>();
  let si = 0;
  let ci = 0;

  while (picked.length < limit && (si < sortedSentences.length || ci < sortedConcepts.length)) {
    if (si < sortedSentences.length) {
      const item = sortedSentences[si++];
      if (!seen.has(item.id)) {
        seen.add(item.id);
        picked.push(item);
      }
    }
    if (picked.length >= limit) break;
    if (ci < sortedConcepts.length) {
      const item = sortedConcepts[ci++];
      if (!seen.has(item.id)) {
        seen.add(item.id);
        picked.push(item);
      }
    }
  }

  return picked;
}

/**
 * Shared index mapping each document ID to its highlighted vocab lemmas and
 * per-lemma occurrence counts across the library. Reused by VocabView & ReviewView.
 */
export function buildDocVocabIndex(highlights: HighlightItem[]): {
  byDoc: Map<string, Set<string>>;
  freq: Map<string, number>;
} {
  const byDoc = new Map<string, Set<string>>();
  const freq = new Map<string, number>();
  for (const h of highlights) {
    if (h.type !== "word") continue;
    const key = (h.lemma || h.selectedText || "").trim().toLowerCase();
    if (!key) continue;
    freq.set(key, (freq.get(key) || 0) + 1);
    let set = byDoc.get(h.documentId);
    if (!set) {
      set = new Set<string>();
      byDoc.set(h.documentId, set);
    }
    set.add(key);
  }
  return { byDoc, freq };
}

/**
 * Finds saved VocabCards (single words with inflections or multi-word phrases)
 * that appear inside a given sentence. Powers the bidirectional Sentence <-> Vocab graph.
 */
export function findVocabInSentence(
  sentence: string,
  vocabCards: VocabCard[],
  limit = 6
): VocabCard[] {
  const clean = sentence.trim();
  if (!clean || vocabCards.length === 0) return [];
  const lower = clean.toLowerCase();
  const tokens = new Set<string>(lower.match(/[a-z][a-z'-]*/g) || []);

  const matched: VocabCard[] = [];
  const seenLemma = new Set<string>();

  for (const card of vocabCards) {
    const lemmaKey = (card.lemma || card.word).trim().toLowerCase();
    if (!lemmaKey || seenLemma.has(lemmaKey)) continue;

    const wordLow = card.word.trim().toLowerCase();
    const isPhrase = /\s/.test(wordLow) || /\s/.test(lemmaKey);
    let hit = false;

    if (isPhrase) {
      const targets = wordLow === lemmaKey ? [wordLow] : [wordLow, lemmaKey];
      for (const t of targets) {
        if (!t || !lower.includes(t)) continue;
        const re = new RegExp(`(?<![A-Za-z])${escapeRegExp(t)}(?![A-Za-z])`, "i");
        if (re.test(clean)) {
          hit = true;
          break;
        }
      }
    } else {
      const variants = new Set<string>([
        ...buildInflectionVariants(wordLow),
        ...buildInflectionVariants(lemmaKey),
      ]);
      for (const v of variants) {
        if (tokens.has(v)) {
          hit = true;
          break;
        }
      }
    }

    if (hit) {
      seenLemma.add(lemmaKey);
      matched.push(card);
      if (matched.length >= limit) break;
    }
  }

  return matched;
}

export interface DocLearningVocabMatch {
  total: number;
  words: string[];
}

/**
 * Counts and previews active (non-mastered) learning vocab cards that appear in
 * a document's loaded paragraphs. Powers Library "以读代背" reinforcement badges.
 * Safely skips `bodyDeferred` or empty-paragraph documents without fetching.
 */
export function findLearningVocabInDoc(
  doc: Pick<DocumentItem, "paragraphs" | "bodyDeferred">,
  vocabCards: VocabCard[],
  previewLimit = 6
): DocLearningVocabMatch {
  if (doc.bodyDeferred || !doc.paragraphs?.length || vocabCards.length === 0) {
    return { total: 0, words: [] };
  }

  const learning = vocabCards.filter(
    (c) => c.status !== "mastered" && c.srsStage < 5
  );
  if (learning.length === 0) return { total: 0, words: [] };

  const sampleParts: string[] = [];
  let charBudget = 60_000;
  for (let i = 0; i < doc.paragraphs.length && i < 120 && charBudget > 0; i++) {
    const p = doc.paragraphs[i];
    if (!p || p.startsWith("[图片]") || p.startsWith("[代码块]")) continue;
    sampleParts.push(p);
    charBudget -= p.length;
  }
  if (sampleParts.length === 0) return { total: 0, words: [] };

  const joined = sampleParts.join("\n");
  const lower = joined.toLowerCase();
  const tokens = new Set<string>(lower.match(/[a-z][a-z'-]*/g) || []);
  if (tokens.size === 0) return { total: 0, words: [] };

  const words: string[] = [];
  let total = 0;
  const seenLemma = new Set<string>();

  for (const card of learning) {
    const lemmaKey = (card.lemma || card.word).trim().toLowerCase();
    if (!lemmaKey || seenLemma.has(lemmaKey)) continue;

    const wordLow = card.word.trim().toLowerCase();
    const isPhrase = /\s/.test(wordLow) || /\s/.test(lemmaKey);
    let hit = false;

    if (isPhrase) {
      const targets = wordLow === lemmaKey ? [wordLow] : [wordLow, lemmaKey];
      for (const t of targets) {
        if (!t || !lower.includes(t)) continue;
        const re = new RegExp(`(?<![A-Za-z])${escapeRegExp(t)}(?![A-Za-z])`, "i");
        if (re.test(joined)) {
          hit = true;
          break;
        }
      }
    } else {
      const variants = new Set<string>([
        ...buildInflectionVariants(wordLow),
        ...buildInflectionVariants(lemmaKey),
      ]);
      for (const v of variants) {
        if (tokens.has(v)) {
          hit = true;
          break;
        }
      }
    }

    if (hit) {
      seenLemma.add(lemmaKey);
      total += 1;
      if (words.length < previewLimit) {
        words.push(card.word);
      }
    }
  }

  return { total, words };
}

export interface FrequentUnsavedLookup {
  lemma: string;
  count: number;
  latest: LookupHistoryItem;
}

/**
 * Surfaces high-frequency looked-up words (looked up >= minCount times) that have not
 * yet been added to the user's vocabulary book, turning passive lookup logs into active capture.
 */
export function findFrequentUnsavedLookups(
  lookupHistory: LookupHistoryItem[],
  vocabCards: VocabCard[],
  minCount = 2,
  limit = 8
): FrequentUnsavedLookup[] {
  const savedSet = new Set<string>();
  for (const v of vocabCards) {
    if (v.lemma?.trim()) savedSet.add(v.lemma.trim().toLowerCase());
    if (v.word?.trim()) savedSet.add(v.word.trim().toLowerCase());
  }

  const buckets = new Map<string, { count: number; latest: LookupHistoryItem }>();
  for (const item of lookupHistory) {
    if (item.mode !== "word") continue;
    const key = (item.lemma || item.selectedText || "").trim().toLowerCase();
    if (!key || savedSet.has(key)) continue;
    const prev = buckets.get(key);
    if (!prev) {
      buckets.set(key, { count: 1, latest: item });
    } else {
      prev.count += 1;
      if (item.createdAt > prev.latest.createdAt) {
        prev.latest = item;
      }
    }
  }

  return Array.from(buckets.entries())
    .filter(([, b]) => b.count >= minCount)
    .sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      return b[1].latest.createdAt.localeCompare(a[1].latest.createdAt);
    })
    .slice(0, limit)
    .map(([lemma, b]) => ({
      lemma,
      count: b.count,
      latest: b.latest,
    }));
}
