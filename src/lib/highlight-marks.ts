import type { HighlightMark, HighlightMarkStyle } from "./types";
import { blendHexOver, contrastRatio, normalizeHex, adjustColorForContrast } from "./color-utils";

export const MARK_COLORS: { key: string; color: string; label: string }[] = [
  { key: "yellow", color: "#ffd60a", label: "柠檬黄" },
  { key: "green", color: "#30d158", label: "薄荷绿" },
  { key: "blue", color: "#0a84ff", label: "晴空蓝" },
  { key: "pink", color: "#ff375f", label: "珊瑚粉" },
  { key: "purple", color: "#bf5af2", label: "薰衣草" },
  { key: "orange", color: "#ff9f0a", label: "暖橙" },
];

export const MARK_STYLE_OPTIONS: { style: HighlightMarkStyle; label: string; hint: string }[] = [
  { style: "highlight", label: "荧光笔", hint: "底色高亮" },
  { style: "underline", label: "下划线", hint: "直线标记" },
  { style: "wavy", label: "波浪线", hint: "波浪重点线" },
  { style: "strike", label: "删除线", hint: "划去文字" },
];

export const DEFAULT_HIGHLIGHT_MARK: HighlightMark = {
  style: "highlight",
  color: MARK_COLORS[0].color,
};

export function sanitizeHighlightMark(raw: unknown): HighlightMark | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const style = r.style;
  if (
    style !== "highlight" &&
    style !== "underline" &&
    style !== "wavy" &&
    style !== "strike"
  ) {
    return null;
  }
  const color = normalizeHex(r.color);
  if (!color) return null;
  return { style, color };
}

export function markStyleLabel(style: HighlightMarkStyle | undefined): string {
  const found = MARK_STYLE_OPTIONS.find((o) => o.style === style);
  return found ? found.label : "收藏句子";
}

export function markColorLabel(color: string | undefined): string {
  if (!color) return "浅蓝";
  const norm = normalizeHex(color);
  const hit = MARK_COLORS.find((c) => c.color === norm);
  return hit ? hit.label : (norm || color).toUpperCase();
}

export interface MarkVisualStyle {
  style: Record<string, string>;
}

/**
 * Computes readable inline CSS for a highlight mark on the given page background.
 * - highlight: opaque blended wash chosen so pageTextHex keeps maximum contrast on the composite.
 * - underline / wavy / strike: line color nudged for >=2.2 contrast against pageBgHex, text color untouched.
 */
export function getMarkSpanVisual(
  mark: HighlightMark,
  pageBgHex: string,
  pageTextHex: string
): MarkVisualStyle {
  const clean = sanitizeHighlightMark(mark) || DEFAULT_HIGHLIGHT_MARK;
  const bg = normalizeHex(pageBgHex) || "#ffffff";

  if (clean.style === "highlight") {
    // Use a consistent vivid alpha first so highlighter hues stay true on tinted paper;
    // only search for a fallback alpha when text contrast would drop below 4.8.
    const isDarkBg = contrastRatio(bg, "#ffffff") > contrastRatio(bg, "#000000");
    const preferredAlpha = isDarkBg ? 0.3 : 0.32;
    const preferredComposite = blendHexOver(bg, clean.color, preferredAlpha);
    let bestComposite = preferredComposite;
    if (contrastRatio(pageTextHex, preferredComposite) < 4.8) {
      let bestContrast = contrastRatio(pageTextHex, bestComposite);
      for (let alpha = 0.1; alpha <= 0.62; alpha += 0.02) {
        const composite = blendHexOver(bg, clean.color, alpha);
        const cr = contrastRatio(pageTextHex, composite);
        if (cr > bestContrast) {
          bestContrast = cr;
          bestComposite = composite;
        }
      }
    }
    return {
      style: {
        backgroundColor: bestComposite,
        color: pageTextHex,
        borderRadius: "3px",
        padding: "1px 2px",
        margin: "0 -2px",
        boxDecorationBreak: "clone",
        WebkitBoxDecorationBreak: "clone",
      },
    };
  }

  const lineColor = adjustColorForContrast(clean.color, bg, 2.2, "best");
  if (clean.style === "underline") {
    return {
      style: {
        textDecorationLine: "underline",
        textDecorationStyle: "solid",
        textDecorationColor: lineColor,
        textDecorationThickness: "2px",
        textUnderlineOffset: "4px",
        textDecorationSkipInk: "none",
      },
    };
  }
  if (clean.style === "wavy") {
    return {
      style: {
        textDecorationLine: "underline",
        textDecorationStyle: "wavy",
        textDecorationColor: lineColor,
        textDecorationThickness: "1.5px",
        textUnderlineOffset: "4px",
        textDecorationSkipInk: "none",
      },
    };
  }
  return {
    style: {
      textDecorationLine: "line-through",
      textDecorationColor: lineColor,
      textDecorationThickness: "1.5px",
    },
  };
}

/**
 * Computes the next `documents.meta.highlightMarks` record for a highlight:
 * - `mark === undefined`: preserve existing mark untouched (used when saving notes or AI analysis)
 * - `mark === null`: explicitly clear any mark (plain saved sentence)
 * - `mark`: set or update mark style + lowercase hex color
 */
export function mergeHighlightMarksRecord(
  prevMarks: Record<string, HighlightMark> | undefined,
  hlId: string,
  mark: HighlightMark | null | undefined
): { changed: boolean; nextMarks: Record<string, HighlightMark> | undefined } {
  if (mark === undefined) {
    return { changed: false, nextMarks: prevMarks };
  }
  const base = prevMarks || {};
  const hadMark = Object.prototype.hasOwnProperty.call(base, hlId);
  if (mark === null) {
    if (!hadMark) return { changed: false, nextMarks: prevMarks };
    const nextMarks: Record<string, HighlightMark> = { ...base };
    delete nextMarks[hlId];
    return {
      changed: true,
      nextMarks: Object.keys(nextMarks).length > 0 ? nextMarks : undefined,
    };
  }
  const normalized: HighlightMark = { style: mark.style, color: mark.color.toLowerCase() };
  const prev = base[hlId];
  if (prev && prev.style === normalized.style && prev.color === normalized.color) {
    return { changed: false, nextMarks: prevMarks };
  }
  return {
    changed: true,
    nextMarks: { ...base, [hlId]: normalized },
  };
}
