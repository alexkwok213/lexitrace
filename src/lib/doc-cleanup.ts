import { formatImageParagraph, parseImageParagraph } from "./media-blocks";
import {
  extractPublishedDateFromParagraphs,
  extractPublishedDateFromUrl,
} from "./publish-date";
import { countEnglishWordsInParagraphs } from "./reader-stats";
import { findTrailingBoilerplateCutIndex, pruneMetaIndicesFrom } from "./web-tail-cleanup";
import type { DocumentItem, DocumentMeta, KnowledgeState, ReadingProgress } from "./types";

/**
 * Increment whenever a new safe, index-preserving post-import cleanup rule is added.
 * Existing documents are scanned automatically on load once per version, and only
 * documents with actual safe cleanups are mutated and synced back to cloud.
 */
export const CONTENT_CLEANUP_VERSION = 2;

export interface DocumentCleanupResult {
  state: KnowledgeState;
  cleanedDocCount: number;
  trimmedParagraphCount: number;
  cleanedImageCount: number;
  backfilledDateCount: number;
}

function isWebOrHtmlArticle(doc: DocumentItem): boolean {
  if (doc.kind !== "article") return false;
  if (doc.meta?.contentType === "book" || doc.id.startsWith("doc-book-")) return false;
  return Boolean(doc.sourceUrl || doc.meta?.htmlFileName);
}

function isNonBookArticle(doc: DocumentItem): boolean {
  if (doc.kind !== "article") return false;
  return doc.meta?.contentType !== "book" && !doc.id.startsWith("doc-book-");
}

function hasProtectedUserDataAtOrAfter(
  doc: DocumentItem,
  cutAt: number,
  state: KnowledgeState
): boolean {
  for (const h of state.highlights) {
    if (h.documentId === doc.id && h.paragraphIndex >= cutAt) return true;
  }
  for (const l of state.lookupHistory) {
    if (l.documentId === doc.id && typeof l.paragraphIndex === "number" && l.paragraphIndex >= cutAt) {
      return true;
    }
  }
  for (const rev of doc.meta?.revisions || []) {
    for (const ch of rev.changes || []) {
      if (ch.index >= cutAt) return true;
    }
  }
  return false;
}

/**
 * Automatically applies safe, index-preserving cleanup rules to existing documents:
 * 1. Web/HTML articles: trims trailing non-body sections (Related articles, Posted in, 推荐阅读, etc.)
 *    only when no highlights, lookup history, or user edits reference the trimmed tail.
 * 2. All non-book articles (Web/HTML/Markdown): strips raw URL / filename / placeholder image captions
 *    in place without changing any paragraph index.
 *
 * Untouched documents are returned by exact reference so cloudDelta never writes unchanged rows.
 */
export function cleanupLegacyDocuments(
  state: KnowledgeState,
  nowIso = new Date().toISOString()
): DocumentCleanupResult {
  let cleanedDocCount = 0;
  let trimmedParagraphCount = 0;
  let cleanedImageCount = 0;
  let backfilledDateCount = 0;
  let nextDocs: DocumentItem[] | null = null;
  let nextProgress: Record<string, ReadingProgress> | null = null;

  for (let di = 0; di < state.documents.length; di++) {
    const doc = state.documents[di];
    if (doc.bodyDeferred || doc.paragraphs.length === 0) continue;
    if ((doc.meta?.cleanupVersion ?? 0) >= CONTENT_CLEANUP_VERSION) continue;
    if (doc.kind !== "article") continue;

    const isBook = !isNonBookArticle(doc);
    let cutAt = doc.paragraphs.length;
    if (isWebOrHtmlArticle(doc)) {
      const candidate = findTrailingBoilerplateCutIndex(doc.paragraphs);
      if (candidate < doc.paragraphs.length && !hasProtectedUserDataAtOrAfter(doc, candidate, state)) {
        cutAt = candidate;
      }
    }

    const trimmedHere = doc.paragraphs.length - cutAt;
    let imagesCleanedHere = 0;
    const baseSlice = trimmedHere > 0 ? doc.paragraphs.slice(0, cutAt) : doc.paragraphs;
    let updatedParagraphs: string[] | null = trimmedHere > 0 ? [...baseSlice] : null;

    if (!isBook) {
      for (let i = 0; i < baseSlice.length; i++) {
        const raw = baseSlice[i];
        const img = parseImageParagraph(raw);
        if (!img) continue;
        const formatted = formatImageParagraph(img.url, img.alt);
        if (formatted !== raw) {
          if (!updatedParagraphs) updatedParagraphs = [...baseSlice];
          updatedParagraphs[i] = formatted;
          imagesCleanedHere++;
        }
      }
    }

    let inferredPublishedAt: string | undefined;
    if (!doc.meta?.publishedAt) {
      const activeParas = updatedParagraphs ?? baseSlice;
      if (isWebOrHtmlArticle(doc)) {
        inferredPublishedAt =
          extractPublishedDateFromParagraphs(activeParas, { mode: "web" }) ||
          extractPublishedDateFromUrl(doc.sourceUrl);
      } else if (isBook) {
        inferredPublishedAt = extractPublishedDateFromParagraphs(activeParas.slice(0, 30), { mode: "pdf" });
      }
    }

    if (!updatedParagraphs && !inferredPublishedAt) continue;

    const finalParagraphs = updatedParagraphs ?? doc.paragraphs;
    const baseMeta: DocumentMeta = doc.meta ? { ...doc.meta } : {};
    const prunedMeta = trimmedHere > 0 ? pruneMetaIndicesFrom(baseMeta, cutAt) : baseMeta;
    prunedMeta.cleanupVersion = CONTENT_CLEANUP_VERSION;
    if (inferredPublishedAt) {
      prunedMeta.publishedAt = inferredPublishedAt;
      backfilledDateCount++;
    }
    if (updatedParagraphs && typeof prunedMeta.paragraphCount === "number") {
      prunedMeta.paragraphCount = finalParagraphs.length;
    }
    if (updatedParagraphs && typeof prunedMeta.wordCount === "number") {
      prunedMeta.wordCount = countEnglishWordsInParagraphs(finalParagraphs);
    }

    const updatedDoc: DocumentItem = {
      ...doc,
      paragraphs: finalParagraphs,
      meta: prunedMeta,
      updatedAt: nowIso,
    };

    if (!nextDocs) nextDocs = [...state.documents];
    nextDocs[di] = updatedDoc;

    if (trimmedHere > 0) {
      const prog = state.readingProgress[doc.id];
      const maxValidIdx = Math.max(0, finalParagraphs.length - 1);
      if (prog && (prog.lastParagraphIndex > maxValidIdx || prog.maxParagraphIndex > maxValidIdx)) {
        if (!nextProgress) nextProgress = { ...state.readingProgress };
        nextProgress[doc.id] = {
          ...prog,
          lastParagraphIndex: Math.min(prog.lastParagraphIndex, maxValidIdx),
          maxParagraphIndex: Math.min(prog.maxParagraphIndex, maxValidIdx),
        };
      }
    }

    cleanedDocCount++;
    trimmedParagraphCount += trimmedHere;
    cleanedImageCount += imagesCleanedHere;
  }

  if (!nextDocs) {
    return { state, cleanedDocCount: 0, trimmedParagraphCount: 0, cleanedImageCount: 0, backfilledDateCount: 0 };
  }

  return {
    state: {
      ...state,
      documents: nextDocs,
      readingProgress: nextProgress ?? state.readingProgress,
    },
    cleanedDocCount,
    trimmedParagraphCount,
    cleanedImageCount,
    backfilledDateCount,
  };
}
