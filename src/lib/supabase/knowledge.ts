import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AISettings,
  ArticleStudyGuide,
  ChatMessage,
  ConceptCard,
  CornellNote,
  CustomReadingSkill,
  DocumentItem,
  DocumentMeta,
  HighlightItem,
  KnowledgeState,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";
import { removePdf } from "@/lib/pdf-cloud";
import { deleteDocumentAssets } from "@/lib/asset-storage";
import { sanitizeLocalStateForMigration } from "@/lib/local-data-summary";
import { sanitizeDocumentMeta } from "@/lib/doc-meta";
import { decryptSecret, encryptSecret } from "@/lib/secret-crypto";
import {
  buildTombstoneIndex,
  filterRowsByTombstones,
  planSafeDocumentMerge,
} from "@/lib/sync-tombstones";
import type { DocRowLike, SyncDeletionsInput, TombstoneRow } from "@/lib/sync-tombstones";

export type CloudKnowledgeData = Omit<KnowledgeState, "settings">;

interface DocumentRow {
  user_id: string;
  id: string;
  title: string;
  subtitle: string | null;
  author: string | null;
  source_url: string | null;
  kind: "article" | "ai_note";
  status: "unread" | "reading" | "done";
  bookmarked: boolean;
  tags: string[];
  paragraphs: string[];
  summary: string | null;
  study_guide: ArticleStudyGuide | null;
  meta?: DocumentMeta | Record<string, unknown> | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface VocabCardRow {
  user_id: string;
  id: string;
  word: string;
  lemma: string;
  phonetic: string | null;
  pos: string | null;
  meaning: string;
  collocations: string[];
  personal_note: string | null;
  bookmarked: boolean;
  status: "new" | "learning" | "mastered";
  srs_stage: number;
  next_review_at: string;
  review_count: number;
  created_at: string;
}

interface HighlightRow {
  user_id: string;
  id: string;
  document_id: string;
  type: "word" | "sentence";
  selected_text: string;
  lemma: string | null;
  context_sentence: string;
  paragraph_index: number;
  start_offset: number;
  end_offset: number;
  translation: string | null;
  grammar_note: string | null;
  phrase: string | null;
  phrase_meaning: string | null;
  explain_note: string | null;
  user_note: string | null;
  created_at: string;
}

interface ConceptRow {
  user_id: string;
  id: string;
  document_id: string | null;
  title: string;
  english_term: string | null;
  summary: string;
  example: string | null;
  related_words: string[];
  created_at: string;
}

interface CornellNoteRow {
  user_id: string;
  id: string;
  document_id: string;
  cues: { question: string; answer: string }[];
  summary: string;
  retelling: string;
  updated_at: string;
}

interface ChatMessageRow {
  user_id: string;
  id: string;
  document_id: string;
  role: "user" | "assistant";
  content: string;
  quote: string | null;
  skill_name: string | null;
  elapsed_ms: number | null;
  engine_used: string | null;
  sort_order: number;
  created_at: string;
}

interface LookupHistoryRow {
  user_id: string;
  id: string;
  mode: "word" | "sentence";
  source: "ai" | "dict" | null;
  document_id: string;
  selected_text: string;
  lemma: string | null;
  phonetic: string | null;
  pos: string | null;
  translation: string;
  grammar_note: string | null;
  phrase: string | null;
  phrase_meaning: string | null;
  synonyms: string[];
  collocations: string[];
  explain_text: string | null;
  context_sentence: string;
  paragraph_index: number;
  start_offset: number;
  end_offset: number;
  used_mock: boolean;
  created_at: string;
}

interface ReadingProgressRow {
  user_id: string;
  document_id: string;
  last_paragraph_index: number;
  max_paragraph_index: number;
  progress_percent: number;
  total_reading_seconds: number;
  last_read_at: string;
  open_count: number;
}

interface CustomSkillRow {
  user_id: string;
  id: string;
  name: string;
  short_desc: string;
  prompt: string;
  sort_order: number;
}

function asIso(value?: string): string {
  if (!value) return new Date().toISOString();
  const ts = Date.parse(value);
  return Number.isNaN(ts) ? new Date().toISOString() : new Date(ts).toISOString();
}

interface RawBundleRows {
  documents: DocumentRow[];
  vocab_cards: VocabCardRow[];
  highlights: HighlightRow[];
  concepts: ConceptRow[];
  cornell_notes: CornellNoteRow[];
  chat_messages: ChatMessageRow[];
  lookup_history: LookupHistoryRow[];
  reading_progress: ReadingProgressRow[];
  custom_skills: CustomSkillRow[];
  profile?: { username?: string | null } | null;
}

function mapBundleRows(bundle: RawBundleRows): CloudKnowledgeData {
  const documents: DocumentItem[] = ((bundle.documents) as DocumentRow[]).map((r) => ({
    id: r.id,
    title: r.title,
    subtitle: r.subtitle ?? undefined,
    author: r.author ?? undefined,
    sourceUrl: r.source_url ?? undefined,
    kind: r.kind,
    status: r.status,
    bookmarked: r.bookmarked,
    tags: r.tags || [],
    ...(r.paragraphs === undefined ? { bodyDeferred: true } : {}),
    paragraphs: Array.isArray(r.paragraphs) ? r.paragraphs : [],
    summary: r.summary ?? undefined,
    studyGuide: r.study_guide ?? undefined,
    meta: sanitizeDocumentMeta(r.meta),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const vocabCards: VocabCard[] = ((bundle.vocab_cards) as VocabCardRow[]).map((r) => ({
    id: r.id,
    word: r.word,
    lemma: r.lemma,
    phonetic: r.phonetic ?? undefined,
    pos: r.pos ?? undefined,
    meaning: r.meaning,
    collocations: r.collocations?.length ? r.collocations : undefined,
    personalNote: r.personal_note ?? undefined,
    bookmarked: r.bookmarked,
    status: r.status,
    srsStage: r.srs_stage,
    nextReviewAt: r.next_review_at,
    reviewCount: r.review_count,
    createdAt: r.created_at,
  }));

  const highlights: HighlightItem[] = ((bundle.highlights) as HighlightRow[]).map((r) => ({
    id: r.id,
    documentId: r.document_id,
    type: r.type,
    selectedText: r.selected_text,
    lemma: r.lemma ?? undefined,
    contextSentence: r.context_sentence,
    paragraphIndex: r.paragraph_index,
    startOffset: r.start_offset,
    endOffset: r.end_offset,
    translation: r.translation ?? undefined,
    grammarNote: r.grammar_note ?? undefined,
    phrase: r.phrase ?? undefined,
    phraseMeaning: r.phrase_meaning ?? undefined,
    explainNote: r.explain_note ?? undefined,
    userNote: r.user_note ?? undefined,
    createdAt: r.created_at,
  }));

  const concepts: ConceptCard[] = ((bundle.concepts) as ConceptRow[]).map((r) => ({
    id: r.id,
    documentId: r.document_id ?? undefined,
    title: r.title,
    englishTerm: r.english_term ?? undefined,
    summary: r.summary,
    example: r.example ?? undefined,
    relatedWords: r.related_words || [],
    createdAt: r.created_at,
  }));

  const cornellNotes: CornellNote[] = ((bundle.cornell_notes) as CornellNoteRow[]).map((r) => ({
    id: r.id,
    documentId: r.document_id,
    cues: Array.isArray(r.cues) ? r.cues : [],
    summary: r.summary || "",
    retelling: r.retelling || "",
    updatedAt: r.updated_at,
  }));

  const chatsByDoc: Record<string, ChatMessage[]> = {};
  for (const r of (bundle.chat_messages) as ChatMessageRow[]) {
    if (!chatsByDoc[r.document_id]) {
      chatsByDoc[r.document_id] = [];
    }
    chatsByDoc[r.document_id].push({
      id: r.id,
      role: r.role,
      content: r.content,
      quote: r.quote ?? undefined,
      skillName: r.skill_name ?? undefined,
      elapsedMs: r.elapsed_ms ?? undefined,
      engineUsed: r.engine_used ?? undefined,
      createdAt: r.created_at,
    });
  }

  const lookupHistory: LookupHistoryItem[] = ((bundle.lookup_history) as LookupHistoryRow[]).map(
    (r) => ({
      id: r.id,
      mode: r.mode,
      source: r.source ?? undefined,
      documentId: r.document_id,
      selectedText: r.selected_text,
      lemma: r.lemma ?? undefined,
      phonetic: r.phonetic ?? undefined,
      pos: r.pos ?? undefined,
      translation: r.translation,
      grammarNote: r.grammar_note ?? undefined,
      phrase: r.phrase ?? undefined,
      phraseMeaning: r.phrase_meaning ?? undefined,
      synonyms: r.synonyms?.length ? r.synonyms : undefined,
      collocations: r.collocations?.length ? r.collocations : undefined,
      explainText: r.explain_text ?? undefined,
      contextSentence: r.context_sentence,
      paragraphIndex: r.paragraph_index,
      startOffset: r.start_offset,
      endOffset: r.end_offset,
      usedMock: r.used_mock,
      createdAt: r.created_at,
    })
  );

  const readingProgress: Record<string, ReadingProgress> = {};
  for (const r of (bundle.reading_progress) as ReadingProgressRow[]) {
    readingProgress[r.document_id] = {
      documentId: r.document_id,
      lastParagraphIndex: r.last_paragraph_index,
      maxParagraphIndex: r.max_paragraph_index,
      progressPercent: r.progress_percent,
      totalReadingSeconds: r.total_reading_seconds,
      lastReadAt: r.last_read_at,
      openCount: r.open_count,
    };
  }

  const customSkills: CustomReadingSkill[] = ((bundle.custom_skills) as CustomSkillRow[]).map(
    (r) => ({
      id: r.id,
      name: r.name,
      shortDesc: r.short_desc,
      prompt: r.prompt,
    })
  );

  return {
    documents,
    highlights,
    vocabCards,
    concepts,
    cornellNotes,
    chatsByDoc,
    lookupHistory,
    readingProgress,
    customSkills,
  };
}



async function fetchBundleRows(
  supabase: SupabaseClient,
  userId: string,
  catalog = false
): Promise<RawBundleRows> {
  if (!catalog) try {
    const { data, error } = await supabase.rpc("get_knowledge_bundle");
    if (!error && data && typeof data === "object") {
      const b = data as Record<string, unknown>;
      const arr = (v: unknown) => (Array.isArray(v) ? v : []);
      return {
        documents: arr(b.documents) as DocumentRow[],
        vocab_cards: arr(b.vocab_cards) as VocabCardRow[],
        highlights: arr(b.highlights) as HighlightRow[],
        concepts: arr(b.concepts) as ConceptRow[],
        cornell_notes: arr(b.cornell_notes) as CornellNoteRow[],
        chat_messages: arr(b.chat_messages) as ChatMessageRow[],
        lookup_history: arr(b.lookup_history) as LookupHistoryRow[],
        reading_progress: arr(b.reading_progress) as ReadingProgressRow[],
        custom_skills: arr(b.custom_skills) as CustomSkillRow[],
        profile: (b.profile as { username?: string | null } | null) || null,
      };
    }
    // Fall back to per-table queries if the RPC isn't installed yet in this database
    if (process.env.NODE_ENV !== "production" && error) {
      console.warn("[knowledge] RPC bundle fallback:", error.message);
    }
  } catch {
    // network or function lookup error: fall back to parallel REST queries
  }

  const docs = supabase.from("documents").select("*").eq("user_id", userId)
    .order("sort_order", { ascending: true }).order("updated_at", { ascending: false });
  const [
    booksRes,
    docsRes,
    vocabRes,
    hlRes,
    conceptsRes,
    cornellRes,
    chatsRes,
    lookupRes,
    progressRes,
    skillsRes,
    profileRes,
  ] = await Promise.all([
    catalog ? supabase.from("documents")
      .select("id,title,subtitle,author,source_url,kind,status,bookmarked,tags,summary,study_guide,meta,sort_order,created_at,updated_at")
      .eq("user_id", userId).like("id", "doc-book-%") : null,
    catalog ? docs.not("id", "like", "doc-book-%") : docs,
    supabase
      .from("vocab_cards")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("highlights")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("concepts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("cornell_notes")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false }),
    supabase
      .from("chat_messages")
      .select("*")
      .eq("user_id", userId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("lookup_history")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase.from("reading_progress").select("*").eq("user_id", userId),
    supabase
      .from("custom_skills")
      .select("*")
      .eq("user_id", userId)
      .order("sort_order", { ascending: true }),
    supabase.from("profiles").select("username").eq("user_id", userId).maybeSingle(),
  ]);

  const errors = [
    booksRes?.error,
    docsRes.error,
    vocabRes.error,
    hlRes.error,
    conceptsRes.error,
    cornellRes.error,
    chatsRes.error,
    lookupRes.error,
    progressRes.error,
    skillsRes.error,
  ].filter(Boolean);

  if (errors.length > 0) {
    throw new Error(`Supabase read failed: ${errors[0]?.message}`);
  }

  return {
    documents: [...(docsRes.data || []), ...(booksRes?.data || [])].sort(
      (a, b) => a.sort_order - b.sort_order || b.updated_at.localeCompare(a.updated_at)
    ) as DocumentRow[],
    vocab_cards: (vocabRes.data || []) as VocabCardRow[],
    highlights: (hlRes.data || []) as HighlightRow[],
    concepts: (conceptsRes.data || []) as ConceptRow[],
    cornell_notes: (cornellRes.data || []) as CornellNoteRow[],
    chat_messages: (chatsRes.data || []) as ChatMessageRow[],
    lookup_history: (lookupRes.data || []) as LookupHistoryRow[],
    reading_progress: (progressRes.data || []) as ReadingProgressRow[],
    custom_skills: (skillsRes.data || []) as CustomSkillRow[],
    profile: (profileRes.data as { username?: string | null } | null) || null,
  };
}

export async function readCloudKnowledge(
  supabase: SupabaseClient,
  userId: string
): Promise<CloudKnowledgeData> {
  const bundle = await fetchBundleRows(supabase, userId);
  return mapBundleRows(bundle);
}

export async function readCloudKnowledgeWithProfile(
  supabase: SupabaseClient,
  userId: string,
  catalog = false
): Promise<{ data: CloudKnowledgeData; profileUsername: string | null }> {
  const bundle = await fetchBundleRows(supabase, userId, catalog);
  const profileUsername =
    bundle.profile && typeof bundle.profile.username === "string" && bundle.profile.username.trim()
      ? bundle.profile.username
      : null;
  return { data: mapBundleRows(bundle), profileUsername };
}

async function deleteByIds(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  idColumn: string,
  ids: string[]
) {
  if (ids.length === 0) return;
  // Chunk deletes to stay well under URL length limits
  const chunkSize = 100;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const deletion = supabase.from(table).delete().eq("user_id", userId).in(idColumn, chunk);
    const { data, error } = await (table === "documents"
      ? deletion.select("pdfHash:meta->>pdfHash,pdfSourceHash:meta->>pdfSourceHash")
      : deletion);
    if (error) {
      throw new Error(`Supabase delete failed on ${table}: ${error.message}`);
    }
    if (table === "documents" && data) {
      const hashes = new Set(data.map(row => row.pdfHash ?? row.pdfSourceHash).filter(Boolean));
      for (const hash of hashes) {
        await removePdf(supabase, userId, hash).catch(() => console.warn("原件清理未完成"));
      }
    }
  }
}

async function upsertRows<T extends object>(
  supabase: SupabaseClient,
  table: string,
  rows: T[],
  onConflict: string
) {
  if (rows.length === 0) return;
  const chunkSize = 200;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (error) {
      throw new Error(`Supabase upsert failed on ${table}: ${error.message}`);
    }
  }
}

type GenericRow = Record<string, unknown>;
type TableMap = Map<string, GenericRow>;

function buildCloudTableMaps(
  userId: string,
  state: CloudKnowledgeData,
  existingDocIds: string[] = [],
  documentOrder?: Map<string, number>
): Record<string, TableMap> {
  const docMap: TableMap = new Map();
  for (let i = 0; i < (state.documents || []).length; i++) {
    const d = state.documents[i];
    if (!d?.id || docMap.has(d.id)) continue;
    docMap.set(d.id, {
      user_id: userId,
      id: d.id,
      title: d.title || "Untitled",
      subtitle: d.subtitle ?? null,
      author: d.author ?? null,
      source_url: d.sourceUrl ?? null,
      kind: d.kind === "ai_note" ? "ai_note" : "article",
      status: d.status === "reading" || d.status === "done" ? d.status : "unread",
      bookmarked: Boolean(d.bookmarked),
      tags: Array.isArray(d.tags) ? d.tags : [],
      paragraphs: Array.isArray(d.paragraphs) ? d.paragraphs : [],
      summary: d.summary ?? null,
      study_guide: d.studyGuide ?? null,
      meta: sanitizeDocumentMeta(d.meta),
      sort_order: documentOrder?.get(d.id) ?? i,
      created_at: asIso(d.createdAt),
      updated_at: asIso(d.updatedAt),
    });
  }
  const seenDocs = new Set([...existingDocIds, ...docMap.keys()]);

  const vocabMap: TableMap = new Map();
  const seenLemmas = new Set<string>();
  for (const v of state.vocabCards || []) {
    if (!v?.id || vocabMap.has(v.id)) continue;
    const lemmaKey = (v.lemma || v.word || v.id).toLowerCase();
    if (seenLemmas.has(lemmaKey)) continue;
    seenLemmas.add(lemmaKey);
    vocabMap.set(v.id, {
      user_id: userId,
      id: v.id,
      word: v.word || lemmaKey,
      lemma: v.lemma || lemmaKey,
      phonetic: v.phonetic ?? null,
      pos: v.pos ?? null,
      meaning: v.meaning || "",
      collocations: Array.isArray(v.collocations) ? v.collocations : [],
      personal_note: v.personalNote ?? null,
      bookmarked: Boolean(v.bookmarked),
      status: v.status === "learning" || v.status === "mastered" ? v.status : "new",
      srs_stage: Number.isFinite(v.srsStage) ? v.srsStage : 0,
      next_review_at: asIso(v.nextReviewAt),
      review_count: Number.isFinite(v.reviewCount) ? v.reviewCount : 0,
      created_at: asIso(v.createdAt),
    });
  }

  const hlMap: TableMap = new Map();
  for (const h of state.highlights || []) {
    if (!h?.id || !seenDocs.has(h.documentId) || hlMap.has(h.id)) continue;
    hlMap.set(h.id, {
      user_id: userId,
      id: h.id,
      document_id: h.documentId,
      type: h.type === "sentence" ? "sentence" : "word",
      selected_text: h.selectedText || "",
      lemma: h.lemma ?? null,
      context_sentence: h.contextSentence || "",
      paragraph_index: Number.isFinite(h.paragraphIndex) ? h.paragraphIndex : 0,
      start_offset: Number.isFinite(h.startOffset) ? h.startOffset : 0,
      end_offset: Number.isFinite(h.endOffset) ? h.endOffset : 0,
      translation: h.translation ?? null,
      grammar_note: h.grammarNote ?? null,
      phrase: h.phrase ?? null,
      phrase_meaning: h.phraseMeaning ?? null,
      explain_note: h.explainNote ?? null,
      user_note: h.userNote ?? null,
      created_at: asIso(h.createdAt),
    });
  }

  const conceptMap: TableMap = new Map();
  for (const c of state.concepts || []) {
    if (!c?.id || conceptMap.has(c.id)) continue;
    conceptMap.set(c.id, {
      user_id: userId,
      id: c.id,
      document_id: c.documentId && seenDocs.has(c.documentId) ? c.documentId : null,
      title: c.title || "",
      english_term: c.englishTerm ?? null,
      summary: c.summary || "",
      example: c.example ?? null,
      related_words: Array.isArray(c.relatedWords) ? c.relatedWords : [],
      created_at: asIso(c.createdAt),
    });
  }

  const cornellMap: TableMap = new Map();
  const seenCornellDocs = new Set<string>();
  for (const cn of state.cornellNotes || []) {
    if (!cn?.id || !seenDocs.has(cn.documentId) || cornellMap.has(cn.id)) continue;
    if (seenCornellDocs.has(cn.documentId)) continue;
    seenCornellDocs.add(cn.documentId);
    cornellMap.set(cn.id, {
      user_id: userId,
      id: cn.id,
      document_id: cn.documentId,
      cues: Array.isArray(cn.cues) ? cn.cues : [],
      summary: cn.summary || "",
      retelling: cn.retelling || "",
      updated_at: asIso(cn.updatedAt),
    });
  }

  const chatMap: TableMap = new Map();
  for (const [docId, messages] of Object.entries(state.chatsByDoc || {})) {
    if (!seenDocs.has(docId) || !Array.isArray(messages)) continue;
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m?.id || chatMap.has(m.id)) continue;
      chatMap.set(m.id, {
        user_id: userId,
        id: m.id,
        document_id: docId,
        role: m.role === "user" ? "user" : "assistant",
        content: m.content || "",
        quote: m.quote ?? null,
        skill_name: m.skillName ?? null,
        elapsed_ms: Number.isFinite(m.elapsedMs) ? (m.elapsedMs as number) : null,
        engine_used: m.engineUsed ?? null,
        sort_order: i,
        created_at: asIso(m.createdAt),
      });
    }
  }

  const lookupMap: TableMap = new Map();
  for (const lk of state.lookupHistory || []) {
    if (!lk?.id || lookupMap.has(lk.id)) continue;
    lookupMap.set(lk.id, {
      user_id: userId,
      id: lk.id,
      mode: lk.mode === "sentence" ? "sentence" : "word",
      source: lk.source === "ai" || lk.source === "dict" ? lk.source : null,
      document_id: lk.documentId || "",
      selected_text: lk.selectedText || "",
      lemma: lk.lemma ?? null,
      phonetic: lk.phonetic ?? null,
      pos: lk.pos ?? null,
      translation: lk.translation || "",
      grammar_note: lk.grammarNote ?? null,
      phrase: lk.phrase ?? null,
      phrase_meaning: lk.phraseMeaning ?? null,
      synonyms: Array.isArray(lk.synonyms) ? lk.synonyms : [],
      collocations: Array.isArray(lk.collocations) ? lk.collocations : [],
      explain_text: lk.explainText ?? null,
      context_sentence: lk.contextSentence || "",
      paragraph_index: Number.isFinite(lk.paragraphIndex) ? lk.paragraphIndex : 0,
      start_offset: Number.isFinite(lk.startOffset) ? lk.startOffset : 0,
      end_offset: Number.isFinite(lk.endOffset) ? lk.endOffset : 0,
      used_mock: false,
      created_at: asIso(lk.createdAt),
    });
  }

  const progressMap: TableMap = new Map();
  for (const [docId, prog] of Object.entries(state.readingProgress || {})) {
    if (!prog || !seenDocs.has(docId) || progressMap.has(docId)) continue;
    progressMap.set(docId, {
      user_id: userId,
      document_id: docId,
      last_paragraph_index: Number.isFinite(prog.lastParagraphIndex) ? prog.lastParagraphIndex : 0,
      max_paragraph_index: Number.isFinite(prog.maxParagraphIndex) ? prog.maxParagraphIndex : 0,
      progress_percent: Number.isFinite(prog.progressPercent) ? prog.progressPercent : 0,
      total_reading_seconds: Number.isFinite(prog.totalReadingSeconds)
        ? prog.totalReadingSeconds
        : 0,
      last_read_at: asIso(prog.lastReadAt),
      open_count: Number.isFinite(prog.openCount) ? prog.openCount : 0,
    });
  }

  const skillMap: TableMap = new Map();
  for (let i = 0; i < (state.customSkills || []).length; i++) {
    const sk = state.customSkills[i];
    if (!sk?.id || skillMap.has(sk.id)) continue;
    skillMap.set(sk.id, {
      user_id: userId,
      id: sk.id,
      name: sk.name || "",
      short_desc: sk.shortDesc || "",
      prompt: sk.prompt || "",
      sort_order: i,
    });
  }

  return {
    documents: docMap,
    vocab_cards: vocabMap,
    highlights: hlMap,
    concepts: conceptMap,
    cornell_notes: cornellMap,
    chat_messages: chatMap,
    lookup_history: lookupMap,
    reading_progress: progressMap,
    custom_skills: skillMap,
  };
}



/**
 * Safe multi-device / multi-tab merge write.
 * - Never deletes rows implicitly via snapshot diff (a stale tab missing newer books must not wipe them).
 * - Only deletes rows explicitly listed in `deletions`, recording tombstones in sync_tombstones.
 * - Filters all incoming document/child upserts against tombstones so deleted items never resurrect.
 * - Skips overwriting a document row in DB if its updated_at is >1s newer than the incoming row.
 */
export interface WriteCloudKnowledgeResult {
  ignoredStaleDocIds: string[];
  tombstonedDocIds: string[];
}

export async function writeCloudKnowledge(
  supabase: SupabaseClient,
  userId: string,
  state: CloudKnowledgeData,
  deletions?: SyncDeletionsInput,
  documentOrder?: Map<string, number>
): Promise<WriteCloudKnowledgeResult> {

  const [tombRes, docMetaRes] = await Promise.all([
    supabase.from("sync_tombstones").select("entity_type, entity_id, deleted_at").eq("user_id", userId),
    supabase.from("documents").select("id, updated_at").eq("user_id", userId),
  ]);
  if (tombRes.error) {
    throw new Error(`Supabase load tombstones failed: ${tombRes.error.message}`);
  }
  if (docMetaRes.error) {
    throw new Error(`Supabase load document metadata failed: ${docMetaRes.error.message}`);
  }

  const tombRows = (tombRes.data || []) as TombstoneRow[];
  const tombIndex = buildTombstoneIndex(tombRows);
  const dbDocIds: string[] = [];
  const dbDocUpdatedMs = new Map<string, number>();
  for (const r of docMetaRes.data || []) {
    if (!r || typeof r.id !== "string") continue;
    dbDocIds.push(r.id);
    const ms = Date.parse(String(r.updated_at || ""));
    if (Number.isFinite(ms)) dbDocUpdatedMs.set(r.id, ms);
  }

  const nowIso = new Date().toISOString();
  // A delta may contain a new highlight or progress row without retransmitting the book.
  const nextMaps = buildCloudTableMaps(userId, state, dbDocIds, documentOrder);
  for (const d of state.documents) {
    if (d.bodyDeferred && !dbDocIds.includes(d.id)) nextMaps.documents.delete(d.id);
  }
  const plan = planSafeDocumentMerge({
    incomingRows: Array.from(nextMaps.documents.values()) as unknown as DocRowLike[],
    dbDocIds,
    dbDocUpdatedMs,
    tombstones: tombIndex,
    deletions,
    nowIso,
  });

  // 1. Persist tombstones BEFORE deleting/upserting anything so any concurrent stale write
  //    that runs afterwards already sees the tombstones and cannot resurrect deleted items.
  if (plan.tombstoneUpserts.length > 0) {
    await upsertRows(
      supabase,
      "sync_tombstones",
      plan.tombstoneUpserts.map((t) => ({ ...t, user_id: userId })),
      "user_id,entity_type,entity_id"
    );
  }

  // 2. Clear tombstones for explicitly recreated document ids.
  if (plan.clearedDocTombstoneIds.length > 0) {
    for (let i = 0; i < plan.clearedDocTombstoneIds.length; i += 100) {
      const chunk = plan.clearedDocTombstoneIds.slice(i, i + 100);
      const { error } = await supabase
        .from("sync_tombstones")
        .delete()
        .eq("user_id", userId)
        .eq("entity_type", "document")
        .in("entity_id", chunk);
      if (error) {
        throw new Error(`Supabase clear tombstones failed: ${error.message}`);
      }
    }
  }

  // 3. Upsert surviving documents (stale rows never overwrite newer DB rows, tombstoned never revive).
  const docUpserts = plan.docRowsToUpsert as unknown as DocumentRow[];
  // A catalog entry has no body. Never upsert it or overwrite the stored text.
  const partial = new Set(state.documents.filter(d => d.bodyDeferred).map(d => d.id));
  await upsertRows(supabase, "documents", docUpserts.filter(r => !partial.has(r.id)), "user_id,id");
  for (const row of docUpserts) {
    if (!partial.has(row.id)) continue;
    const { paragraphs, user_id, id, ...patch } = row;
    const { error } = await supabase.from("documents").update(patch)
      .eq("user_id", userId).eq("id", id).select("id").single();
    if (error) throw new Error("书籍信息未保存，请重新同步");
  }

  // 4. Explicit document deletions (DB foreign keys cascade child rows / null concept links)
  //    + best-effort cleanup of orphaned Supabase Storage assets.
  await Promise.all([
    deleteByIds(supabase, "documents", userId, "id", plan.docIdsToDelete),
    deleteByIds(supabase, "lookup_history", userId, "document_id", plan.docIdsToDelete),
    deleteDocumentAssets({ docIds: plan.docIdsToDelete, supabase, userId }),
  ]);

  // 5. Explicit child-row deletions in parallel (tombstones already persisted in step 1).
  const del = deletions || {};
  await Promise.all([
    deleteByIds(supabase, "highlights", userId, "id", cleanIdListForWrite(del.highlightIds)),
    deleteByIds(supabase, "vocab_cards", userId, "id", cleanIdListForWrite(del.vocabCardIds)),
    deleteByIds(supabase, "concepts", userId, "id", cleanIdListForWrite(del.conceptIds)),
    deleteByIds(supabase, "cornell_notes", userId, "id", cleanIdListForWrite(del.cornellNoteIds)),
    deleteByIds(supabase, "lookup_history", userId, "id", cleanIdListForWrite(del.lookupIds)),
    deleteByIds(supabase, "custom_skills", userId, "id", cleanIdListForWrite(del.customSkillIds)),
    deleteByIds(supabase, "chat_messages", userId, "document_id", cleanIdListForWrite(del.clearedChatDocIds)),
  ]);

  // 6. Child tables: upsert in parallel only rows belonging to surviving documents and not tombstoned.
  //    Missing rows in a stale snapshot are NEVER implicitly deleted.
  const tomb = plan.mergedTombstones;
  const docIdOf = (r: GenericRow) => (typeof r.document_id === "string" ? r.document_id : "");
  const belongsToAliveDoc = (r: GenericRow) => plan.allowedDocIds.has(docIdOf(r));

  const hlRows = filterRowsByTombstones(
    Array.from(nextMaps.highlights.values()).filter(belongsToAliveDoc),
    "highlight",
    tomb
  );
  const vocabRows = filterRowsByTombstones(
    Array.from(nextMaps.vocab_cards.values()),
    "vocab_card",
    tomb
  );
  const conceptRows = filterRowsByTombstones(
    Array.from(nextMaps.concepts.values()),
    "concept",
    tomb
  );
  const cornellRows = filterRowsByTombstones(
    Array.from(nextMaps.cornell_notes.values()).filter(belongsToAliveDoc),
    "cornell_note",
    tomb
  );
  const chatRows = Array.from(nextMaps.chat_messages.values()).filter((r) => {
    if (!belongsToAliveDoc(r)) return false;
    const clearedAt = tomb.get(`cleared_chat:${docIdOf(r)}`);
    if (clearedAt !== undefined) {
      const createdMs = Date.parse(String(r.created_at || ""));
      if (!Number.isFinite(createdMs) || createdMs <= clearedAt) return false;
    }
    return true;
  });
  const lookupRows = filterRowsByTombstones(
    Array.from(nextMaps.lookup_history.values()).filter((r) => !docIdOf(r) || belongsToAliveDoc(r)),
    "lookup",
    tomb
  );
  const progressRows = Array.from(nextMaps.reading_progress.values()).filter(belongsToAliveDoc);
  const skillRows = filterRowsByTombstones(
    Array.from(nextMaps.custom_skills.values()),
    "custom_skill",
    tomb
  );

  await Promise.all([
    upsertRows(supabase, "highlights", hlRows, "user_id,id"),
    upsertRows(supabase, "vocab_cards", vocabRows, "user_id,id"),
    upsertRows(supabase, "concepts", conceptRows, "user_id,id"),
    upsertRows(supabase, "cornell_notes", cornellRows, "user_id,id"),
    upsertRows(supabase, "chat_messages", chatRows, "user_id,id"),
    upsertRows(supabase, "lookup_history", lookupRows, "user_id,id"),
    upsertRows(supabase, "reading_progress", progressRows, "user_id,document_id"),
    upsertRows(supabase, "custom_skills", skillRows, "user_id,id"),
  ]);

  return {
    ignoredStaleDocIds: plan.ignoredStaleDocIds,
    tombstonedDocIds: plan.tombstonedDocIds,
  };
}

function cleanIdListForWrite(list: string[] | undefined): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length <= 200)
    )
  ).slice(0, 1000);
}


