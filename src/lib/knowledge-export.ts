import type {
  ConceptCard,
  CornellNote,
  DocumentItem,
  HighlightItem,
  KnowledgeState,
  LookupHistoryItem,
  ParagraphGuideAnnotation,
  VocabCard,
} from "./types";
import { detectArticleDomain, resolveContextualGloss } from "./contextual-gloss";

function yamlEscape(val: string): string {
  const clean = val.replace(/\r?\n/g, " ").trim();
  if (/[:#[\]{}&*!|>'"%@`,?]/.test(clean) || clean === "") {
    return `"${clean.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return clean;
}

export function buildObsidianFilename(title: string): string {
  const safe = (title || "lexitrace-note")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${safe || "lexitrace-note"}.md`;
}

/**
 * Generates an Obsidian-ready Markdown note for a single article/book with YAML frontmatter,
 * core summary, highlights & annotations, vocabulary wikilinks, Cornell cues/retelling, and concepts.
 */
export function exportArticleToObsidianMarkdown(opts: {
  doc: DocumentItem;
  highlights: HighlightItem[];
  vocabCards: VocabCard[];
  cornellNote?: CornellNote;
  concepts?: ConceptCard[];
  guideAnnotations?: Record<string, ParagraphGuideAnnotation>;
  exportedAt?: string;
}): string {
  const { doc, highlights, vocabCards, cornellNote, concepts = [] } = opts;
  const guideAnnotations = opts.guideAnnotations ?? doc.studyGuide?.paragraphAnnotations;
  const exportedAt = (opts.exportedAt || new Date().toISOString()).slice(0, 10);

  const docHighlights = highlights
    .filter((h) => h.documentId === doc.id)
    .sort((a, b) => a.paragraphIndex - b.paragraphIndex || a.startOffset - b.startOffset);

  const sentenceHighlights = docHighlights.filter((h) => h.type === "sentence");
  const wordLemmas = new Set(
    docHighlights
      .filter((h) => h.type === "word")
      .map((h) => (h.lemma || h.selectedText).toLowerCase())
  );
  const relatedVocab = vocabCards.filter(
    (v) =>
      wordLemmas.has((v.lemma || v.word).toLowerCase()) ||
      wordLemmas.has(v.word.toLowerCase())
  );
  const relatedConcepts = concepts.filter((c) => c.documentId === doc.id);

  const lines: string[] = ["---"];
  lines.push(`title: ${yamlEscape(doc.title)}`);
  if (doc.author) lines.push(`author: ${yamlEscape(doc.author)}`);
  if (doc.meta?.publishedAt) lines.push(`published: ${yamlEscape(doc.meta.publishedAt)}`);
  if (doc.sourceUrl) lines.push(`source: ${yamlEscape(doc.sourceUrl)}`);
  lines.push(`status: ${doc.status}`);
  if (typeof doc.meta?.wordCount === "number" && doc.meta.wordCount > 0) {
    lines.push(`word_count: ${doc.meta.wordCount}`);
  }
  const docDomain = detectArticleDomain(doc.paragraphs || []);
  const exportTags = [...(doc.tags || [])];
  if (docDomain !== "general" && !exportTags.includes(`domain/${docDomain}`)) {
    exportTags.push(`domain/${docDomain}`);
  }
  if (exportTags.length > 0) {
    lines.push("tags:");
    for (const tag of exportTags) {
      lines.push(`  - ${yamlEscape(tag)}`);
    }
  }
  lines.push(`lexitrace_id: ${yamlEscape(doc.id)}`);
  lines.push(`exported_at: ${exportedAt}`);
  lines.push("---", "");

  lines.push(`# ${doc.title}`, "");
  if (doc.subtitle) {
    lines.push(`> ${doc.subtitle}`, "");
  }

  const summary = cornellNote?.summary?.trim() || doc.summary?.trim();
  if (summary) {
    lines.push("## 核心摘要", "", summary, "");
  }

  if (sentenceHighlights.length > 0) {
    lines.push("## 划线与批注", "");
    for (const h of sentenceHighlights) {
      lines.push(`> ${h.selectedText.replace(/\r?\n/g, " ")}`);
      lines.push(`> — 第 ${h.paragraphIndex + 1} 段`);
      lines.push("");
      if (h.userNote?.trim()) {
        lines.push(`- **我的批注**：${h.userNote.trim()}`);
      }
      if (h.translation?.trim()) {
        lines.push(`- **译文**：${h.translation.trim()}`);
      }
      if (h.grammarNote?.trim()) {
        lines.push(`- **语法解析**：${h.grammarNote.trim().replace(/\r?\n+/g, "；")}`);
      }
      if (h.explainNote?.trim()) {
        lines.push(`- **深度英英解析**：`);
        lines.push("");
        lines.push(h.explainNote.trim());
      }
      lines.push("");
    }
  }

  if (relatedVocab.length > 0) {
    const wordContextByKey = new Map<string, string>();
    for (const h of docHighlights) {
      if (h.type !== "word" || !h.contextSentence) continue;
      const key = (h.lemma || h.selectedText).toLowerCase();
      if (!wordContextByKey.has(key)) wordContextByKey.set(key, h.contextSentence);
    }
    lines.push("## 生词与地道表达", "");
    for (const v of relatedVocab) {
      const phon = v.phonetic ? ` \`/${v.phonetic.replace(/^\/|\/$/g, "")}/\`` : "";
      const pos = v.pos ? ` *${v.pos}*` : "";
      const ctx =
        wordContextByKey.get((v.lemma || v.word).toLowerCase()) ||
        wordContextByKey.get(v.word.toLowerCase());
      const rawMeaning = v.meaning.replace(/\r?\n+/g, "；").trim();
      const meaning = rawMeaning
        ? resolveContextualGloss(v.lemma || v.word, rawMeaning, docDomain, ctx) || rawMeaning
        : "";
      const note = v.personalNote?.trim() ? ` —— 备注：${v.personalNote.trim()}` : "";
      lines.push(`- [[${v.word}]]${phon}${pos}：${meaning}${note}`);
    }
    lines.push("");
  }

  if (cornellNote && (cornellNote.cues.length > 0 || cornellNote.retelling?.trim())) {
    lines.push("## 康奈尔自测与复述", "");
    if (cornellNote.cues.length > 0) {
      for (const cue of cornellNote.cues) {
        lines.push(`- **Q:** ${cue.question}`);
        lines.push(`  - **A:** ${cue.answer}`);
      }
      lines.push("");
    }
    if (cornellNote.retelling?.trim()) {
      lines.push("### 我的复述", "", cornellNote.retelling.trim(), "");
    }
  }

  if (relatedConcepts.length > 0) {
    lines.push("## 关联概念", "");
    for (const c of relatedConcepts) {
      const term = c.englishTerm ? ` (${c.englishTerm})` : "";
      lines.push(`- **[[${c.title}]]**${term}：${c.summary}`);
      if (c.example) lines.push(`  - 例：${c.example}`);
    }
    lines.push("");
  }

  if (guideAnnotations && Object.keys(guideAnnotations).length > 0) {
    const articleDomain = detectArticleDomain(doc.paragraphs || []);
    const orderedKeys = Object.keys(guideAnnotations).sort((a, b) => Number(a) - Number(b));
    const guideLines: string[] = [];
    for (const key of orderedKeys) {
      const ann = guideAnnotations[key];
      if (!ann) continue;
      const hasAny =
        (ann.phrases?.length ?? 0) > 0 ||
        (ann.structures?.length ?? 0) > 0 ||
        (ann.nuancedWords?.length ?? 0) > 0 ||
        Boolean(ann.discourseRole) ||
        Boolean(ann.subtext);
      if (!hasAny) continue;
      const pNum = Number.isFinite(Number(key)) ? Number(key) + 1 : key;
      const paraCtx = Number.isFinite(Number(key)) ? doc.paragraphs?.[Number(key)] : undefined;
      guideLines.push(`### 第 ${pNum} 段${ann.discourseRole ? ` · ${ann.discourseRole}` : ""}`, "");
      if (ann.phrases && ann.phrases.length > 0) {
        guideLines.push("**词组与固定搭配：**");
        for (const p of ann.phrases) {
          const srcTag = p.source === "oxford" ? "牛津" : p.source === "ai" ? "AI" : "核心";
          const resolved = resolveContextualGloss(p.lemma || p.text, p.meaning || "", articleDomain, paraCtx);
          guideLines.push(`- **[[${p.text}]]**（${srcTag}）：${resolved || "—"}`);
        }
        guideLines.push("");
      }
      if (ann.nuancedWords && ann.nuancedWords.length > 0) {
        guideLines.push("**熟词僻义：**");
        for (const nw of ann.nuancedWords) {
          guideLines.push(`- **[[${nw.word}]]**：常见「${nw.commonMeaning}」→ 文中「${nw.contextMeaning}」`);
        }
        guideLines.push("");
      }
      if (ann.structures && ann.structures.length > 0) {
        guideLines.push("**长难句拆解：**");
        for (const st of ann.structures) {
          guideLines.push(`> ${st.sentence}`);
          guideLines.push(`- **句式**：${st.pattern}`);
          if (st.skeleton) guideLines.push(`- **主干**：${st.skeleton}`);
          if (st.breakdown) guideLines.push(`- **拆解**：${st.breakdown}`);
          if (st.imitation) guideLines.push(`- **仿写模板**：${st.imitation}`);
          guideLines.push("");
        }
      }
      if (ann.subtext) {
        guideLines.push(`- **潜台词 / 修辞**：${ann.subtext}`, "");
      }
    }
    if (guideLines.length > 0) {
      lines.push("## 讲解模式：词组与句式拆解", "", ...guideLines);
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

function escapeTsvField(raw?: string): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/\t/g, " ")
    .replace(/\r?\n/g, "<br>")
    .trim();
  // Guard against spreadsheet formula injection (CSV/TSV injection) when opened in Excel/Sheets
  return /^[=+\-@]/.test(cleaned) ? `'${cleaned}` : cleaned;
}

/**
 * Exports vocabulary cards to an Anki-importable TSV file (tab-separated, HTML <br> for newlines).
 * Columns: Word, Phonetic, Pos, Meaning, PersonalNote, ContextSentence, Tags
 */
export function exportVocabToAnkiTsv(
  vocabCards: VocabCard[],
  highlights: HighlightItem[]
): string {
  const sentenceByLemma = new Map<string, string>();
  for (const h of highlights) {
    if (h.type !== "word" || !h.contextSentence) continue;
    const key = (h.lemma || h.selectedText).toLowerCase();
    if (!sentenceByLemma.has(key)) {
      sentenceByLemma.set(key, h.contextSentence);
    }
  }

  const rows: string[] = [
    "#separator:tab",
    "#html:true",
    "#columns:Word\tPhonetic\tPos\tMeaning\tPersonalNote\tContextSentence\tTags",
  ];

  for (const card of vocabCards) {
    const key = (card.lemma || card.word).toLowerCase();
    const sentence = sentenceByLemma.get(key) || "";
    const cardDomain = sentence ? detectArticleDomain([sentence]) : "general";
    const cleanedMeaning = card.meaning
      ? resolveContextualGloss(card.lemma || card.word, card.meaning, cardDomain, sentence)
      : "";
    const tags = [
      "lexitrace",
      card.word.includes(" ") || (card.lemma && card.lemma.includes(" ")) ? "phrase" : "word",
      card.status,
    ].join(" ");
    rows.push(
      [
        escapeTsvField(card.word),
        escapeTsvField(card.phonetic ? `/${card.phonetic.replace(/^\/|\/$/g, "")}/` : ""),
        escapeTsvField(card.pos),
        escapeTsvField(cleanedMeaning || card.meaning),
        escapeTsvField(card.personalNote),
        escapeTsvField(sentence),
        escapeTsvField(tags),
      ].join("\t")
    );
  }

  return rows.join("\n") + "\n";
}

export interface ParsedBackupResult {
  ok: true;
  state: KnowledgeState;
  counts: {
    documents: number;
    vocabCards: number;
    highlights: number;
    concepts: number;
    cornellNotes: number;
  };
}

export interface ParsedBackupError {
  ok: false;
  error: string;
}

/**
 * Safely parses and validates a LexiTrace JSON backup file into a normalized KnowledgeState
 * so it can be non-destructively merged into the user's current workspace.
 */
export function parseBackupJson(rawText: string): ParsedBackupResult | ParsedBackupError {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "JSON 格式无效，无法解析备份文件。" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "备份文件结构不正确（根节点必须是对象）。" };
  }
  const obj = raw as Record<string, unknown>;
  const documents = Array.isArray(obj.documents)
    ? (obj.documents as DocumentItem[]).filter((d) => d && typeof d.id === "string" && typeof d.title === "string")
    : [];
  const highlights = Array.isArray(obj.highlights)
    ? (obj.highlights as HighlightItem[]).filter((h) => h && typeof h.id === "string" && typeof h.documentId === "string")
    : [];
  const vocabCards = Array.isArray(obj.vocabCards)
    ? (obj.vocabCards as VocabCard[]).filter((v) => v && typeof v.id === "string" && typeof v.word === "string")
    : [];
  const concepts = Array.isArray(obj.concepts)
    ? (obj.concepts as ConceptCard[]).filter((c) => c && typeof c.id === "string" && typeof c.title === "string")
    : [];
  const cornellNotes = Array.isArray(obj.cornellNotes)
    ? (obj.cornellNotes as CornellNote[]).filter((n) => n && typeof n.id === "string" && typeof n.documentId === "string")
    : [];
  const chatsByDoc =
    obj.chatsByDoc && typeof obj.chatsByDoc === "object" && !Array.isArray(obj.chatsByDoc)
      ? (obj.chatsByDoc as KnowledgeState["chatsByDoc"])
      : {};
  const lookupHistory = Array.isArray(obj.lookupHistory)
    ? (obj.lookupHistory as KnowledgeState["lookupHistory"]).filter((l) => l && typeof l.id === "string")
    : [];
  const readingProgress =
    obj.readingProgress && typeof obj.readingProgress === "object" && !Array.isArray(obj.readingProgress)
      ? (obj.readingProgress as KnowledgeState["readingProgress"])
      : {};
  const customSkills = Array.isArray(obj.customSkills)
    ? (obj.customSkills as KnowledgeState["customSkills"]).filter((s) => s && typeof s.id === "string")
    : [];

  if (
    documents.length === 0 &&
    vocabCards.length === 0 &&
    highlights.length === 0 &&
    concepts.length === 0 &&
    cornellNotes.length === 0
  ) {
    return { ok: false, error: "备份文件中没有找到任何文章、生词、划线或笔记数据。" };
  }

  return {
    ok: true,
    state: {
      documents,
      highlights,
      vocabCards,
      concepts,
      cornellNotes,
      chatsByDoc,
      lookupHistory,
      readingProgress,
      customSkills,
      settings: {
        provider: "openai-compatible",
        apiKey: "",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4o-mini",
      },
    },
    counts: {
      documents: documents.length,
      vocabCards: vocabCards.length,
      highlights: highlights.length,
      concepts: concepts.length,
      cornellNotes: cornellNotes.length,
    },
  };
}

/**
 * Exports highlighted sentences grouped by source document into an Obsidian-friendly
 * Markdown note with YAML frontmatter.
 */
export function exportSentencesToMarkdown(
  highlights: HighlightItem[],
  documents: DocumentItem[],
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const sentences = highlights.filter(
    (h) => h.type === "sentence" && Boolean(h.selectedText?.trim())
  );
  const docMap = new Map<string, DocumentItem>();
  for (const d of documents) docMap.set(d.id, d);

  const grouped = new Map<string, HighlightItem[]>();
  for (const s of sentences) {
    const list = grouped.get(s.documentId) ?? [];
    list.push(s);
    grouped.set(s.documentId, list);
  }

  const domainTags = new Set<string>();
  for (const docId of grouped.keys()) {
    const doc = docMap.get(docId);
    if (doc?.paragraphs?.length) {
      const dom = detectArticleDomain(doc.paragraphs);
      if (dom !== "general") domainTags.add(`domain/${dom}`);
    }
  }

  const lines: string[] = [
    "---",
    `title: "LexiTrace 金句与长难句库 (${exportedAt})"`,
    `exported_at: ${exportedAt}`,
    `sentence_count: ${sentences.length}`,
    `source_docs: ${grouped.size}`,
    "tags:",
    "  - lexitrace",
    "  - english-sentences",
    ...Array.from(domainTags).map((t) => `  - ${yamlEscape(t)}`),
    "---",
    "",
    `# LexiTrace 金句与长难句库（${exportedAt}）`,
    "",
    `> 共收录 **${sentences.length}** 条划线句子，来自 **${grouped.size}** 篇文章。`,
    "",
  ];

  for (const [docId, items] of grouped.entries()) {
    const doc = docMap.get(docId);
    const title = doc?.title || "未知文章";
    lines.push(`## [[${title.replace(/[[\]]/g, "")}]]`);
    if (doc?.sourceUrl) {
      lines.push(`- 原文链接：${doc.sourceUrl}`);
    }
    lines.push("");

    const ordered = [...items].sort((a, b) => a.paragraphIndex - b.paragraphIndex);
    for (const item of ordered) {
      lines.push(`> ${item.selectedText.trim()}`);
      lines.push("");
      if (item.translation?.trim()) {
        lines.push(`- **译文**：${item.translation.trim()}`);
      }
      if (item.grammarNote?.trim()) {
        lines.push(`- **句法结构**：${item.grammarNote.trim()}`);
      }
      if (item.explainNote?.trim()) {
        lines.push(`- **AI 解析**：${item.explainNote.trim()}`);
      }
      if (item.userNote?.trim()) {
        lines.push(`- **我的批注**：${item.userNote.trim()}`);
      }
      lines.push(`- *出处：第 ${item.paragraphIndex + 1} 段*`);
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports a rolling N-day (default 7 days) Obsidian weekly reading & recall digest
 * covering newly read articles, newly collected vocabulary, annotated sentences,
 * concept cards, and Cornell retellings.
 */
export function exportWeeklyDigestMarkdown(opts: {
  state: KnowledgeState;
  days?: number;
  now?: Date;
}): string {
  const { state, days = 7, now = new Date() } = opts;
  const endDate = now.toISOString().slice(0, 10);
  const cutoffMs = now.getTime() - days * 86_400_000;
  const startDate = new Date(cutoffMs).toISOString().slice(0, 10);

  const inWindow = (iso?: string) => {
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && t >= cutoffMs && t <= now.getTime() + 60_000;
  };

  const docMap = new Map<string, DocumentItem>();
  for (const d of state.documents) docMap.set(d.id, d);

  const recentDocs = state.documents.filter((d) => {
    const progress = state.readingProgress[d.id];
    return inWindow(d.updatedAt) || inWindow(d.createdAt) || inWindow(progress?.lastReadAt);
  });

  const recentVocab = state.vocabCards.filter((v) => inWindow(v.createdAt));
  const recentSentences = state.highlights.filter(
    (h) => h.type === "sentence" && inWindow(h.createdAt)
  );
  const recentConcepts = state.concepts.filter((c) => inWindow(c.createdAt));
  const recentNotes = state.cornellNotes.filter((n) => inWindow(n.updatedAt));

  const vocabDocMap = new Map<string, string>();
  for (const h of state.highlights) {
    if (h.type !== "word") continue;
    const key = (h.lemma || h.selectedText || "").trim().toLowerCase();
    if (key && !vocabDocMap.has(`lemma:${key}`)) {
      vocabDocMap.set(`lemma:${key}`, h.documentId);
    }
  }

  const totalReadingSeconds = recentDocs.reduce(
    (sum, d) => sum + (state.readingProgress[d.id]?.totalReadingSeconds ?? 0),
    0
  );
  const totalReadingMinutes = Math.round(totalReadingSeconds / 60);

  const lines: string[] = [
    "---",
    `title: "LexiTrace 精读周报 (${startDate} ~ ${endDate})"`,
    `period_start: ${startDate}`,
    `period_end: ${endDate}`,
    `days: ${days}`,
    `docs_touched: ${recentDocs.length}`,
    `new_vocab: ${recentVocab.length}`,
    `new_sentences: ${recentSentences.length}`,
    `new_concepts: ${recentConcepts.length}`,
    `new_notes: ${recentNotes.length}`,
    "tags:",
    "  - lexitrace",
    "  - weekly-digest",
    "---",
    "",
    `# LexiTrace 精读周报（${startDate} ~ ${endDate}）`,
    "",
    "## 本周复盘概览",
    `- 精读 / 推进文章：**${recentDocs.length}** 篇${totalReadingMinutes > 0 ? `（累计精读约 ${totalReadingMinutes} 分钟）` : ""}`,
    `- 新增生词卡：**${recentVocab.length}** 个`,
    `- 划线金句与长难句：**${recentSentences.length}** 条`,
    `- 沉淀概念卡片：**${recentConcepts.length}** 张`,
    `- 康奈尔笔记 / 复述：**${recentNotes.length}** 篇`,
    "",
  ];

  lines.push("## 精读文章");
  if (recentDocs.length === 0) {
    lines.push("- 本周期暂无新推进的文章。");
  } else {
    for (const doc of recentDocs) {
      const statusLabel = doc.status === "done" ? "已读完" : "精读中";
      const progress = state.readingProgress[doc.id];
      const pct = progress?.progressPercent ? ` · ${Math.round(progress.progressPercent)}%` : "";
      lines.push(`- [[${doc.title.replace(/[[\]]/g, "")}]]（${statusLabel}${pct}）`);
    }
  }
  lines.push("");

  lines.push("## 新增核心词汇");
  if (recentVocab.length === 0) {
    lines.push("- 本周期暂无新增生词。");
  } else {
    for (const v of recentVocab) {
      const rawDef = (v.meaning || "").replace(/\s+/g, " ").trim();
      const sourceDocId =
        vocabDocMap.get(v.id) ??
        vocabDocMap.get(`lemma:${(v.lemma || v.word).trim().toLowerCase()}`);
      const sourceDoc = sourceDocId ? docMap.get(sourceDocId) : undefined;
      const docDomain = sourceDoc?.paragraphs?.length ? detectArticleDomain(sourceDoc.paragraphs) : "general";
      const def = rawDef
        ? resolveContextualGloss(v.lemma || v.word, rawDef, docDomain) || rawDef
        : "";
      const sourceLink = sourceDoc ? ` — [[${sourceDoc.title.replace(/[[\]]/g, "")}]]` : "";
      lines.push(`- **[[${v.word}]]**${v.phonetic ? ` /${v.phonetic}/` : ""}：${def || "（待补充释义）"}${sourceLink}`);
    }
  }
  lines.push("");

  lines.push("## 本周金句与批注");
  if (recentSentences.length === 0) {
    lines.push("- 本周期暂无新增句子划线。");
  } else {
    for (const s of recentSentences) {
      const docTitle = docMap.get(s.documentId)?.title || "未知文章";
      lines.push(`> ${s.selectedText.trim()}`);
      if (s.userNote?.trim()) {
        lines.push(`- 批注：${s.userNote.trim()}`);
      } else if (s.translation?.trim()) {
        lines.push(`- 译文：${s.translation.trim()}`);
      }
      lines.push(`- 出处：[[${docTitle.replace(/[[\]]/g, "")}]]`);
      lines.push("");
    }
  }

  if (recentConcepts.length > 0) {
    lines.push("## 沉淀概念卡片");
    for (const c of recentConcepts) {
      lines.push(
        `- **${c.title}**${c.englishTerm ? ` (${c.englishTerm})` : ""}：${c.summary || ""}`
      );
    }
    lines.push("");
  }

  if (recentNotes.length > 0) {
    lines.push("## 康奈尔复述与笔记");
    for (const n of recentNotes) {
      const docTitle = docMap.get(n.documentId)?.title || "未知文章";
      const excerpt = (n.retelling || n.summary || "").trim().slice(0, 180);
      lines.push(`- [[${docTitle.replace(/[[\]]/g, "")}]]：${excerpt || "（已更新笔记）"}`);
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports a single highlighted sentence as a standalone Obsidian card
 * suitable for pasting directly into a `02-长难句库/` vault note.
 */
export function exportSingleSentenceCardMarkdown(
  sentence: HighlightItem,
  doc?: DocumentItem,
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const title = doc?.title || "未知文章";
  const safeTitle = title.replace(/[[\]]/g, "");
  const lines: string[] = [
    "---",
    "type: sentence-card",
    `source: "[[${safeTitle}]]"`,
    `paragraph: ${sentence.paragraphIndex + 1}`,
    `created_at: ${sentence.createdAt.slice(0, 10)}`,
    `exported_at: ${exportedAt}`,
    "tags:",
    "  - lexitrace",
    "  - 长难句卡片",
    "---",
    "",
    `> ${sentence.selectedText.trim()}`,
    "",
    `- **出处**：[[${safeTitle}]]（第 ${sentence.paragraphIndex + 1} 段）`,
  ];
  if (doc?.sourceUrl) {
    lines.push(`- **原文链接**：${doc.sourceUrl}`);
  }
  if (sentence.translation?.trim()) {
    lines.push(`- **精准译文**：${sentence.translation.trim()}`);
  }
  if (sentence.grammarNote?.trim()) {
    lines.push(`- **句法结构**：${sentence.grammarNote.trim()}`);
  }
  if (sentence.explainNote?.trim()) {
    lines.push("", "### 深度解析", sentence.explainNote.trim());
  }
  if (sentence.userNote?.trim()) {
    lines.push("", "### 我的批注", sentence.userNote.trim());
  }
  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports a single vocabulary card as a standalone Obsidian Markdown card
 * with YAML frontmatter, contextual gloss, personal note, and source sentences.
 */
export function exportSingleVocabCardMarkdown(
  card: VocabCard,
  highlights: HighlightItem[],
  documents: DocumentItem[],
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const lemmaKey = (card.lemma || card.word).trim().toLowerCase();
  const wordKey = card.word.trim().toLowerCase();
  const docMap = new Map<string, DocumentItem>(documents.map((d) => [d.id, d]));
  const occs = highlights
    .filter(
      (h) =>
        h.type === "word" &&
        ((h.lemma && h.lemma.trim().toLowerCase() === lemmaKey) ||
          h.selectedText.trim().toLowerCase() === wordKey)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const primaryOcc = occs[0];
  const primaryDoc = primaryOcc ? docMap.get(primaryOcc.documentId) : undefined;
  const domain = primaryDoc?.paragraphs?.length
    ? detectArticleDomain(primaryDoc.paragraphs)
    : primaryOcc?.contextSentence
    ? detectArticleDomain([primaryOcc.contextSentence])
    : "general";

  const rawMeaning = (card.meaning || "").replace(/\r?\n+/g, "；").trim();
  const meaning = rawMeaning
    ? resolveContextualGloss(card.lemma || card.word, rawMeaning, domain, primaryOcc?.contextSentence) || rawMeaning
    : "";
  const isPhrase = card.word.includes(" ") || Boolean(card.lemma && card.lemma.includes(" "));
  const tags = ["lexitrace", isPhrase ? "词组卡片" : "生词卡片"];
  if (domain !== "general") tags.push(`domain/${domain}`);

  const lines: string[] = [
    "---",
    "type: vocab-card",
    `word: ${yamlEscape(card.word)}`,
  ];
  if (card.lemma && card.lemma.toLowerCase() !== card.word.toLowerCase()) {
    lines.push(`lemma: ${yamlEscape(card.lemma)}`);
  }
  if (card.phonetic?.trim()) {
    lines.push(`phonetic: ${yamlEscape(`/${card.phonetic.replace(/^\/|\/$/g, "")}/`)}`);
  }
  if (card.pos?.trim()) {
    lines.push(`pos: ${yamlEscape(card.pos.trim())}`);
  }
  lines.push(
    `status: ${card.status}`,
    `created_at: ${(card.createdAt || exportedAt).slice(0, 10)}`,
    `exported_at: ${exportedAt}`,
    "tags:",
    ...tags.map((t) => `  - ${yamlEscape(t)}`),
    "---",
    "",
    `# ${card.word}`
  );
  const metaBits = [
    card.phonetic?.trim() ? `\`/${card.phonetic.replace(/^\/|\/$/g, "")}/\`` : "",
    card.pos?.trim() ? `*${card.pos.trim()}*` : "",
  ].filter(Boolean);
  if (metaBits.length > 0) {
    lines.push("", metaBits.join(" · "));
  }
  if (meaning) {
    lines.push("", `- **核心释义**：${meaning}`);
  }
  if (card.personalNote?.trim()) {
    lines.push(`- **记忆备注**：${card.personalNote.trim()}`);
  }
  if (card.collocations && card.collocations.length > 0) {
    lines.push(`- **常见搭配**：${card.collocations.join(" · ")}`);
  }
  if (occs.length > 0) {
    lines.push("", "## 原文语境", "");
    for (const occ of occs.slice(0, 5)) {
      const doc = docMap.get(occ.documentId);
      const safeTitle = (doc?.title || "未知文章").replace(/[[\]]/g, "");
      if (occ.contextSentence?.trim()) {
        lines.push(`> ${occ.contextSentence.trim()}`);
      }
      lines.push(`- 出处：[[${safeTitle}]]（第 ${occ.paragraphIndex + 1} 段）`);
      if (occ.translation?.trim()) {
        lines.push(`- 译文：${occ.translation.trim()}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports concept cards to an Obsidian-friendly Markdown note with YAML frontmatter
 * and wikilinks to source documents and related vocabulary.
 */
export function exportConceptsToMarkdown(
  concepts: ConceptCard[],
  documents: DocumentItem[],
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const docMap = new Map<string, DocumentItem>();
  for (const d of documents) docMap.set(d.id, d);

  const lines: string[] = [
    "---",
    `title: "LexiTrace 概念知识库 (${exportedAt})"`,
    `exported_at: ${exportedAt}`,
    `concept_count: ${concepts.length}`,
    "tags:",
    "  - lexitrace",
    "  - concepts",
    "---",
    "",
    `# LexiTrace 概念知识库（${exportedAt}）`,
    "",
    `> 共沉淀 **${concepts.length}** 张概念卡片。`,
    "",
  ];

  for (const c of concepts) {
    const heading = c.englishTerm ? `${c.title}（${c.englishTerm}）` : c.title;
    lines.push(`## ${heading}`);
    const doc = c.documentId ? docMap.get(c.documentId) : undefined;
    if (doc) {
      lines.push(`- **关联文章**：[[${doc.title.replace(/[[\]]/g, "")}]]`);
    }
    if (c.summary?.trim()) {
      lines.push(`- **核心释义**：${c.summary.trim()}`);
    }
    if (c.example?.trim()) {
      lines.push(`- **典型例证**：${c.example.trim()}`);
    }
    if (c.relatedWords?.length) {
      lines.push(
        `- **关联词汇**：${c.relatedWords.map((w) => `[[${w.replace(/[[\]]/g, "")}]]`).join(" · ")}`
      );
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports a single concept card as a standalone Obsidian Markdown card
 * with YAML frontmatter and wikilinks to source document and related words.
 */
export function exportSingleConceptCardMarkdown(
  concept: ConceptCard,
  doc?: DocumentItem,
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const safeDocTitle = doc ? doc.title.replace(/[[\]]/g, "") : "";
  const docDomain = doc?.paragraphs?.length ? detectArticleDomain(doc.paragraphs) : "general";
  const tags = ["lexitrace", "concept-card"];
  if (docDomain !== "general") tags.push(`domain/${docDomain}`);
  const lines: string[] = [
    "---",
    "type: concept-card",
    `title: ${yamlEscape(concept.title)}`,
  ];
  if (concept.englishTerm?.trim()) {
    lines.push(`english_term: ${yamlEscape(concept.englishTerm.trim())}`);
  }
  if (safeDocTitle) {
    lines.push(`source: "[[${safeDocTitle}]]"`);
  }
  lines.push(
    `created_at: ${(concept.createdAt || exportedAt).slice(0, 10)}`,
    `exported_at: ${exportedAt}`,
    "tags:",
    ...tags.map((t) => `  - ${yamlEscape(t)}`),
    "---",
    "",
    `# ${concept.title}${concept.englishTerm?.trim() ? `（${concept.englishTerm.trim()}）` : ""}`,
    ""
  );
  if (concept.summary?.trim()) {
    lines.push(`- **核心释义**：${concept.summary.trim()}`);
  }
  if (concept.example?.trim()) {
    lines.push(`- **典型例证**：${concept.example.trim()}`);
  }
  if (safeDocTitle) {
    lines.push(`- **出自文章**：[[${safeDocTitle}]]`);
  }
  if (concept.relatedWords?.length) {
    lines.push(
      `- **关联词汇**：${concept.relatedWords.map((w) => `[[${w.replace(/[[\]]/g, "")}]]`).join(" · ")}`
    );
  }
  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports lookup history items into an Obsidian-friendly Markdown log
 * with frequency counts and contextual gloss resolution.
 */
export function exportLookupHistoryMarkdown(
  items: LookupHistoryItem[],
  documents: DocumentItem[],
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const docMap = new Map<string, DocumentItem>(documents.map((d) => [d.id, d]));
  const freqMap = new Map<string, number>();
  for (const item of items) {
    const key = (item.lemma || item.selectedText).trim().toLowerCase();
    if (key) freqMap.set(key, (freqMap.get(key) || 0) + 1);
  }

  const lines: string[] = [
    "---",
    `title: "LexiTrace 查词记录 (${exportedAt})"`,
    `exported_at: ${exportedAt}`,
    `lookup_count: ${items.length}`,
    "tags:",
    "  - lexitrace",
    "  - lookup-history",
    "---",
    "",
    `# LexiTrace 查词记录（${exportedAt}）`,
    "",
    `> 共导出 **${items.length}** 条查词与查句记录。`,
    "",
  ];

  for (const item of items) {
    const doc = docMap.get(item.documentId);
    const docDomain = doc?.paragraphs?.length ? detectArticleDomain(doc.paragraphs) : "general";
    const key = (item.lemma || item.selectedText).trim().toLowerCase();
    const freq = freqMap.get(key) || 1;
    const rawMeaning = (item.translation || "").replace(/\r?\n+/g, "；").trim();
    const resolved =
      item.mode === "word" && rawMeaning
        ? resolveContextualGloss(item.lemma || item.selectedText, rawMeaning, docDomain, item.contextSentence) || rawMeaning
        : rawMeaning;
    const phon = item.phonetic ? ` \`/${item.phonetic.replace(/^\/|\/$/g, "")}/\`` : "";
    const freqTag = freq >= 2 ? `（查过 ${freq} 次）` : "";
    lines.push(`- **[[${item.selectedText}]]**${phon}${freqTag}${resolved ? `：${resolved}` : ""}`);
    if (item.contextSentence?.trim()) {
      lines.push(`  - 原句：${item.contextSentence.trim()}`);
    }
    if (doc) {
      lines.push(`  - 出处：[[${doc.title.replace(/[[\]]/g, "")}]]（第 ${item.paragraphIndex + 1} 段）`);
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Exports a single document's Cornell note (cues, summary, retelling)
 * into an Obsidian Markdown note.
 */
export function exportCornellNoteToMarkdown(
  note: Pick<CornellNote, "cues" | "summary" | "retelling" | "updatedAt">,
  doc?: Pick<DocumentItem, "title" | "sourceUrl">,
  exportedAt = new Date().toISOString().slice(0, 10)
): string {
  const safeTitle = (doc?.title || "未命名文章").replace(/[[\]]/g, "");
  const lines: string[] = [
    "---",
    `title: "${safeTitle.replace(/"/g, '\\"')} — 康奈尔笔记"`,
    `source: "[[${safeTitle}]]"`,
    `updated_at: ${(note.updatedAt || exportedAt).slice(0, 10)}`,
    `exported_at: ${exportedAt}`,
    "tags:",
    "  - lexitrace",
    "  - cornell-note",
    "---",
    "",
    `# [[${safeTitle}]] — 康奈尔精读笔记`,
    "",
  ];

  if (doc?.sourceUrl) {
    lines.push(`- **原文链接**：${doc.sourceUrl}`, "");
  }

  lines.push("## 线索与自测提问");
  if (note.cues.length === 0) {
    lines.push("- （暂无线索提问）");
  } else {
    for (const cue of note.cues) {
      lines.push(`- **Q**: ${cue.question.trim()}`);
      if (cue.answer?.trim()) {
        lines.push(`  - **A**: ${cue.answer.trim()}`);
      }
    }
  }
  lines.push("");

  lines.push("## 核心摘要");
  lines.push(note.summary?.trim() || "（暂无摘要）");
  lines.push("");

  lines.push("## 我的复述（费曼输出）");
  lines.push(note.retelling?.trim() || "（暂无复述）");
  lines.push("");

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Shared browser download helper for exported Markdown / TSV / JSON text files.
 * Prevents duplicating Blob + ObjectURL + anchor boilerplate across views.
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = "text/markdown;charset=utf-8"
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadBinaryFile(
  filename: string,
  bytes: Uint8Array,
  mimeType = "application/zip"
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface ZipEntry {
  path: string;
  content: string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Zero-dependency Store-mode ZIP archiver with UTF-8 filename flag (0x0800),
 * compatible with macOS Finder, Windows Explorer, and standard unzip tools.
 */
export function createZipArchive(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanPath = entry.path.replace(/^\/+/, "");
    const nameBytes = encoder.encode(cleanPath);
    const dataBytes = encoder.encode(entry.content);
    const checksum = crc32(dataBytes);

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Compression method: Store (0)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5921, true); // Mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Compression: Store
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5921, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

function uniqueVaultPath(folder: string, filename: string, used: Set<string>): string {
  const base = filename.replace(/\.md$/i, "");
  let candidate = `${folder}/${base}.md`;
  let seq = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${folder}/${base}-${seq}.md`;
    seq += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Builds the complete Obsidian Vault file tree by reusing all existing LexiTrace Markdown
 * exporters (articles, sentences, concepts, Cornell notes, weekly digest, and MOC dashboard).
 */
export function buildObsidianVaultFiles(
  state: KnowledgeState,
  exportedAt = new Date().toISOString()
): ZipEntry[] {
  const dateStr = exportedAt.slice(0, 10);
  const used = new Set<string>();
  const entries: ZipEntry[] = [];
  const docMap = new Map(state.documents.map((d) => [d.id, d]));
  const cornellByDoc = new Map(state.cornellNotes.map((n) => [n.documentId, n]));

  const articleLinks: string[] = [];
  const cornellLinks: string[] = [];

  // 1. 01-精读文章/
  for (const doc of state.documents) {
    const filename = buildObsidianFilename(doc.title);
    const path = uniqueVaultPath("01-精读文章", filename, used);
    const linkName = path.replace(/^01-精读文章\//, "").replace(/\.md$/i, "");
    articleLinks.push(`- [[${linkName}]]${doc.author ? ` — ${doc.author}` : ""}`);
    const md = exportArticleToObsidianMarkdown({
      doc,
      highlights: state.highlights.filter((h) => h.documentId === doc.id),
      vocabCards: state.vocabCards,
      concepts: state.concepts.filter((c) => c.documentId === doc.id),
      cornellNote: cornellByDoc.get(doc.id),
      exportedAt,
    });
    entries.push({ path, content: md });
  }

  // 2. 02-长难句与概念/
  entries.push({
    path: "02-长难句与概念/长难句库.md",
    content: exportSentencesToMarkdown(state.highlights, state.documents, dateStr),
  });
  entries.push({
    path: "02-长难句与概念/概念卡片库.md",
    content: exportConceptsToMarkdown(state.concepts, state.documents, dateStr),
  });

  // 3. 03-康奈尔笔记/
  for (const note of state.cornellNotes) {
    const doc = docMap.get(note.documentId);
    const baseTitle = doc?.title || `康奈尔笔记-${note.id}`;
    const filename = buildObsidianFilename(`${baseTitle}-康奈尔笔记`);
    const path = uniqueVaultPath("03-康奈尔笔记", filename, used);
    const linkName = path.replace(/^03-康奈尔笔记\//, "").replace(/\.md$/i, "");
    cornellLinks.push(`- [[${linkName}]]`);
    entries.push({
      path,
      content: exportCornellNoteToMarkdown(note, doc, dateStr),
    });
  }

  // 4. 04-复盘看板/
  entries.push({
    path: "04-复盘看板/本周精读周报.md",
    content: exportWeeklyDigestMarkdown({
      state,
      days: 7,
      now: new Date(exportedAt),
    }),
  });

  const sentenceCount = state.highlights.filter((h) => h.type === "sentence").length;
  const dashboardLines: string[] = [
    "---",
    'title: "英语精读复盘台"',
    `exported_at: ${dateStr}`,
    "source: LexiTrace",
    "tags: [lexitrace, moc, dashboard]",
    "---",
    "",
    "# 英语精读复盘台（LexiTrace Obsidian Vault）",
    "",
    `> 导出日期：${dateStr} · 共 **${state.documents.length}** 篇精读文章、**${state.vocabCards.length}** 张词卡、**${sentenceCount}** 条划线金句、**${state.concepts.length}** 张概念卡、**${state.cornellNotes.length}** 份康奈尔笔记。`,
    "",
    "## 核心索引",
    "- [[本周精读周报]]",
    "- [[长难句库]]",
    "- [[概念卡片库]]",
    "",
    "## 精读文章（01-精读文章）",
    ...(articleLinks.length > 0 ? articleLinks : ["（暂无文章）"]),
    "",
  ];
  if (cornellLinks.length > 0) {
    dashboardLines.push("## 康奈尔笔记（03-康奈尔笔记）");
    dashboardLines.push(...cornellLinks);
    dashboardLines.push("");
  }

  entries.unshift({
    path: "04-复盘看板/英语精读复盘台.md",
    content: dashboardLines.join("\n"),
  });

  return entries;
}

export function exportObsidianVaultZip(
  state: KnowledgeState,
  exportedAt = new Date().toISOString()
): { bytes: Uint8Array; fileCount: number } {
  const files = buildObsidianVaultFiles(state, exportedAt);
  return {
    bytes: createZipArchive(files),
    fileCount: files.length,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates a print-ready, publication-grade bilingual study handout HTML document
 * suitable for browser Print -> Save as PDF (iPad GoodNotes / paper intensive reading).
 */
export function exportArticleToPrintableHtml(opts: {
  doc: DocumentItem;
  highlights: HighlightItem[];
  vocabCards: VocabCard[];
  cornellNote?: CornellNote;
  concepts?: ConceptCard[];
  translations?: Record<string, string>;
  guideAnnotations?: Record<string, ParagraphGuideAnnotation>;
  exportedAt?: string;
}): string {
  const {
    doc,
    highlights,
    vocabCards,
    cornellNote,
    concepts = [],
    translations = doc.studyGuide?.paragraphTranslations || {},
    guideAnnotations = doc.studyGuide?.paragraphAnnotations,
    exportedAt = new Date().toISOString().slice(0, 10),
  } = opts;

  const docHighlights = highlights.filter((h) => h.documentId === doc.id);
  const sentenceHls = docHighlights.filter((h) => h.type === "sentence");
  const wordLemmas = new Set(
    docHighlights
      .filter((h) => h.type === "word")
      .map((h) => (h.lemma || h.selectedText).trim().toLowerCase())
      .filter(Boolean)
  );
  const docVocab = vocabCards.filter(
    (v) =>
      wordLemmas.has((v.lemma || v.word).trim().toLowerCase()) ||
      wordLemmas.has(v.word.trim().toLowerCase())
  );
  const docConcepts = concepts.filter((c) => c.documentId === doc.id);

  const hasTranslations = Object.keys(translations).length > 0;
  const textParagraphs = (doc.paragraphs || [])
    .map((p, idx) => ({ p: p.trim(), idx }))
    .filter(({ p }) => p && !p.startsWith("[图片]") && !p.startsWith("[代码块]"));

  const bodyHtml = textParagraphs
    .slice(0, 260)
    .map(({ p, idx }) => {
      const tr = translations[String(idx)]?.trim();
      const isHeading = /^#{1,3}\s+/.test(p);
      const cleanText = isHeading ? p.replace(/^#{1,3}\s+/, "") : p;
      if (isHeading) {
        return `<div class="para-row heading-row${hasTranslations && tr ? " split" : ""}">
          <h3 class="en-heading">${escapeHtml(cleanText)}</h3>
          ${hasTranslations && tr ? `<div class="zh-heading">${escapeHtml(tr)}</div>` : ""}
        </div>`;
      }
      return `<div class="para-row${hasTranslations && tr ? " split" : ""}">
        <p class="en-para">${escapeHtml(cleanText)}</p>
        ${hasTranslations && tr ? `<p class="zh-para">${escapeHtml(tr)}</p>` : ""}
      </div>`;
    })
    .join("\n");

  const docDomain = detectArticleDomain(doc.paragraphs || []);
  const vocabCtxByKey = new Map<string, string>();
  for (const h of docHighlights) {
    if (h.type !== "word" || !h.contextSentence) continue;
    const key = (h.lemma || h.selectedText).trim().toLowerCase();
    if (key && !vocabCtxByKey.has(key)) vocabCtxByKey.set(key, h.contextSentence);
  }

  const vocabHtml =
    docVocab.length > 0
      ? `<section class="section">
          <h2>本篇生词表（${docVocab.length} 词）</h2>
          <table>
            <thead><tr><th>词条</th><th>音标 / 词性</th><th>释义与备注</th></tr></thead>
            <tbody>
              ${docVocab
                .map((v) => {
                  const ctx =
                    vocabCtxByKey.get((v.lemma || v.word).trim().toLowerCase()) ||
                    vocabCtxByKey.get(v.word.trim().toLowerCase());
                  const resolvedMeaning = v.meaning
                    ? resolveContextualGloss(v.lemma || v.word, v.meaning, docDomain, ctx) || v.meaning
                    : "";
                  return `<tr>
                    <td class="word-cell">${escapeHtml(v.word)}</td>
                    <td class="meta-cell">${escapeHtml(
                      [v.phonetic ? `/${v.phonetic.replace(/^\/|\/$/g, "")}/` : "", v.pos || ""]
                        .filter(Boolean)
                        .join(" ")
                    )}</td>
                    <td>${escapeHtml(resolvedMeaning)}${
                      v.personalNote
                        ? `<div class="note-sub">备注：${escapeHtml(v.personalNote)}</div>`
                        : ""
                    }</td>
                  </tr>`;
                })
                .join("\n")}
            </tbody>
          </table>
        </section>`
      : "";

  const sentencesHtml =
    sentenceHls.length > 0
      ? `<section class="section">
          <h2>长难句与划线批注（${sentenceHls.length} 条）</h2>
          ${sentenceHls
            .map(
              (s) => `<div class="quote-card">
                <blockquote>${escapeHtml(s.selectedText)}</blockquote>
                ${s.translation ? `<p class="quote-meta"><strong>译文：</strong>${escapeHtml(s.translation)}</p>` : ""}
                ${s.userNote ? `<p class="quote-meta"><strong>批注：</strong>${escapeHtml(s.userNote)}</p>` : ""}
              </div>`
            )
            .join("\n")}
        </section>`
      : "";

  const conceptsHtml =
    docConcepts.length > 0
      ? `<section class="section">
          <h2>核心概念卡（${docConcepts.length} 个）</h2>
          ${docConcepts
            .map(
              (c) => `<div class="quote-card">
                <div class="concept-title">${escapeHtml(c.title)}${
                  c.englishTerm ? ` <span>(${escapeHtml(c.englishTerm)})</span>` : ""
                }</div>
                <p class="quote-meta">${escapeHtml(c.summary)}</p>
              </div>`
            )
            .join("\n")}
        </section>`
      : "";

  const cornellHtml =
    cornellNote &&
    (cornellNote.summary?.trim() || cornellNote.retelling?.trim() || cornellNote.cues.length > 0)
      ? `<section class="section">
          <h2>康奈尔精读笔记</h2>
          ${
            cornellNote.cues.length > 0
              ? `<div class="cues-list">${cornellNote.cues
                  .map(
                    (c) => `<div class="quote-card">
                      <p class="quote-meta"><strong>Q：</strong>${escapeHtml(c.question)}</p>
                      <p class="quote-meta"><strong>A：</strong>${escapeHtml(c.answer)}</p>
                    </div>`
                  )
                  .join("\n")}</div>`
              : ""
          }
          ${cornellNote.summary?.trim() ? `<p class="quote-meta"><strong>核心摘要：</strong>${escapeHtml(cornellNote.summary)}</p>` : ""}
          ${cornellNote.retelling?.trim() ? `<p class="quote-meta"><strong>我的复述：</strong>${escapeHtml(cornellNote.retelling)}</p>` : ""}
        </section>`
      : "";

  const metaParts = [
    doc.author ? `作者：${doc.author}` : "",
    `导出日期：${exportedAt}`,
    doc.sourceUrl ? `来源：${doc.sourceUrl}` : "",
  ].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.title)} — LexiTrace 精读讲义</title>
  <style>
    @page { size: A4; margin: 18mm 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 32px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", sans-serif;
      color: #1d1d1f;
      background: #fff;
      line-height: 1.72;
      max-width: 920px;
      margin-left: auto;
      margin-right: auto;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    .print-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 16px;
      margin-bottom: 28px;
      background: #f5f5f7;
      border: 1px solid rgba(0, 0, 0, 0.06);
      border-radius: 14px;
      font-size: 12.5px;
      color: #6e6e73;
    }
    .print-btn {
      background: #0071e3;
      color: #fff;
      border: 0;
      border-radius: 999px;
      padding: 7px 16px;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: opacity 0.15s ease;
    }
    .print-btn:hover { opacity: 0.9; }
    header { border-bottom: 1px solid #1d1d1f; padding-bottom: 18px; margin-bottom: 26px; }
    .kicker {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #86868b;
      margin-bottom: 8px;
    }
    h1 {
      font-family: "New York", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif;
      font-kerning: normal;
      font-feature-settings: "kern" 1, "liga" 1;
      font-size: 28px;
      line-height: 1.22;
      letter-spacing: -0.02em;
      text-wrap: balance;
      margin: 0 0 10px;
    }
    .meta { font-size: 12px; color: #6e6e73; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
    .summary { margin-top: 14px; padding: 10px 14px; background: #f8f8fa; border-left: 2px solid #1d1d1f; font-size: 13.5px; color: #3a3a3e; }
    h2 { font-size: 16.5px; letter-spacing: -0.01em; margin: 30px 0 12px; padding-bottom: 6px; border-bottom: 1px solid rgba(0, 0, 0, 0.08); break-after: avoid; }
    .para-row { margin-bottom: 15px; break-inside: avoid; orphans: 3; widows: 3; }
    .para-row.split { display: grid; grid-template-columns: 1.15fr 1fr; gap: 22px; align-items: start; }
    .en-heading {
      font-family: "New York", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
      font-kerning: normal;
      font-size: 17px;
      letter-spacing: -0.01em;
      margin: 14px 0 4px;
      break-after: avoid;
    }
    .zh-heading { font-size: 14px; color: #515154; margin: 16px 0 4px; border-left: 1.5px solid rgba(0, 0, 0, 0.12); padding-left: 12px; break-after: avoid; }
    .en-para {
      font-family: "New York", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif;
      font-kerning: normal;
      font-feature-settings: "kern" 1, "liga" 1;
      font-size: 14.5px;
      line-height: 1.76;
      margin: 0;
    }
    .zh-para { font-size: 13.5px; line-height: 1.76; color: #424245; margin: 0; border-left: 1.5px solid rgba(0, 0, 0, 0.12); padding-left: 12px; }
    .section { margin-top: 28px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    thead { display: table-header-group; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid rgba(0, 0, 0, 0.07); vertical-align: top; overflow-wrap: anywhere; }
    th { background: #f5f5f7; font-weight: 600; color: #3a3a3e; font-size: 12px; }
    .word-cell { font-family: "New York", "Iowan Old Style", Palatino, Georgia, serif; font-weight: 600; white-space: nowrap; }
    .meta-cell { color: #6e6e73; font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .note-sub { margin-top: 4px; color: #6e6e73; font-size: 12px; }
    .quote-card { padding: 11px 14px; margin-bottom: 10px; background: #fafafa; border-radius: 10px; border: 1px solid rgba(0, 0, 0, 0.07); break-inside: avoid; }
    blockquote { margin: 0 0 6px; padding-left: 12px; border-left: 2px solid rgba(29, 29, 31, 0.35); font-family: "New York", "Iowan Old Style", Palatino, Georgia, serif; font-size: 14px; }
    .quote-meta { margin: 4px 0; font-size: 13px; color: #3a3a3e; }
    .concept-title { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
    .concept-title span { font-weight: 400; color: #6e6e73; }
    @media print {
      body { padding: 0; max-width: none; }
      .print-bar { display: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <span>LexiTrace 精读讲义 · 支持打印或「另存为 PDF」</span>
    <button class="print-btn" onclick="window.print()">打印 / 另存 PDF</button>
  </div>
  <header>
    <div class="kicker">LexiTrace · 精读讲义</div>
    <h1>${escapeHtml(doc.title)}</h1>
    <div class="meta">${escapeHtml(metaParts.join(" · "))}</div>
    ${doc.summary ? `<div class="summary">${escapeHtml(doc.summary)}</div>` : ""}
  </header>
  <main>
    ${bodyHtml || '<p class="meta">（正文为空或尚未加载）</p>'}
  </main>
  ${vocabHtml}
  ${sentencesHtml}
  ${conceptsHtml}
  ${(() => {
    if (!guideAnnotations || Object.keys(guideAnnotations).length === 0) return "";
    const articleDomain = detectArticleDomain(doc.paragraphs || []);
    const orderedKeys = Object.keys(guideAnnotations).sort((a, b) => Number(a) - Number(b));
    const blocks = orderedKeys
      .map((key) => {
        const ann = guideAnnotations[key];
        if (!ann) return "";
        const hasAny =
          (ann.phrases?.length ?? 0) > 0 ||
          (ann.structures?.length ?? 0) > 0 ||
          (ann.nuancedWords?.length ?? 0) > 0;
        if (!hasAny) return "";
        const pNum = Number.isFinite(Number(key)) ? Number(key) + 1 : key;
        const paraCtx = Number.isFinite(Number(key)) ? doc.paragraphs?.[Number(key)] : undefined;
        const phrasesPart =
          ann.phrases && ann.phrases.length > 0
            ? `<p class="quote-meta"><strong>词组：</strong>${ann.phrases
                .map((p) => {
                  const resolved = resolveContextualGloss(p.lemma || p.text, p.meaning || "", articleDomain, paraCtx);
                  return `<span><strong>${escapeHtml(p.text)}</strong>${resolved ? `（${escapeHtml(resolved)}）` : ""}</span>`;
                })
                .join(" · ")}</p>`
            : "";
        const nuancedPart =
          ann.nuancedWords && ann.nuancedWords.length > 0
            ? `<p class="quote-meta"><strong>熟词僻义：</strong>${ann.nuancedWords
                .map((nw) => `<span><strong>${escapeHtml(nw.word)}</strong>：${escapeHtml(nw.commonMeaning)} → ${escapeHtml(nw.contextMeaning)}</span>`)
                .join(" · ")}</p>`
            : "";
        const structPart =
          ann.structures && ann.structures.length > 0
            ? ann.structures
                .map(
                  (st) => `<div style="margin-top:6px">
                    <blockquote>${escapeHtml(st.sentence)}</blockquote>
                    <p class="quote-meta"><strong>${escapeHtml(st.pattern)}</strong>${st.skeleton ? ` · 主干：${escapeHtml(st.skeleton)}` : ""}</p>
                    ${st.breakdown ? `<p class="quote-meta">${escapeHtml(st.breakdown)}</p>` : ""}
                    ${st.imitation ? `<p class="quote-meta"><strong>仿写模板：</strong>${escapeHtml(st.imitation)}</p>` : ""}
                  </div>`
                )
                .join("\n")
            : "";
        return `<div class="quote-card">
          <div class="concept-title">第 ${escapeHtml(String(pNum))} 段${ann.discourseRole ? ` <span>· ${escapeHtml(ann.discourseRole)}</span>` : ""}</div>
          ${phrasesPart}
          ${nuancedPart}
          ${structPart}
        </div>`;
      })
      .filter(Boolean);
    if (blocks.length === 0) return "";
    return `<section class="section"><h2>讲解模式：词组与句式拆解</h2>${blocks.join("\n")}</section>`;
  })()}
  ${cornellHtml}
</body>
</html>`;
}

export function openPrintableHtmlWindow(html: string): boolean {
  if (typeof window === "undefined") return false;
  // Passing "noopener" in windowFeatures forces window.open() to return null per HTML spec,
  // breaking document.write() and leaving an empty about:blank tab. Detach opener after opening.
  const win = window.open("", "_blank");
  if (!win) return false;
  try {
    win.opener = null;
  } catch {
    // ignore read-only opener environments
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // user can click the in-page Print button
    }
  }, 250);
  return true;
}

/**
 * Phase 114 (Paul Graham): Escape a string safely for double-quoted YAML frontmatter values.
 */
export function escapeYamlString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ")
    .trim();
}

/**
 * Phase 114: Format a clean plain-text quotation (zero YAML frontmatter) for instant copying
 * into notes, essays, or chats.
 */
export function formatPlainQuote(
  sentence: string,
  sourceTitle: string,
  note?: string
): string {
  const cleanSentence = sentence.replace(/\s+/g, " ").trim();
  const cleanSource = sourceTitle.replace(/\s+/g, " ").trim();
  const parts = [`“${cleanSentence}”`];
  if (cleanSource) parts.push(`—— ${cleanSource}`);
  const cleanNote = note?.replace(/\s+/g, " ").trim();
  if (cleanNote) parts.push(`批注：${cleanNote}`);
  return parts.join("\n");
}
