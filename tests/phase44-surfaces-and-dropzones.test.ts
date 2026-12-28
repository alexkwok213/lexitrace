import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 44: LibraryList.module.css aligns to Apple warm-neutral surface and graphite tokens", () => {
  const css = read("src/components/LibraryList.module.css");
  for (const legacy of ["#e2e4e9", "#f7faff", "#edf5ff", "#e8f2ff", "#005bbd", "#20232b"]) {
    assert.ok(!css.includes(legacy), `LibraryList.module.css should not retain legacy SaaS color ${legacy}`);
  }
  assert.ok(css.includes("color: #1d1d1f;"), "LibraryList title should use Apple graphite #1d1d1f");
  assert.ok(css.includes("background: #1d1d1f;"), "LibraryList progress track fill should use graphite #1d1d1f");
  assert.ok(css.includes("background: rgba(0, 0, 0, 0.022);"), "LibraryList row hover should use neutral ink tint");
});

test("Phase 44: File dropzones and PdfOriginal surface match editorial minimalism", () => {
  const webImport = read("src/components/WebImport.tsx");
  assert.ok(!webImport.includes("bg-[#f8faff]"), "WebImport dropzone should not use blue-tinted SaaS background");
  assert.ok(!webImport.includes("border-[#b7cbe6]"), "WebImport dropzone should not use blue-tinted dashed border");
  assert.ok(
    webImport.includes('FileCode2 className="size-6 text-[#1d1d1f] opacity-75 shrink-0"'),
    "WebImport dropzone icon should be monochrome ink"
  );

  const lib = read("src/components/LibraryView.tsx");
  assert.ok(
    lib.includes('FileUp className="w-6 h-6 text-[#1d1d1f] opacity-75"'),
    "LibraryView dropzone icon should be monochrome ink"
  );

  const pdfCss = read("src/components/PdfOriginal.module.css");
  assert.ok(!pdfCss.includes("#258cff50"), "PdfOriginal text selection should not use legacy #258cff50");
  assert.ok(
    pdfCss.includes("rgba(0, 113, 227, 0.22)"),
    "PdfOriginal text selection should match global Apple #0071E3 selection tint"
  );
});