export async function mergeLocalIntoCloud(
  supabase: SupabaseClient,
  userId: string,
  localData: CloudKnowledgeData
): Promise<{
  merged: CloudKnowledgeData;
  added: {
    documents: number;
    vocabCards: number;
    highlights: number;
    concepts: number;
    cornellNotes: number;
    lookupHistory: number;
  };
}> {
  localData = sanitizeLocalStateForMigration(localData);
  const cloud = await readCloudKnowledge(supabase, userId);
  const toTs = (s?: string) => {
    const t = s ? Date.parse(s) : NaN;
    return Number.isNaN(t) ? 0 : t;
  };

  // Documents: keep newer updatedAt on ID conflict and preserve studyGuide
  const localDocMap = new Map(localData.documents.map((d) => [d.id, d]));
  const cloudDocIds = new Set(cloud.documents.map((d) => d.id));
  const mergedExistingDocs = cloud.documents.map((cd) => {
    const ld = localDocMap.get(cd.id);
    if (!ld) return cd;
    const pickLocal = toTs(ld.updatedAt) > toTs(cd.updatedAt);
    const base = pickLocal ? ld : cd;
    const other = pickLocal ? cd : ld;
    return {
      ...base,
      studyGuide: base.studyGuide || other.studyGuide,
      summary: base.summary || other.summary,
    };
  });
  const addedDocs = localData.documents.filter((d) => !cloudDocIds.has(d.id));
  const documents = [...mergedExistingDocs, ...addedDocs];

  // Vocab cards: keep card with higher reviewCount or newer nextReviewAt on lemma/id conflict
  const localVocabByLemma = new Map(
    localData.vocabCards.map((v) => [(v.lemma || v.word).toLowerCase(), v])
  );
  const cloudVocabIds = new Set(cloud.vocabCards.map((v) => v.id));
  const cloudLemmas = new Set(cloud.vocabCards.map((v) => (v.lemma || v.word).toLowerCase()));
  const mergedExistingVocab = cloud.vocabCards.map((cv) => {
    const lv = localVocabByLemma.get((cv.lemma || cv.word).toLowerCase());
    if (!lv) return cv;
    const pickLocal =
      lv.reviewCount > cv.reviewCount ||
      (lv.reviewCount === cv.reviewCount && toTs(lv.nextReviewAt) > toTs(cv.nextReviewAt));
    const winner = pickLocal ? { ...lv, id: cv.id } : cv;
    const other = pickLocal ? cv : lv;
    const noteA = (winner.personalNote || "").trim();
    const noteB = (other.personalNote || "").trim();
    const mergedNote =
      noteA && noteB && noteA !== noteB ? `${noteA}\n${noteB}` : noteA || noteB || undefined;
    const mergedCollocations = Array.from(
      new Set([...(winner.collocations || []), ...(other.collocations || [])])
    );
    return {
      ...winner,
      phonetic: winner.phonetic || other.phonetic,
      pos: winner.pos || other.pos,
      meaning: winner.meaning || other.meaning,
      bookmarked: Boolean(winner.bookmarked || other.bookmarked),
      collocations: mergedCollocations.length > 0 ? mergedCollocations : undefined,
      personalNote: mergedNote,
      reviewCount: Math.max(lv.reviewCount || 0, cv.reviewCount || 0),
    };
  });
  const addedVocab = localData.vocabCards.filter(
    (v) => !cloudVocabIds.has(v.id) && !cloudLemmas.has((v.lemma || v.word).toLowerCase())
  );
  const vocabCards = [...mergedExistingVocab, ...addedVocab];

  const cloudHlIds = new Set(cloud.highlights.map((h) => h.id));
  const anchorKey = (h: HighlightItem) =>
    `${h.documentId}|${h.type}|${h.paragraphIndex}|${h.startOffset}|${h.endOffset}|${h.selectedText.trim().toLowerCase()}`;
  const cloudAnchors = new Set(cloud.highlights.map(anchorKey));
  const addedHl: HighlightItem[] = [];
  for (const h of localData.highlights) {
    const ak = anchorKey(h);
    if (cloudHlIds.has(h.id) || cloudAnchors.has(ak)) continue;
    cloudAnchors.add(ak);
    addedHl.push(h);
  }
  const highlights = [...cloud.highlights, ...addedHl];

  const cloudConceptIds = new Set(cloud.concepts.map((c) => c.id));
  const addedConcepts = localData.concepts.filter((c) => !cloudConceptIds.has(c.id));
  const concepts = [...cloud.concepts, ...addedConcepts];

  // Cornell notes: keep newer updatedAt per documentId
  const localCornellByDoc = new Map(localData.cornellNotes.map((c) => [c.documentId, c]));
  const cloudCornellDocs = new Set(cloud.cornellNotes.map((c) => c.documentId));
  const mergedExistingCornell = cloud.cornellNotes.map((cc) => {
    const lc = localCornellByDoc.get(cc.documentId);
    if (!lc) return cc;
    return toTs(lc.updatedAt) > toTs(cc.updatedAt) ? { ...lc, id: cc.id } : cc;
  });
  const addedCornell = localData.cornellNotes.filter((c) => !cloudCornellDocs.has(c.documentId));
  const cornellNotes = [...mergedExistingCornell, ...addedCornell];

  const chatsByDoc: Record<string, ChatMessage[]> = { ...cloud.chatsByDoc };
  for (const [docId, msgs] of Object.entries(localData.chatsByDoc || {})) {
    const existing = chatsByDoc[docId] || [];
    const existingIds = new Set(existing.map((m) => m.id));
    const missing = (msgs || []).filter((m) => !existingIds.has(m.id));
    if (missing.length > 0) {
      chatsByDoc[docId] = [...existing, ...missing];
    }
  }

  const cloudLookupIds = new Set(cloud.lookupHistory.map((l) => l.id));
  const addedLookups = localData.lookupHistory.filter((l) => !cloudLookupIds.has(l.id));
  const lookupHistory = [...cloud.lookupHistory, ...addedLookups];

  // Reading progress: keep latest lastReadAt and max counters
  const readingProgress: Record<string, ReadingProgress> = { ...cloud.readingProgress };
  for (const [docId, prog] of Object.entries(localData.readingProgress || {})) {
    const existing = readingProgress[docId];
    if (!existing) {
      readingProgress[docId] = prog;
    } else {
      const localNewer = toTs(prog.lastReadAt) > toTs(existing.lastReadAt);
      readingProgress[docId] = {
        documentId: docId,
        lastParagraphIndex: localNewer ? prog.lastParagraphIndex : existing.lastParagraphIndex,
        maxParagraphIndex: Math.max(existing.maxParagraphIndex, prog.maxParagraphIndex),
        progressPercent: Math.max(existing.progressPercent, prog.progressPercent),
        totalReadingSeconds: Math.max(existing.totalReadingSeconds, prog.totalReadingSeconds),
        lastReadAt: localNewer ? prog.lastReadAt : existing.lastReadAt,
        openCount: Math.max(existing.openCount, prog.openCount),
      };
    }
  }

  const cloudSkillIds = new Set(cloud.customSkills.map((s) => s.id));
  const customSkills = [
    ...cloud.customSkills,
    ...localData.customSkills.filter((s) => !cloudSkillIds.has(s.id)),
  ];

  const merged: CloudKnowledgeData = {
    documents,
    highlights,
    vocabCards,
    concepts,
    cornellNotes,
    chatsByDoc,
    lookupHistory,
    readingProgress,
    customSkills,
  };

  await writeCloudKnowledge(supabase, userId, merged);

  return {
    merged,
    added: {
      documents: addedDocs.length,
      vocabCards: addedVocab.length,
      highlights: addedHl.length,
      concepts: addedConcepts.length,
      cornellNotes: addedCornell.length,
      lookupHistory: addedLookups.length,
    },
  };
}

