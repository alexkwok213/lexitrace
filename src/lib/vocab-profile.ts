import {
  generateLookupCandidates,
  loadBuiltinECDICT,
  type ECDICTBundle,
} from "./local-dictionary";

interface DictBandTotals {
  oxford3000: number;
  cet4: number;
  cet6: number;
  ky: number;
  ielts: number;
  toefl: number;
  gre: number;
  collinsByStar: Record<number, number>;
}

let cachedBandTotals: DictBandTotals | null = null;

function getDictBandTotals(bundle: ECDICTBundle): DictBandTotals {
  if (cachedBandTotals) return cachedBandTotals;
  const totals: DictBandTotals = {
    oxford3000: 0,
    cet4: 0,
    cet6: 0,
    ky: 0,
    ielts: 0,
    toefl: 0,
    gre: 0,
    collinsByStar: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
  for (const entry of Object.values(bundle.entries)) {
    const collins = entry[3] || 0;
    const oxford = entry[4] || 0;
    const tagStr = entry[5] || "";
    if (collins >= 1 && collins <= 5) {
      totals.collinsByStar[collins] = (totals.collinsByStar[collins] || 0) + 1;
    }
    if (oxford === 1) totals.oxford3000++;
    if (tagStr) {
      const tags = tagStr.split(/\s+/);
      if (tags.includes("cet4")) totals.cet4++;
      if (tags.includes("cet6")) totals.cet6++;
      if (tags.includes("ky")) totals.ky++;
      if (tags.includes("ielts")) totals.ielts++;
      if (tags.includes("toefl")) totals.toefl++;
      if (tags.includes("gre")) totals.gre++;
    }
  }
  cachedBandTotals = totals;
  return totals;
}

const VALID_WORD_RE = /^[a-z][a-z'-]{1,28}$/;

function resolveEcdictHeadword(bundle: ECDICTBundle, raw: string): string | null {
  const low = raw.trim().toLowerCase();
  if (!VALID_WORD_RE.test(low)) return null;
  if (bundle.entries[low]) return low;
  if (bundle.forms[low] && bundle.entries[bundle.forms[low]]) {
    return bundle.forms[low];
  }
  if (low.length <= 24) {
    for (const cand of generateLookupCandidates(low)) {
      const c = cand.toLowerCase();
      if (bundle.entries[c]) return c;
      if (bundle.forms[c] && bundle.entries[bundle.forms[c]]) return bundle.forms[c];
    }
  }
  return null;
}

export interface VocabProfileEvalResult {
  available: boolean;
  estimatedVocab: {
    point: number;
    min: number;
    max: number;
    directKnown: number;
    confidence: "low" | "medium" | "high";
    basisNote: string;
  };
  bands: Array<{
    id: "oxford3000" | "cet4" | "cet6" | "ky" | "ielts" | "toefl" | "gre";
    label: string;
    shortLabel: string;
    total: number;
    mastered: number;
    learning: number;
    explicitMastered: number;
    masteredPercent: number;
    coveragePercent: number;
    vocabWords: string[];
  }>;
}

// Conservative Bayesian prior per Collins star tier (higher star = more common word)
// Prevents small zero-lookup samples (e.g. scrolling 1 article) from inflating to 100% mastery.
const COLLINS_PRIOR: Record<number, { alpha: number; beta: number; fullWeightAt: number }> = {
  5: { alpha: 8, beta: 4, fullWeightAt: 90 },
  4: { alpha: 6, beta: 6, fullWeightAt: 120 },
  3: { alpha: 4, beta: 10, fullWeightAt: 160 },
  2: { alpha: 2, beta: 14, fullWeightAt: 220 },
  1: { alpha: 1, beta: 18, fullWeightAt: 280 },
};

export function evaluateVocabProfile(input: {
  masteredWords: string[];
  learningWords: string[];
  encounteredWords: string[];
  totalWordsRead?: number;
}): VocabProfileEvalResult {
  const bundle = loadBuiltinECDICT();
  if (!bundle) {
    return {
      available: false,
      estimatedVocab: {
        point: 0,
        min: 0,
        max: 0,
        directKnown: 0,
        confidence: "low",
        basisNote: "离线词典未就绪",
      },
      bands: [],
    };
  }

  const totals = getDictBandTotals(bundle);
  const explicitMasteredSet = new Set<string>();
  const learningSet = new Set<string>();
  const passiveReadSet = new Set<string>();
  const vocabKeysByHead = new Map<string, Set<string>>();

  const recordVocabKey = (head: string, raw: string) => {
    let set = vocabKeysByHead.get(head);
    if (!set) {
      set = new Set<string>();
      vocabKeysByHead.set(head, set);
    }
    set.add(head);
    const low = raw.trim().toLowerCase();
    if (low) set.add(low);
  };

  for (const w of input.masteredWords.slice(0, 8000)) {
    const head = resolveEcdictHeadword(bundle, w);
    if (head) {
      explicitMasteredSet.add(head);
      recordVocabKey(head, w);
    }
  }
  for (const w of input.learningWords.slice(0, 8000)) {
    const head = resolveEcdictHeadword(bundle, w);
    if (head) {
      recordVocabKey(head, w);
      if (!explicitMasteredSet.has(head)) learningSet.add(head);
    }
  }
  for (const w of input.encounteredWords.slice(0, 12000)) {
    const head = resolveEcdictHeadword(bundle, w);
    if (head && !explicitMasteredSet.has(head) && !learningSet.has(head)) {
      passiveReadSet.add(head);
    }
  }

  const knownSet = new Set<string>([...explicitMasteredSet, ...passiveReadSet]);

  const bandDefs: Array<{
    id: "oxford3000" | "cet4" | "cet6" | "ky" | "ielts" | "toefl" | "gre";
    label: string;
    shortLabel: string;
  }> = [
    { id: "oxford3000", label: "Oxford 3000 核心词", shortLabel: "Oxford 3000" },
    { id: "cet4", label: "大学英语四级", shortLabel: "CET-4" },
    { id: "cet6", label: "大学英语六级", shortLabel: "CET-6" },
    { id: "ky", label: "考研核心词汇", shortLabel: "考研" },
    { id: "ielts", label: "雅思 IELTS", shortLabel: "IELTS" },
    { id: "toefl", label: "托福 TOEFL", shortLabel: "TOEFL" },
    { id: "gre", label: "GRE 进阶词汇", shortLabel: "GRE" },
  ];

  const counters: Record<
    string,
    { mastered: number; learning: number; explicitMastered: number; vocabWords: Set<string> }
  > = {};
  for (const b of bandDefs) {
    counters[b.id] = { mastered: 0, learning: 0, explicitMastered: 0, vocabWords: new Set<string>() };
  }

  const knownCollins: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const learningCollins: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  const tally = (head: string, kind: "explicit" | "passive" | "learning") => {
    const entry = bundle.entries[head];
    if (!entry) return;
    const collins = entry[3] || 0;
    const oxford = entry[4] || 0;
    const tagStr = entry[5] || "";
    const tags = tagStr ? tagStr.split(/\s+/) : [];

    if (collins >= 1 && collins <= 5) {
      if (kind === "learning") learningCollins[collins]++;
      else knownCollins[collins]++;
    }

    const hitIds: string[] = [];
    if (oxford === 1) hitIds.push("oxford3000");
    for (const id of ["cet4", "cet6", "ky", "ielts", "toefl", "gre"] as const) {
      if (tags.includes(id)) hitIds.push(id);
    }
    const matchedVocabKeys = kind === "passive" ? null : vocabKeysByHead.get(head);
    for (const id of hitIds) {
      if (kind === "learning") counters[id].learning++;
      else {
        counters[id].mastered++;
        if (kind === "explicit") counters[id].explicitMastered++;
      }
      if (matchedVocabKeys) {
        for (const k of matchedVocabKeys) counters[id].vocabWords.add(k);
      }
    }
  };

  for (const h of explicitMasteredSet) tally(h, "explicit");
  for (const h of passiveReadSet) tally(h, "passive");
  for (const h of learningSet) tally(h, "learning");

  const bands = bandDefs.map((b) => {
    const total = Math.max(1, totals[b.id]);
    const c = counters[b.id];
    const masteredPercent = Math.min(100, Math.round((c.mastered / total) * 1000) / 10);
    const coveragePercent = Math.min(
      100,
      Math.round(((c.mastered + c.learning) / total) * 1000) / 10
    );
    return {
      id: b.id,
      label: b.label,
      shortLabel: b.shortLabel,
      total,
      mastered: c.mastered,
      learning: c.learning,
      explicitMastered: c.explicitMastered,
      masteredPercent,
      coveragePercent,
      vocabWords: Array.from(c.vocabWords),
    };
  });

  const directKnown = knownSet.size;
  const totalWordsRead = Math.max(0, input.totalWordsRead || 0);
  const hasEnoughSample = directKnown >= 250 && totalWordsRead >= 1500;
  let estimatedPoint = directKnown;
  let confidence: "low" | "medium" | "high" = "low";
  let basisNote = "基于生词本与已读原文实时统计，读得越多越准确";

  if (hasEnoughSample) {
    let projected = 0;
    for (let star = 5; star >= 1; star--) {
      const knownInStar = knownCollins[star] || 0;
      const seenInStar = knownInStar + (learningCollins[star] || 0);
      const tierTotal = totals.collinsByStar[star] || 0;
      const prior = COLLINS_PRIOR[star];
      if (seenInStar >= 10 && tierTotal > 0) {
        // Bayesian-smoothed recognition rate avoids 100% inflation on tiny zero-lookup samples
        const smoothedRate = (knownInStar + prior.alpha) / (seenInStar + prior.alpha + prior.beta);
        const sampleWeight = Math.min(1, seenInStar / prior.fullWeightAt);
        const tierEstimate =
          knownInStar + (tierTotal * smoothedRate - knownInStar) * sampleWeight * 0.78;
        projected += Math.max(knownInStar, tierEstimate);
      } else {
        projected += knownInStar;
      }
    }
    const collinsKnownTotal =
      knownCollins[1] + knownCollins[2] + knownCollins[3] + knownCollins[4] + knownCollins[5];
    const extraKnown = Math.max(0, directKnown - collinsKnownTotal);
    estimatedPoint = Math.round((projected + extraKnown) / 50) * 50;
    estimatedPoint = Math.max(directKnown, Math.min(22000, estimatedPoint));

    if (directKnown >= 1500 && totalWordsRead >= 20000) {
      confidence = "high";
      basisNote = `基于已识别的 ${directKnown.toLocaleString()} 个词元与柯林斯词频贝叶斯分层推算`;
    } else if (directKnown >= 600 && totalWordsRead >= 6000) {
      confidence = "medium";
      basisNote = `基于已识别的 ${directKnown.toLocaleString()} 个词元推算，继续精读会更精准`;
    } else {
      confidence = "low";
      basisNote = `当前样本 ${directKnown.toLocaleString()} 个词元，多读几篇文章后估算更稳`;
    }
  } else if (directKnown > 0) {
    const remainingWords = Math.max(0, 1500 - totalWordsRead);
    basisNote =
      remainingWords > 0
        ? `已直接识别 ${directKnown} 个词元，再精读约 ${remainingWords.toLocaleString()} 词即可解锁词汇量推算`
        : `已直接识别 ${directKnown} 个词元，识别满 250 个不同词元后自动解锁词汇量推算`;
  } else {
    basisNote = "开始精读第一篇英文文章后，将自动评估你的词汇量与考试词表覆盖度";
  }

  const spread = confidence === "high" ? 0.08 : confidence === "medium" ? 0.14 : 0.18;
  const min = hasEnoughSample
    ? Math.max(directKnown, Math.round((estimatedPoint * (1 - spread)) / 50) * 50)
    : directKnown;
  const max = hasEnoughSample
    ? Math.round((estimatedPoint * (1 + spread)) / 50) * 50
    : directKnown;

  return {
    available: true,
    estimatedVocab: {
      point: estimatedPoint,
      min,
      max,
      directKnown,
      confidence,
      basisNote,
    },
    bands,
  };
}
