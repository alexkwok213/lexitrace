import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());

test("Phase 49: GuideAnnotationBlock removes decorative orange/purple/indigo chrome and aligns to monochrome marginalia", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/components/GuideAnnotationBlock.tsx"), "utf8");
  assert.doesNotMatch(src, /border-\[#ff9500\]\/45/, "Outer guide rail uses calm monochrome hairline instead of orange bar");
  assert.doesNotMatch(src, /border-\[#af52de\]\/25/, "Nuanced words use monochrome marginalia instead of purple boxes");
  assert.doesNotMatch(src, /bg-\[#5856d6\]\/12/, "Structure pattern pill uses neutral ink instead of indigo");
  assert.doesNotMatch(src, /bg-\[#ff9500\]\/16/, "Chunking toggle uses unified single accent instead of orange");
  assert.match(src, /border-l border-current\/15/, "Hairline monochrome left rail present");
});

test("Phase 49: ReaderView footer glossary uses 2-column Apple hairline ledger with contextual gloss resolution", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/components/ReaderView.tsx"), "utf8");
  assert.match(src, /data-footer-glossary/, "Footer glossary marker present");
  assert.match(src, /resolveContextualGloss/, "Footer glossary resolves contextual glosses");
  assert.doesNotMatch(src, /max-w-\[240px\] truncate/, "Removed cramped footer phrase pill truncation");
});
