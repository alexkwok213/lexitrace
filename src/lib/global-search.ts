import { isNonTextParagraph } from "./media-blocks";
import type { KnowledgeState } from "./types";

export type GlobalSearchEntityType =
  | "document"
  | "vocab"
  | "sentence"
  | "concept"
  | "cornell"
  | "chat";

export interface GlobalSearchResult {
  type: GlobalSearchEntityType;
  id: string;
  title: string;
  subtitle?: string;
  snippet?: string;
  docId?: string;
  paragraphIndex?: number;
  highlightId?: string;
  word?: string;
  score: number;
}

export interface LibraryAskContext {
  contextText: string;
  citations: GlobalSearchResult[];
  matchedByQuery: number;
}

const EN_STOP_WORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "can", "had", "her",
  "was", "one", "our", "out", "what", "with", "this", "that", "from", "have",
  "about", "into", "how", "why", "who", "where", "when", "which", "did", "does",
  "been", "were", "will", "would", "could", "should", "there", "their", "they",
  "them", "than", "then", "some", "more", "most", "very", "just", "read", "article",
  "articles", "book", "books", "library", "notes", "summary", "summarize",
]);

const ZH_FILLER_RE =
  /(帮我|请|一下|总结|归纳|梳理|概括|比较|对比|分析|聊聊|说说|解释|什么|怎么|如何|哪些|有没有|关于|我的|里面|所有|全部|最近|读过|看过|收藏|记录|文章|书籍|知识库|笔记|概念|金句|生词|单词|重点|核心|主题|观点|表达|以及|或者|还有|之间|关系|联系|吗|呢|的|了|和|与|在|是|有|我)/g;

/**
 * Extracts meaningful English words and Chinese keyword fragments from a natural-language
 * query so both Cmd+K multi-word search and Ask-Your-Library RAG retrieval work accurately.
 */
