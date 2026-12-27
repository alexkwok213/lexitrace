import assert from "node:assert/strict";
import test from "node:test";
import { contrastRatio, normalizeHex } from "../src/lib/color-utils";
import {
  DEFAULT_HIGHLIGHT_MARK,
  getMarkSpanVisual,
  MARK_COLORS,
  sanitizeHighlightMark,
} from "../src/lib/highlight-marks";
import {
  buildPagePalette,
  CUSTOM_PAGE_TS,
  getBasePageColors,
  PAGE_COLOR_PRESETS,
} from "../src/lib/page-color";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";

test("normalizeHex accepts shorthand and full hex with or without #, rejects invalid strings", () => {
  assert.equal(normalizeHex("#C7EDCC"), "#c7edcc");
  assert.equal(normalizeHex("c7edcc"), "#c7edcc");
  assert.equal(normalizeHex("#abc"), "#aabbcc");
  assert.equal(normalizeHex(" FFF "), "#ffffff");
  assert.equal(normalizeHex("#abcd"), null);
  assert.equal(normalizeHex("not-a-color"), null);
  assert.equal(normalizeHex(""), null);
  assert.equal(normalizeHex(undefined), null);
});

test("buildPagePalette produces readable title/body/muted colors for all presets and extreme hex inputs", () => {
  const extremeHexes = [
    "#ffffff",
    "#000000",
    "#ff0000",
    "#00ff00",
    "#0000ff",
    "#ffff00",
    "#ff00ff",
    "#00ffff",
    "#808080",
    "#7f7f7f",
    "#3b2f2f",
    "#5a4fcf",
    "#ffcc80",
    "#123456",
  ];

  for (const preset of PAGE_COLOR_PRESETS) {
    const p = buildPagePalette(preset.hex);
    assert.ok(p, `preset ${preset.label} palette must build`);
    assert.ok(contrastRatio(p.titleHex, p.hex) >= 11, `${preset.label} title contrast`);
    assert.ok(contrastRatio(p.bodyHex, p.hex) >= 10, `${preset.label} body contrast`);
    assert.ok(contrastRatio(p.mutedHex, p.hex) >= 4.6, `${preset.label} muted contrast`);
  }

  for (const hex of extremeHexes) {
    const p = buildPagePalette(hex);
    assert.ok(p, `palette builds for ${hex}`);
    const maxPossible = Math.max(contrastRatio("#000000", hex), contrastRatio("#ffffff", hex));
    const bodyCr = contrastRatio(p.bodyHex, hex);
    assert.ok(
      bodyCr >= 7 || bodyCr >= maxPossible - 0.05,
      `${hex} body contrast ${bodyCr.toFixed(2)} reaches >=7 or physical max ${maxPossible.toFixed(2)}`
    );
    assert.ok(contrastRatio(p.mutedHex, hex) >= 3.8, `${hex} muted remains legible (${contrastRatio(p.mutedHex, hex).toFixed(2)})`);
    // Polarity check: dark text on light surfaces, light text on dark surfaces
    const titleContrastToWhite = contrastRatio(p.titleHex, "#ffffff");
    if (p.isDark) {
      assert.ok(titleContrastToWhite < 2, `isDark=true for ${hex} implies light text`);
    } else {
      assert.ok(titleContrastToWhite > 10, `isDark=false for ${hex} implies dark text`);
    }
    assert.equal(p.cssVars["--lexi-page-bg"], p.hex);
    assert.equal(p.cssVars["--lexi-page-body"], p.bodyHex);
  }

  assert.equal(buildPagePalette("not-a-hex"), null);
  assert.equal(CUSTOM_PAGE_TS.bg, "bg-[var(--lexi-page-bg)]");
  assert.equal(CUSTOM_PAGE_TS.body, "text-[var(--lexi-page-body)]");
});

test("getMarkSpanVisual keeps text contrast >= 4.5 on both light and dark page backgrounds", () => {
  const backgrounds = [
    getBasePageColors("white"),
    getBasePageColors("warm"),
    getBasePageColors("dark"),
    { bgHex: "#152820", textHex: buildPagePalette("#152820")!.bodyHex },
    { bgHex: "#c7edcc", textHex: buildPagePalette("#c7edcc")!.bodyHex },
  ];
  for (const bg of backgrounds) {
    for (const c of MARK_COLORS) {
      const vis = getMarkSpanVisual({ style: "highlight", color: c.color }, bg.bgHex, bg.textHex);
      const wash = vis.style.backgroundColor;
      assert.match(wash, /^#[0-9a-f]{6}$/);
      const cr = contrastRatio(bg.textHex, wash);
      assert.ok(cr >= 4.5, `${c.label} wash ${wash} on ${bg.bgHex} text contrast ${cr.toFixed(2)} >= 4.5`);

      const underline = getMarkSpanVisual({ style: "underline", color: c.color }, bg.bgHex, bg.textHex);
      assert.equal(underline.style.textDecorationLine, "underline");
      assert.equal(underline.style.textDecorationSkipInk, "none");
      const lineColor = underline.style.textDecorationColor;
      assert.ok(contrastRatio(lineColor, bg.bgHex) >= 2.15, `${c.label} underline visible on ${bg.bgHex}`);

      const wavy = getMarkSpanVisual({ style: "wavy", color: c.color }, bg.bgHex, bg.textHex);
      assert.equal(wavy.style.textDecorationSkipInk, "none");
    }
  }
});

test("sanitizeHighlightMark validates style and hex strictly", () => {
  assert.deepEqual(sanitizeHighlightMark({ style: "wavy", color: "#FFD60A" }), {
    style: "wavy",
    color: "#ffd60a",
  });
  assert.equal(sanitizeHighlightMark({ style: "squiggly", color: "#ffd60a" }), null);
  assert.equal(sanitizeHighlightMark({ style: "highlight", color: "yellow" }), null);
  assert.equal(sanitizeHighlightMark("highlight"), null);
  assert.deepEqual(sanitizeHighlightMark(DEFAULT_HIGHLIGHT_MARK), DEFAULT_HIGHLIGHT_MARK);
});

test("sanitizeDocumentMeta preserves highlightMarks alongside existing book layout metadata", () => {
  const raw = {
    contentType: "book",
    category: "创业商业",
    chapters: [{ title: "第一章", paragraphIndex: 0, level: 1 }],
    inlineStyles: { 3: [{ start: 0, end: 6, bold: true }] },
    cards: { 57: true },
    tables: { 80: { headers: ["A", "B"], rows: [["1", "2"]] } },
    highlightMarks: {
      "hl-1": { style: "highlight", color: "#FF375F" },
      "hl-2": { style: "wavy", color: "#0a84ff" },
      "hl-bad-style": { style: "blink", color: "#0a84ff" },
      "hl-bad-color": { style: "strike", color: "red-ish" },
    },
  };
  const clean = sanitizeDocumentMeta(raw);
  assert.deepEqual(clean.highlightMarks, {
    "hl-1": { style: "highlight", color: "#ff375f" },
    "hl-2": { style: "wavy", color: "#0a84ff" },
  });
  // Existing fields must survive untouched (no regression to book rendering metadata)
  assert.equal(clean.category, "创业商业");
  assert.equal(clean.chapters?.length, 1);
  assert.deepEqual(clean.inlineStyles?.[3], [{ start: 0, end: 6, bold: true }]);
  assert.deepEqual(clean.cards?.[57], true);
  assert.equal(clean.tables?.[80].headers.length, 2);

  const empty = sanitizeDocumentMeta({ highlightMarks: { bad: { style: "nope", color: "#123456" } } });
  assert.equal(empty.highlightMarks, undefined);
});
