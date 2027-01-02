export type DocKind = "article" | "ai_note";
export type DocStatus = "unread" | "reading" | "done";
export type DocContentType = "book" | "article";

export interface ChapterEntry {
  title: string;
  /** 0-based index in document.paragraphs of the heading paragraph */
  paragraphIndex: number;
  level?: 1 | 2;
  pageStart?: number;
  pageEnd?: number;
}

export interface InlineStyleSpan {
  /** Inclusive start offset in paragraph plain text (0-based, code units). */
  start: number;
  /** Exclusive end offset in paragraph plain text. */
  end: number;
  bold?: boolean;
  italic?: boolean;
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export interface PdfParagraphExtra {
  pdfPage?: number;
  runs?: InlineStyleSpan[];
  card?: boolean;
  table?: TableData;
}

export type HighlightMarkStyle = "highlight" | "underline" | "wavy" | "strike";

/** Visual style of an inline reading highlight (stored in DocumentMeta.highlightMarks, synced via doc meta). */
export interface HighlightMark {
  style: HighlightMarkStyle;
  /** Lowercase hex color, e.g. "#ffd60a" */
  color: string;
}

export interface TextChange {
  index: number;
  start: number;
  before: string;
  after: string;
}

export interface Revision {
  at: string;
  changes: TextChange[];
  restored: boolean;
}

export interface DocumentMeta {
  pdfHash?: string;
  pdfSourceHash?: string; // Linked originals on older imports and individual chapters.
  paragraphCount?: number;
  wordCount?: number;
  pdfPages?: number[];
  revisions?: Revision[];
  htmlFileName?: string;
  contentType?: DocContentType;
  /** Industry / subject category label, e.g. 人工智能 / 创业商业 */
  category?: string;
  chapters?: ChapterEntry[];
  /** Paragraph index -> bold/italic character spans in plain paragraph text (adds no extra characters). */
  inlineStyles?: Record<number, InlineStyleSpan[]>;
  /** Paragraph indices rendered as soft callout / card boxes. */
  cards?: Record<number, true>;
  /** Paragraph index -> structured table rendered natively (placeholder text stored in paragraphs). */
  tables?: Record<number, TableData>;
  /** Highlight id -> visual mark style/color (highlight id -> HighlightMark, synced with documents.meta). */
  highlightMarks?: Record<string, HighlightMark>;
  /** Normalized original publication date ("YYYY-MM-DD", "YYYY-MM", or "YYYY"). */
  publishedAt?: string;
  /** Version of automatic non-destructive content cleanup already applied to this document. */
  cleanupVersion?: number;
}

export type GuidePhraseKind = "phrasal-verb" | "idiom" | "collocation" | "phrase";
export type GuideVocabLevel = "off" | "cet4" | "cet6" | "ielts" | "gre" | "collins2";
export type GuideStyle = "intensive" | "skim" | "writing";
export type GuideDiscourseKind = "contrast" | "cause" | "concession" | "addition" | "summary";

export interface GuidePhraseAnnotation {
  /** Exact text substring appearing in the paragraph */
  text: string;
  /** Canonical dictionary headword, e.g. "turn out" */
  lemma?: string;
  /** Concise Chinese meaning */
  meaning: string;
  kind?: GuidePhraseKind;
  source: "oxford" | "dict" | "ai";
  /** Optional edition tag from Oxford MDX, e.g. "OPVD" / "OID" / "OALD10" */
  edition?: string;
  /** True when verb and particle are separated by a short object, e.g. "turn the offer down" */
  separable?: boolean;
  /** Resolved inclusive start offset in paragraph text */
  start?: number;
  /** Resolved exclusive end offset in paragraph text */
  end?: number;
}

export interface GuideDiscourseMarker {
  text: string;
  kind: GuideDiscourseKind;
  start: number;
  end: number;
}

export interface GuideAdvancedWord {
  word: string;
  lemma: string;
  start: number;
  end: number;
  shortMeaning: string;
  phonetic?: string;
  tags?: string[];
  collinsStars?: number;
}

export interface GuideStructureSegment {
  text: string;
  role: "core" | "modifier" | "connector";
}

export interface GuideStructureAnnotation {
  /** Complex sentence or clause excerpt from the paragraph */
  sentence: string;
  /** Grammar pattern tag, e.g. "定语从句" / "分词作状语" / "倒装句" */
  pattern: string;
  /** Main clause skeleton */
  skeleton?: string;
  /** Plain Chinese breakdown */
  breakdown: string;
  /** Origin of structure annotation: AI breakdown or deterministic local syntax radar */
  source?: "ai" | "rule";
  /** Optional X-Ray clause slices for toggling core-only vs full sentence */
  segments?: GuideStructureSegment[];
  /** Optional reusable writing pattern / imitation template */
  imitation?: string;
}

export interface GuideNuancedWord {
  word: string;
  commonMeaning: string;
  contextMeaning: string;
  note?: string;
}

export interface GuideReferenceItem {
  pronoun: string;
  refersTo: string;
}

export interface GuideParagraphQuiz {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface ParagraphGuideAnnotation {
  phrases?: GuidePhraseAnnotation[];
  structures?: GuideStructureAnnotation[];
  /** Discourse function of this paragraph in the article, e.g. "立论" / "反例驳斥" */
  discourseRole?: string;
  /** Metaphor, cultural context, author tone/subtext, or writing craft note */
  subtext?: string;
  /** Pronoun/demonstrative reference resolution */
  references?: GuideReferenceItem[];
  /** Familiar words used with unusual contextual meanings (熟词僻义) */
  nuancedWords?: GuideNuancedWord[];
  /** Micro-quiz for active "guess before reveal" intensive reading */
  quiz?: GuideParagraphQuiz;
  /** Which AI guide lens produced this paragraph annotation */
  guideStyle?: GuideStyle;
}

export interface ArticleStudyGuide {
  zhTitle?: string;
  intro?: string;
  questions?: { question: string; hint?: string }[];
  /** Paragraph index -> Chinese translation */
  paragraphTranslations?: Record<string, string>;
  /** Paragraph index -> phrase & sentence structure annotations */
  paragraphAnnotations?: Record<string, ParagraphGuideAnnotation>;
  /** Active AI guide perspective used when generating */
  guideStyle?: GuideStyle;
  furtherReading?: { title: string; note: string; docId?: string; url?: string }[];
}

export interface DocumentItem {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  sourceUrl?: string;
  kind: DocKind;
  status: DocStatus;
  bookmarked: boolean;
  tags: string[];
  bodyDeferred?: boolean;
  /** Paragraph-split content so every highlight/word card can jump to exact paragraph + offset */
  paragraphs: string[];
  summary?: string;
  studyGuide?: ArticleStudyGuide;
  meta?: DocumentMeta;
  createdAt: string;
  updatedAt: string;
}

export type HighlightType = "word" | "sentence";

export interface HighlightItem {
  id: string;
  documentId: string;
  type: HighlightType;
  selectedText: string;
  /** Lemma / normalized lowercase key for words */
  lemma?: string;
  contextSentence: string;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  translation?: string;
  grammarNote?: string;
  /** Optional phrase detected in this context (e.g. "run an experiment") */
  phrase?: string;
  phraseMeaning?: string;
  /** Rich plain-language / analogy explanation tied to this specific context */
  explainNote?: string;
  userNote?: string;
  createdAt: string;
}

export type VocabStatus = "new" | "learning" | "mastered";

export interface VocabCard {
  id: string;
  word: string;
  lemma: string;
  phonetic?: string;
  pos?: string;
  meaning: string;
  collocations?: string[];
  personalNote?: string;
  bookmarked: boolean;
  status: VocabStatus;
  /** 1/3/7/14/30 day spaced repetition stage */
  srsStage: number;
  nextReviewAt: string;
  reviewCount: number;
  createdAt: string;
}

export interface ConceptCard {
  id: string;
  documentId?: string;
  title: string;
  englishTerm?: string;
  summary: string;
  example?: string;
  relatedWords: string[];
  createdAt: string;
}

export interface CornellNote {
  id: string;
  documentId: string;
  cues: { question: string; answer: string }[];
  summary: string;
  retelling: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  quote?: string;
  skillName?: string;
  elapsedMs?: number;
  engineUsed?: string;
  createdAt: string;
}

export type EngineMode = "http-api" | "local-cli";
export type LocalCLITool = "claude" | "codex" | "gemini" | "agy" | "custom";

export interface AISettings {
  provider: "openai-compatible" | "gemini";
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Which engine handles quick selection lookup (translation/grammar) */
  lookupEngine?: EngineMode;
  /** Which engine handles right-sidebar AI chat, bilingual guide, summarize, retell feedback */
  chatEngine?: EngineMode;
  /** Selected local CLI tool when using local-cli engine */
  cliTool?: LocalCLITool;
  /** Optional custom binary path or command override */
  cliCustomCommand?: string;
  /** Optional model override passed to CLI (e.g. sonnet, haiku, o3) */
  cliModel?: string;
  /** Allow CLI agent to read local study folder files (e.g. PDFs and Markdown notes) */
  cliAllowWorkspaceRead?: boolean;
  /** Folder path exposed to local CLI agent when workspace read is enabled */
  cliWorkspaceDir?: string;
}

export interface AIProviderProfile {
  id: string;
  name: string;
  provider: "openai-compatible" | "gemini";
  baseUrl: string;
  model: string;
  apiKey: string;
  updatedAt: string;
}

export interface AIProfilesStore {
  activeId: string | null;
  profiles: AIProviderProfile[];
}

export interface LookupHistoryItem {
  id: string;
  mode: "word" | "sentence";
  /** "ai" = contextual AI lookup; "dict" = offline built-in dictionary lookup */
  source?: "ai" | "dict";
  documentId: string;
  selectedText: string;
  lemma?: string;
  phonetic?: string;
  pos?: string;
  translation: string;
  grammarNote?: string;
  phrase?: string | null;
  phraseMeaning?: string | null;
  synonyms?: string[];
  collocations?: string[];
  /** Cached deep explanation for this exact sentence */
  explainText?: string;
  contextSentence: string;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  usedMock?: boolean;
  createdAt: string;
}

export interface ReadingProgress {
  documentId: string;
  lastParagraphIndex: number;
  maxParagraphIndex: number;
  progressPercent: number;
  totalReadingSeconds: number;
  lastReadAt: string;
  openCount: number;
}

export interface CustomReadingSkill {
  id: string;
  name: string;
  shortDesc: string;
  prompt: string;
}

export interface KnowledgeState {
  documents: DocumentItem[];
  highlights: HighlightItem[];
  vocabCards: VocabCard[];
  concepts: ConceptCard[];
  cornellNotes: CornellNote[];
  chatsByDoc: Record<string, ChatMessage[]>;
  lookupHistory: LookupHistoryItem[];
  readingProgress: Record<string, ReadingProgress>;
  customSkills: CustomReadingSkill[];
  settings: AISettings;
}

export interface JumpTarget {
  documentId: string;
  paragraphIndex: number;
  highlightId?: string;
  selectedText?: string;
  nonce: number;
}