export function extractSearchTokens(rawQuery: string): string[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => {
    const clean = t.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    tokens.push(clean);
  };

  // English / alphanumeric terms
  const latinMatches = q.match(/[a-z0-9][a-z0-9'-]{1,}/g) || [];
  for (const raw of latinMatches) {
    const w = raw.replace(/^['-]+|['-]+$/g, "");
    if (w.length < 2 || EN_STOP_WORDS.has(w)) continue;
    push(w);
  }

  // Chinese runs (strip common question fillers first)
  const strippedZh = q.replace(ZH_FILLER_RE, " ");
  const zhRuns = strippedZh.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of zhRuns) {
    push(run);
    if (run.length >= 4) {
      for (let i = 0; i <= run.length - 2 && tokens.length < 12; i += 2) {
        push(run.slice(i, i + 2));
      }
    }
  }

  return tokens.slice(0, 12);
}

function makeSnippet(text: string, queryLower: string, radius = 64): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const idx = queryLower ? clean.toLowerCase().indexOf(queryLower) : -1;
  if (idx < 0) return clean.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  const end = Math.min(clean.length, idx + queryLower.length + radius);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

function scoreText(
  text: string | undefined,
  exactQuery: string,
  tokens: string[],
  exactWeight: number,
  tokenWeight: number
): { score: number; hitTerm: string } {
  if (!text) return { score: 0, hitTerm: "" };
  const lower = text.toLowerCase();
  if (lower.includes(exactQuery)) {
    return { score: exactWeight, hitTerm: exactQuery };
  }
  if (tokens.length === 0) return { score: 0, hitTerm: "" };
  let matched = 0;
  let firstHit = "";
  for (const tok of tokens) {
    if (lower.includes(tok)) {
      matched += 1;
      if (!firstHit) firstHit = tok;
    }
  }
  if (matched === 0) return { score: 0, hitTerm: "" };
  const coverageBonus = tokens.length > 1 && matched === tokens.length ? Math.round(tokenWeight * 0.6) : 0;
  return { score: matched * tokenWeight + coverageBonus, hitTerm: firstHit };
}

/**
 * Zero-dependency full-text cross-entity search across the entire LexiTrace personal knowledge base:
 * documents (title/tags/summary/loaded paragraphs), vocab cards, sentence highlights/notes,
 * concept cards, Cornell notes, and AI companion chats.
 * Supports both exact phrase matching (highest priority) and multi-token natural-language queries.
 */
export function searchKnowledgeBase(
  state: KnowledgeState,
  rawQuery: string,
  limitPerGroup = 6
): GlobalSearchResult[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const tokens = extractSearchTokens(q);
  const useTokens = tokens.length > 1 || (tokens.length === 1 && tokens[0] !== q) ? tokens : [];
  const docTitleMap = new Map(state.documents.map((d) => [d.id, d.title]));
  const results: GlobalSearchResult[] = [];

  // 1. Documents (title, author, tags, summary, loaded paragraphs)
  const docHits: GlobalSearchResult[] = [];
  for (const doc of state.documents) {
    let score = 0;
    let snippet = doc.summary || "";
    let matchedParaIdx: number | undefined;

    const titleLower = doc.title.toLowerCase();
    if (titleLower === q) score += 120;
    else {
      const tHit = scoreText(doc.title, q, useTokens, 90, 32);
      score += tHit.score;
    }

    score += scoreText(doc.author, q, useTokens, 40, 15).score;
    score += scoreText((doc.tags || []).join(" "), q, useTokens, 50, 20).score;

    const sumHit = scoreText(doc.summary, q, useTokens, 45, 18);
    if (sumHit.score > 0) {
      score += sumHit.score;
      snippet = makeSnippet(doc.summary || "", sumHit.hitTerm);
    }

    if (!doc.bodyDeferred && doc.paragraphs.length > 0) {
      let bestParaScore = 0;
      let bestParaTerm = q;
      const scanLimit = Math.min(doc.paragraphs.length, 240);
      for (let i = 0; i < scanLimit; i++) {
        const p = doc.paragraphs[i];
        if (!p || isNonTextParagraph(p)) continue;
        const pHit = scoreText(p, q, useTokens, 35, 14);
        if (pHit.score > bestParaScore) {
          bestParaScore = pHit.score;
          bestParaTerm = pHit.hitTerm;
          matchedParaIdx = i;
          if (pHit.hitTerm === q) break;
        }
      }
      if (bestParaScore > 0 && matchedParaIdx !== undefined) {
        score += bestParaScore;
        snippet = makeSnippet(doc.paragraphs[matchedParaIdx], bestParaTerm);
      }
    }

    if (score > 0) {
      docHits.push({
        type: "document",
        id: `doc:${doc.id}`,
        title: doc.title,
        subtitle:
          matchedParaIdx !== undefined
            ? `第 ${matchedParaIdx + 1} 段命中 · ${doc.author || "文章"}`
            : doc.author || (doc.kind === "ai_note" ? "笔记" : "文章"),
        snippet,
        docId: doc.id,
        paragraphIndex: matchedParaIdx,
        score,
      });
    }
  }
  docHits.sort((a, b) => b.score - a.score);
  results.push(...docHits.slice(0, limitPerGroup));

  // 2. Vocab cards
  const vocabHits: GlobalSearchResult[] = [];
  for (const v of state.vocabCards) {
    let score = 0;
    const wordLower = v.word.toLowerCase();
    const lemmaLower = (v.lemma || "").toLowerCase();
    if (wordLower === q || lemmaLower === q) score += 130;
    else if (wordLower.startsWith(q) || lemmaLower.startsWith(q)) score += 95;
    else {
      score += scoreText(`${v.word} ${v.lemma || ""}`, q, useTokens, 75, 30).score;
    }
    score += scoreText(v.meaning, q, useTokens, 55, 22).score;
    score += scoreText(v.personalNote, q, useTokens, 60, 24).score;
    score += scoreText((v.collocations || []).join(" "), q, useTokens, 40, 16).score;

    if (score > 0) {
      vocabHits.push({
        type: "vocab",
        id: `vocab:${v.id}`,
        title: v.word,
        subtitle: [v.phonetic ? `/${v.phonetic.replace(/^\/|\/$/g, "")}/` : "", v.pos || ""]
          .filter(Boolean)
          .join(" "),
        snippet: v.personalNote ? `${v.meaning} · 备注：${v.personalNote}` : v.meaning,
        word: v.lemma || v.word,
        score,
      });
    }
  }
  vocabHits.sort((a, b) => b.score - a.score);
  results.push(...vocabHits.slice(0, limitPerGroup));

  // 3. Sentence highlights & annotations
  const sentenceHits: GlobalSearchResult[] = [];
  for (const h of state.highlights) {
    if (h.type !== "sentence") continue;
    let score = 0;
    let matchedText = h.selectedText;
    let hitTerm = q;

    const selHit = scoreText(h.selectedText, q, useTokens, 75, 26);
    if (selHit.score > 0) {
      score += selHit.score;
      hitTerm = selHit.hitTerm;
    }
    const noteHit = scoreText(h.userNote, q, useTokens, 80, 28);
    if (noteHit.score > 0) {
      score += noteHit.score;
      matchedText = h.userNote || h.selectedText;
      hitTerm = noteHit.hitTerm;
    }
    const trHit = scoreText(h.translation, q, useTokens, 55, 20);
    if (trHit.score > 0) {
      score += trHit.score;
      if (noteHit.score === 0) {
        matchedText = h.translation || matchedText;
        hitTerm = trHit.hitTerm;
      }
    }
    score += scoreText(h.grammarNote, q, useTokens, 40, 14).score;
    score += scoreText(h.explainNote, q, useTokens, 40, 14).score;

    if (score > 0) {
      sentenceHits.push({
        type: "sentence",
        id: `hl:${h.id}`,
        title: h.selectedText.slice(0, 90),
        subtitle: `${docTitleMap.get(h.documentId) || "文章"} · 第 ${h.paragraphIndex + 1} 段`,
        snippet: makeSnippet(matchedText, hitTerm),
        docId: h.documentId,
        paragraphIndex: h.paragraphIndex,
        highlightId: h.id,
        score,
      });
    }
  }
  sentenceHits.sort((a, b) => b.score - a.score);
  results.push(...sentenceHits.slice(0, limitPerGroup));

  // 4. Concept cards
  const conceptHits: GlobalSearchResult[] = [];
  for (const c of state.concepts) {
    let score = 0;
    let hitTerm = q;
    const tHit = scoreText(c.title, q, useTokens, 90, 32);
    score += tHit.score;
    if (tHit.hitTerm) hitTerm = tHit.hitTerm;

    const eHit = scoreText(c.englishTerm, q, useTokens, 85, 30);
    score += eHit.score;
    if (eHit.hitTerm && !tHit.hitTerm) hitTerm = eHit.hitTerm;

    const sHit = scoreText(c.summary, q, useTokens, 60, 22);
    score += sHit.score;
    if (sHit.hitTerm) hitTerm = sHit.hitTerm;

    score += scoreText(c.example, q, useTokens, 45, 16).score;
    score += scoreText((c.relatedWords || []).join(" "), q, useTokens, 40, 15).score;

    if (score > 0) {
      conceptHits.push({
        type: "concept",
        id: `concept:${c.id}`,
        title: c.englishTerm ? `${c.title} (${c.englishTerm})` : c.title,
        subtitle: c.documentId ? `出自《${docTitleMap.get(c.documentId) || "文章"}》` : "概念卡",
        snippet: makeSnippet(c.summary, hitTerm),
        docId: c.documentId,
        score,
      });
    }
  }
  conceptHits.sort((a, b) => b.score - a.score);
  results.push(...conceptHits.slice(0, limitPerGroup));

  // 5. Cornell notes
  const cornellHits: GlobalSearchResult[] = [];
  for (const n of state.cornellNotes) {
    let score = 0;
    let matched = n.summary || n.retelling || "";
    let hitTerm = q;

    const sHit = scoreText(n.summary, q, useTokens, 70, 25);
    if (sHit.score > 0) {
      score += sHit.score;
      matched = n.summary;
      hitTerm = sHit.hitTerm;
    }
    const rHit = scoreText(n.retelling, q, useTokens, 65, 22);
    if (rHit.score > 0) {
      score += rHit.score;
      if (!sHit.score) {
        matched = n.retelling || matched;
        hitTerm = rHit.hitTerm;
      }
    }
    for (const cue of n.cues || []) {
      const cHit = scoreText(`${cue.question} ${cue.answer}`, q, useTokens, 60, 22);
      if (cHit.score > 0) {
        score += cHit.score;
        if (!sHit.score && !rHit.score) {
          matched = `${cue.question} — ${cue.answer}`;
          hitTerm = cHit.hitTerm;
        }
        break;
      }
    }
    if (score > 0) {
      cornellHits.push({
        type: "cornell",
        id: `cornell:${n.id}`,
        title: docTitleMap.get(n.documentId) || "康奈尔笔记",
        subtitle: "康奈尔笔记",
        snippet: makeSnippet(matched, hitTerm),
        docId: n.documentId,
        score,
      });
    }
  }
  cornellHits.sort((a, b) => b.score - a.score);
  results.push(...cornellHits.slice(0, limitPerGroup));

  // 6. AI Companion chats
  const chatHits: GlobalSearchResult[] = [];
  for (const [docId, msgs] of Object.entries(state.chatsByDoc || {})) {
    for (const m of msgs || []) {
      const cHit = scoreText(m.content, q, useTokens, 55, 18);
      const qHit = scoreText(m.quote, q, useTokens, 50, 16);
      if (cHit.score > 0 || qHit.score > 0) {
        chatHits.push({
          type: "chat",
          id: `chat:${docId}:${m.id}`,
          title: docTitleMap.get(docId) || "伴读对话",
          subtitle: m.role === "user" ? "我的提问" : "AI 伴读回复",
          snippet: makeSnippet(cHit.score >= qHit.score ? m.content : m.quote || m.content, cHit.hitTerm || qHit.hitTerm),
          docId,
          score: Math.max(cHit.score, qHit.score),
        });
        break; // at most 1 hit per document chat to keep results diverse
      }
    }
  }
  chatHits.sort((a, b) => b.score - a.score);
  results.push(...chatHits.slice(0, limitPerGroup));

  // 7. Study Guide annotations (phrases, nuanced words, structures, subtext)
  const guideHits: GlobalSearchResult[] = [];
  for (const doc of state.documents || []) {
    const annMap = doc.studyGuide?.paragraphAnnotations;
    if (!annMap) continue;
    for (const [pKey, ann] of Object.entries(annMap)) {
      const pIdx = Number(pKey);
      if (!Number.isFinite(pIdx) || !ann) continue;
      for (const p of ann.phrases || []) {
        const hit = Math.max(
          scoreText(p.text, q, useTokens, 75, 22).score,
          scoreText(p.meaning, q, useTokens, 55, 16).score
        );
        if (hit > 0) {
          guideHits.push({
            type: "sentence",
            id: `guide-phrase:${doc.id}:${pIdx}:${p.text}`,
            title: p.text,
            subtitle: `讲解词组 · ${doc.title} · 第 ${pIdx + 1} 段`,
            snippet: p.meaning || undefined,
            docId: doc.id,
            paragraphIndex: pIdx,
            score: hit,
          });
        }
      }
      for (const nw of ann.nuancedWords || []) {
        const hit = Math.max(
          scoreText(nw.word, q, useTokens, 75, 22).score,
          scoreText(`${nw.commonMeaning} ${nw.contextMeaning}`, q, useTokens, 55, 16).score
        );
        if (hit > 0) {
          guideHits.push({
            type: "sentence",
            id: `guide-nuanced:${doc.id}:${pIdx}:${nw.word}`,
            title: `${nw.word}（熟词僻义）`,
            subtitle: `熟词僻义 · ${doc.title} · 第 ${pIdx + 1} 段`,
            snippet: `常见：${nw.commonMeaning} → 文中：${nw.contextMeaning}`,
            docId: doc.id,
            paragraphIndex: pIdx,
            score: hit,
          });
        }
      }
      for (const st of ann.structures || []) {
        const hit = Math.max(
          scoreText(st.pattern, q, useTokens, 68, 20).score,
          scoreText(st.sentence, q, useTokens, 60, 18).score,
          scoreText(`${st.skeleton || ""} ${st.breakdown} ${st.imitation || ""}`, q, useTokens, 50, 15).score
        );
        if (hit > 0) {
          guideHits.push({
            type: "sentence",
            id: `guide-struct:${doc.id}:${pIdx}:${st.pattern}:${st.sentence.slice(0, 24)}`,
            title: `【${st.pattern}】${st.sentence.slice(0, 72)}`,
            subtitle: `句式拆解 · ${doc.title} · 第 ${pIdx + 1} 段`,
            snippet: st.breakdown,
            docId: doc.id,
            paragraphIndex: pIdx,
            score: hit,
          });
        }
      }
    }
  }
  guideHits.sort((a, b) => b.score - a.score);
  results.push(...guideHits.slice(0, limitPerGroup));

  return results;
}

const ENTITY_LABEL: Record<GlobalSearchEntityType, string> = {
  document: "文章",
  vocab: "生词卡",
  sentence: "划线金句",
  concept: "概念卡",
  cornell: "康奈尔笔记",
  chat: "伴读记录",
};

/**
 * Builds grounded numbered citations ([1], [2], ...) across the user's entire knowledge base
 * for Ask-Your-Library (Ghostreader) Q&A. Safely handles bodyDeferred cloud books and broad
 * meta-questions ("总结我最近读的核心主题") by falling back to recent high-signal artifacts.
 */
export function buildLibraryAskContext(
  state: KnowledgeState,
  question: string,
  maxItems = 14
): LibraryAskContext {
  const docMap = new Map(state.documents.map((d) => [d.id, d]));
  const hlMap = new Map(state.highlights.map((h) => [h.id, h]));
  const conceptMap = new Map(state.concepts.map((c) => [c.id, c]));
  const cornellMap = new Map(state.cornellNotes.map((n) => [n.id, n]));
  const vocabMap = new Map(state.vocabCards.map((v) => [v.id, v]));

  const rawHits = searchKnowledgeBase(state, question, 5).sort((a, b) => b.score - a.score);
  const selected: GlobalSearchResult[] = [];
  const seenIds = new Set<string>();

  for (const hit of rawHits) {
    if (selected.length >= maxItems) break;
    if (seenIds.has(hit.id)) continue;
    seenIds.add(hit.id);
    selected.push(hit);
  }
  const matchedByQuery = selected.length;

  // Fallback for broad synthesis questions ("最近我读了哪些主题？"): pad with recent artifacts
  if (selected.length < Math.min(6, maxItems)) {
    const recentDocs = [...state.documents]
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .slice(0, 5);
    for (const d of recentDocs) {
      if (selected.length >= maxItems) break;
      const id = `doc:${d.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const opening =
        d.summary ||
        (!d.bodyDeferred
          ? d.paragraphs.find((p) => p && !isNonTextParagraph(p))?.slice(0, 220)
          : "") ||
        "";
      selected.push({
        type: "document",
        id,
        title: d.title,
        subtitle: d.author || (d.tags?.length ? d.tags.slice(0, 3).join(" · ") : "文章"),
        snippet: opening,
        docId: d.id,
        score: 10,
      });
    }

    for (const c of state.concepts.slice(0, 4)) {
      if (selected.length >= maxItems) break;
      const id = `concept:${c.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      selected.push({
        type: "concept",
        id,
        title: c.englishTerm ? `${c.title} (${c.englishTerm})` : c.title,
        subtitle: c.documentId ? `出自《${docMap.get(c.documentId)?.title || "文章"}》` : "概念卡",
        snippet: c.summary,
        docId: c.documentId,
        score: 9,
      });
    }

    for (const n of state.cornellNotes.slice(0, 3)) {
      if (selected.length >= maxItems) break;
      const id = `cornell:${n.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      selected.push({
        type: "cornell",
        id,
        title: docMap.get(n.documentId)?.title || "康奈尔笔记",
        subtitle: "康奈尔笔记",
        snippet: n.summary || n.retelling || "",
        docId: n.documentId,
        score: 8,
      });
    }

    const recentSentences = state.highlights
      .filter((h) => h.type === "sentence")
      .slice(-4)
      .reverse();
    for (const h of recentSentences) {
      if (selected.length >= maxItems) break;
      const id = `hl:${h.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      selected.push({
        type: "sentence",
        id,
        title: h.selectedText.slice(0, 90),
        subtitle: `${docMap.get(h.documentId)?.title || "文章"} · 第 ${h.paragraphIndex + 1} 段`,
        snippet: h.userNote || h.translation || h.selectedText,
        docId: h.documentId,
        paragraphIndex: h.paragraphIndex,
        highlightId: h.id,
        score: 7,
      });
    }
  }

  // Format grounded numbered evidence lines (capped to ~9000 chars total)
  const blocks: string[] = [];
  let totalChars = 0;
  const citations: GlobalSearchResult[] = [];

  for (const item of selected) {
    let detail = item.snippet || "";
    if (item.type === "document" && item.docId) {
      const d = docMap.get(item.docId);
      if (d) {
        const parts = [
          d.tags?.length ? `标签：${d.tags.join("、")}` : "",
          d.summary ? `摘要：${d.summary}` : "",
          typeof item.paragraphIndex === "number" && !d.bodyDeferred && d.paragraphs[item.paragraphIndex]
            ? `命中段落：${d.paragraphs[item.paragraphIndex].slice(0, 360)}`
            : !d.summary && !d.bodyDeferred
            ? d.paragraphs.find((p) => p && !isNonTextParagraph(p))?.slice(0, 300) || ""
            : "",
        ].filter(Boolean);
        if (parts.length > 0) detail = parts.join(" | ");
      }
    } else if (item.type === "sentence" && item.highlightId) {
      const h = hlMap.get(item.highlightId);
      if (h) {
        detail = [
          `原句：${h.selectedText.slice(0, 260)}`,
          h.translation ? `译文：${h.translation.slice(0, 160)}` : "",
          h.userNote ? `批注：${h.userNote.slice(0, 180)}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
      }
    } else if (item.type === "concept") {
      const c = conceptMap.get(item.id.replace(/^concept:/, ""));
      if (c) {
        detail = [
          c.summary,
          c.example ? `例子：${c.example}` : "",
          c.relatedWords?.length ? `关联词：${c.relatedWords.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
      }
    } else if (item.type === "cornell") {
      const n = cornellMap.get(item.id.replace(/^cornell:/, ""));
      if (n) {
        const cueStr = (n.cues || [])
          .slice(0, 3)
          .map((c) => `Q:${c.question} A:${c.answer}`)
          .join("；");
        detail = [n.summary ? `总结：${n.summary}` : "", cueStr ? `线索问答：${cueStr}` : ""]
          .filter(Boolean)
          .join(" | ");
      }
    } else if (item.type === "vocab") {
      const v = vocabMap.get(item.id.replace(/^vocab:/, ""));
      if (v) {
        detail = [
          `释义：${v.meaning}`,
          v.personalNote ? `个人笔记：${v.personalNote}` : "",
          v.collocations?.length ? `搭配：${v.collocations.slice(0, 4).join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
      }
    }

    const idx = citations.length + 1;
    const block = `[${idx}] 【${ENTITY_LABEL[item.type]}】${item.title}${
      item.subtitle ? `（${item.subtitle}）` : ""
    }\n${detail.slice(0, 520)}`;

    if (totalChars + block.length > 9000 && citations.length > 0) break;
    totalChars += block.length;
    blocks.push(block);
    citations.push(item);
  }

  return {
    contextText: blocks.join("\n\n"),
    citations,
    matchedByQuery,
  };
}

export interface AskNotePayload {
  title: string;
  summary: string;
  paragraphs: string[];
}

/**
 * Formats an Ask-Your-Library Q&A turn into structured paragraphs for saving back
 * into the user's Library as a permanent, searchable `ai_note` document.
 */
export function buildAskNotePayload(
  question: string,
  answer: string,
  citations: GlobalSearchResult[]
): AskNotePayload {
  const cleanQ = question.replace(/\s+/g, " ").trim();
  const titleBase = cleanQ || "知识库问答笔记";
  const title = `问答笔记：${titleBase.length > 36 ? `${titleBase.slice(0, 36)}…` : titleBase}`;

  const answerBlocks = answer
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const summarySource =
    answerBlocks.find((b) => !/^#{1,4}\s/.test(b)) || answerBlocks[0] || cleanQ;
  const summary = summarySource
    .replace(/[*_`>#\[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);

  const paragraphs: string[] = [
    "## 提问",
    cleanQ || "（未记录问题）",
    "## AI 综合回答",
    ...(answerBlocks.length > 0 ? answerBlocks : ["（暂无回答内容）"]),
  ];

  if (citations.length > 0) {
    paragraphs.push("## 引用来源");
    for (let i = 0; i < citations.length; i++) {
      const c = citations[i];
      paragraphs.push(
        `- [${i + 1}] 【${ENTITY_LABEL[c.type]}】${c.title}${c.subtitle ? `（${c.subtitle}）` : ""}`
      );
    }
  }

  return { title, summary, paragraphs };
}
