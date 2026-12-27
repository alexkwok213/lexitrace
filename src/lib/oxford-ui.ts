import type { OxfordEntry } from "./hkoup";
import type { LocalDictResult } from "./local-dictionary";

export const OXFORD_EDITION_LABELS: Record<string, { short: string; full: string }> = {
  OALD10: { short: "高阶10", full: "牛津高阶 · 第 10 版" },
  OALD9: { short: "高阶9", full: "牛津高阶 · 第 9 版" },
  OALD8: { short: "高阶8", full: "牛津高阶 · 第 8 版" },
  OAD: { short: "美式", full: "牛津美式英语" },
  OBED: { short: "商务", full: "牛津商务英语" },
  OCD: { short: "搭配", full: "牛津英语搭配" },
  OID: { short: "习语", full: "牛津英语习语" },
  OLT: { short: "同义词", full: "牛津英语同义词" },
  OPVD: { short: "短语", full: "牛津短语动词" },
};

export function normalizeVocabLemma(raw: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/[’]/g, "'");
  const stripped = trimmed.replace(
    /^[\s"'“”‘’()[\]{},;:!?]+|[\s"'“”‘’()[\]{},;:!?]+$/g,
    ""
  );
  return stripped || trimmed;
}

export function oxfordMediaUrl(key: string): string {
  return "/api/dictionary?asset=" + encodeURIComponent(key);
}

export function oxfordAudioAccent(key: string): "美" | "英" | "" {
  if (/_uss?_/.test(key)) return "美";
  if (/_(gb|br)s?_/.test(key)) return "英";
  return "";
}

export function pickOxfordAccentAudio(audioKeys: string[] | undefined): {
  uk?: string;
  us?: string;
  fallback?: string;
} {
  if (!Array.isArray(audioKeys) || audioKeys.length === 0) return {};
  let uk: string | undefined;
  let us: string | undefined;
  for (const key of audioKeys) {
    const accent = oxfordAudioAccent(key);
    if (accent === "英" && !uk) uk = key;
    else if (accent === "美" && !us) us = key;
  }
  return { uk, us, fallback: audioKeys[0] };
}

export function resolveDefaultVocabDetailTab(
  isPhrase: boolean,
  hasDictEntry: boolean,
  hasOccurrences: boolean
): "dict" | "context" {
  if (isPhrase && !hasDictEntry && hasOccurrences) return "context";
  return "dict";
}

/**
 * Keeps OALD10 as the sole Oxford Advanced Learner's tab when available,
 * hiding redundant legacy OALD8/OALD9 pills while preserving them as fallback
 * if a headword only exists in an older edition (or is currently active).
 */
export function getVisibleOxfordEditions(
  editions: string[],
  activeEdition?: string
): string[] {
  const hasOald10 = editions.includes("OALD10");
  if (!hasOald10) return editions;
  return editions.filter(
    (ed) =>
      (ed !== "OALD8" && ed !== "OALD9") || ed === activeEdition
  );
}

export interface GroupedSenseBlock {
  label: string;
  items: { index: number; sense: OxfordEntry["senses"][number] }[];
}

export function groupSensesByLabel(senses: OxfordEntry["senses"]): GroupedSenseBlock[] {
  const groups: GroupedSenseBlock[] = [];
  senses.forEach((sense, idx) => {
    const label = (sense.label || "").trim();
    const last = groups[groups.length - 1];
    if (last && last.label.toLowerCase() === label.toLowerCase()) {
      last.items.push({ index: idx + 1, sense });
    } else {
      groups.push({ label, items: [{ index: idx + 1, sense }] });
    }
  });
  return groups;
}

export function extractOxfordVocabFields(
  oxford: OxfordEntry | null | undefined,
  builtin: LocalDictResult | null | undefined,
  fallbackWord: string
): { matchedWord: string; meaning: string; phonetic?: string; pos?: string } {
  const matchedWord = oxford?.word || builtin?.matchedWord || fallbackWord;
  let meaning = "";

  if (oxford && oxford.senses.length > 0) {
    const zhList = oxford.senses
      .map((s) => s.zh.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (zhList.length > 0) {
      meaning = zhList.join("；");
    } else {
      const enList = oxford.senses
        .map((s) => s.en.trim())
        .filter(Boolean)
        .slice(0, 2);
      meaning = enList.join("; ");
    }
  }

  if (!meaning && builtin) {
    if (builtin.chineseMeanings && builtin.chineseMeanings.length > 0) {
      meaning = builtin.chineseMeanings.slice(0, 2).join("；");
    } else if (builtin.senses && builtin.senses.length > 0) {
      meaning = builtin.senses[0].definition || "";
    } else if (builtin.englishDefinitions && builtin.englishDefinitions.length > 0) {
      meaning = builtin.englishDefinitions[0] || "";
    }
  }

  const phonetic =
    oxford?.brPhonetic ||
    oxford?.amPhonetic ||
    builtin?.brPhonetic ||
    builtin?.amPhonetic ||
    undefined;

  const pos = oxford?.posSummary || builtin?.posSummary || undefined;

  return { matchedWord, meaning, phonetic, pos };
}
