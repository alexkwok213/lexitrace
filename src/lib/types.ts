export type DocKind = "article" | "ai_note";
export type DocStatus = "unread" | "reading" | "done";

export interface ArticleStudyGuide {
  zhTitle?: string;
  intro?: string;
  questions?: { question: string; hint?: string }[];
  /** Paragraph index -> Chinese translation */
  paragraphTranslations?: Record<string, string>;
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
  /** Paragraph-split content so every highlight/word card can jump to exact paragraph + offset */
  paragraphs: string[];
  summary?: string;
  studyGuide?: ArticleStudyGuide;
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