interface UserSettingsRow {
  user_id: string;
  provider: "openai-compatible" | "gemini";
  api_key: string;
  base_url: string;
  model: string;
  updated_at: string;
}

export async function readCloudAISettings(
  supabase: SupabaseClient,
  userId: string
): Promise<Pick<AISettings, "provider" | "apiKey" | "baseUrl" | "model"> | null> {
  const { data, error } = await supabase
    .from("user_settings")
    .select("user_id, provider, api_key, base_url, model, updated_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    // Gracefully fall back if table is not migrated yet or user has no saved row yet
    return null;
  }

  const row = data as UserSettingsRow;
  return {
    provider: row.provider === "gemini" ? "gemini" : "openai-compatible",
    apiKey: row.api_key ? decryptSecret(row.api_key) : "",
    baseUrl: row.base_url || "https://api.openai.com/v1",
    model: row.model || "gpt-4o-mini",
  };
}

export async function writeCloudAISettings(
  supabase: SupabaseClient,
  userId: string,
  settings: AISettings
): Promise<void> {
  const payload = {
    user_id: userId,
    provider: settings.provider === "gemini" ? "gemini" : "openai-compatible",
    api_key: settings.apiKey ? encryptSecret(settings.apiKey) : "",
    base_url: settings.baseUrl || "https://api.openai.com/v1",
    model: settings.model || "gpt-4o-mini",
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("user_settings")
    .upsert(payload, { onConflict: "user_id" });

  if (error) {
    // Don't break whole knowledge save if migration hasn't been applied on an older instance
    if (/user_settings/i.test(error.message) && /does not exist|schema cache/i.test(error.message)) {
      return;
    }
    throw new Error(`同步 AI API 配置到 Supabase 失败：${error.message}`);
  }
}
