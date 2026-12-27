import { CODE_BLOCK_PREFIX, IMAGE_BLOCK_PREFIX } from "./media-blocks";
import type { DocumentMeta } from "./types";

const TRAILING_BOILERPLATE_HEADING_RE =
  /^(?:related\s+(?:articles?|posts?|stories|reading|content|links?|topics?)|recommended(?:\s+(?:for\s+you|articles?|posts?|reading|stories))?|you\s+(?:may|might)\s+also\s+like|more\s+(?:stories|articles?|posts?|to\s+read)|read\s+next|up\s+next|next\s+read|keep\s+reading|continue\s+reading|popular\s+(?:posts?|articles?|stories)|trending\s+(?:now|stories|articles?)|latest\s+(?:posts?|articles?|stories)|leave\s+a\s+(?:comment|reply)|comments?(?:\s*\(\d+\))?|join\s+the\s+(?:discussion|conversation)|share\s+this(?:\s+(?:article|post|story))?|follow\s+us(?:\s+on)?|subscribe(?:\s+to\s+(?:our\s+)?newsletter)?|sign\s+up\s+for\s+(?:our\s+)?newsletter|相关(?:文章|阅读|推荐|内容|报道)|推荐阅读|延伸阅读|精彩推荐|往期推荐|猜你喜欢|更多(?:文章|阅读|推荐)|热门评论|全部评论|精选评论|评论区|发表评论|写评论|分享到|关注我们|订阅我们|版权声明)[:：]?$/i;

const TRAILING_MORE_FROM_RE = /^more\s+from\s+.{2,45}$/i;

const TRAILING_TAXONOMY_LABEL_RE =
  /^(?:posted\s+in|filed\s+under|tagged(?:\s+with)?|tags?|topics?|categories|category|分类|标签|文章标签|本文标签)[:：]?$/i;

function stripHeadingMark(para: string): string {
  return para.replace(/^#{1,2}\s+/, "").trim();
}

function looksLikeCardStream(tail: string[]): boolean {
  if (tail.length === 0) return false;
  let cardSignals = 0;
  for (const item of tail.slice(0, 12)) {
    if (
      item.startsWith(IMAGE_BLOCK_PREFIX) ||
      /^#{1,2}\s+/.test(item) ||
      /\b\d+[- ]?min(?:ute)?\s+read\b/i.test(item) ||
      /^by\s+[A-Z]/i.test(item)
    ) {
      cardSignals++;
    }
  }
  return cardSignals >= 2;
}

function effectiveTextLength(text: string): number {
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  return text.length + cjk * 1.5;
}

export function findTrailingBoilerplateCutIndex(paragraphs: string[]): number {
  if (paragraphs.length < 4) return paragraphs.length;
  let effectiveCharsBefore = 0;
  let bodyCountBefore = 0;
  let cutAt = paragraphs.length;
  const minIndex = Math.max(3, Math.floor(paragraphs.length * 0.35));

  for (let i = 0; i < paragraphs.length; i++) {
    const raw = paragraphs[i];
    const isHeading = /^#{1,2}\s+/.test(raw);
    const label = stripHeadingMark(raw);

    if (i >= minIndex && bodyCountBefore >= 2 && effectiveCharsBefore >= 180 && label.length <= 60) {
      if (TRAILING_BOILERPLATE_HEADING_RE.test(label)) {
        cutAt = i;
        break;
      }
      if (isHeading && TRAILING_MORE_FROM_RE.test(label) && looksLikeCardStream(paragraphs.slice(i + 1))) {
        cutAt = i;
        break;
      }
    }

    if (!raw.startsWith(IMAGE_BLOCK_PREFIX) && !raw.startsWith(CODE_BLOCK_PREFIX)) {
      const effLen = effectiveTextLength(label);
      effectiveCharsBefore += effLen;
      if (!isHeading && effLen >= 25) bodyCountBefore++;
    }
  }

  // Also strip a short trailing "Posted in / Tags" taxonomy list immediately preceding the end/cutoff.
  const searchStart = Math.max(3, cutAt - 10);
  for (let i = searchStart; i < cutAt; i++) {
    const label = stripHeadingMark(paragraphs[i]);
    if (!TRAILING_TAXONOMY_LABEL_RE.test(label)) continue;
    const after = paragraphs.slice(i + 1, cutAt);
    const looksLikeShortTags =
      after.length >= 1 &&
      after.length <= 8 &&
      after.every((item) => {
        const t = item.replace(/^(?:•|\d+\.)\s+/, "").trim();
        return t.length > 0 && t.length <= 50 && !/[.!?。！？]/.test(t);
      });
    if (looksLikeShortTags || after.length === 0) {
      cutAt = i;
      break;
    }
  }

  return cutAt;
}

export function pruneMetaIndicesFrom(meta: DocumentMeta, cutAt: number): DocumentMeta {
  const next: DocumentMeta = { ...meta };
  if (next.cards) {
    const cards = { ...next.cards };
    for (const k of Object.keys(cards)) {
      if (Number(k) >= cutAt) delete cards[Number(k)];
    }
    if (Object.keys(cards).length === 0) delete next.cards;
    else next.cards = cards;
  }
  if (next.inlineStyles) {
    const inlineStyles = { ...next.inlineStyles };
    for (const k of Object.keys(inlineStyles)) {
      if (Number(k) >= cutAt) delete inlineStyles[Number(k)];
    }
    if (Object.keys(inlineStyles).length === 0) delete next.inlineStyles;
    else next.inlineStyles = inlineStyles;
  }
  if (next.tables) {
    const tables = { ...next.tables };
    for (const k of Object.keys(tables)) {
      if (Number(k) >= cutAt) delete tables[Number(k)];
    }
    if (Object.keys(tables).length === 0) delete next.tables;
    else next.tables = tables;
  }
  return next;
}
