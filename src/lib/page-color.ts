import { contrastRatio, mixHex, normalizeHex, adjustColorForContrast } from "./color-utils";

export interface PagePalette {
  hex: string;
  isDark: boolean;
  titleHex: string;
  bodyHex: string;
  mutedHex: string;
  borderHex: string;
  cardHex: string;
  cssVars: Record<string, string>;
}

/** Eight curated paper colors (six warm/cool light papers + two deep night papers). */
export const PAGE_COLOR_PRESETS: { label: string; hex: string }[] = [
  { label: "豆沙绿", hex: "#c7edcc" },
  { label: "羊皮纸", hex: "#efe5d0" },
  { label: "宣纸米", hex: "#f7f3e8" },
  { label: "雾霭蓝", hex: "#dceaf7" },
  { label: "藕荷紫", hex: "#efe6f7" },
  { label: "蜜桃粉", hex: "#fbe5e5" },
  { label: "深墨绿", hex: "#152820" },
  { label: "午夜蓝", hex: "#17233b" },
];

/**
 * Static Tailwind arbitrary-value classes that read CSS variables injected on the reader root.
 * Kept as literal strings so Tailwind's scanner compiles them into the production CSS bundle.
 */
export const CUSTOM_PAGE_TS = {
  label: "自定义纸色",
  swatch: "#f7f3e8",
  bg: "bg-[var(--lexi-page-bg)]",
  headerBg: "bg-[var(--lexi-page-bg)]",
  border: "border-[var(--lexi-page-border)]",
  title: "text-[var(--lexi-page-title)]",
  body: "text-[var(--lexi-page-body)]",
  muted: "text-[var(--lexi-page-muted)]",
  subtleCard: "bg-[var(--lexi-page-card)] border-[var(--lexi-page-border)]",
};

export function pageColorLabel(hex: string): string {
  const norm = normalizeHex(hex);
  if (!norm) return "";
  const hit = PAGE_COLOR_PRESETS.find((p) => p.hex === norm);
  return hit ? hit.label : norm.toUpperCase();
}

/**
 * Builds a full reader surface palette for any custom hex background.
 * Text polarity (light-on-dark vs dark-on-light) is chosen by which gives higher WCAG contrast,
 * then title/body/muted are tuned to stay comfortably above WCAG AA thresholds whenever physically possible.
 */
export function buildPagePalette(rawHex: string): PagePalette | null {
  const hex = normalizeHex(rawHex);
  if (!hex) return null;

  const darkTextContrast = contrastRatio(hex, "#1d1d1f");
  const lightTextContrast = contrastRatio(hex, "#f5f5f7");
  const isDark = lightTextContrast > darkTextContrast;

  if (isDark) {
    const titleHex = adjustColorForContrast("#f5f5f7", hex, 7.5, "lighten");
    const bodyHex = adjustColorForContrast("#e8e8ed", hex, 7.0, "lighten");
    // Find the softest gray (closest to pure mix) that still achieves >= 4.8 contrast.
    let mutedHex = mixHex(hex, "#ffffff", 0.75);
    for (let t = 0.2; t <= 1.0001; t += 0.02) {
      const cand = mixHex(hex, "#ffffff", t);
      if (contrastRatio(cand, hex) >= 4.8) {
        mutedHex = cand;
        break;
      }
    }
    mutedHex = adjustColorForContrast(mutedHex, hex, 4.8, "lighten");
    const borderHex = mixHex(hex, "#ffffff", 0.14);
    const cardHex = mixHex(hex, "#ffffff", 0.07);
    return {
      hex,
      isDark: true,
      titleHex,
      bodyHex,
      mutedHex,
      borderHex,
      cardHex,
      cssVars: {
        "--lexi-page-bg": hex,
        "--lexi-page-title": titleHex,
        "--lexi-page-body": bodyHex,
        "--lexi-page-muted": mutedHex,
        "--lexi-page-border": borderHex,
        "--lexi-page-card": cardHex,
      },
    };
  }

  const titleHex = adjustColorForContrast("#1d1d1f", hex, 7.5, "darken");
  const bodyHex = adjustColorForContrast("#2b2b2e", hex, 7.5, "darken");
  let mutedHex = mixHex(hex, "#1d1d1f", 0.7);
  for (let t = 0.3; t <= 1.0001; t += 0.02) {
    const cand = mixHex(hex, "#1d1d1f", t);
    if (contrastRatio(cand, hex) >= 4.8) {
      mutedHex = cand;
      break;
    }
  }
  mutedHex = adjustColorForContrast(mutedHex, hex, 4.8, "darken");
  const borderHex = mixHex(hex, "#000000", 0.1);
  const cardHex = mixHex(hex, "#000000", 0.035);
  return {
    hex,
    isDark: false,
    titleHex,
    bodyHex,
    mutedHex,
    borderHex,
    cardHex,
    cssVars: {
      "--lexi-page-bg": hex,
      "--lexi-page-title": titleHex,
      "--lexi-page-body": bodyHex,
      "--lexi-page-muted": mutedHex,
      "--lexi-page-border": borderHex,
      "--lexi-page-card": cardHex,
    },
  };
}

/** Canonical page background & body text hex for highlight rendering under any theme. */
export function getBasePageColors(
  theme: "white" | "warm" | "green" | "dark"
): { bgHex: string; textHex: string } {
  switch (theme) {
    case "warm":
      return { bgHex: "#faf8f5", textHex: "#2b2926" };
    case "green":
      return { bgHex: "#f3f7f4", textHex: "#232b25" };
    case "dark":
      return { bgHex: "#161618", textHex: "#e8e8ed" };
    case "white":
    default:
      return { bgHex: "#ffffff", textHex: "#1d1d1f" };
  }
}
