import { normalizeVocabLemma } from "./oxford-ui";

export type VocabEntryKind = "word" | "phrase";

export interface VocabKindLike {
  word: string;
  lemma?: string;
  pos?: string;
}

export interface PopupSaveLike {
  mode: "word" | "sentence";
  sourceTab: "dict" | "ai" | "explain";
  activeCardTab: "word" | "phrase";
  selectedText: string;
  result?: {
    lemma?: string;
    phrase?: string | null;
  };
}

export interface PopupSaveTarget {
  kind: VocabEntryKind;
  text: string;
  lemma: string;
  /** True only when saving the AI-extracted contextual phrase pill (not a raw selected text). */
  usePhrase: boolean;
}

/**
 * Determines whether a saved vocab card represents a multi-word phrase or a single word.
 * Compatible with existing saved cards without any database schema changes.
 */
export function isPhraseEntry(entry: VocabKindLike): boolean {
  const pos = (entry.pos || "").trim().toLowerCase();
  if (pos === "phrase." || pos === "phrase") return true;
  return /\s/.test(entry.word.trim());
}

export function getVocabEntryKind(entry: VocabKindLike): VocabEntryKind {
  return isPhraseEntry(entry) ? "phrase" : "word";
}

/**
 * True ONLY when the user is actively viewing the AI 语境 tab AND has the phrase pill selected.
 * Prevents a background AI phrase from hijacking saves on the 词典 or 讲解 tabs.
 */
export function isViewingPhraseInPopup(popup: PopupSaveLike | null | undefined): boolean {
  if (!popup) return false;
  return (
    popup.mode === "word" &&
    popup.sourceTab === "ai" &&
    popup.activeCardTab === "phrase" &&
    Boolean(popup.result?.phrase?.trim())
  );
}

/**
 * Single source of truth for what clicking the save button in ReaderPopover will save,
 * shared by ReaderView (handleSaveAsWord + popupAlreadyInVocab) and ReaderPopover (footer label).
 */
export function resolvePopupSaveTarget(
  popup: PopupSaveLike,
  matchedDictWord?: string
): PopupSaveTarget {
  const usePhrase = isViewingPhraseInPopup(popup);
  const text = usePhrase
    ? popup.result!.phrase!.trim()
    : popup.selectedText.trim();
  const kind: VocabEntryKind = usePhrase || /\s/.test(text) ? "phrase" : "word";
  const lemma = normalizeVocabLemma(
    kind === "phrase"
      ? text
      : popup.result?.lemma || matchedDictWord || text
  );
  return { kind, text, lemma, usePhrase };
}

function normalizeTextForMatch(raw: string): string {
  return raw
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractAlphaTokens(raw: string): string[] {
  return normalizeTextForMatch(raw)
    .split(/[^a-z0-9']+/)
    .filter((t) => t.length > 0);
}

/**
 * Validates that an AI-returned contextual `phrase` actually occurs verbatim in `contextSentence`,
 * contains at least 2 words, differs from `selectedText`, and relates to `selectedText`.
 * Prevents hallucinated associations (e.g. "lean startup" when the sentence says "lean 10-person unicorn").
 */
export function sanitizeContextualPhrase(
  phrase: unknown,
  contextSentence: string,
  selectedText: string
): string | null {
  if (typeof phrase !== "string") return null;
  const cleaned = phrase
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’.,;:!?]+$/g, "")
    .replace(/\s+/g, " ");
  if (!cleaned) return null;

  const phraseTokens = extractAlphaTokens(cleaned);
  if (phraseTokens.length < 2) return null;

  const normPhrase = normalizeTextForMatch(cleaned);
  const normSelected = normalizeTextForMatch(selectedText);
  if (!normPhrase || normPhrase === normSelected) return null;

  const normSentence = normalizeTextForMatch(contextSentence);
  if (!normSentence) return null;

  // Must occur as a contiguous span bounded by non-word characters in contextSentence.
  const pattern = new RegExp(
    `(?:^|[^a-z0-9'])${escapeRegExp(normPhrase)}(?=$|[^a-z0-9'])`,
    "i"
  );
  if (!pattern.test(normSentence)) return null;

  // Must overlap with at least one meaningful token (or shared 3+ char stem) of selectedText.
  const selectedTokens = extractAlphaTokens(selectedText);
  if (selectedTokens.length > 0) {
    const overlaps = selectedTokens.some((st) =>
      phraseTokens.some((pt) => {
        if (pt === st) return true;
        if (st.length >= 3 && pt.length >= 3) {
          return pt.startsWith(st.slice(0, Math.min(st.length, 4))) ||
            st.startsWith(pt.slice(0, Math.min(pt.length, 4)));
        }
        return false;
      })
    );
    if (!overlaps) return null;
  }

  return cleaned;
}
