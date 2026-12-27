/** Pure color helpers (sRGB hex parsing, WCAG relative luminance & contrast ratio, blending). */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Accepts "#rgb", "rgb", "#rrggbb", "rrggbb" (case-insensitive) -> lowercase "#rrggbb" or null. */
export function normalizeHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  return "#" + s.toLowerCase();
}

export function hexToRgb(hex: string): Rgb {
  const norm = normalizeHex(hex) || "#000000";
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const c = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function channelToLinear(c255: number): number {
  const s = c255 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG 2.x relative luminance in [0, 1]. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

/** WCAG 2.x contrast ratio in [1, 21]. */
export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Blend fg over bg with fg opacity alpha in [0, 1] (returns opaque hex). */
export function blendHexOver(bgHex: string, fgHex: string, alpha: number): string {
  const bg = hexToRgb(bgHex);
  const fg = hexToRgb(fgHex);
  const a = Math.max(0, Math.min(1, alpha));
  return rgbToHex({
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  });
}

/** Linear blend of two colors: weightB = 0 -> hexA, weightB = 1 -> hexB. */
export function mixHex(hexA: string, hexB: string, weightB: number): string {
  return blendHexOver(hexA, hexB, Math.max(0, Math.min(1, weightB)));
}

/**
 * Adjust `fgHex` toward white or black (`direction`, or "best" to try whichever increases contrast faster)
 * until contrast against `bgHex` reaches `minRatio`, or the pure black/white endpoint is reached.
 */
export function adjustColorForContrast(
  fgHex: string,
  bgHex: string,
  minRatio: number,
  direction: "lighten" | "darken" | "best" = "best"
): string {
  const normFg = normalizeHex(fgHex) || "#000000";
  const normBg = normalizeHex(bgHex) || "#ffffff";
  if (contrastRatio(normFg, normBg) >= minRatio) return normFg;

  const cWhite = contrastRatio("#ffffff", normBg);
  const cBlack = contrastRatio("#000000", normBg);
  const dir =
    direction === "best" ? (cWhite >= cBlack ? "lighten" : "darken") : direction;
  const targetHex = dir === "lighten" ? "#ffffff" : "#000000";

  let best = normFg;
  let bestRatio = contrastRatio(best, normBg);
  for (let step = 1; step <= 30; step++) {
    const candidate = mixHex(normFg, targetHex, step / 30);
    const cr = contrastRatio(candidate, normBg);
    if (cr > bestRatio) {
      best = candidate;
      bestRatio = cr;
    }
    if (cr >= minRatio) return candidate;
  }
  // If requested direction physically cannot reach target, try the opposite endpoint.
  const otherHex = dir === "lighten" ? "#000000" : "#ffffff";
  const otherRatio = contrastRatio(otherHex, normBg);
  return otherRatio > bestRatio ? otherHex : best;
}
