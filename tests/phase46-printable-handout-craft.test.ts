import test from "node:test";
import assert from "node:assert/strict";
import { exportArticleToPrintableHtml } from "@/lib/knowledge-export";
import type { DocumentItem } from "@/lib/types";

const sampleDoc: DocumentItem = {
  id: "doc-print-craft",
  kind: "article",
  title: "Harness Engineering: Leveraging Codex in an Agent-First World",
  summary: "How engineering teams shift from writing lines of code to designing reliable harnesses.",
  paragraphs: ["Agents thrive when the environment is legible and deterministic."],
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
  status: "reading",
  bookmarked: false,
  tags: [],
};

test("Phase 46: printable bilingual study handout uses Apple Books monograph typography and monochrome rules", () => {
  const html = exportArticleToPrintableHtml({
    doc: sampleDoc,
    highlights: [],
    vocabCards: [],
  });

  assert.ok(html.includes("@page { size: A4; margin: 18mm 16mm; }"), "Handout should define clean A4 print margins");
  assert.ok(html.includes('<div class="kicker">LexiTrace · 精读讲义</div>'), "Handout should include editorial masthead kicker");
  assert.ok(html.includes('"New York", "Iowan Old Style"'), "Handout should use Apple serif reading stack");
  assert.ok(html.includes('font-feature-settings: "kern" 1, "liga" 1;'), "Handout should enable optical kerning and ligatures");
  assert.ok(html.includes("thead { display: table-header-group; }"), "Handout vocab table should repeat headers across printed pages");
  assert.ok(!html.includes("border-left: 3px solid #0071e3"), "Handout should not use loud blue left borders on printed paper");
});
