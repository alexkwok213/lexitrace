import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ArticleStudyGuide,
  ChatMessage,
  ConceptCard,
  CornellNote,
  CustomReadingSkill,
  DocumentItem,
  HighlightItem,
  KnowledgeState,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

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

export async function readCloudKnowledge(
  supabase: SupabaseClient,
  userId: string
): Promise<CloudKnowledgeData> {
  const [
    docsRes,
    vocabRes,
    hlRes,
    conceptsRes,
    cornellRes,
    chatsRes,
    lookupRes,
    progressRes,
    skillsRes,
  ] = await Promise.all([
    supabase
      .from("documents")
      .select("*")
      .eq("user_id", userId)
      .order("sort_order", { ascending: true })
      .order("updated_at", { ascending: false }),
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
  ]);

  const errors = [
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

  const documents: DocumentItem[] = ((docsRes.data || []) as DocumentRow[]).map((r) => ({
    id: r.id,
    title: r.title,
    subtitle: r.subtitle ?? undefined,
    author: r.author ?? undefined,
    sourceUrl: r.source_url ?? undefined,
    kind: r.kind,
    status: r.status,
    bookmarked: r.bookmarked,
    tags: r.tags || [],
    paragraphs: Array.isArray(r.paragraphs) ? r.paragraphs : [],
    summary: r.summary ?? undefined,
    studyGuide: r.study_guide ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const vocabCards: VocabCard[] = ((vocabRes.data || []) as VocabCardRow[]).map((r) => ({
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

  const highlights: HighlightItem[] = ((hlRes.data || []) as HighlightRow[]).map((r) => ({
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

  const concepts: ConceptCard[] = ((conceptsRes.data || []) as ConceptRow[]).map((r) => ({
    id: r.id,
    documentId: r.document_id ?? undefined,
    title: r.title,
    englishTerm: r.english_term ?? undefined,
    summary: r.summary,
    example: r.example ?? undefined,
    relatedWords: r.related_words || [],
    createdAt: r.created_at,
  }));

  const cornellNotes: CornellNote[] = ((cornellRes.data || []) as CornellNoteRow[]).map((r) => ({
    id: r.id,
    documentId: r.document_id,
    cues: Array.isArray(r.cues) ? r.cues : [],
    summary: r.summary || "",
    retelling: r.retelling || "",
    updatedAt: r.updated_at,
  }));

  const chatsByDoc: Record<string, ChatMessage[]> = {};
  for (const r of (chatsRes.data || []) as ChatMessageRow[]) {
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

  const lookupHistory: LookupHistoryItem[] = ((lookupRes.data || []) as LookupHistoryRow[]).map(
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
  for (const r of (progressRes.data || []) as ReadingProgressRow[]) {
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

  const customSkills: CustomReadingSkill[] = ((skillsRes.data || []) as CustomSkillRow[]).map(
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
    const { error } = await supabase
      .from(table)
      .delete()
      .eq("user_id", userId)
      .in(idColumn, chunk);
    if (error) {
      throw new Error(`Supabase delete failed on ${table}: ${error.message}`);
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

export async function writeCloudKnowledge(
  supabase: SupabaseClient,
  userId: string,
  state: CloudKnowledgeData
): Promise<void> {
  // Fetch current IDs across all 9 tables in parallel to compute minimal deletes
  const [
    exDocs,
    exVocab,
    exHl,
    exConcepts,
    exCornell,
    exChats,
    exLookups,
    exProgress,
    exSkills,
  ] = await Promise.all([
    supabase.from("documents").select("id").eq("user_id", userId),
    supabase.from("vocab_cards").select("id, lemma").eq("user_id", userId),
    supabase.from("highlights").select("id").eq("user_id", userId),
    supabase.from("concepts").select("id").eq("user_id", userId),
    supabase.from("cornell_notes").select("id, document_id").eq("user_id", userId),
    supabase.from("chat_messages").select("id").eq("user_id", userId),
    supabase.from("lookup_history").select("id").eq("user_id", userId),
    supabase.from("reading_progress").select("document_id").eq("user_id", userId),
    supabase.from("custom_skills").select("id").eq("user_id", userId),
  ]);

  const fetchErr = [
    exDocs.error,
    exVocab.error,
    exHl.error,
    exConcepts.error,
    exCornell.error,
    exChats.error,
    exLookups.error,
    exProgress.error,
    exSkills.error,
  ].filter(Boolean)[0];
  if (fetchErr) {
    throw new Error(`Supabase pre-sync failed: ${fetchErr.message}`);
  }

  // 1. Documents (deduplicated by id)
  const seenDocs = new Set<string>();
  const docRows: DocumentRow[] = [];
  for (let i = 0; i < (state.documents || []).length; i++) {
    const d = state.documents[i];
    if (!d?.id || seenDocs.has(d.id)) continue;
    seenDocs.add(d.id);
    docRows.push({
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
      sort_order: i,
      created_at: asIso(d.createdAt),
      updated_at: asIso(d.updatedAt),
    });
  }

  // Wave 1: Upsert documents first (parent of FK tables), then prune deleted documents
  await upsertRows(supabase, "documents", docRows, "user_id,id");
  const removedDocIds = (exDocs.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenDocs.has(id));
  await deleteByIds(supabase, "documents", userId, "id", removedDocIds);

  // Prepare child rows
  // 2. Vocab cards (deduplicate by lemma to satisfy unique (user_id, lemma))
  const seenVocabIds = new Set<string>();
  const seenLemmas = new Set<string>();
  const vocabRows: VocabCardRow[] = [];
  for (const v of state.vocabCards || []) {
    if (!v?.id) continue;
    const lemmaKey = (v.lemma || v.word || v.id).toLowerCase();
    if (seenVocabIds.has(v.id) || seenLemmas.has(lemmaKey)) continue;
    seenVocabIds.add(v.id);
    seenLemmas.add(lemmaKey);
    vocabRows.push({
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
  const removedVocabIds = (exVocab.data || [])
    .filter((r) => !seenVocabIds.has(r.id as string))
    .map((r) => r.id as string);

  // 3. Highlights (filtered to existing documents)
  const seenHlIds = new Set<string>();
  const hlRows: HighlightRow[] = [];
  for (const h of state.highlights || []) {
    if (!h?.id || !seenDocs.has(h.documentId) || seenHlIds.has(h.id)) continue;
    seenHlIds.add(h.id);
    hlRows.push({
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
  const removedHlIds = (exHl.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenHlIds.has(id));

  // 4. Concepts (nullify document_id if document was deleted)
  const seenConceptIds = new Set<string>();
  const conceptRows: ConceptRow[] = [];
  for (const c of state.concepts || []) {
    if (!c?.id || seenConceptIds.has(c.id)) continue;
    seenConceptIds.add(c.id);
    conceptRows.push({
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
  const removedConceptIds = (exConcepts.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenConceptIds.has(id));

  // 5. Cornell notes (unique per (user_id, document_id))
  const seenCornellIds = new Set<string>();
  const seenCornellDocs = new Set<string>();
  const cornellRows: CornellNoteRow[] = [];
  for (const cn of state.cornellNotes || []) {
    if (!cn?.id || !seenDocs.has(cn.documentId)) continue;
    if (seenCornellIds.has(cn.id) || seenCornellDocs.has(cn.documentId)) continue;
    seenCornellIds.add(cn.id);
    seenCornellDocs.add(cn.documentId);
    cornellRows.push({
      user_id: userId,
      id: cn.id,
      document_id: cn.documentId,
      cues: Array.isArray(cn.cues) ? cn.cues : [],
      summary: cn.summary || "",
      retelling: cn.retelling || "",
      updated_at: asIso(cn.updatedAt),
    });
  }
  const removedCornellIds = (exCornell.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenCornellIds.has(id));

  // 6. Chat messages (filtered to existing documents)
  const seenChatIds = new Set<string>();
  const chatRows: ChatMessageRow[] = [];
  for (const [docId, messages] of Object.entries(state.chatsByDoc || {})) {
    if (!seenDocs.has(docId) || !Array.isArray(messages)) continue;
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m?.id || seenChatIds.has(m.id)) continue;
      seenChatIds.add(m.id);
      chatRows.push({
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
  const removedChatIds = (exChats.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenChatIds.has(id));

  // 7. Lookup history
  const seenLookupIds = new Set<string>();
  const lookupRows: LookupHistoryRow[] = [];
  for (const lk of state.lookupHistory || []) {
    if (!lk?.id || seenLookupIds.has(lk.id)) continue;
    seenLookupIds.add(lk.id);
    lookupRows.push({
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
      used_mock: Boolean(lk.usedMock),
      created_at: asIso(lk.createdAt),
    });
  }
  const removedLookupIds = (exLookups.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenLookupIds.has(id));

  // 8. Reading progress (filtered to existing documents)
  const seenProgressDocs = new Set<string>();
  const progressRows: ReadingProgressRow[] = [];
  for (const [docId, prog] of Object.entries(state.readingProgress || {})) {
    if (!prog || !seenDocs.has(docId) || seenProgressDocs.has(docId)) continue;
    seenProgressDocs.add(docId);
    progressRows.push({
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
  const removedProgressDocs = (exProgress.data || [])
    .map((r) => r.document_id as string)
    .filter((id) => !seenProgressDocs.has(id));

  // 9. Custom skills
  const seenSkillIds = new Set<string>();
  const skillRows: CustomSkillRow[] = [];
  for (let i = 0; i < (state.customSkills || []).length; i++) {
    const sk = state.customSkills[i];
    if (!sk?.id || seenSkillIds.has(sk.id)) continue;
    seenSkillIds.add(sk.id);
    skillRows.push({
      user_id: userId,
      id: sk.id,
      name: sk.name || "",
      short_desc: sk.shortDesc || "",
      prompt: sk.prompt || "",
      sort_order: i,
    });
  }
  const removedSkillIds = (exSkills.data || [])
    .map((r) => r.id as string)
    .filter((id) => !seenSkillIds.has(id));

  // Wave 2: Sync all 8 child/sibling tables in parallel (prune removed first for unique constraints)
  await Promise.all([
    (async () => {
      await deleteByIds(supabase, "vocab_cards", userId, "id", removedVocabIds);
      await upsertRows(supabase, "vocab_cards", vocabRows, "user_id,id");
    })(),
    (async () => {
      await deleteByIds(supabase, "highlights", userId, "id", removedHlIds);
      await upsertRows(supabase, "highlights", hlRows, "user_id,id");
    })(),
    (async () => {
      await deleteByIds(supabase, "concepts", userId, "id", removedConceptIds);
      await upsertRows(supabase, "concepts", conceptRows, "user_id,id");
    })(),
    (async () => {
      await deleteByIds(supabase, "cornell_notes", userId, "id", removedCornellIds);
      await upsertRows(supabase, "cornell_notes", cornellRows, "user_id,id");
    })(),
    (async () => {
      await deleteByIds(supabase, "chat_messages", userId, "id", removedChatIds);
      await upsertRows(supabase, "chat_messages", chatRows, "user_id,id");
    })(),
    (async () => {
      await deleteByIds(supabase, "lookup_history", userId, "id", removedLookupIds);
      await upsertRows(supabase, "lookup_history", lookupRows, "user_id,id");
    })(),
    (async () => {
      await deleteByIds(supabase, "reading_progress", userId, "document_id", removedProgressDocs);
      await upsertRows(supabase, "reading_progress", progressRows, "user_id,document_id");
    })(),
    (async () => {
      await deleteByIds(supabase, "custom_skills", userId, "id", removedSkillIds);
      await upsertRows(supabase, "custom_skills", skillRows, "user_id,id");
    })(),
  ]);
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
    return pickLocal ? { ...lv, id: cv.id } : cv;
  });
  const addedVocab = localData.vocabCards.filter(
    (v) => !cloudVocabIds.has(v.id) && !cloudLemmas.has((v.lemma || v.word).toLowerCase())
  );
  const vocabCards = [...mergedExistingVocab, ...addedVocab];

  const cloudHlIds = new Set(cloud.highlights.map((h) => h.id));
  const addedHl = localData.highlights.filter((h) => !cloudHlIds.has(h.id));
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
