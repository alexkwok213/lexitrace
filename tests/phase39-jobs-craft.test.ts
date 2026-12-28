import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 39: globals.css refines selection, scrollbars, serif kerning, glass & quiet reading underlines", () => {
  const css = read("src/app/globals.css");

  assert.ok(css.includes("::selection"), "should define refined Apple-native text selection tint");
  assert.ok(css.includes('[data-dark="true"] ::selection'), "should support dark-mode text selection");
  assert.ok(css.includes("scrollbar-width: thin"), "should apply quiet thin scrollbars globally");
  assert.ok(css.includes('font-feature-settings: "kern" 1, "liga" 1'), "should enable serif kerning and ligatures");
  assert.ok(css.includes("backdrop-filter: saturate(180%) blur(18px)"), "apple-glass should render true translucent glass");

  // Quiet book-like marginalia underlines instead of loud purple/teal highlighter noise
  assert.ok(!css.includes("rgba(124, 58, 237"), "should remove loud purple advanced-word / inline-gloss styling");
  assert.ok(!css.includes("#6d28d9"), "should remove purple text color from guide-inline-gloss");
  assert.ok(!css.includes("rgba(13, 148, 136"), "should remove loud teal phrase-mark styling");
});

test("Phase 39: LandingPage, WhatsNewView, AccountView & CloudSyncModal use unified monochrome chrome", () => {
  const landing = read("src/components/LandingPage.tsx");
  const whatsNew = read("src/components/WhatsNewView.tsx");
  const account = read("src/components/AccountView.tsx");
  const cloudModal = read("src/components/CloudSyncModal.tsx");

  assert.ok(landing.includes("sticky top-0 z-30 apple-glass"), "LandingPage header should use frosted apple-glass");
  assert.ok(landing.includes('rounded-[8px] bg-[#1d1d1f] text-white'), "LandingPage brand emblem should use monochrome ink");
  assert.ok(landing.includes("text-balance"), "LandingPage hero headings should use balanced line wrapping");
  assert.ok(whatsNew.includes('rounded-[8px] bg-[#1d1d1f] text-white'), "WhatsNewView brand emblem should match monochrome ink");
  assert.ok(account.includes('w-14 h-14 rounded-full bg-[#1d1d1f]'), "AccountView avatar should use monochrome graphite");
  assert.ok(!cloudModal.includes("bg-[#0071E3]/10 text-[#0071E3]"), "CloudSyncModal header icon should use monochrome ink");
});
