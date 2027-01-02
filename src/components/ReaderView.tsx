"use client";

import { safeStorageGet, safeStorageRemove, safeStorageSet } from "@/lib/safe-storage";
import dynamic from "next/dynamic";
import { pageStarts, pageForParagraph } from "@/lib/reader-pages";
import React, { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  ExternalLink,
  Home,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Volume2,
  MessageSquareText,
  Loader2,
  X,
  MapPin,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Trash2,
  Play,
  AudioLines,
  Ellipsis,
  Languages,
  Pause,
  SkipBack,
  SkipForward,
  BookOpen,
  Eye,
  EyeOff,
  History,
  CheckCircle2,
  Layers,
  List,
  ChevronRight,
  Download,
  Network,
  Keyboard,
  Focus,
  Search,
  Columns2,
  Printer,
  Plus,
  BookMarked,
  SlidersHorizontal,
} from "lucide-react";
import { AICompanionSidebar } from "@/components/AICompanionSidebar";
import { selectParagraphsForGuide } from "@/lib/ai-context";
import {
  discourseKindLabel,
  findPhraseSpanInParagraph,
  formatChunkedSentence,
  guideStyleLabel,
  guideVocabLevelLabel,
  mergeParagraphGuideAnnotations,
  phraseKindLabel,
  scanDiscourseMarkers,
} from "@/lib/guide-annotations";
import { GuideAnnotationBlock } from "./GuideAnnotationBlock";
import {
  buildObsidianFilename,
  downloadTextFile,
  exportArticleToObsidianMarkdown,
  exportArticleToPrintableHtml,
  openPrintableHtmlWindow,
} from "@/lib/knowledge-export";
import { computeArticleReadability, estimateReadingMetrics } from "@/lib/reader-stats";
import { detectArticleDomain, resolveContextualGloss } from "@/lib/contextual-gloss";
import { findRelatedDocuments } from "@/lib/knowledge-links";
import {
  buildPreReadWarmupItems,
  computeArticleMasterySummary,
  findHardParagraphIndices,
  formatClozeMask,
  loadKnownWords,
  saveKnownWords,
} from "@/lib/learner-flow";
import {
  fetchDictionaryCached,
  peekDictionaryCache,
  prefetchDictionaryWords,
} from "@/lib/dict-client-cache";
import {
  getPdfTotalPages,
  paragraphForPdfPage,
  searchDocumentParagraphs,
  pdfReadingKey, isGuideParagraph, sourcePage,
} from "@/lib/pdf-position";
import type { NavTab } from "@/components/Sidebar";
import type { LocalDictResult } from "@/lib/local-dictionary";
import type { OxfordEntry } from "@/lib/hkoup";
import { extractOxfordVocabFields, normalizeVocabLemma } from "@/lib/oxford-ui";
import { resolvePopupSaveTarget, sanitizeContextualPhrase } from "@/lib/vocab-kind";
import { readableIndex } from "@/lib/reader-speech";
import {
  INITIAL_LEFT_SIDEBAR_TAB,
  INITIAL_RIGHT_PANEL_TAB,
  reduceRightPanelTab,
  toggleDesktopReaderLeftTab,
  type LeftSidebarTab,
} from "@/lib/reader-panel";
import { useReaderSpeech } from "./ReaderSpeech";
import { ReaderChanges, type ReaderAction } from "./ReaderChanges";
import {
  MarkStyleGlyph,
  ReaderPopover,
  type OtherContextMatch,
  type SelectionPopupState,
} from "./ReaderPopover";
import type { TextChange } from "@/lib/types";
import { isNonTextParagraph, parseImageParagraph, sanitizeImageCaption } from "@/lib/media-blocks";
import { formatPublishedAt } from "@/lib/publish-date";
import { getSelectionOffsetsInParagraph, resolveHighlightSpan } from "@/lib/anchors";
import { buildParagraphSegments, normalizeMicroDragSelection } from "@/lib/paragraph-spans";
import { extractDocToc, type TocItem } from "@/lib/doc-meta";
import {
  DEFAULT_HIGHLIGHT_MARK,
  getMarkSpanVisual,
  MARK_COLORS,
  MARK_STYLE_OPTIONS,
  markColorLabel,
  markStyleLabel,
} from "@/lib/highlight-marks";
import {
  buildPagePalette,
  CUSTOM_PAGE_TS,
  getBasePageColors,
  pageColorLabel,
} from "@/lib/page-color";
import { normalizeHex } from "@/lib/color-utils";
import type {
  AISettings,
  ArticleStudyGuide,
  ChatMessage,
  ConceptCard,
  CornellNote,
  CustomReadingSkill,
  DocumentItem,
  GuideAdvancedWord,
  GuideDiscourseMarker,
  GuideNuancedWord,
  GuidePhraseAnnotation,
  GuideStructureAnnotation,
  GuideStyle,
  GuideVocabLevel,
  HighlightItem,
  HighlightMark,
  HighlightMarkStyle,
  JumpTarget,
  LookupHistoryItem,
  ParagraphGuideAnnotation,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

const PdfOriginal = dynamic(() => import("./PdfOriginal").then(m => m.PdfOriginal), { ssr: false });
type ReaderMode = "original" | "guide" | "pdf";

interface ReaderViewProps {
  pdfScope: string;
  pdfUserId?: string | null;
  onSyncOriginal: (userId: string, docId: string, hash: string, file: Blob) => Promise<void>;
  documents: DocumentItem[];
  activeDoc: DocumentItem | null;
  highlights: HighlightItem[];
  vocabCards: VocabCard[];
  lookupHistory: LookupHistoryItem[];
  readingProgress?: ReadingProgress;
  cornellNote?: CornellNote;
  concepts?: ConceptCard[];
  customSkills: CustomReadingSkill[];
  chatMessages: ChatMessage[];
  settings: AISettings;
  jumpTarget: JumpTarget | null;
  onSelectDoc: (docId: string) => void;
  onToggleBookmark: (docId: string) => void;
  onReviseText: (doc: DocumentItem, changes: TextChange[], restored: boolean) => boolean;
  onUpdateDocStatus: (docId: string, status: DocumentItem["status"]) => void;
  onUpdateStudyGuide: (docId: string, guide: ArticleStudyGuide) => void;
  onRecordLookup: (item: LookupHistoryItem) => void;
  onUpdateReadingProgress: (
    docId: string,
    payload: {
      paragraphIndex?: number;
      maxParagraphIndex?: number;
      addSeconds?: number;
      bumpOpen?: boolean;
      totalParagraphs: number;
      scrollPercent?: number;
    }
  ) => void;
  onAddCustomSkill: (skill: CustomReadingSkill) => void;
  onDeleteCustomSkill: (id: string) => void;
  onSaveSingleMessageAsNote: (docTitle: string, message: ChatMessage) => void;
  onOpenSettings: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onOpenNotesForDoc?: (docId: string) => void;
  onOpenReviewForDoc?: (docId: string) => void;
  leftSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onSetLeftSidebarCollapsed?: (collapsed: boolean) => void;
  renderUnifiedLeftSidebar?: (slots: {
    headerTabs: React.ReactNode;
    altContent?: React.ReactNode;
  }) => React.ReactNode;
  onOpenMobileNav?: () => void;
  onSaveWordHighlight: (payload: {
    documentId: string;
    selectedText: string;
    lemma: string;
    phonetic?: string;
    pos?: string;
    meaning: string;
    grammarNote?: string;
    explainNote?: string;
    phrase?: string;
    phraseMeaning?: string;
    collocations?: string[];
    contextSentence: string;
    paragraphIndex: number;
    startOffset: number;
    endOffset: number;
  }) => void;
  onSaveSentenceHighlight: (payload: {
    documentId: string;
    selectedText: string;
    contextSentence: string;
    paragraphIndex: number;
    startOffset: number;
    endOffset: number;
    translation?: string;
    grammarNote?: string;
  }) => void;
  onUpdateHighlight: (id: string, patch: Partial<HighlightItem>) => void;
  onDeleteHighlight: (id: string) => void;
  onCreateStyledHighlight: (
    payload: {
      documentId: string;
      selectedText: string;
      contextSentence: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
      translation?: string;
      grammarNote?: string;
      explainNote?: string;
      userNote?: string;
    },
    mark?: HighlightMark | null
  ) => string;
  onUpdateHighlightMark: (docId: string, hlId: string, mark: HighlightMark | null) => void;
  onAppendChat: (docId: string, messages: ChatMessage[]) => void;
  onApplyAISummary: (
    docId: string,
    payload: {
      summary: string;
      noteTitle: string;
      noteParagraphs: string[];
      cues?: { question: string; answer: string }[];
      concept?: { title: string; englishTerm?: string; summary: string; example?: string };
    }
  ) => void;
  onOpenWordInVocab: (lemma: string) => void;
  onJumpToSource: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
}

type ReaderTheme = "white" | "warm" | "green" | "dark";

const THEME_STYLES: Record<
  ReaderTheme,
  {
    label: string;
    swatch: string;
    bg: string;
    headerBg: string;
    border: string;
    title: string;
    body: string;
    muted: string;
    subtleCard: string;
  }
> = {
  white: {
    label: "白色",
    swatch: "#ffffff",
    bg: "bg-white",
    headerBg: "bg-white",
    border: "border-black/[0.06]",
    title: "text-[#1d1d1f]",
    body: "text-[#1d1d1f]",
    muted: "text-[#6e6e73]",
    subtleCard: "bg-[#F5F5F7] border-black/[0.05]",
  },
  warm: {
    label: "米色",
    swatch: "#faf8f5",
    bg: "bg-[#FAF8F5]",
    headerBg: "bg-[#FAF8F5]",
    border: "border-black/[0.05]",
    title: "text-[#1d1d1f]",
    body: "text-[#2b2926]",
    muted: "text-[#7a756e]",
    subtleCard: "bg-[#F2EEE7] border-black/[0.04]",
  },
  green: {
    label: "浅绿",
    swatch: "#f1f6f2",
    bg: "bg-[#F3F7F4]",
    headerBg: "bg-[#F3F7F4]",
    border: "border-black/[0.05]",
    title: "text-[#1d1d1f]",
    body: "text-[#232b25]",
    muted: "text-[#647067]",
    subtleCard: "bg-[#E8F0EA] border-black/[0.04]",
  },
  dark: {
    label: "深色",
    swatch: "#1c1c1e",
    bg: "bg-[#161618]",
    headerBg: "bg-[#1C1C1E]",
    border: "border-white/[0.08]",
    title: "text-[#f5f5f7]",
    body: "text-[#e8e8ed]",
    muted: "text-[#98989d]",
    subtleCard: "bg-[#242427] border-white/[0.06]",
  },
};

function normalizeWordKey(word: string): string {
  return word.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
}

function normalizeSentenceKey(sentence: string): string {
  return sentence.trim().toLowerCase().replace(/\s+/g, " ");
}

function getSimpleWordForms(word: string): string[] {
  const low = normalizeWordKey(word);
  if (!low) return [];
  const set = new Set<string>([low]);
  if (low.endsWith("ies") && low.length > 4) set.add(low.slice(0, -3) + "y");
  if (low.endsWith("ves") && low.length > 4) set.add(low.slice(0, -3) + "f");
  if (low.endsWith("es") && low.length > 4) set.add(low.slice(0, -2));
  if (low.endsWith("s") && !low.endsWith("ss") && low.length > 3) set.add(low.slice(0, -1));
  if (low.endsWith("ing") && low.length > 5) {
    set.add(low.slice(0, -3));
    set.add(low.slice(0, -3) + "e");
  }
  if (low.endsWith("ed") && low.length > 4) {
    set.add(low.slice(0, -2));
    set.add(low.slice(0, -1));
  }
  return Array.from(set);
}

function extractContextSentence(paragraph: string, start: number, end: number): string {
  const before = paragraph.slice(0, start);
  const after = paragraph.slice(end);
  const sentenceStart = Math.max(
    before.lastIndexOf(". "),
    before.lastIndexOf("? "),
    before.lastIndexOf("! "),
    before.lastIndexOf("。")
  );
  const nextPeriod = after.search(/[.!?。](\s|$)/);
  const s = sentenceStart >= 0 ? sentenceStart + 2 : 0;
  const e = nextPeriod >= 0 ? end + nextPeriod + 1 : paragraph.length;
  return paragraph.slice(s, e).trim();
}

export function ReaderView({
  pdfScope,
  pdfUserId,
  onSyncOriginal,
  documents,
  activeDoc,
  highlights,
  vocabCards,
  lookupHistory,
  readingProgress,
  cornellNote,
  concepts,
  customSkills,
  chatMessages,
  settings,
  jumpTarget,
  onSelectDoc,
  onToggleBookmark,
  onUpdateDocStatus,
  onReviseText,
  onUpdateStudyGuide,
  onRecordLookup,
  onUpdateReadingProgress,
  onAddCustomSkill,
  onDeleteCustomSkill,
  onSaveSingleMessageAsNote,
  onOpenSettings,
  onNavigateTab,
  onOpenNotesForDoc,
  onOpenReviewForDoc,
  leftSidebarCollapsed,
  onToggleLeftSidebar,
  onSetLeftSidebarCollapsed,
  renderUnifiedLeftSidebar,
  onOpenMobileNav,
  onSaveWordHighlight,
  onSaveSentenceHighlight,
  onUpdateHighlight,
  onDeleteHighlight,
  onCreateStyledHighlight,
  onUpdateHighlightMark,
  onAppendChat,
  onApplyAISummary,
  onOpenWordInVocab,
  onJumpToSource,
}: ReaderViewProps) {
  const flowKey = pdfReadingKey(pdfScope, activeDoc);
  const isPdf = Boolean(flowKey);
  const defaultMode = useMemo<ReaderMode>(() =>
    flowKey && safeStorageGet(flowKey) !== "1" ? "pdf" : "original", [flowKey]);
  const [region, setRegion] = useState<string>();
  const [readerMode, setReaderMode] = useState<ReaderMode>(defaultMode);
  const [pdfTarget, setPdfTarget] = useState<{ page: number; index: number }>();
  const [pdfPage, setPdfPage] = useState<{ number: number; text: string; indices: number[] }>();
  const viewingPdf = isPdf && readerMode === "pdf";
  // 扇贝阅读外观配置：纸色 + 字号 + 标注开关 + 单击查词开关
  const [theme, setTheme] = useState<ReaderTheme>("white");
  const [fontSize, setFontSize] = useState<"sm" | "md" | "lg" | "xl">("md");
  const [lineSpacing, setLineSpacing] = useState<"compact" | "normal" | "relaxed">("normal");
  const [showReaderTools, setShowReaderTools] = useState(false);
  const [showAppearanceMenu, setShowAppearanceMenu] = useState(false);
  const [showGuideOptions, setShowGuideOptions] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [tapLookupEnabled, setTapLookupEnabled] = useState(true);
  const [autoSpeakOnLookup, setAutoSpeakOnLookup] = useState(false);
  const [autoAILookup, setAutoAILookup] = useState(false);
  const [showMarks, setShowMarks] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [bilingualLayout, setBilingualLayout] = useState<"stacked" | "split">("stacked");
  const [docSearchOpen, setDocSearchOpen] = useState(false);
  const [docSearchQuery, setDocSearchQuery] = useState("");
  const [docSearchIdx, setDocSearchIdx] = useState(0);
  const docSearchInputRef = useRef<HTMLInputElement | null>(null);

  const docSearchHits = useMemo(
    () => (docSearchOpen && activeDoc && docSearchQuery.trim() ? searchDocumentParagraphs(activeDoc, docSearchQuery, 80) : []),
    [docSearchOpen, activeDoc, docSearchQuery]
  );
  const pdfTotalPages = useMemo(
    () => (isPdf && activeDoc ? getPdfTotalPages(activeDoc) : 0),
    [isPdf, activeDoc]
  );

  useEffect(() => {
    setDocSearchIdx(0);
  }, [docSearchQuery, activeDoc?.id]);

  const [showAISidebar, setShowAISidebar] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      const saved = window.localStorage.getItem("lexitrace.aiSidebarOpen");
      if (saved === "1") return window.innerWidth >= 1024;
      if (saved === "0") return false;
    } catch {
      // ignore
    }
    return false;
  });
  const [rightPanelTab, dispatchRightPanelTab] = useReducer(
    reduceRightPanelTab,
    INITIAL_RIGHT_PANEL_TAB
  );
  const aiReady = settings.chatEngine === "local-cli" || Boolean(settings.apiKey?.trim());
  const [showTranslations, setShowTranslations] = useState(true);
  const [showGuideAnnotations, setShowGuideAnnotations] = useState(true);
  const [guideVocabLevel, setGuideVocabLevel] = useState<GuideVocabLevel>("cet6");
  const [showInlineGloss, setShowInlineGloss] = useState(false);
  const [showDiscourseMap, setShowDiscourseMap] = useState(true);
  const [showChunking, setShowChunking] = useState(false);
  const [guideStyle, setGuideStyle] = useState<GuideStyle>("intensive");
  const [quizFirstMode, setQuizFirstMode] = useState(false);
  const [blurChinese, setBlurChinese] = useState(false);
  const [warmupCollapsed, setWarmupCollapsed] = useState(false);
  const [knownWords, setKnownWords] = useState<Set<string>>(() => loadKnownWords());
  const [lastKnownUndo, setLastKnownUndo] = useState<string | null>(null);
  const [clozeRereadMode, setClozeRereadMode] = useState(false);
  const [revealedClozeKeys, setRevealedClozeKeys] = useState<Set<string>>(() => new Set());
  const [revealedQuizParas, setRevealedQuizParas] = useState<Record<number, boolean>>({});
  const [generatingParaIdx, setGeneratingParaIdx] = useState<number | null>(null);
  const [footerPhraseFilter, setFooterPhraseFilter] = useState<"all" | "oxford" | "dict" | "ai">("all");
  const [dictPhraseCache, setDictPhraseCache] = useState<
    Record<
      string,
      {
        source: "oxford" | "dict";
        byParagraph: Record<string, GuidePhraseAnnotation[]>;
        advancedByParagraph: Record<string, GuideAdvancedWord[]>;
      }
    >
  >({});
  const [scanningPhrases, setScanningPhrases] = useState(false);
  const [revealedParaTrans, setRevealedParaTrans] = useState<Record<number, boolean>>({});
  const [expandedQuestionIdx, setExpandedQuestionIdx] = useState<Record<number, boolean>>({});
  const [generatingGuide, setGeneratingGuide] = useState(false);
  const [guideProgress, setGuideProgress] = useState<{
    batch: number;
    totalBatches: number;
    doneParagraphs: number;
    totalParagraphs: number;
  } | null>(null);
  const [guideError, setGuideError] = useState<string | null>(null);
  const guideAbortRef = useRef<AbortController | null>(null);

  // 底部滑出式「本篇生词」抽屉（仅由底栏生词按钮主动打开）
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [drawerLemma, setDrawerLemma] = useState<string | null>(null);

  const [action, setAction] = useState<ReaderAction | null>(null);
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [scrollParaIdx, setScrollParaIdx] = useState(0);
  const [scrollPct, setScrollPct] = useState(0);
  const [hasScrolledSinceOpen, setHasScrolledSinceOpen] = useState(false);

  // Unified ReaderPopover state & Oxford active edition sync
  const [popup, setPopup] = useState<SelectionPopupState | null>(null);
  const [activeOxford, setActiveOxford] = useState<OxfordEntry | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const popupDraggedRef = useRef(false);
  const stopOxfordAudioRef = useRef<() => void>(() => {});
  const aiLookupSeqRef = useRef(0);
  const aiExplainSeqRef = useRef(0);
  const jumpRafRef = useRef<number>(0);
  const suppressScrollCloseUntilRef = useRef<number>(0);
  const lastSelectionOpenAtRef = useRef<number>(0);
  const lookupActionRef = useRef<{
    handleSaveAsWord: () => void;
    handleSaveAsSentence: () => void;
    speakOnce: (text: string) => void;
  }>({
    handleSaveAsWord: () => {},
    handleSaveAsSentence: () => {},
    speakOnce: () => {},
  });

  const clearPopup = (options?: { stopAudio?: boolean }) => {
    if (options?.stopAudio) stopOxfordAudioRef.current();
    setPopup(null);
    dispatchRightPanelTab({ type: "clear" });
  };

  const [flashedPara, setFlashedPara] = useState<number | null>(null);
  const [jumpBanner, setJumpBanner] = useState<string | null>(null);
  const [resumeDismissedDocId, setResumeDismissedDocId] = useState<string | null>(null);

  // Quote passed to AI Companion & toast
  const [chatQuote, setChatQuote] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; alt: string } | null>(null);

  // Custom page color (paper tint; synced to this device via localStorage, text contrast auto-computed)
  const [customPageColor, setCustomPageColor] = useState<string | null>(null);
  const [hexInputDraft, setHexInputDraft] = useState<string>("");

  // Reading mark brush & undo bar
  const [brushStyle, setBrushStyle] = useState<HighlightMarkStyle>("highlight");
  const [brushColor, setBrushColor] = useState<string>(DEFAULT_HIGHLIGHT_MARK.color);
  const [deletedUndo, setDeletedUndo] = useState<{
    hl: HighlightItem;
    mark: HighlightMark | null;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Unified left sidebar tab on desktop ([导航 | 目录 | 标注]) + slide-over drawer on < lg
  const [leftPanelTab, setLeftPanelTab] = useState<LeftSidebarTab>(INITIAL_LEFT_SIDEBAR_TAB);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);
  const [mobileLeftTab, setMobileLeftTab] = useState<"toc" | "marks">("toc");
  const [markColorFilter, setMarkColorFilter] = useState<string | null>(null);
  const [markQuery, setMarkQuery] = useState("");

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore reader preferences from localStorage
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("lexitrace.theme") as ReaderTheme | null;
      const savedSize = window.localStorage.getItem("lexitrace.fontSize") as
        | "sm"
        | "md"
        | "lg"
        | "xl"
        | null;
      const savedLineSpacing = window.localStorage.getItem("lexitrace.lineSpacing");
      const savedAutoAI = window.localStorage.getItem("lexitrace.autoAILookup");
      const savedTapLookup = window.localStorage.getItem("lexitrace.tapLookupEnabled");
      const savedAutoSpeak = window.localStorage.getItem("lexitrace.autoSpeakOnLookup");
      const savedShowMarks = window.localStorage.getItem("lexitrace.showMarks");
      const savedFocusMode = window.localStorage.getItem("lexitrace.focusMode");
      const savedBilingualLayout = window.localStorage.getItem("lexitrace.bilingualLayout");
      const savedGuideAnn = window.localStorage.getItem("lexitrace.showGuideAnnotations");
      if (savedGuideAnn === "0") setShowGuideAnnotations(false);
      const savedVocabLv = window.localStorage.getItem("lexitrace.guideVocabLevel");
      if (savedVocabLv === "off" || savedVocabLv === "cet4" || savedVocabLv === "cet6" || savedVocabLv === "ielts" || savedVocabLv === "gre" || savedVocabLv === "collins2") {
        setGuideVocabLevel(savedVocabLv);
      }
      if (window.localStorage.getItem("lexitrace.showInlineGloss") === "1") setShowInlineGloss(true);
      if (window.localStorage.getItem("lexitrace.showDiscourseMap") === "0") setShowDiscourseMap(false);
      if (window.localStorage.getItem("lexitrace.showChunking") === "1") setShowChunking(true);
      const savedGuideStyle = window.localStorage.getItem("lexitrace.guideStyle");
      if (savedGuideStyle === "intensive" || savedGuideStyle === "skim" || savedGuideStyle === "writing") {
        setGuideStyle(savedGuideStyle);
      }
      if (window.localStorage.getItem("lexitrace.quizFirstMode") === "1") setQuizFirstMode(true);
      if (window.localStorage.getItem("lexitrace.blurChinese") === "1") setBlurChinese(true);
      if (window.localStorage.getItem("lexitrace.warmupCollapsed") === "1") setWarmupCollapsed(true);
      if (savedTheme && THEME_STYLES[savedTheme]) setTheme(savedTheme);
      if (savedSize) setFontSize(savedSize);
      if (savedLineSpacing === "compact" || savedLineSpacing === "normal" || savedLineSpacing === "relaxed") {
        setLineSpacing(savedLineSpacing);
      }
      if (savedAutoAI === "1") setAutoAILookup(true);
      if (savedTapLookup === "0") setTapLookupEnabled(false);
      if (savedAutoSpeak === "1") setAutoSpeakOnLookup(true);
      if (savedShowMarks === "0") setShowMarks(false);
      if (savedFocusMode === "1") setFocusMode(true);
      if (savedBilingualLayout === "split" || savedBilingualLayout === "stacked") {
        setBilingualLayout(savedBilingualLayout);
      }
      const savedPageColor = normalizeHex(window.localStorage.getItem("lexitrace.pageColor"));
      if (savedPageColor) {
        setCustomPageColor(savedPageColor);
        setHexInputDraft(savedPageColor);
      }
      const savedBrushRaw = window.localStorage.getItem("lexitrace.markBrush");
      if (savedBrushRaw) {
        try {
          const parsed = JSON.parse(savedBrushRaw) as { style?: HighlightMarkStyle; color?: string };
          if (parsed.style && MARK_STYLE_OPTIONS.some((o) => o.style === parsed.style)) {
            setBrushStyle(parsed.style);
          }
          const normColor = normalizeHex(parsed.color);
          if (normColor) setBrushColor(normColor);
        } catch {
          // ignore malformed brush storage
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      if (window.innerWidth >= 1024) window.localStorage.setItem("lexitrace.aiSidebarOpen", showAISidebar ? "1" : "0");
    } catch {
      // ignore
    }
  }, [showAISidebar]);

  // Chapter navigation (TOC) refs & persisted desktop left tab
  const tocAnimCancelRef = useRef<(() => void) | null>(null);
  const [tocToggleOverrides, setTocToggleOverrides] = useState<Record<number, boolean>>({});
  const [leftTabHydrated, setLeftTabHydrated] = useState(false);

  useEffect(() => {
    try {
      const savedTab = window.localStorage.getItem("lexitrace.readerLeftTab");
      if (savedTab === "nav" || savedTab === "toc" || savedTab === "marks") {
        setLeftPanelTab(savedTab);
      }
    } catch {
      // ignore
    }
    setLeftTabHydrated(true);
  }, []);

  useEffect(() => {
    if (!leftTabHydrated) return;
    try {
      window.localStorage.setItem("lexitrace.readerLeftTab", leftPanelTab);
    } catch {
      // ignore
    }
  }, [leftPanelTab, leftTabHydrated]);

  const handleToggleReaderLeftTab = (targetTab: "toc" | "marks") => {
    if (
      typeof window !== "undefined" &&
      window.innerWidth >= 1024 &&
      renderUnifiedLeftSidebar &&
      onSetLeftSidebarCollapsed
    ) {
      const next = toggleDesktopReaderLeftTab(
        { collapsed: Boolean(leftSidebarCollapsed), tab: leftPanelTab },
        targetTab
      );
      setLeftPanelTab(next.tab);
      onSetLeftSidebarCollapsed(next.collapsed);
      return;
    }
    if (mobileTocOpen && mobileLeftTab === targetTab) {
      setMobileTocOpen(false);
    } else {
      setMobileLeftTab(targetTab);
      setMobileTocOpen(true);
    }
  };

  const tocItems = useMemo<TocItem[]>(
    () => (activeDoc ? extractDocToc(activeDoc) : []),
    [activeDoc]
  );

  const activeTocPara = useMemo(() => {
    if (!tocItems.length) return -1;
    let current = tocItems[0].paragraphIndex;
    for (const item of tocItems) {
      if (item.paragraphIndex <= scrollParaIdx) current = item.paragraphIndex;
      else break;
    }
    return current;
  }, [tocItems, scrollParaIdx]);

  const activeTocL1Para = useMemo(() => {
    if (!tocItems.length) return -1;
    let current = -1;
    for (const item of tocItems) {
      if (item.level === 1 && item.paragraphIndex <= activeTocPara) current = item.paragraphIndex;
      if (item.paragraphIndex > activeTocPara) break;
    }
    return current >= 0 ? current : tocItems[0].level === 1 ? tocItems[0].paragraphIndex : -1;
  }, [tocItems, activeTocPara]);

  // Map each level-2 item to its owning level-1 chapter paragraphIndex.
  const tocParentByPara = useMemo(() => {
    const m = new Map<number, number>();
    let currentL1 = -1;
    for (const item of tocItems) {
      if (item.level === 1) {
        currentL1 = item.paragraphIndex;
      } else {
        m.set(item.paragraphIndex, currentL1);
      }
    }
    return m;
  }, [tocItems]);

  const hasChildrenByPara = useMemo(() => {
    const set = new Set<number>();
    for (const [childPara, parentPara] of tocParentByPara.entries()) {
      if (childPara > 0 || parentPara >= 0) set.add(parentPara);
    }
    return set;
  }, [tocParentByPara]);

  const isTocChapterExpanded = (l1Para: number) => {
    if (Object.prototype.hasOwnProperty.call(tocToggleOverrides, l1Para)) {
      return tocToggleOverrides[l1Para];
    }
    // Smart default: expand the chapter currently being read.
    return l1Para === activeTocL1Para;
  };

  const updateTheme = (t: ReaderTheme) => {
    setTheme(t);
    setCustomPageColor(null);
    setHexInputDraft("");
    try {
      window.localStorage.setItem("lexitrace.theme", t);
      window.localStorage.removeItem("lexitrace.pageColor");
    } catch {}
  };

  const updateCustomPageColor = (rawHex: string): boolean => {
    const norm = normalizeHex(rawHex);
    if (!norm) return false;
    setCustomPageColor(norm);
    setHexInputDraft(norm);
    try {
      window.localStorage.setItem("lexitrace.pageColor", norm);
    } catch {}
    return true;
  };

  const updateFontSize = (s: "sm" | "md" | "lg" | "xl") => {
    setFontSize(s);
    try {
      window.localStorage.setItem("lexitrace.fontSize", s);
    } catch {}
  };

  const updateLineSpacing = (s: "compact" | "normal" | "relaxed") => {
    setLineSpacing(s);
    try {
      window.localStorage.setItem("lexitrace.lineSpacing", s);
    } catch {}
  };

  const updateAutoAILookup = (enabled: boolean) => {
    setAutoAILookup(enabled);
    try {
      window.localStorage.setItem("lexitrace.autoAILookup", enabled ? "1" : "0");
    } catch {}
  };

  const updateTapLookupEnabled = (enabled: boolean) => {
    setTapLookupEnabled(enabled);
    try {
      window.localStorage.setItem("lexitrace.tapLookupEnabled", enabled ? "1" : "0");
    } catch {}
  };

  const updateAutoSpeakOnLookup = (enabled: boolean) => {
    setAutoSpeakOnLookup(enabled);
    try {
      window.localStorage.setItem("lexitrace.autoSpeakOnLookup", enabled ? "1" : "0");
    } catch {}
  };

  const updateShowMarks = (enabled: boolean) => {
    setShowMarks(enabled);
    try {
      window.localStorage.setItem("lexitrace.showMarks", enabled ? "1" : "0");
    } catch {}
  };

  const updateFocusMode = (enabled: boolean) => {
    setFocusMode(enabled);
    try {
      window.localStorage.setItem("lexitrace.focusMode", enabled ? "1" : "0");
    } catch {}
  };

  const updateBilingualLayout = (layout: "stacked" | "split") => {
    setBilingualLayout(layout);
    try {
      window.localStorage.setItem("lexitrace.bilingualLayout", layout);
    } catch {}
  };

  const updateShowGuideAnnotations = (enabled: boolean) => {
    setShowGuideAnnotations(enabled);
    try {
      window.localStorage.setItem("lexitrace.showGuideAnnotations", enabled ? "1" : "0");
    } catch {}
  };

  const updateGuideVocabLevel = (level: GuideVocabLevel) => {
    setGuideVocabLevel(level);
    try {
      window.localStorage.setItem("lexitrace.guideVocabLevel", level);
    } catch {}
  };

  const updateShowInlineGloss = (enabled: boolean) => {
    setShowInlineGloss(enabled);
    try {
      window.localStorage.setItem("lexitrace.showInlineGloss", enabled ? "1" : "0");
    } catch {}
  };

  const updateShowDiscourseMap = (enabled: boolean) => {
    setShowDiscourseMap(enabled);
    try {
      window.localStorage.setItem("lexitrace.showDiscourseMap", enabled ? "1" : "0");
    } catch {}
  };

  const updateShowChunking = (enabled: boolean) => {
    setShowChunking(enabled);
    try {
      window.localStorage.setItem("lexitrace.showChunking", enabled ? "1" : "0");
    } catch {}
  };

  const updateGuideStyle = (style: GuideStyle) => {
    setGuideStyle(style);
    try {
      window.localStorage.setItem("lexitrace.guideStyle", style);
    } catch {}
  };

  const updateQuizFirstMode = (enabled: boolean) => {
    setQuizFirstMode(enabled);
    try {
      window.localStorage.setItem("lexitrace.quizFirstMode", enabled ? "1" : "0");
    } catch {}
  };

  const updateBlurChinese = (enabled: boolean) => {
    setBlurChinese(enabled);
    try {
      window.localStorage.setItem("lexitrace.blurChinese", enabled ? "1" : "0");
    } catch {}
  };

  const updateWarmupCollapsed = (collapsed: boolean) => {
    setWarmupCollapsed(collapsed);
    try {
      window.localStorage.setItem("lexitrace.warmupCollapsed", collapsed ? "1" : "0");
    } catch {}
  };

  const markWordAsKnown = (rawWord: string) => {
    const key = normalizeVocabLemma(rawWord);
    if (!key) return;
    setKnownWords((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveKnownWords(next);
      return next;
    });
    setLastKnownUndo(key);
    showToast(`已将「${rawWord}」标为已熟，不再标高亮`);
  };

  const undoMarkWordAsKnown = () => {
    if (!lastKnownUndo) return;
    const key = lastKnownUndo;
    setKnownWords((prev) => {
      const next = new Set(prev);
      next.delete(key);
      saveKnownWords(next);
      return next;
    });
    setLastKnownUndo(null);
    showToast(`已撤销「${key}」的已熟标记`);
  };

  const switchReaderMode = (nextMode: ReaderMode) => {
    if (nextMode === readerMode || !activeDoc) return;
    const anchorIdx = scrollParaIdx;
    if (viewingPdf || nextMode === "pdf") {
      if (scrollThrottleRef.current) clearTimeout(scrollThrottleRef.current);
      scrollThrottleRef.current = null;
      clearPopup({ stopAudio: true });
      stopAudio();
    }
    if (flowKey) {
      if (nextMode === "pdf") safeStorageRemove(flowKey);
      else safeStorageSet(flowKey, "1");
      setChatQuote(null);
      setShowAppearanceMenu(false);
      setRegion(undefined);
    }
    setReaderMode(nextMode);
    if (nextMode === "pdf") {
      setPdfTarget({ page: sourcePage(activeDoc, anchorIdx), index: anchorIdx });
      return;
    }
    revealPage(anchorIdx);
    if (anchorIdx > 0) {
      requestAnimationFrame(() => {
        const el = document.getElementById(`para-${anchorIdx}`);
        if (el) el.scrollIntoView({ behavior: "auto", block: "start" });
      });
    }
  };

  // Sync activeOxford whenever dictResult changes on the active lookup
  useEffect(() => {
    setActiveOxford(popup?.dictResult?.oxford || null);
  }, [popup?.dictResult?.oxford, popup?.selectedText, popup?.paragraphIndex, popup?.startOffset]);

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const vocabByLemma = useMemo(
    () => new Map(vocabCards.map((v) => [v.lemma.toLowerCase(), v])),
    [vocabCards]
  );
  const vocabByForm = useMemo(() => {
    const map = new Map<string, VocabCard>();
    for (const v of vocabCards) {
      const lemma = normalizeWordKey(v.lemma);
      if (!lemma || lemma.includes(" ")) continue;
      if (!map.has(lemma)) map.set(lemma, v);
      for (const form of getSimpleWordForms(v.word)) {
        if (form.length >= 2 && !map.has(form)) map.set(form, v);
      }
    }
    return map;
  }, [vocabCards]);

  const docHighlights = useMemo(
    () => (activeDoc ? highlights.filter((h) => h.documentId === activeDoc.id) : []),
    [highlights, activeDoc]
  );

  const docSentences = useMemo(
    () => docHighlights.filter((h) => h.type === "sentence"),
    [docHighlights]
  );

  const docLookupCount = useMemo(
    () => (activeDoc ? lookupHistory.filter((l) => l.documentId === activeDoc.id).length : 0),
    [lookupHistory, activeDoc]
  );

  // Index looked-up words for subtle dotted emerald underline marking
  const { lookedUpWordCountMap, docExactLookedUpPos } = useMemo(() => {
    const contextsByKey = new Map<string, Set<string>>();
    const exactPos = new Set<string>();
    for (const item of lookupHistory) {
      if (item.mode !== "word") continue;
      const ctxKey = `${item.documentId}:${item.paragraphIndex}:${normalizeSentenceKey(
        item.contextSentence
      )}`;
      const keys = new Set<string>();
      const selKey = normalizeWordKey(item.selectedText);
      const lemKey = item.lemma ? normalizeWordKey(item.lemma) : "";
      if (selKey.length >= 2) keys.add(selKey);
      if (lemKey.length >= 2) keys.add(lemKey);
      for (const k of keys) {
        if (!contextsByKey.has(k)) contextsByKey.set(k, new Set());
        contextsByKey.get(k)!.add(ctxKey);
      }
      if (activeDoc && item.documentId === activeDoc.id) {
        exactPos.add(`${item.paragraphIndex}:${item.startOffset}:${item.endOffset}`);
      }
    }
    const counts = new Map<string, number>();
    for (const [k, set] of contextsByKey.entries()) {
      counts.set(k, set.size);
    }
    return { lookedUpWordCountMap: counts, docExactLookedUpPos: exactPos };
  }, [lookupHistory, activeDoc]);

  const docWordCards = useMemo(() => {
    const seen = new Set<string>();
    const list: { card: VocabCard; firstHighlight: HighlightItem; totalOccurrences: number }[] = [];
    for (const h of docHighlights) {
      if (h.type !== "word" || !h.lemma) continue;
      const key = h.lemma.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const card = vocabByLemma.get(key);
      if (!card) continue;
      const totalOccurrences = highlights.filter(
        (x) => x.type === "word" && x.lemma?.toLowerCase() === key
      ).length;
      list.push({ card, firstHighlight: h, totalOccurrences });
    }
    return list;
  }, [docHighlights, vocabByLemma, highlights]);

  const activeDrawerEntry = useMemo(() => {
    if (docWordCards.length === 0) return null;
    if (drawerLemma) {
      const found = docWordCards.find(
        (e) => e.card.lemma.toLowerCase() === drawerLemma.toLowerCase()
      );
      if (found) return found;
    }
    return docWordCards[0];
  }, [docWordCards, drawerLemma]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }
  const {
    controls,
    playingParaIdx,
    status,
    stopAudio,
    pauseForClip,
    speakOnce,
    play,
    toggleAudioPlay,
  } = useReaderSpeech(activeDoc?.paragraphs || [], showToast, {
    onStartPlayback: () => stopOxfordAudioRef.current(),
  });
  const isPlaying = status === "playing";
  const starts = useMemo(() => {
    if (!activeDoc) return [0];
    const book = activeDoc.meta?.contentType === "book" || activeDoc.id.startsWith("doc-book-");
    const pdf = book || activeDoc.id.startsWith("doc-pdf-");
    return pdf || activeDoc.paragraphs.length > 200 ? pageStarts(activeDoc.paragraphs, book) : [0];
  }, [activeDoc?.id, activeDoc?.paragraphs, activeDoc?.meta?.contentType]);
  const [pageAnchor, setPageAnchor] = useState<{ id: string; index: number } | null>(null);
  const resumeIndex = readingProgress?.lastParagraphIndex ?? 0;
  const anchor = pageAnchor && pageAnchor.id === activeDoc?.id ? pageAnchor.index : resumeIndex;
  const page = pageForParagraph(starts, anchor);
  const pageStart = starts[page];
  const pageEnd = starts[page + 1] ?? activeDoc?.paragraphs.length ?? 0;
  const paged = starts.length > 1;
  const phraseCacheKey = activeDoc ? `${activeDoc.id}:${pageStart}:${guideVocabLevel}` : "";
  const currentDictScan = phraseCacheKey ? dictPhraseCache[phraseCacheKey] : undefined;
  const currentDictPhrases = currentDictScan?.byParagraph || {};
  const currentDictAdvanced = currentDictScan?.advancedByParagraph || {};

  const masteredWordSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of vocabCards) {
      if (c.status === "mastered" || c.srsStage >= 5) {
        set.add(normalizeVocabLemma(c.lemma || c.word));
        set.add(normalizeVocabLemma(c.word));
      }
    }
    for (const k of knownWords) {
      set.add(k);
    }
    return set;
  }, [vocabCards, knownWords]);

  const savedWordSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of vocabCards) {
      set.add(normalizeVocabLemma(c.lemma || c.word));
      set.add(normalizeVocabLemma(c.word));
    }
    return set;
  }, [vocabCards]);

  const pdfGuide = isPdf && showAISidebar && rightPanelTab === "guide";
  const studying = readerMode === "guide" || pdfGuide;
  const openGuide = (index?: number) => {
    if (index !== undefined) recordPosition(index);
    clearPopup({ stopAudio: true });
    setRegion(undefined);
    setChatQuote(null);
    dispatchRightPanelTab({ type: "switch-tab", tab: "guide" });
    setShowAISidebar(true);
  };

  const hardParagraphIndices = useMemo(() => {
    if (!activeDoc || !studying) return [];
    return findHardParagraphIndices({
      paragraphs: activeDoc.paragraphs,
      pageStart,
      pageEnd,
      dictAdvanced: currentDictAdvanced,
      masteredWordSet,
      guideAnnotations: activeDoc.studyGuide?.paragraphAnnotations,
    });
  }, [activeDoc, studying, pageStart, pageEnd, currentDictAdvanced, masteredWordSet]);

  const currentPageDomain = useMemo(() => {
    if (!activeDoc) return "general" as const;
    return detectArticleDomain(activeDoc.paragraphs.slice(pageStart, pageEnd));
  }, [activeDoc, pageStart, pageEnd]);

  const preReadWarmupItems = useMemo(() => {
    if (!activeDoc || !studying || !showGuideAnnotations) return [];
    return buildPreReadWarmupItems({
      paragraphs: activeDoc.paragraphs,
      pageStart,
      pageEnd,
      dictPhrases: currentDictPhrases,
      dictAdvanced: currentDictAdvanced,
      guideAnnotations: activeDoc.studyGuide?.paragraphAnnotations,
      savedWordSet,
      masteredWordSet,
      includeAdvancedWords: guideVocabLevel !== "off",
      maxItems: 10,
    });
  }, [
    activeDoc,
    studying,
    showGuideAnnotations,
    pageStart,
    pageEnd,
    currentDictPhrases,
    currentDictAdvanced,
    savedWordSet,
    masteredWordSet,
    guideVocabLevel,
  ]);

  useEffect(() => {
    if (!studying || !showGuideAnnotations || preReadWarmupItems.length === 0) return;
    return prefetchDictionaryWords(
      preReadWarmupItems.map((item) => item.label),
      { maxItems: 6, maxConcurrent: 2 }
    );
  }, [studying, showGuideAnnotations, preReadWarmupItems]);

  const savedSentenceSet = useMemo(() => {
    const set = new Set<string>();
    for (const h of docHighlights) {
      if (h.type === "sentence" && h.selectedText) {
        set.add(h.selectedText.trim().toLowerCase());
      }
    }
    return set;
  }, [docHighlights]);

  useEffect(() => {
    setRevealedQuizParas({});
  }, [activeDoc?.id]);

  // Auto-scan visible page paragraphs against Oxford MDX / built-in phrase bank + ECDICT vocab level when entering Guide mode
  useEffect(() => {
    if (!studying || !showGuideAnnotations || !activeDoc || !phraseCacheKey) return;
    if (dictPhraseCache[phraseCacheKey]) return;
    const targets = activeDoc.paragraphs
      .slice(pageStart, pageEnd)
      .map((text, offset) => ({ index: pageStart + offset, text }))
      .filter(
        ({ text }) =>
          Boolean(text?.trim()) &&
          !isNonTextParagraph(text) &&
          !/^#{1,3}\s+/.test(text)
      )
      .slice(0, 40);
    if (targets.length === 0) return;

    const controller = new AbortController();
    setScanningPhrases(true);
    fetch("/api/dictionary/phrases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paragraphs: targets, vocabLevel: guideVocabLevel }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || controller.signal.aborted) return;
        const src: "oxford" | "dict" = data.source === "oxford" ? "oxford" : "dict";
        const byParagraph = (data.phrasesByParagraph || {}) as Record<
          string,
          GuidePhraseAnnotation[]
        >;
        const advancedByParagraph = (data.advancedWordsByParagraph || {}) as Record<
          string,
          GuideAdvancedWord[]
        >;
        setDictPhraseCache((prev) => ({
          ...prev,
          [phraseCacheKey]: { source: src, byParagraph, advancedByParagraph },
        }));
      })
      .catch(() => {
        // Non-blocking: ignore abort or transient network error
      })
      .finally(() => {
        if (!controller.signal.aborted) setScanningPhrases(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studying, showGuideAnnotations, activeDoc?.id, pageStart, pageEnd, phraseCacheKey, guideVocabLevel]);
  const revealPage = (index: number) => {
    if (activeDoc && paged) setPageAnchor({ id: activeDoc.id, index });
  };

  useLayoutEffect(() => {
    if (!activeDoc) return;
    setPageAnchor({ id: activeDoc.id, index: resumeIndex });
    if (paged && resumeIndex > 0) {
      document.getElementById("para-" + resumeIndex)?.scrollIntoView({ block: "start" });
    } else if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
  }, [activeDoc?.id]);

  useLayoutEffect(() => {
    if (status !== "playing") return;
    revealPage(playingParaIdx);
    if (viewingPdf && activeDoc) setPdfTarget({ page: sourcePage(activeDoc, playingParaIdx), index: playingParaIdx });
  }, [playingParaIdx, status]);

  useLayoutEffect(() => {
    if (scrollThrottleRef.current) clearTimeout(scrollThrottleRef.current);
    scrollThrottleRef.current = null;
    if (paged && pageAnchor?.id === activeDoc?.id && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      setPopup(null);
    }
  }, [activeDoc?.id, pageStart]);

  useEffect(() => {
    return () => {
      stopAudio();
      stopOxfordAudioRef.current();
      if (scrollThrottleRef.current) clearTimeout(scrollThrottleRef.current);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (jumpRafRef.current) cancelAnimationFrame(jumpRafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openedDocsRef = useRef<Set<string>>(new Set());
  const lastActivityRef = useRef<number>(0);
  const lastReportedScrollRef = useRef<{ docId: string; para: number; pct: number } | null>(null);

  useEffect(() => {
    stopAudio();
    stopOxfordAudioRef.current();
    setRegion(undefined);
    setReaderMode(defaultMode);
    setPdfTarget(undefined);
    setPdfPage(undefined);
    setChatQuote(null);
    setAction(null);
    setExpandedQuestionIdx({});
    setRevealedParaTrans({});
    setVocabDrawerOpen(false);
    clearPopup();
    setActiveOxford(null);
    setShowAppearanceMenu(false);
    setShowReaderTools(false);
    setHasScrolledSinceOpen(false);
    lastReportedScrollRef.current = null;
    lastActivityRef.current = Date.now();
    if (activeDoc) {
      const docId = activeDoc.id;
      const shouldBump = !openedDocsRef.current.has(docId);
      openedDocsRef.current.add(docId);
      setScrollParaIdx(Math.max(0, readingProgress?.lastParagraphIndex || 0));
      setScrollPct(Math.max(0, readingProgress?.progressPercent || 0));
      onUpdateReadingProgress(docId, {
        ...(shouldBump ? { bumpOpen: true } : {}),
        totalParagraphs: activeDoc.paragraphs.length,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id, flowKey]);

  // Track user interaction so background idle time is never counted as reading
  useEffect(() => {
    lastActivityRef.current = Date.now();
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener("pointerdown", markActive, { passive: true });
    window.addEventListener("keydown", markActive, { passive: true });
    window.addEventListener("wheel", markActive, { passive: true });
    window.addEventListener("touchstart", markActive, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", markActive);
      window.removeEventListener("keydown", markActive);
      window.removeEventListener("wheel", markActive);
      window.removeEventListener("touchstart", markActive);
    };
  }, []);

  // Accumulate reading seconds only while visible and active within the past minute
  useEffect(() => {
    if (!activeDoc) return;
    const docId = activeDoc.id;
    const total = activeDoc.paragraphs.length;
    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsed = Math.round((now - lastTick) / 1000);
      lastTick = now;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        now - lastActivityRef.current < 60_000 &&
        elapsed > 0 &&
        elapsed <= 30
      ) {
        onUpdateReadingProgress(docId, { addSeconds: elapsed, totalParagraphs: total });
      }
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id]);

  const computeScrollPosition = () => {
    const container = scrollContainerRef.current;
    if (!container || !activeDoc) return;
    const containerTop = container.getBoundingClientRect().top;
    const maxScroll = container.scrollHeight - container.clientHeight;
    const localPct =
      maxScroll > 8
        ? Math.min(100, Math.max(0, Math.round((container.scrollTop / maxScroll) * 100)))
        : 100;
    const nodes = container.querySelectorAll("[data-para-index]");
    const first = Number(nodes[0]?.getAttribute("data-para-index") ?? pageStart);
    const end = first + nodes.length;
    let currentIdx = first;
    nodes.forEach((el) => {
      const idx = Number(el.getAttribute("data-para-index"));
      if (!Number.isNaN(idx)) {
        const rect = el.getBoundingClientRect();
        if (rect.top - containerTop <= 150) currentIdx = Math.max(currentIdx, idx);
      }
    });
    const pct = paged
      ? Math.min(end === activeDoc.paragraphs.length && localPct === 100 ? 100 : 99,
          Math.round(100 * (first + nodes.length * localPct / 100) / activeDoc.paragraphs.length))
      : localPct;
    setScrollParaIdx(currentIdx);
    setScrollPct(pct);
    if (pct >= 2 || container.scrollTop > 24) setHasScrolledSinceOpen(true);

    const prev = lastReportedScrollRef.current;
    if (
      !prev ||
      prev.docId !== activeDoc.id ||
      prev.para !== currentIdx ||
      Math.abs(prev.pct - pct) >= 2
    ) {
      lastReportedScrollRef.current = { docId: activeDoc.id, para: currentIdx, pct };
      onUpdateReadingProgress(activeDoc.id, {
        paragraphIndex: currentIdx,
        scrollPercent: pct,
        totalParagraphs: activeDoc.paragraphs.length,
      });
    }
  };

  const handleReaderScroll = () => {
    if (!activeDoc || !scrollContainerRef.current) return;
    lastActivityRef.current = Date.now();
    if (scrollThrottleRef.current) return;
    scrollThrottleRef.current = setTimeout(() => {
      scrollThrottleRef.current = null;
      computeScrollPosition();
    }, 500);
  };

  // Smooth jump to paragraph + open unified popover if highlightId targeted
  useEffect(() => {
    if (!jumpTarget || !activeDoc || jumpTarget.documentId !== activeDoc.id) return;
    if (flowKey && safeStorageGet(flowKey) !== "1") {
      setPdfTarget({ page: sourcePage(activeDoc, jumpTarget.paragraphIndex), index: jumpTarget.paragraphIndex });
      return;
    }
    setReaderMode("original");
    revealPage(jumpTarget.paragraphIndex);
    let attempts = 0;
    const tryJump = () => {
      attempts++;
      const el = document.getElementById(`para-${jumpTarget.paragraphIndex}`);
      if (!el && attempts < 8) {
        setTimeout(tryJump, 150);
        return;
      }
      if (el) {
        setReaderMode("original");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setScrollParaIdx(jumpTarget.paragraphIndex);
        setFlashedPara(jumpTarget.paragraphIndex);
        setJumpBanner(
          `已定位到${jumpTarget.selectedText ? `「${jumpTarget.selectedText}」所在` : ""}第 ${
            jumpTarget.paragraphIndex + 1
          } 段`
        );
        setTimeout(() => setFlashedPara(null), 2400);
        setTimeout(() => setJumpBanner(null), 5000);
      }
    };
    const timer = setTimeout(tryJump, 80);
    return () => clearTimeout(timer);
  }, [jumpTarget, activeDoc?.id]);

  // Layered Escape handler + reader keyboard shortcuts ([ / ] / m / t / b / s) + outside click dismissal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (docSearchOpen) {
          setDocSearchOpen(false);
          return;
        }
        if (showShortcutsModal) {
          setShowShortcutsModal(false);
          return;
        }
        if (lightboxImage) {
          setLightboxImage(null);
          return;
        }
        if (action) return; // native <dialog> handles Escape via onCancel
        if (popup) {
          clearPopup({ stopAudio: true });
          return;
        }
        if (showAppearanceMenu || showReaderTools || showGuideOptions) {
          setShowAppearanceMenu(false);
          setShowReaderTools(false);
          setShowGuideOptions(false);
          return;
        }
        if (vocabDrawerOpen) {
          setVocabDrawerOpen(false);
          return;
        }
        if (deletedUndo) {
          if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
          setDeletedUndo(null);
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === "/") {
        const targetEl = e.target as HTMLElement | null;
        if (
          targetEl &&
          (targetEl.tagName === "INPUT" ||
            targetEl.tagName === "TEXTAREA" ||
            targetEl.tagName === "SELECT" ||
            targetEl.isContentEditable)
        ) {
          return;
        }
        if (onToggleLeftSidebar) {
          e.preventDefault();
          onToggleLeftSidebar();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (action || lightboxImage) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === "[" || key === "]") {
        if (!activeDoc || !paged || viewingPdf) return;
        const nextPage = key === "[" ? page - 1 : page + 1;
        if (nextPage < 0 || nextPage >= starts.length) return;
        e.preventDefault();
        tocAnimCancelRef.current?.();
        const nextIndex = starts[nextPage];
        revealPage(nextIndex);
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
        setScrollParaIdx(nextIndex);
        const pct =
          activeDoc.paragraphs.length > 0
            ? Math.min(100, Math.round(((nextIndex + 1) / activeDoc.paragraphs.length) * 100))
            : 0;
        setScrollPct(pct);
        onUpdateReadingProgress(activeDoc.id, {
          paragraphIndex: nextIndex,
          scrollPercent: pct,
          totalParagraphs: activeDoc.paragraphs.length,
        });
        return;
      }
      if (key === "m") {
        e.preventDefault();
        updateShowMarks(!showMarks);
        return;
      }
      if (key === "t") {
        e.preventDefault();
        if (isPdf) {
          if (pdfGuide) setShowAISidebar(false);
          else openGuide();
          return;
        }
        switchReaderMode(readerMode === "original" ? "guide" : "original");
        return;
      }
      if (key === "n" && studying && hardParagraphIndices.length > 0) {
        e.preventDefault();
        const nextIdx = hardParagraphIndices.find((p) => p > scrollParaIdx) ?? hardParagraphIndices[0];
        if (viewingPdf && activeDoc) {
          setPdfTarget({ page: sourcePage(activeDoc, nextIdx), index: nextIdx });
          return;
        }
        const el = document.getElementById(`para-${nextIdx}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          setScrollParaIdx(nextIdx);
          setFlashedPara(nextIdx);
          setTimeout(() => setFlashedPara(null), 1500);
        }
        return;
      }
      if (key === "h" && studying) {
        e.preventDefault();
        const next = !blurChinese;
        updateBlurChinese(next);
        showToast(next ? "已开启防剧透（悬停看中文）" : "已关闭防剧透");
        return;
      }
      if (key === "c" && studying && docWordCards.length > 0) {
        e.preventDefault();
        const next = !clozeRereadMode;
        setClozeRereadMode(next);
        setRevealedClozeKeys(new Set());
        showToast(next ? "已开启文内挖空重读 (C)" : "已退出挖空重读");
        return;
      }
      if (key === "x" && popup && popup.mode === "word") {
        e.preventDefault();
        markWordAsKnown(popup.selectedText);
        clearPopup({ stopAudio: true });
        return;
      }
      if (key === "b" && activeDoc) {
        e.preventDefault();
        onToggleBookmark(activeDoc.id);
        return;
      }
      if (key === "s") {
        e.preventDefault();
        setShowAISidebar((prev) => !prev);
        return;
      }
      if (key === "f") {
        e.preventDefault();
        const next = !focusMode;
        updateFocusMode(next);
        showToast(next ? "已开启专注逐段模式 (F)" : "已关闭专注模式");
        return;
      }
      if (key === "l" && activeDoc) {
        e.preventDefault();
        toggleAudioPlay(scrollParaIdx);
        return;
      }
      if ((key === "j" || key === "k") && activeDoc) {
        const delta = key === "j" ? 1 : -1;
        let nextIdx = scrollParaIdx + delta;
        while (
          nextIdx >= 0 &&
          nextIdx < activeDoc.paragraphs.length &&
          !activeDoc.paragraphs[nextIdx]?.trim()
        ) {
          nextIdx += delta;
        }
        if (nextIdx >= 0 && nextIdx < activeDoc.paragraphs.length) {
          e.preventDefault();
          if (viewingPdf) {
            setPdfTarget({ page: sourcePage(activeDoc, nextIdx), index: nextIdx });
            return;
          }
          revealPage(nextIdx);
          setScrollParaIdx(nextIdx);
          requestAnimationFrame(() => {
            document
              .getElementById(`para-${nextIdx}`)
              ?.scrollIntoView({ behavior: "smooth", block: "center" });
          });
        }
        return;
      }
      if (key === "a" && popup) {
        e.preventDefault();
        if (popup.mode === "word") {
          lookupActionRef.current.handleSaveAsWord();
        } else if (!popup.activeHighlightId) {
          lookupActionRef.current.handleSaveAsSentence();
        }
        return;
      }
      if (key === "v" && popup) {
        e.preventDefault();
        const textToSpeak =
          popup.sourceTab === "ai" &&
          popup.activeCardTab === "phrase" &&
          popup.result?.phrase
            ? popup.result.phrase
            : popup.selectedText;
        lookupActionRef.current.speakOnce(textToSpeak);
        return;
      }
      if (e.key === "/" && activeDoc) {
        e.preventDefault();
        setDocSearchOpen(true);
        setTimeout(() => docSearchInputRef.current?.focus(), 20);
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest("[data-reader-tools]")) setShowReaderTools(false);
      if (
        !target.closest("[data-appearance-popover]") &&
        !target.closest("[data-appearance-btn]")
      ) {
        setShowAppearanceMenu(false);
      }
      if (
        !target.closest("[data-guide-options-popover]") &&
        !target.closest("[data-guide-options-btn]")
      ) {
        setShowGuideOptions(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [
    popup,
    lightboxImage,
    action,
    showAppearanceMenu,
    showReaderTools,
    showGuideOptions,
    docSearchOpen,
    showShortcutsModal,
    vocabDrawerOpen,
    deletedUndo,
    activeDoc,
    readerMode, pdfGuide, isPdf,
    paged,
    page,
    starts,
    showMarks,
    focusMode,
    scrollParaIdx,
    toggleAudioPlay,
    onToggleBookmark,
    onUpdateReadingProgress,
  ]);

  const buildOtherContextMatches = (
    wordOrForms: string[],
    currentDocId: string | undefined,
    paragraphIndex: number,
    startOffset: number,
    endOffset: number,
    contextSentence: string
  ): OtherContextMatch[] => {
    const keySet = new Set(wordOrForms.map(normalizeWordKey).filter((k) => k.length >= 2));
    if (keySet.size === 0) return [];
    const normCurrentSent = normalizeSentenceKey(contextSentence);

    const isSameCtx = (
      docId: string,
      pIdx: number,
      sent: string,
      sOff: number,
      eOff: number
    ) =>
      Boolean(
        currentDocId &&
          docId === currentDocId &&
          pIdx === paragraphIndex &&
          ((sOff === startOffset && eOff === endOffset) ||
            normalizeSentenceKey(sent) === normCurrentSent)
      );

    const matchesKey = (text: string, lemma?: string) => {
      const tForms = getSimpleWordForms(text);
      const lKey = lemma ? normalizeWordKey(lemma) : "";
      return (lKey && keySet.has(lKey)) || tForms.some((f) => keySet.has(f));
    };

    const byCtx = new Map<string, OtherContextMatch>();

    // 1. Saved word highlights (highest priority)
    for (const h of highlights) {
      if (h.type !== "word") continue;
      if (!matchesKey(h.selectedText, h.lemma)) continue;
      if (isSameCtx(h.documentId, h.paragraphIndex, h.contextSentence, h.startOffset, h.endOffset))
        continue;
      const ctxId = `${h.documentId}:${h.paragraphIndex}:${normalizeSentenceKey(h.contextSentence)}`;
      const doc = docMap.get(h.documentId);
      if (!doc) continue;
      byCtx.set(ctxId, {
        id: h.id,
        documentId: h.documentId,
        docTitle: doc.title,
        isSameDoc: h.documentId === currentDocId,
        paragraphIndex: h.paragraphIndex,
        startOffset: h.startOffset,
        selectedText: h.selectedText,
        translation: h.translation || vocabByLemma.get((h.lemma || "").toLowerCase())?.meaning || "",
        contextSentence: h.contextSentence,
        source: "vocab",
        highlightId: h.id,
        createdAt: h.createdAt,
      });
    }

    // 2. Historical lookups (AI & dict)
    for (const l of lookupHistory) {
      if (l.mode !== "word") continue;
      if (!matchesKey(l.selectedText, l.lemma)) continue;
      if (isSameCtx(l.documentId, l.paragraphIndex, l.contextSentence, l.startOffset, l.endOffset))
        continue;
      const ctxId = `${l.documentId}:${l.paragraphIndex}:${normalizeSentenceKey(l.contextSentence)}`;
      const doc = docMap.get(l.documentId);
      if (!doc) continue;
      const prev = byCtx.get(ctxId);
      const src: "ai" | "dict" = l.source === "dict" ? "dict" : "ai";
      if (!prev || (prev.source === "dict" && src === "ai")) {
        byCtx.set(ctxId, {
          id: l.id,
          documentId: l.documentId,
          docTitle: doc.title,
          isSameDoc: l.documentId === currentDocId,
          paragraphIndex: l.paragraphIndex,
          startOffset: l.startOffset,
          selectedText: l.selectedText,
          translation: l.translation,
          contextSentence: l.contextSentence,
          source: src,
          createdAt: l.createdAt,
        });
      }
    }

    const sourceRank = { vocab: 0, ai: 1, dict: 2 };
    return Array.from(byCtx.values()).sort((a, b) => {
      if (a.isSameDoc !== b.isSameDoc) return a.isSameDoc ? -1 : 1;
      if (sourceRank[a.source] !== sourceRank[b.source])
        return sourceRank[a.source] - sourceRank[b.source];
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  };

  const runAILookup = async (currentPopup: SelectionPopupState) => {
    const seq = ++aiLookupSeqRef.current;
    const targetKey = `${currentPopup.paragraphIndex}:${currentPopup.startOffset}:${currentPopup.endOffset}:${currentPopup.selectedText}`;
    setPopup((prev) =>
      prev ? { ...prev, sourceTab: "ai", loading: true, error: undefined } : null
    );
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "lookup",
          selectedText: currentPopup.selectedText,
          contextSentence: currentPopup.contextSentence,
          mode: currentPopup.mode,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "翻译失败");

      const rawPhrase = typeof data.phrase === "string" ? data.phrase.trim() : "";
      const validPhrase =
        currentPopup.mode === "word"
          ? sanitizeContextualPhrase(rawPhrase, currentPopup.contextSentence, currentPopup.selectedText)
          : null;
      const baseCollocations: string[] = Array.isArray(data.collocations)
        ? data.collocations.filter((c: unknown): c is string => typeof c === "string" && Boolean(c.trim()))
        : [];
      const mergedCollocations =
        rawPhrase &&
        !validPhrase &&
        rawPhrase.includes(" ") &&
        !baseCollocations.some((c) => c.toLowerCase() === rawPhrase.toLowerCase())
          ? [rawPhrase, ...baseCollocations].slice(0, 4)
          : baseCollocations;
      const normalizedData = {
        ...data,
        phrase: validPhrase,
        phraseMeaning: validPhrase ? data.phraseMeaning ?? null : null,
        collocations: mergedCollocations,
      };

      if (activeDoc && normalizedData.translation) {
        onRecordLookup({
          id: `lk-${Date.now()}`,
          mode: currentPopup.mode,
          source: "ai",
          documentId: activeDoc.id,
          selectedText: currentPopup.selectedText,
          lemma:
            normalizedData.lemma ||
            (currentPopup.mode === "word"
              ? normalizeWordKey(currentPopup.selectedText)
              : undefined),
          phonetic: normalizedData.phonetic,
          pos: normalizedData.pos,
          translation: normalizedData.translation,
          grammarNote: normalizedData.grammarNote,
          phrase: validPhrase,
          phraseMeaning: validPhrase ? normalizedData.phraseMeaning ?? null : null,
          synonyms: Array.isArray(normalizedData.synonyms) ? normalizedData.synonyms : [],
          collocations: mergedCollocations,
          contextSentence: currentPopup.contextSentence,
          paragraphIndex: currentPopup.paragraphIndex,
          startOffset: currentPopup.startOffset,
          endOffset: currentPopup.endOffset,
          usedMock: Boolean(normalizedData.usedMock),
          createdAt: new Date().toISOString(),
        });
      }

      // Auto-persist AI translation/grammar back to an already-bound highlight without touching its color mark
      if (activeDoc && currentPopup.activeHighlightId && (normalizedData.translation || normalizedData.grammarNote)) {
        onUpdateHighlight(currentPopup.activeHighlightId, {
          ...(normalizedData.translation ? { translation: normalizedData.translation } : {}),
          ...(normalizedData.grammarNote ? { grammarNote: normalizedData.grammarNote } : {}),
        });
      }

      setPopup((prev) => {
        if (!prev || aiLookupSeqRef.current !== seq) return prev;
        const prevKey = `${prev.paragraphIndex}:${prev.startOffset}:${prev.endOffset}:${prev.selectedText}`;
        if (prevKey !== targetKey) return prev;
        return {
          ...prev,
          loading: false,
          result: normalizedData,
          activeCardTab: validPhrase ? "phrase" : "word",
          loggedToHistory: true,
          priorLookupCount: Math.max(1, prev.otherContexts.length + 1),
        };
      });
    } catch (err) {
      setPopup((prev) => {
        if (!prev || aiLookupSeqRef.current !== seq) return prev;
        const prevKey = `${prev.paragraphIndex}:${prev.startOffset}:${prev.endOffset}:${prev.selectedText}`;
        if (prevKey !== targetKey) return prev;
        return {
          ...prev,
          loading: false,
          error: err instanceof Error ? err.message : "AI 请求失败",
        };
      });
    }
  };

  const runAIExplain = async (currentPopup: SelectionPopupState) => {
    const seq = ++aiExplainSeqRef.current;
    const targetKey = `${currentPopup.paragraphIndex}:${currentPopup.startOffset}:${currentPopup.endOffset}:${currentPopup.selectedText}`;
    setPopup((prev) =>
      prev ? { ...prev, sourceTab: "explain", explainLoading: true, error: undefined } : null
    );
    try {
      const contextParagraph = activeDoc?.paragraphs?.[currentPopup.paragraphIndex] || "";
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "explain",
          selectedText: currentPopup.selectedText,
          contextSentence: currentPopup.contextSentence,
          contextParagraph,
          docTitle: activeDoc?.title,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "解释生成失败");
      const explanation = data.explanation || "";

      if (activeDoc && explanation) {
        onRecordLookup({
          id: `lk-${Date.now()}`,
          mode: currentPopup.mode,
          source: currentPopup.result ? "ai" : "dict",
          documentId: activeDoc.id,
          selectedText: currentPopup.selectedText,
          lemma:
            currentPopup.result?.lemma ||
            currentPopup.dictResult?.matchedWord ||
            (currentPopup.mode === "word"
              ? normalizeWordKey(currentPopup.selectedText)
              : undefined),
          phonetic:
            currentPopup.result?.phonetic ||
            currentPopup.dictResult?.amPhonetic ||
            currentPopup.dictResult?.brPhonetic,
          pos: currentPopup.result?.pos || currentPopup.dictResult?.posSummary,
          translation:
            currentPopup.result?.translation ||
            currentPopup.dictResult?.chineseMeanings?.slice(0, 2).join("；") ||
            explanation.slice(0, 80),
          grammarNote: currentPopup.result?.grammarNote,
          explainText: explanation,
          contextSentence: currentPopup.contextSentence,
          paragraphIndex: currentPopup.paragraphIndex,
          startOffset: currentPopup.startOffset,
          endOffset: currentPopup.endOffset,
          usedMock: Boolean(data.usedMock),
          createdAt: new Date().toISOString(),
        });

        if (currentPopup.activeHighlightId) {
          onUpdateHighlight(currentPopup.activeHighlightId, { explainNote: explanation });
        }
      }

      setPopup((prev) => {
        if (!prev || aiExplainSeqRef.current !== seq) return prev;
        const prevKey = `${prev.paragraphIndex}:${prev.startOffset}:${prev.endOffset}:${prev.selectedText}`;
        if (prevKey !== targetKey) return prev;
        return {
          ...prev,
          explainLoading: false,
          explainText: explanation,
        };
      });
    } catch (err) {
      setPopup((prev) => {
        if (!prev || aiExplainSeqRef.current !== seq) return prev;
        const prevKey = `${prev.paragraphIndex}:${prev.startOffset}:${prev.endOffset}:${prev.selectedText}`;
        if (prevKey !== targetKey) return prev;
        return {
          ...prev,
          explainLoading: false,
          error: err instanceof Error ? err.message : "AI 解释失败",
        };
      });
    }
  };

  const runLocalDictLookup = async (
    target: {
      selectedText: string;
      contextSentence: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
    },
    recordDict: boolean
  ) => {
    const cachedData = peekDictionaryCache(target.selectedText);
    if (!cachedData) {
      setPopup((prev) => (prev ? { ...prev, dictLoading: true } : null));
    }
    try {
      const data = cachedData ?? (await fetchDictionaryCached(target.selectedText));

      if (recordDict && data.found && activeDoc) {
        const extracted = extractOxfordVocabFields(data.oxford, data, target.selectedText);
        onRecordLookup({
          id: `lk-${Date.now()}`,
          mode: "word",
          source: "dict",
          documentId: activeDoc.id,
          selectedText: target.selectedText,
          lemma: extracted.matchedWord || normalizeWordKey(target.selectedText),
          phonetic: extracted.phonetic,
          pos: extracted.pos,
          translation: extracted.meaning,
          contextSentence: target.contextSentence,
          paragraphIndex: target.paragraphIndex,
          startOffset: target.startOffset,
          endOffset: target.endOffset,
          createdAt: new Date().toISOString(),
        });
      }

      setPopup((prev) => {
        if (
          !prev ||
          prev.selectedText !== target.selectedText ||
          prev.paragraphIndex !== target.paragraphIndex ||
          prev.startOffset !== target.startOffset
        ) {
          return prev;
        }
        let enrichedContexts = prev.otherContexts;
        if (data.found && data.matchedWord) {
          enrichedContexts = buildOtherContextMatches(
            [...getSimpleWordForms(target.selectedText), data.matchedWord],
            activeDoc?.id,
            target.paragraphIndex,
            target.startOffset,
            target.endOffset,
            target.contextSentence
          );
        }
        return {
          ...prev,
          dictLoading: false,
          dictResult: data,
          otherContexts: enrichedContexts,
          cacheTier:
            prev.cacheTier === "new" && enrichedContexts.length > 0
              ? "other-contexts"
              : prev.cacheTier,
        };
      });
    } catch {
      setPopup((prev) => {
        if (
          !prev ||
          prev.selectedText !== target.selectedText ||
          prev.paragraphIndex !== target.paragraphIndex ||
          prev.startOffset !== target.startOffset
        ) {
          return prev;
        }
        return { ...prev, dictLoading: false };
      });
    }
  };

  // Unified helper: open popover on a single word (whether unmarked, vocab-saved, colored word, or word inside a colored sentence)
  const openWordPopover = (
    anchorEl: HTMLElement | DOMRect,
    paragraphIndex: number,
    paragraphText: string,
    word: string,
    startOffset: number,
    options?: { coveringSentence?: HighlightItem }
  ) => {
    const cleaned = word.trim();
    if (cleaned.length < 2) return;
    setVocabDrawerOpen(false);
    setShowAppearanceMenu(false);
    setShowReaderTools(false);

    const rect = anchorEl instanceof DOMRect ? anchorEl : anchorEl.getBoundingClientRect();
    const endOffset = startOffset + word.length;
    const contextSentence = extractContextSentence(paragraphText, startOffset, endOffset);

    const popupWidth = 432;
    const left = Math.min(
      Math.max(12, rect.left + rect.width / 2 - popupWidth / 2),
      Math.max(12, window.innerWidth - popupWidth - 12)
    );
    const spaceBelow = window.innerHeight - 64 - rect.bottom;
    const top = spaceBelow > 280 ? Math.max(58, rect.bottom + 10) : Math.max(58, rect.top - 320);
    const anchorRect = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
    };

    // Determine whether this exact word is itself a sentence/mark highlight, or inside a wider colored sentence
    const exactMarkHl = docSentences.find((h) => {
      if (h.paragraphIndex !== paragraphIndex) return false;
      const span = resolveHighlightSpan(paragraphText, h);
      return span.start === startOffset && span.end === endOffset;
    });
    const coveringSent =
      options?.coveringSentence && options.coveringSentence.id !== exactMarkHl?.id
        ? options.coveringSentence
        : undefined;

    const wordForms = getSimpleWordForms(cleaned);
    const formSet = new Set(wordForms);
    const normSent = normalizeSentenceKey(contextSentence);

    const sameSentenceRecords = lookupHistory.filter((item) => {
      if (item.mode !== "word" || !activeDoc || item.documentId !== activeDoc.id) return false;
      if (item.paragraphIndex !== paragraphIndex) return false;
      const itemForms = getSimpleWordForms(item.selectedText);
      const lemmaKey = item.lemma ? normalizeWordKey(item.lemma) : "";
      const wordMatch =
        (lemmaKey && formSet.has(lemmaKey)) || itemForms.some((f) => formSet.has(f));
      if (!wordMatch) return false;
      return (
        (item.startOffset === startOffset && item.endOffset === endOffset) ||
        normalizeSentenceKey(item.contextSentence) === normSent
      );
    });

    const sameSentenceAI = sameSentenceRecords.find((r) => r.source !== "dict");
    const sameSentenceAny = sameSentenceRecords[0];
    const otherContexts = buildOtherContextMatches(
      wordForms,
      activeDoc?.id,
      paragraphIndex,
      startOffset,
      endOffset,
      contextSentence
    );

    const cacheTier: SelectionPopupState["cacheTier"] = sameSentenceAI
      ? "same-sentence"
      : otherContexts.length > 0
      ? "other-contexts"
      : "new";

    const shouldAutoCallAI = cacheTier === "new" && autoAILookup && aiReady;
    const initialTab: SelectionPopupState["sourceTab"] = shouldAutoCallAI ? "ai" : "dict";

    const cachedWordPhrase = sanitizeContextualPhrase(
      sameSentenceAI?.phrase,
      contextSentence,
      cleaned
    );

    const nextPopup: SelectionPopupState = {
      selectedText: cleaned,
      contextSentence,
      paragraphIndex,
      startOffset,
      endOffset,
      mode: "word",
      activeCardTab: cachedWordPhrase ? "phrase" : "word",
      sourceTab: initialTab,
      cacheTier,
      top,
      left,
      anchorRect,
      loading: shouldAutoCallAI,
      dictLoading: true,
      dictResult: null,
      explainText: exactMarkHl?.explainNote || sameSentenceAI?.explainText || sameSentenceAny?.explainText,
      otherContexts,
      showOtherContexts: false,
      priorLookupCount: otherContexts.length + (sameSentenceAny ? 1 : 0),
      activeHighlightId: exactMarkHl?.id,
      coveringHighlightId: coveringSent?.id,
      openMarksOnStart: Boolean(exactMarkHl),
      result: sameSentenceAI
        ? {
            lemma: sameSentenceAI.lemma,
            phonetic: sameSentenceAI.phonetic,
            pos: sameSentenceAI.pos,
            translation: sameSentenceAI.translation,
            grammarNote: sameSentenceAI.grammarNote,
            phrase: cachedWordPhrase,
            phraseMeaning: cachedWordPhrase ? sameSentenceAI.phraseMeaning : null,
            synonyms: sameSentenceAI.synonyms,
            collocations: sameSentenceAI.collocations,
            usedMock: sameSentenceAI.usedMock,
          }
        : exactMarkHl?.translation || exactMarkHl?.grammarNote
        ? {
            translation: exactMarkHl.translation,
            grammarNote: exactMarkHl.grammarNote,
          }
        : undefined,
    };

    lastSelectionOpenAtRef.current = Date.now();
    setPopup(nextPopup);
    dispatchRightPanelTab({ type: "select" });
    setShowAISidebar(true);
    if (autoSpeakOnLookup) {
      speakOnce(cleaned);
    }
    runLocalDictLookup(
      { selectedText: cleaned, contextSentence, paragraphIndex, startOffset, endOffset },
      !shouldAutoCallAI && !sameSentenceAny
    );
    if (shouldAutoCallAI) {
      runAILookup(nextPopup);
    }
  };

  const openSentenceHighlightPopover = (
    anchorEl: HTMLElement | DOMRect,
    hl: HighlightItem,
    options?: { openNote?: boolean }
  ) => {
    if (!activeDoc) return;
    setVocabDrawerOpen(false);
    setShowAppearanceMenu(false);
    setShowReaderTools(false);

    const paraText = activeDoc.paragraphs[hl.paragraphIndex] || hl.contextSentence || hl.selectedText;
    const span = resolveHighlightSpan(paraText, hl);
    const startOffset = span.end > span.start ? span.start : hl.startOffset;
    const endOffset = span.end > span.start ? span.end : hl.endOffset;
    const wordsInSelection = hl.selectedText.trim().split(/\s+/).filter(Boolean).length;
    const isSingleWord = wordsInSelection === 1 && hl.selectedText.trim().length <= 32 && /^[A-Za-z][A-Za-z'-]*$/.test(hl.selectedText.trim());

    if (isSingleWord && !options?.openNote) {
      openWordPopover(anchorEl, hl.paragraphIndex, paraText, hl.selectedText.trim(), startOffset);
      return;
    }

    const rect = anchorEl instanceof DOMRect ? anchorEl : anchorEl.getBoundingClientRect();
    const popupWidth = 432;
    const left = Math.min(
      Math.max(12, rect.left + rect.width / 2 - popupWidth / 2),
      Math.max(12, window.innerWidth - popupWidth - 12)
    );
    const spaceBelow = window.innerHeight - 64 - rect.bottom;
    const top = spaceBelow > 260 ? Math.max(58, rect.bottom + 10) : Math.max(58, rect.top - 300);

    const nextPopup: SelectionPopupState = {
      selectedText: hl.selectedText,
      contextSentence: hl.contextSentence || extractContextSentence(paraText, startOffset, endOffset),
      paragraphIndex: hl.paragraphIndex,
      startOffset,
      endOffset,
      mode: isSingleWord ? "word" : "sentence",
      activeCardTab: "word",
      sourceTab: isSingleWord ? "dict" : "ai",
      cacheTier: hl.translation ? "same-sentence" : "new",
      top,
      left,
      anchorRect: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
      },
      loading: false,
      dictLoading: isSingleWord,
      dictResult: null,
      explainText: hl.explainNote,
      otherContexts: [],
      showOtherContexts: false,
      activeHighlightId: hl.id,
      openMarksOnStart: true,
      openNoteOnStart: Boolean(options?.openNote),
      result:
        hl.translation || hl.grammarNote
          ? {
              translation: hl.translation,
              grammarNote: hl.grammarNote,
            }
          : undefined,
    };

    lastSelectionOpenAtRef.current = Date.now();
    setPopup(nextPopup);
    dispatchRightPanelTab({ type: "select" });
    setShowAISidebar(true);
    if (isSingleWord) {
      runLocalDictLookup(
        {
          selectedText: hl.selectedText.trim(),
          contextSentence: nextPopup.contextSentence,
          paragraphIndex: hl.paragraphIndex,
          startOffset,
          endOffset,
        },
        false
      );
    }
  };

  const handleTapWord = (
    e: React.MouseEvent<HTMLSpanElement>,
    paragraphIndex: number,
    paragraphText: string,
    word: string,
    startOffset: number,
    coveringSentence?: HighlightItem
  ) => {
    if (!tapLookupEnabled) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
    e.stopPropagation();
    openWordPopover(e.currentTarget, paragraphIndex, paragraphText, word, startOffset, {
      coveringSentence,
    });
  };

  // Drag-select multi-word phrase or long sentence (with micro-drag word snapping + quote offset preservation)
  const handleParagraphMouseUp = (
    e: React.MouseEvent<HTMLElement>,
    paragraphIndex: number,
    paragraphText: string,
    stripQuotePrefix = false
  ) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const rawSelected = sel.toString().trim();
    if (!rawSelected) return;

    const range = sel.getRangeAt(0);
    const offsets = getSelectionOffsetsInParagraph(e.currentTarget, range);
    if (!offsets) return;

    const prefixShift = stripQuotePrefix && paragraphText.startsWith("> ") ? 2 : 0;
    const rawStart = offsets.startOffset + prefixShift;
    const rawEnd = offsets.endOffset + prefixShift;
    selectText(paragraphIndex, paragraphText, rawStart, rawEnd, range.getBoundingClientRect());
  };

  const selectText = (paragraphIndex: number, paragraphText: string, rawStart: number, rawEnd: number, rect: DOMRect) => {
    const normalized = normalizeMicroDragSelection(paragraphText, rawStart, rawEnd);
    if (normalized.kind === "ignore") return;

    if (normalized.kind === "word") {
      try {
        window.getSelection()?.removeAllRanges();
      } catch {}
      const coveringSentence = docSentences.find((h) => {
        if (h.paragraphIndex !== paragraphIndex) return false;
        const sp = resolveHighlightSpan(paragraphText, h);
        return (
          sp.start <= normalized.startOffset &&
          sp.end >= normalized.endOffset &&
          (sp.start < normalized.startOffset || sp.end > normalized.endOffset)
        );
      });
      openWordPopover(rect, paragraphIndex, paragraphText, normalized.text, normalized.startOffset, {
        coveringSentence,
      });
      return;
    }

    setVocabDrawerOpen(false);
    setShowAppearanceMenu(false);
    setShowReaderTools(false);

    const { startOffset, endOffset, text: selectedText } = normalized;
    const contextSentence = extractContextSentence(paragraphText, startOffset, endOffset);
    const wordsInSelection = selectedText.split(/\s+/).filter(Boolean).length;
    const mode: "word" | "sentence" =
      wordsInSelection <= 3 && selectedText.length <= 32 ? "word" : "sentence";

    const exactMarkHl = docSentences.find((h) => {
      if (h.paragraphIndex !== paragraphIndex) return false;
      const sp = resolveHighlightSpan(paragraphText, h);
      return sp.start === startOffset && sp.end === endOffset;
    });

    const popupWidth = 432;
    const left = Math.min(
      Math.max(12, rect.left + rect.width / 2 - popupWidth / 2),
      Math.max(12, window.innerWidth - popupWidth - 12)
    );
    const spaceBelow = window.innerHeight - 64 - rect.bottom;
    const top = spaceBelow > 280 ? Math.max(58, rect.bottom + 10) : Math.max(58, rect.top - 300);
    const anchorRect = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
    };

    const normSent = normalizeSentenceKey(contextSentence);
    const normSel = selectedText.toLowerCase();
    const sameSentenceAI = lookupHistory.find(
      (item) =>
        item.mode === mode &&
        item.source !== "dict" &&
        activeDoc &&
        item.documentId === activeDoc.id &&
        item.paragraphIndex === paragraphIndex &&
        item.selectedText.trim().toLowerCase() === normSel &&
        normalizeSentenceKey(item.contextSentence) === normSent
    );

    const otherContexts =
      mode === "word"
        ? buildOtherContextMatches(
            getSimpleWordForms(selectedText),
            activeDoc?.id,
            paragraphIndex,
            startOffset,
            endOffset,
            contextSentence
          )
        : [];

    const cacheTier: SelectionPopupState["cacheTier"] = sameSentenceAI
      ? "same-sentence"
      : otherContexts.length > 0
      ? "other-contexts"
      : "new";

    const cachedDragPhrase =
      mode === "word"
        ? sanitizeContextualPhrase(sameSentenceAI?.phrase, contextSentence, selectedText)
        : null;

    const nextPopup: SelectionPopupState = {
      selectedText,
      contextSentence,
      paragraphIndex,
      startOffset,
      endOffset,
      mode,
      activeCardTab: cachedDragPhrase ? "phrase" : "word",
      sourceTab: mode === "sentence" ? "ai" : "dict",
      cacheTier,
      top,
      left,
      anchorRect,
      loading: false,
      dictLoading: mode === "word",
      dictResult: null,
      explainText: exactMarkHl?.explainNote || sameSentenceAI?.explainText,
      otherContexts,
      showOtherContexts: false,
      priorLookupCount: otherContexts.length + (sameSentenceAI ? 1 : 0),
      activeHighlightId: exactMarkHl?.id,
      openMarksOnStart: Boolean(exactMarkHl),
      result: sameSentenceAI
        ? {
            lemma: sameSentenceAI.lemma,
            phonetic: sameSentenceAI.phonetic,
            pos: sameSentenceAI.pos,
            translation: sameSentenceAI.translation,
            grammarNote: sameSentenceAI.grammarNote,
            phrase: cachedDragPhrase,
            phraseMeaning: cachedDragPhrase ? sameSentenceAI.phraseMeaning : null,
            synonyms: sameSentenceAI.synonyms,
            collocations: sameSentenceAI.collocations,
            usedMock: sameSentenceAI.usedMock,
          }
        : exactMarkHl?.translation || exactMarkHl?.grammarNote
        ? {
            translation: exactMarkHl.translation,
            grammarNote: exactMarkHl.grammarNote,
          }
        : undefined,
    };

    lastSelectionOpenAtRef.current = Date.now();
    setPopup(nextPopup);
    dispatchRightPanelTab({ type: "select" });
    setShowAISidebar(true);
    if (mode === "word") {
      runLocalDictLookup(
        { selectedText, contextSentence, paragraphIndex, startOffset, endOffset },
        !sameSentenceAI
      );
    }
  };

  const pageMissingAnnotations = useMemo(() => {
    if (!activeDoc) return false;
    const existingAnn = activeDoc.studyGuide?.paragraphAnnotations || {};
    const visibleTextIdxs = activeDoc.paragraphs
      .slice(pageStart, pageEnd)
      .map((p, off) => ({ idx: pageStart + off, text: p }))
      .filter(({ text }) => Boolean(text?.trim()) && !isNonTextParagraph(text) && !/^#{1,3}\s+/.test(text));
    if (visibleTextIdxs.length === 0) return false;
    return !visibleTextIdxs.some(({ idx }) => Boolean(existingAnn[String(idx)]));
  }, [activeDoc, pageStart, pageEnd]);

  const handleGenerateStudyGuide = async () => {
    if (!activeDoc || generatingGuide) return;
    if (!aiReady) {
      setGuideError("尚未连接 AI 服务，请先在设置中填写 API Key（网页版请使用 HTTP API）。");
      onOpenSettings();
      return;
    }
    const styleChanged = Boolean(activeDoc.studyGuide?.guideStyle && activeDoc.studyGuide.guideStyle !== guideStyle);
    const missingOverview = !activeDoc.studyGuide?.intro || !activeDoc.studyGuide?.questions?.length;
    let slices = selectParagraphsForGuide({
      paragraphs: activeDoc.paragraphs,
      existingTranslations: styleChanged ? undefined : activeDoc.studyGuide?.paragraphTranslations,
      startIndex: pageStart,
      limit: 24,
    });
    if (slices.length === 0 && (pageMissingAnnotations || styleChanged || missingOverview)) {
      slices = activeDoc.paragraphs
        .slice(pageStart, pageEnd)
        .map((text, off) => ({ index: pageStart + off, text }))
        .filter(({ text }) => Boolean(text?.trim()) && !isNonTextParagraph(text))
        .slice(0, 24);
    }
    if (slices.length === 0 && activeDoc.studyGuide) {
      showToast("当前页及全文均已生成双语讲解与句式标注");
      return;
    }

    // Chunk into safe 4-paragraph batches so LLM output never hits token truncation or 55s timeout,
    // and overview (zhTitle / intro / questions) + first batch render immediately.
    const BATCH_SIZE = 4;
    const batches: { index: number; text: string }[][] = [];
    if (slices.length > 0) {
      for (let i = 0; i < slices.length; i += BATCH_SIZE) {
        batches.push(slices.slice(i, i + BATCH_SIZE));
      }
    } else {
      batches.push(
        activeDoc.paragraphs
          .slice(pageStart, pageStart + BATCH_SIZE)
          .map((text, off) => ({ index: pageStart + off, text }))
          .filter(({ text }) => Boolean(text?.trim()) && !isNonTextParagraph(text))
      );
    }
    if (batches.length === 0 || batches[0].length === 0) {
      setGuideError("当前文章没有可解析的正文段落。");
      return;
    }

    const controller = new AbortController();
    guideAbortRef.current = controller;
    setGuideError(null);
    setGeneratingGuide(true);
    setGuideProgress({
      batch: 1,
      totalBatches: batches.length,
      doneParagraphs: 0,
      totalParagraphs: batches.reduce((acc, b) => acc + b.length, 0),
    });

    let accGuide: ArticleStudyGuide = {
      ...(activeDoc.studyGuide || {}),
      guideStyle,
      paragraphTranslations: { ...(activeDoc.studyGuide?.paragraphTranslations || {}) },
      paragraphAnnotations: { ...(activeDoc.studyGuide?.paragraphAnnotations || {}) },
    };
    let totalTrans = 0;
    let totalAnn = 0;
    let completedParas = 0;
    const totalParas = batches.reduce((acc, b) => acc + b.length, 0);

    try {
      for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
        if (controller.signal.aborted) break;
        const batchSlices = batches[bIdx];
        setGuideProgress({
          batch: bIdx + 1,
          totalBatches: batches.length,
          doneParagraphs: completedParas,
          totalParagraphs: totalParas,
        });
        const needOverview = bIdx === 0 && (missingOverview || styleChanged || !accGuide.intro);
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            action: "generate-guide",
            docTitle: activeDoc.title,
            guideStyle,
            includeOverview: needOverview,
            paragraphSlices: batchSlices,
            settings,
          }),
        });
        const rawText = await res.text();
        let data: Record<string, unknown> = {};
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          throw new Error(
            res.ok
              ? "AI 返回格式异常，请重试"
              : `AI 服务响应异常（HTTP ${res.status}），可能是超时或网关中断，请重试`
          );
        }
        if (!res.ok) {
          throw new Error(
            typeof data.error === "string" && data.error.trim()
              ? data.error
              : `生成讲解失败（HTTP ${res.status}）`
          );
        }
        const batchTrans = (data.paragraphTranslations || {}) as Record<string, string>;
        const batchAnn = (data.paragraphAnnotations || {}) as Record<string, ParagraphGuideAnnotation>;
        accGuide = {
          ...accGuide,
          guideStyle,
          zhTitle: (typeof data.zhTitle === "string" && data.zhTitle) || accGuide.zhTitle,
          intro: (typeof data.intro === "string" && data.intro) || accGuide.intro,
          questions:
            Array.isArray(data.questions) && data.questions.length > 0
              ? (data.questions as ArticleStudyGuide["questions"])
              : accGuide.questions,
          paragraphTranslations: {
            ...(accGuide.paragraphTranslations || {}),
            ...batchTrans,
          },
          paragraphAnnotations: {
            ...(accGuide.paragraphAnnotations || {}),
            ...batchAnn,
          },
        };
        onUpdateStudyGuide(activeDoc.id, accGuide);
        totalTrans += Object.keys(batchTrans).length;
        totalAnn += Object.keys(batchAnn).length;
        completedParas += batchSlices.length;
      }
      if (!controller.signal.aborted) {
        showToast(
          totalAnn > 0
            ? `已按「${guideStyleLabel(guideStyle)}」生成 ${Math.max(totalTrans, totalAnn)} 段讲解（含 ${totalAnn} 段精讲）`
            : totalTrans > 0
            ? `已生成 ${totalTrans} 段双语讲解`
            : "讲解已生成"
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        showToast(completedParas > 0 ? `已停止，保留已生成的 ${completedParas} 段讲解` : "已取消 AI 精讲");
      } else {
        const msg = err instanceof Error ? err.message : "生成讲解失败，请检查 AI 设置或稍后重试";
        setGuideError(msg);
        showToast(msg);
      }
    } finally {
      guideAbortRef.current = null;
      setGeneratingGuide(false);
      setGuideProgress(null);
    }
  };

  const handleGenerateParagraphGuide = async (paragraphIndex: number) => {
    if (!activeDoc || generatingParaIdx !== null) return;
    if (!aiReady) {
      setGuideError("尚未连接 AI 服务，请先在设置中配置 API Key。");
      onOpenSettings();
      return;
    }
    const paragraphText = activeDoc.paragraphs[paragraphIndex];
    if (!paragraphText?.trim()) return;
    setGeneratingParaIdx(paragraphIndex);
    setGuideError(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "guide-paragraph",
          docTitle: activeDoc.title,
          guideStyle,
          index: paragraphIndex,
          text: paragraphText,
          prevText: paragraphIndex > 0 ? activeDoc.paragraphs[paragraphIndex - 1] : undefined,
          nextText:
            paragraphIndex + 1 < activeDoc.paragraphs.length
              ? activeDoc.paragraphs[paragraphIndex + 1]
              : undefined,
          settings,
        }),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        throw new Error(`单段精讲响应异常（HTTP ${res.status}）`);
      }
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "单段精讲失败");
      }
      const key = String(paragraphIndex);
      const translation = typeof data.translation === "string" ? data.translation : undefined;
      const annotation = data.annotation as ParagraphGuideAnnotation | undefined;
      onUpdateStudyGuide(activeDoc.id, {
        ...activeDoc.studyGuide,
        guideStyle,
        paragraphTranslations: {
          ...(activeDoc.studyGuide?.paragraphTranslations || {}),
          ...(translation ? { [key]: translation } : {}),
        },
        paragraphAnnotations: {
          ...(activeDoc.studyGuide?.paragraphAnnotations || {}),
          ...(annotation ? { [key]: annotation } : {}),
        },
      });
      showToast(`第 ${paragraphIndex + 1} 段已生成「${guideStyleLabel(guideStyle)}」精讲`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "单段精讲失败";
      setGuideError(msg);
      showToast(msg);
    } finally {
      setGeneratingParaIdx(null);
    }
  };

  const saveGuidePhraseToVocab = (
    paragraphIndex: number,
    paragraphText: string,
    phrase: GuidePhraseAnnotation,
    silent = false
  ) => {
    if (!activeDoc) return;
    const span =
      typeof phrase.start === "number" && typeof phrase.end === "number" && phrase.end > phrase.start
        ? { start: phrase.start, end: phrase.end }
        : findPhraseSpanInParagraph(paragraphText, phrase.text);
    const startOffset = span ? span.start : 0;
    const endOffset = span ? span.end : phrase.text.length;
    const contextSentence = extractContextSentence(paragraphText, startOffset, endOffset);
    const lemma = normalizeVocabLemma(phrase.lemma || phrase.text);
    onSaveWordHighlight({
      documentId: activeDoc.id,
      selectedText: phrase.text,
      lemma,
      pos: "phrase.",
      meaning: phrase.meaning,
      phrase: phrase.text,
      phraseMeaning: phrase.meaning,
      contextSentence,
      paragraphIndex,
      startOffset,
      endOffset,
    });
    if (!silent) showToast(`已加入词组：${phrase.text}`);
  };

  const saveGuideNuancedWordToVocab = (
    paragraphIndex: number,
    paragraphText: string,
    nw: GuideNuancedWord
  ) => {
    if (!activeDoc) return;
    const span = findPhraseSpanInParagraph(paragraphText, nw.word);
    const startOffset = span ? span.start : 0;
    const endOffset = span ? span.end : nw.word.length;
    const contextSentence = extractContextSentence(paragraphText, startOffset, endOffset);
    const lemma = normalizeVocabLemma(nw.word);
    onSaveWordHighlight({
      documentId: activeDoc.id,
      selectedText: span ? span.exactText : nw.word,
      lemma,
      meaning: `【熟词僻义】${nw.contextMeaning}（常见：${nw.commonMeaning}）${nw.note ? ` · ${nw.note}` : ""}`,
      contextSentence,
      paragraphIndex,
      startOffset,
      endOffset,
    });
    showToast(`已加入熟词僻义：${nw.word}`);
  };

  const saveGuideAdvancedWordToVocab = (
    paragraphIndex: number,
    paragraphText: string,
    aw: GuideAdvancedWord,
    silent = false
  ) => {
    if (!activeDoc) return;
    const contextSentence = extractContextSentence(paragraphText, aw.start, aw.end);
    const lemma = normalizeVocabLemma(aw.lemma || aw.word);
    onSaveWordHighlight({
      documentId: activeDoc.id,
      selectedText: aw.word,
      lemma,
      phonetic: aw.phonetic,
      meaning: aw.shortMeaning,
      contextSentence,
      paragraphIndex,
      startOffset: aw.start,
      endOffset: aw.end,
    });
    if (!silent) showToast(`已加入超纲词：${aw.word}`);
  };

  const buildMergedGuideAnnotationsForExport = (): Record<string, ParagraphGuideAnnotation> | undefined => {
    if (!activeDoc) return undefined;
    const result: Record<string, ParagraphGuideAnnotation> = {};
    const existing = activeDoc.studyGuide?.paragraphAnnotations || {};
    const keys = new Set<string>([...Object.keys(existing), ...Object.keys(currentDictPhrases)]);
    for (const k of keys) {
      const idx = Number(k);
      const paraText = Number.isFinite(idx) ? activeDoc.paragraphs[idx] || "" : "";
      const merged = paraText
        ? mergeParagraphGuideAnnotations(paraText, currentDictPhrases[k], existing[k], { includeRuleStructures: true })
        : existing[k];
      if (merged) result[k] = merged;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  };

  const saveGuideStructureToSentences = (
    paragraphIndex: number,
    paragraphText: string,
    structure: GuideStructureAnnotation
  ) => {
    if (!activeDoc) return;
    const span = findPhraseSpanInParagraph(paragraphText, structure.sentence);
    const startOffset = span ? span.start : 0;
    const endOffset = span ? span.end : Math.min(paragraphText.length, structure.sentence.length);
    const grammarParts = [
      `【${structure.pattern}】`,
      structure.skeleton ? `主干：${structure.skeleton}` : "",
      structure.breakdown,
    ].filter(Boolean);
    onCreateStyledHighlight(
      {
        documentId: activeDoc.id,
        selectedText: span ? span.exactText : structure.sentence,
        contextSentence: span ? span.exactText : structure.sentence,
        paragraphIndex,
        startOffset,
        endOffset,
        grammarNote: grammarParts.join(" · "),
      },
      null
    );
    if (!showMarks) updateShowMarks(true);
    showToast("已收藏句式到句子本");
  };

  const handleSaveAsWord = () => {
    if (!popup || !activeDoc) return;
    const oxfordFields = extractOxfordVocabFields(
      activeOxford || popup.dictResult?.oxford,
      popup.dictResult,
      popup.selectedText
    );
    const saveTarget = resolvePopupSaveTarget(popup, oxfordFields.matchedWord);
    const isPhrase = saveTarget.kind === "phrase";
    const wordToSave = saveTarget.text;
    const rawLemma = saveTarget.lemma;
    const meaningToSave = saveTarget.usePhrase
      ? popup.result?.phraseMeaning || popup.result?.translation || ""
      : popup.result?.translation || oxfordFields.meaning || "";

    const paraText = activeDoc.paragraphs[popup.paragraphIndex] || "";
    const phraseSpan = isPhrase
      ? resolveHighlightSpan(paraText, {
          startOffset: popup.startOffset,
          endOffset: popup.endOffset,
          selectedText: wordToSave,
        })
      : null;
    const saveStart =
      phraseSpan && phraseSpan.end > phraseSpan.start ? phraseSpan.start : popup.startOffset;
    const saveEnd =
      phraseSpan && phraseSpan.end > phraseSpan.start ? phraseSpan.end : popup.endOffset;

    onSaveWordHighlight({
      documentId: activeDoc.id,
      selectedText: wordToSave,
      lemma: rawLemma,
      phonetic: isPhrase ? undefined : popup.result?.phonetic || oxfordFields.phonetic,
      pos: isPhrase ? "phrase." : popup.result?.pos || oxfordFields.pos,
      meaning: meaningToSave,
      grammarNote: popup.result?.grammarNote,
      explainNote: popup.explainText,
      phrase: popup.result?.phrase || undefined,
      phraseMeaning: popup.result?.phraseMeaning || undefined,
      collocations: popup.result?.collocations || [],
      contextSentence: popup.contextSentence,
      paragraphIndex: popup.paragraphIndex,
      startOffset: saveStart,
      endOffset: saveEnd,
    });
    setPopup((prev) =>
      prev
        ? {
            ...prev,
            savedTag: isPhrase ? `已存词组「${wordToSave}」` : `已保存「${wordToSave}」`,
          }
        : null
    );
    showToast(
      meaningToSave
        ? isPhrase
          ? `已加入词组：${wordToSave}`
          : `已加入单词本：${wordToSave}`
        : isPhrase
        ? `已加入词组，可在单词页补充释义`
        : `已加入单词本，可在单词页补充释义`
    );
  };

  const handleSaveAsSentence = () => {
    if (!popup || !activeDoc) return;
    const hlId = onCreateStyledHighlight(
      {
        documentId: activeDoc.id,
        selectedText: popup.selectedText,
        contextSentence: popup.contextSentence,
        paragraphIndex: popup.paragraphIndex,
        startOffset: popup.startOffset,
        endOffset: popup.endOffset,
        translation: popup.result?.translation,
        grammarNote: popup.result?.grammarNote,
        explainNote: popup.explainText,
      },
      null
    );
    if (!showMarks) updateShowMarks(true);
    setPopup((prev) =>
      prev ? { ...prev, activeHighlightId: hlId, savedTag: "已收藏句子" } : null
    );
    showToast("已保存到句子");
  };

  lookupActionRef.current = {
    handleSaveAsWord,
    handleSaveAsSentence,
    speakOnce,
  };

  // --- Page color & reading-mark derived surface tokens ---
  const activeCustomPalette = useMemo(
    () => (customPageColor ? buildPagePalette(customPageColor) : null),
    [customPageColor]
  );
  const isDarkSurface = activeCustomPalette ? activeCustomPalette.isDark : theme === "dark";
  const basePageColors = activeCustomPalette
    ? { bgHex: activeCustomPalette.hex, textHex: activeCustomPalette.bodyHex }
    : getBasePageColors(theme);
  const pageCssVars = activeCustomPalette
    ? (activeCustomPalette.cssVars as React.CSSProperties)
    : undefined;

  const rememberBrush = (style: HighlightMarkStyle, color: string) => {
    const norm = normalizeHex(color) || DEFAULT_HIGHLIGHT_MARK.color;
    setBrushStyle(style);
    setBrushColor(norm);
    try {
      window.localStorage.setItem("lexitrace.markBrush", JSON.stringify({ style, color: norm }));
    } catch {}
  };

  const applyMarkFromPopover = (style: HighlightMarkStyle, color: string) => {
    if (!popup || !activeDoc) return;
    const normColor = normalizeHex(color) || DEFAULT_HIGHLIGHT_MARK.color;
    rememberBrush(style, normColor);
    if (!showMarks) updateShowMarks(true);

    if (popup.activeHighlightId) {
      onUpdateHighlightMark(activeDoc.id, popup.activeHighlightId, { style, color: normColor });
      setPopup((prev) =>
        prev
          ? { ...prev, savedTag: `已更新：${markStyleLabel(style)} · ${markColorLabel(normColor)}` }
          : null
      );
    } else {
      const hlId = onCreateStyledHighlight(
        {
          documentId: activeDoc.id,
          selectedText: popup.selectedText,
          contextSentence: popup.contextSentence,
          paragraphIndex: popup.paragraphIndex,
          startOffset: popup.startOffset,
          endOffset: popup.endOffset,
          translation: popup.result?.translation,
          grammarNote: popup.result?.grammarNote,
          explainNote: popup.explainText,
        },
        { style, color: normColor }
      );
      setPopup((prev) =>
        prev
          ? {
              ...prev,
              activeHighlightId: hlId,
              openMarksOnStart: true,
              savedTag: `已标记：${markStyleLabel(style)} · ${markColorLabel(normColor)}`,
            }
          : null
      );
    }
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
    showToast(`已标记：${markStyleLabel(style)} · ${markColorLabel(normColor)}`);
  };

  const handleSavePopupNote = (noteText: string) => {
    if (!popup || !activeDoc) return;
    if (!showMarks) updateShowMarks(true);

    if (popup.activeHighlightId) {
      onUpdateHighlight(popup.activeHighlightId, { userNote: noteText || undefined });
      showToast(noteText ? "批注已保存" : "批注已清空");
      return;
    }
    if (!noteText) return;
    const hlId = onCreateStyledHighlight(
      {
        documentId: activeDoc.id,
        selectedText: popup.selectedText,
        contextSentence: popup.contextSentence,
        paragraphIndex: popup.paragraphIndex,
        startOffset: popup.startOffset,
        endOffset: popup.endOffset,
        translation: popup.result?.translation,
        grammarNote: popup.result?.grammarNote,
        explainNote: popup.explainText,
        userNote: noteText,
      },
      { style: brushStyle, color: brushColor }
    );
    setPopup((prev) =>
      prev ? { ...prev, activeHighlightId: hlId, openMarksOnStart: true, savedTag: "批注已保存" } : null
    );
    showToast("批注已保存");
  };

  const handleDeleteHighlightWithUndo = (hl: HighlightItem) => {
    if (!activeDoc) return;
    const mark = activeDoc.meta?.highlightMarks?.[hl.id] || null;
    // handleDeleteHighlight in page.tsx atomically deletes highlight + its highlightMarks entry (single cloud sync)
    onDeleteHighlight(hl.id);

    const clearsActiveSentence =
      popup?.activeHighlightId === hl.id && popup.mode === "sentence";
    setPopup((prev) => {
      if (!prev) return null;
      if (prev.activeHighlightId === hl.id) {
        if (prev.mode === "sentence") return null;
        return { ...prev, activeHighlightId: undefined, openMarksOnStart: false };
      }
      if (prev.coveringHighlightId === hl.id) {
        return { ...prev, coveringHighlightId: undefined };
      }
      return prev;
    });
    if (clearsActiveSentence) {
      dispatchRightPanelTab({ type: "clear" });
    }

    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setDeletedUndo({ hl, mark });
    undoTimerRef.current = setTimeout(() => {
      setDeletedUndo(null);
      undoTimerRef.current = null;
    }, 8000);
  };

  const handleUndoDeleteHighlight = () => {
    if (!deletedUndo || !activeDoc) return;
    const { hl, mark } = deletedUndo;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setDeletedUndo(null);
    onCreateStyledHighlight(
      {
        documentId: hl.documentId,
        selectedText: hl.selectedText,
        contextSentence: hl.contextSentence,
        paragraphIndex: hl.paragraphIndex,
        startOffset: hl.startOffset,
        endOffset: hl.endOffset,
        translation: hl.translation,
        grammarNote: hl.grammarNote,
        explainNote: hl.explainNote,
        userNote: hl.userNote,
      },
      mark
    );
    setFlashedPara(hl.paragraphIndex);
    setTimeout(() => {
      setFlashedPara((cur) => (cur === hl.paragraphIndex ? null : cur));
    }, 1800);
    revealPage(hl.paragraphIndex);
    requestAnimationFrame(() => document.getElementById(`para-${hl.paragraphIndex}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" }));
    showToast("已恢复标注");
  };

  const jumpToHighlightAndOpenPopover = (hl: HighlightItem, openNote = false) => {
    if (!activeDoc) return;
    if (jumpRafRef.current) {
      cancelAnimationFrame(jumpRafRef.current);
      jumpRafRef.current = 0;
    }
    revealPage(hl.paragraphIndex);
    if (viewingPdf) {
      setPdfTarget({ page: sourcePage(activeDoc, hl.paragraphIndex), index: hl.paragraphIndex });
      if (!showMarks) updateShowMarks(true);
      const anchor = document.querySelector<HTMLElement>('[aria-label="原版 PDF 阅读区"]');
      if (anchor) openSentenceHighlightPopover(anchor, hl, { openNote });
      return;
    }
    const switchedMode = readerMode !== "original";
    if (switchedMode) setReaderMode("original");
    if (!showMarks) updateShowMarks(true);
    setFlashedPara(hl.paragraphIndex);
    setTimeout(() => {
      setFlashedPara((cur) => (cur === hl.paragraphIndex ? null : cur));
    }, 1800);

    const openWhenSettled = () => {
      const container = scrollContainerRef.current;
      const paraEl = document.getElementById(`para-${hl.paragraphIndex}`);
      // Use instant scroll when switching from guide mode or jumping far to avoid >650ms smooth-scroll race
      const farJump =
        switchedMode ||
        (paraEl &&
          container &&
          Math.abs(
            paraEl.getBoundingClientRect().top - container.getBoundingClientRect().top
          ) > container.clientHeight * 1.8);
      paraEl?.scrollIntoView({ behavior: farJump ? "auto" : "smooth", block: "center" });

      const openTarget = () => {
        suppressScrollCloseUntilRef.current = Date.now() + 900;
        const span =
          document.querySelector<HTMLElement>(`[data-hl-id="${hl.id}"]`) ||
          document.getElementById(`para-${hl.paragraphIndex}`);
        if (span) openSentenceHighlightPopover(span, hl, { openNote });
      };

      if (!container || farJump) {
        jumpRafRef.current = requestAnimationFrame(() => {
          jumpRafRef.current = 0;
          openTarget();
        });
        return;
      }

      let lastTop = container.scrollTop;
      let stableFrames = 0;
      const started = performance.now();
      const poll = () => {
        const nowTop = container.scrollTop;
        if (Math.abs(nowTop - lastTop) < 1) stableFrames++;
        else stableFrames = 0;
        lastTop = nowTop;
        if (stableFrames >= 3 || performance.now() - started > 650) {
          jumpRafRef.current = 0;
          openTarget();
          return;
        }
        jumpRafRef.current = requestAnimationFrame(poll);
      };
      jumpRafRef.current = requestAnimationFrame(poll);
    };

    jumpRafRef.current = requestAnimationFrame(() => {
      jumpRafRef.current = requestAnimationFrame(openWhenSettled);
    });
    if (typeof window !== "undefined" && window.innerWidth < 1024) setMobileTocOpen(false);
  };

  // Layered paragraph rendering: outer sentence marks compose cleanly over inner tappable word tokens, vocab underlines & guide phrases.
  const renderHighlightedParagraph = (
    text: string,
    paragraphIndex: number,
    stripQuotePrefix = false,
    guidePhrases?: GuidePhraseAnnotation[],
    guideOptions?: {
      discourseMarkers?: GuideDiscourseMarker[];
      advancedWords?: GuideAdvancedWord[];
      showInlineGloss?: boolean;
    }
  ) => {
    const pHighlights = docHighlights.filter((h) => h.paragraphIndex === paragraphIndex);
    const sentenceHighlights = pHighlights.filter((h) => h.type === "sentence");
    const wordHighlights = pHighlights.filter((h) => h.type === "word");
    const markMap = activeDoc?.meta?.highlightMarks || {};

    const segments = buildParagraphSegments(text, {
      sentenceHighlights,
      wordHighlights,
      guidePhrases,
      discourseMarkers: guideOptions?.discourseMarkers,
      advancedWords: guideOptions?.advancedWords,
      inlineStyles: activeDoc?.meta?.inlineStyles?.[paragraphIndex],
      highlightMarks: markMap,
      stripQuotePrefix,
      showMarks,
    });

    return segments.map((seg) => {
      const sent = seg.sentenceHighlight;
      const isSelectedSent = Boolean(
        sent &&
          popup &&
          (popup.activeHighlightId === sent.id || popup.coveringHighlightId === sent.id)
      );
      const innerNodes = seg.tokens.map((tok) => {
        const key = `${tok.start}-${tok.end}`;
        let content: React.ReactNode = tok.text;
        if (tok.italic) content = <em className="italic">{content}</em>;
        if (tok.bold) content = <strong className="font-semibold">{content}</strong>;

        if (!tok.isWord) {
          if (tok.wordHighlight && showMarks) {
            return (
              <span key={key} className="vocab-underline rounded-[2px]">
                {content}
              </span>
            );
          }
          if (tok.guidePhrase) {
            return (
              <span key={key} className="guide-phrase-mark">
                {content}
              </span>
            );
          }
          if (tok.discourseMarker) {
            return (
              <span key={key} className={`guide-discourse-${tok.discourseMarker.kind}`}>
                {content}
              </span>
            );
          }
          return <React.Fragment key={key}>{content}</React.Fragment>;
        }

        const isTapped =
          popup &&
          popup.mode === "word" &&
          popup.paragraphIndex === paragraphIndex &&
          popup.startOffset === tok.start &&
          popup.endOffset === tok.end;

        const exactPosKey = `${paragraphIndex}:${tok.start}:${tok.end}`;
        const isExactLookedUp = showMarks && docExactLookedUpPos.has(exactPosKey);
        const priorContextCount =
          showMarks && tok.cleanWord.length >= 2
            ? lookedUpWordCountMap.get(tok.cleanWord) || 0
            : 0;
        const isLookedUp = isExactLookedUp || priorContextCount > 0;
        const hasVocab = Boolean(tok.wordHighlight && showMarks);
        const matchedCrossVocab =
          !hasVocab && showMarks && tok.cleanWord.length >= 2
            ? getSimpleWordForms(tok.cleanWord)
                .map((f) => vocabByForm.get(f))
                .find((c): c is VocabCard => Boolean(c))
            : undefined;
        const isCrossVocabMastered = Boolean(
          matchedCrossVocab && (matchedCrossVocab.status === "mastered" || matchedCrossVocab.srsStage >= 5)
        );
        const gp = tok.guidePhrase;
        const dm = tok.discourseMarker;
        const aw = tok.advancedWord;

        const classes: string[] = [];
        if (isTapped) {
          classes.push("tap-word-active");
        } else if (hasVocab || (matchedCrossVocab && !isCrossVocabMastered)) {
          classes.push("vocab-underline");
        } else if (gp) {
          classes.push("guide-phrase-mark");
        } else if (dm) {
          classes.push(`guide-discourse-${dm.kind}`);
        } else if (aw) {
          classes.push("guide-advanced-word");
        } else if (isLookedUp || matchedCrossVocab) {
          classes.push("looked-up-word");
        }
        if (tapLookupEnabled) {
          classes.push("tap-word");
        }

        const gpSourceLabel =
          gp?.source === "oxford" ? "牛津词典" : gp?.source === "ai" ? "AI 语境" : "核心词典";

        const resolvedGpMeaning = gp
          ? gp.source === "ai"
            ? gp.meaning
            : resolveContextualGloss(gp.lemma || gp.text, gp.meaning || "", currentPageDomain, text)
          : "";
        const resolvedAwMeaning = aw
          ? resolveContextualGloss(aw.lemma || aw.word, aw.shortMeaning || "", currentPageDomain, text)
          : "";

        const wordTitle = gp
          ? `${gp.text}（${gpSourceLabel}·${phraseKindLabel(gp.kind)}）：${resolvedGpMeaning || gp.meaning} · 点击查词组`
          : dm
          ? `逻辑连接词（${discourseKindLabel(dm.kind)}）：${dm.text}`
          : aw
          ? `超纲词（${aw.lemma}）：${resolvedAwMeaning || aw.shortMeaning} · 点击查词`
          : hasVocab
          ? tok.wordHighlight?.translation
            ? `${tok.text}：${tok.wordHighlight.translation}`
            : `${tok.text}（已在单词本）`
          : matchedCrossVocab
          ? `${matchedCrossVocab.word}：${matchedCrossVocab.meaning || "已在单词本"}${
              matchedCrossVocab.personalNote ? `（备注：${matchedCrossVocab.personalNote}）` : ""
            }${isCrossVocabMastered ? " · 已掌握" : " · 生词复现"}`
          : isExactLookedUp
          ? "已查过 · 点击查看"
          : priorContextCount > 0
          ? `此前在其他语境查过 ${priorContextCount} 次`
          : undefined;

        const isClozeTarget = Boolean(
          clozeRereadMode && (hasVocab || (matchedCrossVocab && !isCrossVocabMastered))
        );
        if (isClozeTarget && !revealedClozeKeys.has(exactPosKey)) {
          const hintMeaning = tok.wordHighlight?.translation || matchedCrossVocab?.meaning || "";
          return (
            <button
              key={key}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setRevealedClozeKeys((prev) => {
                  const next = new Set(prev);
                  next.add(exactPosKey);
                  return next;
                });
              }}
              className="cloze-mask-word"
              title={hintMeaning ? `提示：${hintMeaning}（点击揭示原词）` : "点击揭示原词（挖空重读）"}
            >
              {formatClozeMask(tok.text)}
            </button>
          );
        }
        if (isClozeTarget && revealedClozeKeys.has(exactPosKey)) {
          classes.push("cloze-revealed-word");
        }

        const showGloss = Boolean(
          guideOptions?.showInlineGloss && aw && (resolvedAwMeaning || aw.shortMeaning) && !hasVocab && !matchedCrossVocab
        );

        const wordNode = (
          <span
            key={showGloss ? undefined : key}
            onClick={
              gp && typeof gp.start === "number" && typeof gp.end === "number"
                ? (e) => {
                    const sel = window.getSelection();
                    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
                    e.stopPropagation();
                    selectText(
                      paragraphIndex,
                      text,
                      gp.start!,
                      gp.end!,
                      e.currentTarget.getBoundingClientRect()
                    );
                  }
                : tapLookupEnabled
                ? (e) => handleTapWord(e, paragraphIndex, text, tok.text, tok.start, sent)
                : undefined
            }
            className={classes.join(" ") || undefined}
            title={wordTitle}
          >
            {content}
          </span>
        );

        if (showGloss && aw) {
          return (
            <React.Fragment key={key}>
              {wordNode}
              <span className="guide-inline-gloss">({resolvedAwMeaning || aw.shortMeaning})</span>
            </React.Fragment>
          );
        }
        return wordNode;
      });

      if (!sent) {
        return <React.Fragment key={`${seg.start}-${seg.end}`}>{innerNodes}</React.Fragment>;
      }

      const markVisual = seg.mark
        ? getMarkSpanVisual(seg.mark, basePageColors.bgHex, basePageColors.textHex).style
        : null;
      const spanStyle: React.CSSProperties = {
        ...(markVisual || {}),
        ...(isSelectedSent
          ? { outline: "1.5px solid rgba(0,113,227,0.5)", outlineOffset: "1px" }
          : {}),
      };

      return (
        <React.Fragment key={`${seg.start}-${seg.end}`}>
          <span
            data-hl-id={sent.id}
            onClick={(e) => {
              if (!window.getSelection()?.isCollapsed) return;
              // If user clicked a tappable word inside this sentence, handleTapWord already handled it & stopped propagation.
              e.stopPropagation();
              openSentenceHighlightPopover(e.currentTarget, sent);
            }}
            style={spanStyle}
            className={
              seg.mark
                ? "cursor-pointer"
                : "sentence-underline cursor-pointer rounded-[2px]"
            }
          >
            {innerNodes}
          </span>
          {seg.isEndOfNotedSentence && (
            <button
              type="button"
              data-note-badge={sent.id}
              onClick={(e) => {
                e.stopPropagation();
                openSentenceHighlightPopover(e.currentTarget, sent, { openNote: true });
              }}
              title={`批注：${sent.userNote}`}
              aria-label="查看批注"
              className="inline-flex items-center justify-center align-baseline ml-1 -translate-y-0.5 w-4 h-4 rounded-full bg-[#0071E3]/12 text-[#0071E3] hover:bg-[#0071E3]/22 transition-colors"
            >
              <MessageSquareText className="w-2.5 h-2.5" />
            </button>
          )}
        </React.Fragment>
      );
    });
  };

  const renderDockedLookup = () => {
    if (!popup) {
      return (
        <div
          className={`flex-1 flex items-center justify-center p-6 text-center ${
            isDarkSurface ? "bg-[#242427] text-zinc-400" : "bg-white text-[#6e6e73]"
          }`}
        >
          <div className="max-w-[240px] space-y-2">
            <p className={`text-[13.5px] font-medium ${isDarkSurface ? "text-zinc-200" : "text-[#1d1d1f]"}`}>
              点击词句查看详解
            </p>
            <p className="text-[12px] leading-relaxed">
              点击正文单词、拖拽选句，或点击左侧「标注」，这里会同步显示牛津词典、语境分析、深度讲解与批注。
            </p>
          </div>
        </div>
      );
    }

    const activeHighlight = popup.activeHighlightId
      ? highlights.find((h) => h.id === popup.activeHighlightId)
      : undefined;
    const activeHighlightMark = activeHighlight
      ? activeDoc?.meta?.highlightMarks?.[activeHighlight.id]
      : undefined;
    const coveringHighlight = popup.coveringHighlightId
      ? highlights.find((h) => h.id === popup.coveringHighlightId)
      : undefined;
    const coveringHighlightMark = coveringHighlight
      ? activeDoc?.meta?.highlightMarks?.[coveringHighlight.id]
      : undefined;

    const popupTargetKey = (
      popup.result?.lemma ||
      popup.dictResult?.matchedWord ||
      popup.selectedText
    )
      .trim()
      .toLowerCase();
    const priorLookupCount =
      popup.mode === "word"
        ? lookupHistory.filter(
            (l) =>
              l.selectedText.trim().toLowerCase() === popupTargetKey ||
              (l.lemma && l.lemma.trim().toLowerCase() === popupTargetKey)
          ).length
        : 0;

    return (
      <ReaderPopover
        variant="docked"
        popup={popup}
        popupRef={popupRef}
        isDark={isDarkSurface}
        ts={ts}
        aiReady={aiReady}
        brushStyle={brushStyle}
        brushColor={brushColor}
        activeHighlight={activeHighlight}
        activeHighlightMark={activeHighlightMark}
        coveringHighlight={coveringHighlight}
        coveringHighlightMark={coveringHighlightMark}
        activeOxford={activeOxford}
        onActiveOxfordChange={setActiveOxford}
        popupAlreadyInVocab={popupAlreadyInVocab}
        existingVocabCard={existingVocabCard}
        priorLookupCount={priorLookupCount}
        onOpenWordInVocab={onOpenWordInVocab}
        stopOxfordAudioRef={stopOxfordAudioRef}
        onBeforePlayOxfordAudio={pauseForClip}
        onDraggedChange={(dragged) => {
          popupDraggedRef.current = dragged;
        }}
        onClose={() => {
          clearPopup({ stopAudio: true });
        }}
        onUpdatePopup={setPopup}
        onRunAILookup={runAILookup}
        onRunAIExplain={runAIExplain}
        onSpeakOnce={speakOnce}
        onReadFromHere={(paraIdx, startOff) => {
          play(paraIdx, startOff);
        }}
        onEditSource={(p) => {
          setAction({
            mode: "edit",
            paragraphIndex: p.paragraphIndex,
            startOffset: p.startOffset,
            endOffset: p.endOffset,
            selectedText: p.selectedText,
            contextSentence: p.contextSentence,
          });
        }}
        onApplyMark={applyMarkFromPopover}
        onRememberBrush={rememberBrush}
        onSaveNote={handleSavePopupNote}
        onDeleteHighlight={handleDeleteHighlightWithUndo}
        onSwitchToCoveringSentence={(hl) => {
          const spanEl =
            document.querySelector<HTMLElement>(`[data-hl-id="${hl.id}"]`) ||
            popupRef.current;
          if (spanEl) openSentenceHighlightPopover(spanEl, hl);
        }}
        onSaveAsWord={handleSaveAsWord}
        onSaveAsSentence={handleSaveAsSentence}
        onAskAI={(text) => {
          setRegion(undefined);
          setChatQuote(text);
          dispatchRightPanelTab({ type: "ask-ai" });
          setShowAISidebar(true);
        }}
        onOpenSettings={onOpenSettings}
        onOpenImage={(url, alt) => setLightboxImage({ url, alt })}
        onJumpToSource={onJumpToSource}
      />
    );
  };

  const renderCompanion = (mobile = false) => (
    <AICompanionSidebar
      activeDoc={activeDoc!}
      chatMessages={chatMessages}
      settings={settings}
      customSkills={customSkills}
      focusParagraphIndex={scrollParaIdx}
      pdfPage={viewingPdf ? pdfPage : undefined}
      highlights={docHighlights}
      chatQuote={chatQuote}
      region={region}
      onClearQuote={() => { setChatQuote(null); setRegion(undefined); }}
      onReplaceChat={onAppendChat}
      onSaveSingleMessageAsNote={onSaveSingleMessageAsNote}
      onApplyAISummary={onApplyAISummary}
      onAddCustomSkill={onAddCustomSkill}
      onDeleteCustomSkill={onDeleteCustomSkill}
      onOpenSettings={onOpenSettings}
      onNotify={showToast}
      onCloseMobile={mobile ? () => setShowAISidebar(false) : undefined}
      showChatActions={rightPanelTab === "companion"}
      headerTabs={
        <div className="apple-segmented">
          <button
            type="button"
            data-active={rightPanelTab === "lookup"}
            onClick={() => dispatchRightPanelTab({ type: "switch-tab", tab: "lookup" })}
          >
            词句
          </button>
          {isPdf && <button data-active={rightPanelTab === "guide"} onClick={() => openGuide()}>讲解</button>}
          <button
            type="button"
            data-active={rightPanelTab === "companion"}
            onClick={() => dispatchRightPanelTab({ type: "switch-tab", tab: "companion" })}
          >
            伴读
          </button>
        </div>
      }
      altContent={rightPanelTab === "lookup" ? renderDockedLookup() : pdfGuide ? renderPdfGuide() : undefined}
    />
  );

  const relatedDocs = useMemo(
    () =>
      activeDoc
        ? findRelatedDocuments({
            activeDoc,
            documents,
            highlights,
            concepts: concepts || [],
            limit: 3,
          })
        : [],
    [activeDoc, documents, highlights, concepts]
  );

  const readingMetrics = useMemo(
    () =>
      activeDoc
        ? estimateReadingMetrics(activeDoc.paragraphs, activeDoc.meta?.wordCount)
        : null,
    [activeDoc]
  );

  if (!activeDoc) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#F5F5F7] p-6">
        <div className="apple-surface p-8 max-w-sm w-full text-center space-y-3">
          <BookOpen className="w-7 h-7 text-[#c7c7cc] mx-auto" />
          <p className="text-[15px] font-medium text-[#1d1d1f]">选择一篇文章开始阅读</p>
          <p className="text-[12.5px] text-[#6e6e73]">文库中有文章、PDF 或 Markdown 可以导入。</p>
          <button onClick={() => onNavigateTab("library")} className="apple-btn-primary mt-2">
            打开文库
          </button>
        </div>
      </div>
    );
  }

  const ts = activeCustomPalette ? CUSTOM_PAGE_TS : THEME_STYLES[theme];
  const tocL1Count = tocItems.filter((i) => i.level === 1).length;


  const jumpToTocItem = (entry: TocItem) => {
    if (viewingPdf) {
      setPdfTarget({ page: entry.pageStart ?? sourcePage(activeDoc, entry.paragraphIndex), index: entry.paragraphIndex });
      setMobileTocOpen(false);
      return;
    }
    revealPage(entry.paragraphIndex);
    setScrollParaIdx(entry.paragraphIndex);
    setFlashedPara(entry.paragraphIndex);
    setTimeout(() => {
      setFlashedPara((cur) => (cur === entry.paragraphIndex ? null : cur));
    }, 1800);

    if (tocAnimCancelRef.current) tocAnimCancelRef.current();

    const tryScroll = (attempt: number) => {
      const el = document.getElementById(`para-${entry.paragraphIndex}`);
      if (!el) {
        if (attempt < 6) setTimeout(() => tryScroll(attempt + 1), 100);
        return;
      }
      const container = scrollContainerRef.current;
      if (!container) {
        el.scrollIntoView({ behavior: "auto", block: "start" });
        return;
      }

      // Self-managed per-frame scroll immune to native smooth-scroll cancellation
      // from lazy images / banner collapse. Yields immediately to wheel/touch input.
      let rafId = 0;
      const startedAt = performance.now();
      let stopped = false;

      const cleanup = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(rafId);
        container.removeEventListener("wheel", onUserInterrupt);
        container.removeEventListener("touchstart", onUserInterrupt);
        tocAnimCancelRef.current = null;
      };
      const onUserInterrupt = () => cleanup();
      tocAnimCancelRef.current = cleanup;
      container.addEventListener("wheel", onUserInterrupt, { passive: true });
      container.addEventListener("touchstart", onUserInterrupt, { passive: true });

      const step = (now: number) => {
        if (stopped) return;
        const targetNode = document.getElementById(`para-${entry.paragraphIndex}`) || el;
        const cRect = container.getBoundingClientRect();
        const finalTop = Math.max(
          0,
          targetNode.getBoundingClientRect().top - cRect.top + container.scrollTop - 24
        );
        const diff = finalTop - container.scrollTop;
        if (Math.abs(diff) <= 1.5 || now - startedAt > 1100) {
          container.scrollTop = finalTop;
          cleanup();
          computeScrollPosition();
          return;
        }
        container.scrollTop += diff * 0.28;
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    };
    tryScroll(0);

    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileTocOpen(false);
    }
  };

  const LIGHT_SIDEBAR_SURFACE = {
    border: "border-black/[0.06]",
    bg: "bg-white",
    title: "text-[#1d1d1f]",
    muted: "text-[#6e6e73]",
  };

  const renderMarksSidebar = (surface: {
    border: string;
    bg: string;
    title: string;
    muted: string;
  }) => {
    const marksMap = activeDoc?.meta?.highlightMarks || {};
    const ordered = [...docSentences].sort(
      (a, b) => a.paragraphIndex - b.paragraphIndex || a.startOffset - b.startOffset
    );
    const q = markQuery.trim().toLowerCase();
    const filtered = ordered.filter((hl) => {
      if (commentsOnly && !hl.userNote?.trim()) return false;
      const mark = marksMap[hl.id];
      if (markColorFilter) {
        const effectiveColor = (mark?.color || "#0a84ff").toLowerCase();
        if (effectiveColor !== markColorFilter.toLowerCase()) return false;
      }
      if (q) {
        const hay = `${hl.selectedText}\n${hl.userNote || ""}\n${hl.translation || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return (
      <div className="flex-1 flex flex-col min-h-0">
        <div className={`px-3 pt-2.5 pb-2 space-y-2 border-b ${surface.border}`}>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => { setMarkColorFilter(null); setCommentsOnly(false); }}
              className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium transition-colors ${
                markColorFilter === null && !commentsOnly
                  ? isDarkSurface
                    ? "bg-white text-[#1d1d1f]"
                    : "bg-[#1d1d1f] text-white"
                  : `${surface.muted} hover:bg-current/[0.07]`
              }`}
            >
              全部
            </button>
            <button
              aria-pressed={commentsOnly}
              onClick={() => {
                setCommentsOnly((v) => !v);
                setMarkColorFilter(null);
              }}
              className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium transition-colors ${
                commentsOnly
                  ? isDarkSurface
                    ? "bg-white text-[#1d1d1f]"
                    : "bg-[#1d1d1f] text-white"
                  : `${surface.muted} hover:bg-current/[0.07]`
              }`}
            >
              批注 {ordered.filter((h) => h.userNote?.trim()).length}
            </button>
            {MARK_COLORS.map((c) => {
              const active = (markColorFilter || "").toLowerCase() === c.color;
              return (
                <button
                  key={c.key}
                  onClick={() => {
                    setCommentsOnly(false);
                    setMarkColorFilter(active ? null : c.color);
                  }}
                  title={`只看${c.label}划线`}
                  aria-label={`按${c.label}筛选`}
                  aria-pressed={active}
                  style={{ backgroundColor: c.color }}
                  className={`w-4 h-4 rounded-full border border-black/10 transition-transform ${
                    active ? "ring-2 ring-[#0071E3]/50 ring-offset-1 scale-110" : "hover:scale-110"
                  }`}
                />
              );
            })}
          </div>
          <input
            value={markQuery}
            onChange={(e) => setMarkQuery(e.target.value)}
            placeholder="搜索划线或批注…"
            className={`w-full px-2.5 py-1.5 rounded-lg text-[13px] outline-none border ${surface.border} ${surface.bg} ${surface.title} placeholder:text-current placeholder:opacity-45 focus:border-[#0071E3]`}
          />
        </div>

        <div className={`px-3 py-2 text-[12px] ${surface.muted}`}>
          {markColorFilter || commentsOnly || q
            ? `显示 ${filtered.length} / ${ordered.length} 条标注`
            : ordered.length > 0
            ? `共 ${ordered.length} 条标注（含划线与收藏句）`
            : ""}
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-1.5">
          {filtered.length === 0 ? (
            <div className={`py-8 px-3 text-center space-y-1.5`}>
              <div className={`text-[13.5px] font-medium ${surface.title}`}>
                {ordered.length === 0 ? "还没有划线标注" : "没有匹配的划线"}
              </div>
              <p className={`text-[12.5px] leading-relaxed ${surface.muted}`}>
                {ordered.length === 0
                  ? "选中正文任意词句，在右侧「词句」面板顶部即可划线标色或写批注。"
                  : "换个筛选条件或清空搜索词试试。"}
              </p>
            </div>
          ) : (
            filtered.map((hl) => {
              const mark = marksMap[hl.id];
              const dotColor = mark?.color || "#60a5fa";
              const isCurrent = popup?.activeHighlightId === hl.id;
              return (
                <div
                  key={hl.id}
                  className={`rounded-xl border px-2.5 py-2 transition-colors cursor-pointer ${
                    isCurrent
                      ? "border-[#0071E3]/40 bg-[#0071E3]/[0.06]"
                      : `${surface.border} hover:bg-current/[0.06]`
                  }`}
                  onClick={() => {
                    jumpToHighlightAndOpenPopover(hl);
                    if (typeof window !== "undefined" && window.innerWidth < 1024) {
                      setMobileTocOpen(false);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") jumpToHighlightAndOpenPopover(hl);
                  }}
                  title="点击跳转到原文并查看/编辑"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className={`inline-flex items-center gap-1.5 text-[11.5px] font-medium ${surface.muted}`}>
                      <span
                        style={{ backgroundColor: dotColor }}
                        className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                      />
                      {mark ? `${markStyleLabel(mark.style)} · ${markColorLabel(mark.color)}` : "收藏句子"}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteHighlightWithUndo(hl);
                      }}
                      className={`p-1 rounded-md transition-colors active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${surface.muted} ${isDarkSurface ? "hover:text-[#FF453A] hover:bg-[#FF453A]/12" : "hover:text-[#D70015] hover:bg-[#FF3B30]/10"}`}
                      title="删除标注（可撤销）"
                      aria-label="删除这条标注"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className={`text-[13.5px] leading-[1.55] line-clamp-3 font-serif-reading ${surface.title}`}>
                    {hl.selectedText}
                  </p>
                  {hl.userNote && (
                    <p className={`mt-1 text-[12.5px] leading-snug line-clamp-2 ${surface.muted}`}>
                      批注：{hl.userNote}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const renderTocBody = (surface: {
    border: string;
    bg: string;
    title: string;
    muted: string;
  }) =>
    tocItems.length < 2 ? (
      <div className={`flex-1 flex items-center justify-center px-4 text-center text-[13px] ${surface.muted}`}>
        本文暂无章节标题
      </div>
    ) : (
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
        {tocItems.map((entry) => {
          if (entry.level === 2) {
            const parentPara = tocParentByPara.get(entry.paragraphIndex);
            if (typeof parentPara === "number" && parentPara >= 0 && !isTocChapterExpanded(parentPara)) {
              return null;
            }
          }
          const isActive = entry.paragraphIndex === activeTocPara;
          const isParentOfActive =
            entry.level === 1 &&
            entry.paragraphIndex === activeTocL1Para &&
            activeTocPara !== entry.paragraphIndex;
          const pageHint =
            typeof entry.pageStart === "number"
              ? entry.pageEnd && entry.pageEnd !== entry.pageStart
                ? `（第 ${entry.pageStart}–${entry.pageEnd} 页）`
                : `（第 ${entry.pageStart} 页）`
              : "";
          const rangeOnly = pageHint && entry.title.endsWith(pageHint);
          const label = rangeOnly
            ? `PDF ${pageHint.slice(1, -1)} · 阅读第 ${pageForParagraph(starts, entry.paragraphIndex) + 1} 页`
            : entry.title;
          return (
            <div
              key={`${entry.paragraphIndex}-${entry.title}`}
              className={`flex items-start rounded-lg transition-colors ${
                isActive
                  ? "bg-[#0071E3]/10 text-[#0071E3]"
                  : isParentOfActive
                  ? `bg-black/[0.035] ${surface.title}`
                  : `${surface.title} hover:bg-current/[0.06]`
              }`}
            >
              <button
                onClick={() => jumpToTocItem(entry)}
                title={rangeOnly ? entry.title : `${entry.title}${pageHint}`}
                aria-current={isActive ? "location" : undefined}
                className={`flex-1 min-w-0 text-left leading-[1.5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded-lg ${
                  entry.level === 1
                    ? `px-2.5 py-2 text-[13.5px] ${isActive ? "font-semibold" : "font-medium"}`
                    : `pl-5 pr-2 py-1.5 text-[13px] ${surface.muted} ${isActive ? "!text-[#0071E3] font-medium" : ""}`
                }`}
              >
                <span className="line-clamp-2">{label}</span>
              </button>
              {entry.level === 1 && hasChildrenByPara.has(entry.paragraphIndex) && (
                <button
                  onClick={() =>
                    setTocToggleOverrides((prev) => ({
                      ...prev,
                      [entry.paragraphIndex]: !isTocChapterExpanded(entry.paragraphIndex),
                    }))
                  }
                  aria-label={`${isTocChapterExpanded(entry.paragraphIndex) ? "收起" : "展开"}章节小节：${entry.title}`}
                  className={`p-1.5 mt-1 mr-1 rounded ${surface.muted} hover:bg-current/[0.07] shrink-0`}
                >
                  {isTocChapterExpanded(entry.paragraphIndex) ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
          );
        })}
      </nav>
    );

  const renderMobileTocDrawer = () => (
    <aside
      aria-label="目录与标注面板"
      className={`flex flex-col fixed top-0 bottom-0 left-0 z-40 w-[280px] max-w-[84vw] border-r shadow-2xl ${ts.border} ${ts.bg}`}
    >
      <div
        className={`h-[52px] shrink-0 px-3 border-b ${ts.border} flex items-center justify-between gap-2`}
      >
        <div className="apple-segmented flex-1 min-w-0">
          <button
            className="flex-1"
            data-active={mobileLeftTab === "toc"}
            onClick={() => setMobileLeftTab("toc")}
          >
            目录
          </button>
          <button
            className="flex-1"
            data-active={mobileLeftTab === "marks"}
            onClick={() => setMobileLeftTab("marks")}
          >
            标注{docSentences.length > 0 ? ` ${docSentences.length}` : ""}
          </button>
        </div>
        <button
          onClick={() => setMobileTocOpen(false)}
          className={`p-1 rounded-md ${ts.muted} hover:bg-current/[0.07] shrink-0`}
          aria-label="收起侧边栏"
          title="收起"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {mobileLeftTab === "marks" ? renderMarksSidebar(ts) : renderTocBody(ts)}
    </aside>
  );
  const recordPosition = (index: number) => {
    lastReportedScrollRef.current = null;
    revealPage(index);
    setScrollParaIdx(index);
    const pct = Math.min(99, Math.round(index * 100 / activeDoc.paragraphs.length));
    setScrollPct(pct);
    onUpdateReadingProgress(activeDoc.id, {
      paragraphIndex: index, scrollPercent: pct, totalParagraphs: activeDoc.paragraphs.length,
    });
  };
  const turnPage = (next: number) => {
    if (next === page || starts[next] === undefined) return;
    tocAnimCancelRef.current?.();
    recordPosition(starts[next]);
  };
  const guide = activeDoc.studyGuide;
  const translations = guide?.paragraphTranslations || {};
  const renderAnnotations = (idx: number, para: string, mergedGuide: ReturnType<typeof mergeParagraphGuideAnnotations>, paraDiscourseMarkers?: ReturnType<typeof scanDiscourseMarkers>) => (
    <GuideAnnotationBlock
      compact={isPdf}
      key={`${activeDoc.id}:${idx}:${guide?.guideStyle || ""}`}
      paragraphIndex={idx}
      paragraphText={para}
      phrases={mergedGuide.phrases}
      structures={mergedGuide.structures}
      discourseMarkers={paraDiscourseMarkers}
      discourseRole={mergedGuide.discourseRole}
      subtext={mergedGuide.subtext}
      references={mergedGuide.references}
      nuancedWords={mergedGuide.nuancedWords}
      quiz={mergedGuide.quiz}
      showDiscourseMap={showDiscourseMap}
      showChunking={showChunking}
      quizFirstMode={quizFirstMode}
      quizAnswered={Boolean(revealedQuizParas[idx])}
      aiReady={aiReady}
      generatingParagraph={generatingParaIdx === idx}
      isDarkSurface={isDarkSurface}
      savedWordSet={savedWordSet}
      savedSentenceSet={savedSentenceSet}
      onLookupPhrase={(p, e) => {
        const span =
          typeof p.start === "number" && typeof p.end === "number" && p.end > p.start
            ? { start: p.start, end: p.end }
            : findPhraseSpanInParagraph(para, p.text);
        if (span) {
          selectText(
            idx,
            para,
            span.start,
            span.end,
            e?.currentTarget
              ? (e.currentTarget as HTMLElement).getBoundingClientRect()
              : new DOMRect(window.innerWidth / 2, 160, 0, 0)
          );
        }
      }}
      onSavePhrase={(p) => saveGuidePhraseToVocab(idx, para, p)}
      onSaveNuancedWord={(nw) => saveGuideNuancedWordToVocab(idx, para, nw)}
      onSaveStructureSentence={(sentence, note) => {
        const span = findPhraseSpanInParagraph(para, sentence);
        onCreateStyledHighlight(
          {
            documentId: activeDoc.id,
            selectedText: span ? span.exactText : sentence,
            contextSentence: span ? span.exactText : sentence,
            paragraphIndex: idx,
            startOffset: span ? span.start : 0,
            endOffset: span ? span.end : Math.min(para.length, sentence.length),
            grammarNote: note,
          },
          null
        );
        if (!showMarks) updateShowMarks(true);
        showToast("已收藏句式到句子本");
      }}
      onGenerateParagraphGuide={isPdf ? undefined : handleGenerateParagraphGuide}
      onQuizAnswered={(pIdx) =>
        setRevealedQuizParas((prev) => ({ ...prev, [pIdx]: true }))
      }
      onCheckImitation={async (payload) => {
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "check-imitation",
            ...payload,
            settings,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "仿写点评失败");
        return {
          score: Number(data.score) || 7,
          isNatural: Boolean(data.isNatural),
          feedback: String(data.feedback || ""),
          polished: String(data.polished || payload.userSentence),
        };
      }}
    />
  );

  const guideIndex = !pdfGuide ? -1 : viewingPdf
    ? (pdfPage?.indices.includes(scrollParaIdx) ? scrollParaIdx : pdfPage?.indices[0] ?? -1)
    : activeDoc.paragraphs.findIndex((p, i) => i >= scrollParaIdx && isGuideParagraph(p));
  const renderPdfGuide = () => {
    const idx = guideIndex;
    const para = activeDoc.paragraphs[idx];
    if (!para) return <p className="p-5 text-sm">本页没有可精读的段落。请用「框选讲解」选择公式或图片。</p>;
    const annotation = guide?.paragraphAnnotations?.[idx];
    const merged = mergeParagraphGuideAnnotations(para, currentDictPhrases[idx], annotation, { includeRuleStructures: true });
    const markers = showDiscourseMap ? scanDiscourseMarkers(para) : undefined;
    const move = (step: number) => {
      for (let i = idx + step; i >= 0 && i < activeDoc.paragraphs.length; i += step) {
        if (!isGuideParagraph(activeDoc.paragraphs[i])) continue;
        if (viewingPdf) setPdfTarget({ page: sourcePage(activeDoc, i), index: i });
        else {
          recordPosition(i);
          requestAnimationFrame(() => document.getElementById("para-" + i)?.scrollIntoView({ block: "center" }));
        }
        return;
      }
      showToast(step > 0 ? "已到最后一段" : "已到第一段");
    };
    return <section key={idx} aria-label="段落精读" className="overflow-y-auto p-4 space-y-4 text-[13px] leading-relaxed break-words" data-blur-chinese={blurChinese || undefined}>
      <div className="flex items-center gap-3 text-xs">
        <strong className="mr-auto">第 {viewingPdf ? pdfPage?.number : sourcePage(activeDoc, idx)} 页 · 第 {idx + 1} 段</strong>
        <button onClick={() => move(-1)}>上一段</button><button onClick={() => move(1)}>下一段</button>
      </div>
      <div className="flex items-center gap-3">
        <button className="apple-btn-primary" disabled={generatingParaIdx !== null || generatingGuide} onClick={() => handleGenerateParagraphGuide(idx)}>
          {generatingParaIdx === idx ? "精讲中…" : annotation ? "重新精讲" : "AI 精讲本段"}
        </button>
        <button className="text-[#0071E3]" onClick={() => { setChatQuote(para); dispatchRightPanelTab({ type: "ask-ai" }); }}>追问伴读</button>
      </div>
      {guideError && <p role="alert">{guideError}</p>}
      <details className="text-xs">
        <summary className="cursor-pointer opacity-70">精读设置 · {guideStyleLabel(guideStyle)} · 导读与思考题</summary>
        <div className="grid grid-cols-2 gap-3 py-3">
          <select aria-label="讲解视角" value={guideStyle} onChange={e => updateGuideStyle(e.target.value as GuideStyle)}>
            {(["intensive","skim","writing"] as GuideStyle[]).map(st => <option key={st} value={st}>{guideStyleLabel(st)}</option>)}
          </select>
          <select aria-label="词汇等级" value={guideVocabLevel} onChange={e => updateGuideVocabLevel(e.target.value as GuideVocabLevel)}>
            {(["off","cet4","cet6","ielts","gre","collins2"] as GuideVocabLevel[]).map(l => <option key={l} value={l}>{guideVocabLevelLabel(l)}</option>)}
          </select>
          <label><input type="checkbox" checked={showGuideAnnotations} onChange={() => updateShowGuideAnnotations(!showGuideAnnotations)} /> 词句标注</label>
          <label><input type="checkbox" checked={showChunking} onChange={() => updateShowChunking(!showChunking)} /> 意群断句</label>
          <label><input type="checkbox" checked={showDiscourseMap} onChange={() => updateShowDiscourseMap(!showDiscourseMap)} /> 逻辑标记</label>
          <label><input type="checkbox" checked={showInlineGloss} onChange={() => updateShowInlineGloss(!showInlineGloss)} /> 行间释义</label>
          <label><input type="checkbox" checked={quizFirstMode} onChange={() => updateQuizFirstMode(!quizFirstMode)} /> 先猜后讲</label>
          <label><input type="checkbox" checked={blurChinese} onChange={() => updateBlurChinese(!blurChinese)} /> 隐藏译文</label>
          <label><input type="checkbox" checked={clozeRereadMode} onChange={() => { setClozeRereadMode(!clozeRereadMode); setRevealedClozeKeys(new Set()); }} /> 挖空重读</label>
        </div>
        <button className="text-[#0071E3]" disabled={generatingGuide || generatingParaIdx !== null} onClick={handleGenerateStudyGuide}>
          {guideProgress ? `生成中 ${guideProgress.batch}/${guideProgress.totalBatches}` : "生成导读与批量精讲（最多 24 段）"}
        </button>
        {preReadWarmupItems.length > 0 && <details className="my-3">
          <summary className="cursor-pointer">读前热身 · {preReadWarmupItems.length} 个词块</summary>
          {preReadWarmupItems.map(item => <div key={item.kind + item.key} className="py-2 border-b border-current/10">
            <button onClick={() => speakOnce(item.label)} className="font-medium">{item.label} ♫</button>
            <button className="float-right text-[#0071E3]" onClick={() => {
              if (item.kind === "phrase" && item.phrase) saveGuidePhraseToVocab(item.paragraphIndex, item.paragraphText, item.phrase);
              if (item.kind === "word" && item.word) saveGuideAdvancedWordToVocab(item.paragraphIndex, item.paragraphText, item.word);
            }}>加入词本</button>
            <p>{item.meaning}</p>
          </div>)}
        </details>}
        <p className="my-2">{guide?.intro || activeDoc.summary}</p>
        {guide?.questions?.map((q,i) => <details key={i}><summary>{q.question}</summary>{q.hint}</details>)}
      </details>
      <details key={translations[idx] ? "translated" : "original"} open={!translations[idx] || clozeRereadMode}>
        <summary className="cursor-pointer text-xs opacity-70">原句与词组</summary>
        <div className="font-serif-reading text-[15px] leading-6 border-l-2 border-[#0071E3]/60 pl-3 mt-2">
          {renderHighlightedParagraph(para, idx, false, showGuideAnnotations ? merged.phrases : [], {
            discourseMarkers: markers, advancedWords: guideVocabLevel === "off" ? [] : currentDictAdvanced[idx], showInlineGloss,
          })}
        </div>
      </details>
      {showChunking && <p>{formatChunkedSentence(para)}</p>}
      {translations[idx] && !(showGuideAnnotations && quizFirstMode && merged.quiz && !revealedQuizParas[idx]) && <p tabIndex={0} className={blurChinese ? "blur-spoiler" : ""}>{translations[idx]}</p>}
      {showGuideAnnotations && renderAnnotations(idx, para, merged, markers)}
    </section>;
  };

  const lineHeightClass =
    lineSpacing === "compact"
      ? "leading-[1.62]"
      : lineSpacing === "relaxed"
      ? "leading-[2.05]"
      : "leading-[1.82]";

  const fontClass =
    fontSize === "sm"
      ? `text-[clamp(16px,1.12vw,18px)] ${lineHeightClass}`
      : fontSize === "lg"
      ? `text-[clamp(20px,1.52vw,25px)] ${lineHeightClass}`
      : fontSize === "xl"
      ? `text-[clamp(22px,1.72vw,28px)] ${lineHeightClass}`
      : `text-[clamp(18px,1.32vw,22.5px)] ${lineHeightClass}`;

  const audioIndex = status === "idle" ? scrollParaIdx : playingParaIdx;
  const previousAudio = readableIndex(activeDoc.paragraphs, audioIndex - 1, -1);
  const nextAudio = readableIndex(activeDoc.paragraphs, audioIndex + 1, 1);
  const progressPct = Math.max(0, Math.min(100, Math.round(scrollPct)));
  const remainingMinutes =
    readingMetrics && readingMetrics.wordCount > 0 && progressPct < 100
      ? Math.max(1, Math.round((readingMetrics.estimatedMinutes * (100 - progressPct)) / 100))
      : 0;

  const readSeconds = readingProgress ? Math.max(0, Math.round(readingProgress.totalReadingSeconds)) : 0;
  const readTimeLabel =
    readSeconds >= 60 ? `${Math.round(readSeconds / 60)} 分钟` : `${readSeconds} 秒`;

  const existingVocabCard = popup
    ? vocabByLemma.get(
        resolvePopupSaveTarget(
          popup,
          activeOxford?.word || popup.dictResult?.matchedWord
        ).lemma
      )
    : undefined;
  const popupAlreadyInVocab = Boolean(existingVocabCard);

  return (
    <div
      data-dark={isDarkSurface}
      className={`flex-1 flex h-full overflow-hidden relative ${ts.bg}${activeCustomPalette ? " lexi-custom-paper" : " transition-colors"}`}
      style={activeCustomPalette ? { ...pageCssVars, backgroundColor: activeCustomPalette.hex } : undefined}
    >
      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="apple-toast fixed top-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 flex items-center gap-2"
        >
          <Check className="w-3.5 h-3.5 text-[#64D2FF]" />
          {toast}
        </div>
      )}

      {/* Unified Desktop Left Sidebar: single column combining [导航 | 目录 | 标注] */}
      {renderUnifiedLeftSidebar?.({
        headerTabs: (
          <div className="apple-segmented w-full !grid grid-cols-3">
            <button
              type="button"
              data-active={leftPanelTab === "nav"}
              onClick={() => setLeftPanelTab("nav")}
              className="justify-center !px-1.5 !text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
            >
              导航
            </button>
            <button
              type="button"
              data-active={leftPanelTab === "toc"}
              onClick={() => setLeftPanelTab("toc")}
              className="justify-center !px-1.5 !text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
            >
              目录
            </button>
            <button
              type="button"
              data-active={leftPanelTab === "marks"}
              onClick={() => setLeftPanelTab("marks")}
              className="justify-center !px-1.5 !text-[13px] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
            >
              标注{docSentences.length > 0 ? ` ${docSentences.length}` : ""}
            </button>
          </div>
        ),
        altContent:
          leftPanelTab === "toc"
            ? renderTocBody(LIGHT_SIDEBAR_SURFACE)
            : leftPanelTab === "marks"
            ? renderMarksSidebar(LIGHT_SIDEBAR_SURFACE)
            : undefined,
      })}

      {/* Mobile / Tablet (< lg) slide-over TOC & Marks Drawer */}
      {mobileTocOpen && (tocItems.length >= 2 || mobileLeftTab === "marks") && (
        <div className="lg:hidden">
          <div
            className="fixed inset-0 bg-black/20 z-30"
            onClick={() => setMobileTocOpen(false)}
            aria-hidden="true"
          />
          {renderMobileTocDrawer()}
        </div>
      )}

      {/* Main Editorial Reading Column */}
      <div className={`flex-1 min-w-0 flex flex-col h-full overflow-hidden ${ts.bg} relative`}>
        {/* Top Bar: Apple toolbar (aligned to 52px with sidebar brand & companion header) */}
        <header
          className={`@container h-[52px] relative shrink-0 border-b ${ts.border} px-2 sm:px-4 flex items-center justify-between gap-2 ${ts.headerBg} ${
            showReaderTools ? "z-40" : "z-20"
          }`}
        >
          <div className={`flex items-center gap-1 min-w-0 flex-1 @[600px]:pr-4 ${isPdf ? "@max-[460px]:!flex-auto" : ""}`}>
            {onOpenMobileNav && (
              <button
                onClick={onOpenMobileNav}
                className={`p-1.5 rounded-lg ${ts.muted} hover:bg-current/[0.07] lg:hidden shrink-0`}
                title="打开导航"
                aria-label="打开导航"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            {leftSidebarCollapsed && onToggleLeftSidebar && (
              <button
                onClick={onToggleLeftSidebar}
                className={`p-1.5 rounded-lg ${ts.muted} hover:bg-current/[0.07] shrink-0 hidden lg:inline-flex`}
                title="展开侧边栏 (⌘\)"
                aria-label="展开侧边栏"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab("home")}
              className={`h-8 px-2 rounded-lg items-center gap-1 text-[12px] font-medium ${ts.muted} hover:bg-current/[0.07] shrink-0 ${
                leftSidebarCollapsed ? "inline-flex" : "inline-flex lg:hidden"
              }`}
              title="返回主页"
              aria-label="返回主页"
            >
              <Home className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">主页</span>
            </button>

            <select
              value={activeDoc.id}
              onChange={(e) => { onSelectDoc(e.target.value); setShowReaderTools(false); }}
              className={`apple-select text-[13px] font-medium rounded-lg !pl-2.5 !pr-7 py-1.5 h-8 flex-1 max-w-[380px] min-w-0 truncate focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 border ${
                activeCustomPalette
                  ? `${ts.title} bg-transparent border-[var(--lexi-page-border)]`
                  : isDarkSurface
                    ? "text-zinc-200 bg-white/[0.06] border-white/10 hover:bg-white/[0.1]"
                    : "text-[#1d1d1f] bg-transparent hover:bg-black/[0.045] border-transparent"
              }`}
              aria-label="切换文章"
            >
              {documents.map((d) => (
                <option className="bg-white text-zinc-900" key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              title="全文搜索当前文章 / 整本 PDF (/)"
              aria-label="全文搜索"
              aria-pressed={docSearchOpen}
              onClick={() => {
                setShowReaderTools(false);
                setDocSearchOpen((v) => {
                  const next = !v;
                  if (next) setTimeout(() => docSearchInputRef.current?.focus(), 20);
                  return next;
                });
              }}
              className={`shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                docSearchOpen
                  ? "bg-[#0071E3]/10 text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/[0.07]`
              }`}
            >
              <Search size={15} />
            </button>

            {tocItems.length >= 2 && (
              <button
                onClick={() => handleToggleReaderLeftTab("toc")}
                aria-label="章节目录"
                aria-pressed={(!leftSidebarCollapsed && leftPanelTab === "toc") || (mobileTocOpen && mobileLeftTab === "toc")}
                title="章节目录"
                className={`h-8 px-2 rounded-lg items-center gap-1 text-[12px] font-medium shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${ts.muted} hover:bg-current/[0.07] ${
                  renderUnifiedLeftSidebar && !leftSidebarCollapsed ? "hidden" : "hidden sm:inline-flex"
                } ${
                  !leftSidebarCollapsed && leftPanelTab === "toc"
                    ? "lg:!bg-[#0071E3]/10 lg:!text-[#0071E3]"
                    : ""
                } ${
                  mobileTocOpen && mobileLeftTab === "toc"
                    ? "max-lg:!bg-[#0071E3]/10 max-lg:!text-[#0071E3]"
                    : ""
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            )}

            <div data-reader-tools className="relative shrink-0">
              <button
                type="button"
                title="更多阅读工具"
                aria-label="更多阅读工具"
                aria-expanded={showReaderTools}
                onClick={() => {
                  const next = !showReaderTools;
                  if (next) {
                    setShowAppearanceMenu(false);
                    setShowGuideOptions(false);
                    clearPopup();
                  }
                  setShowReaderTools(next);
                }}
                className={`relative flex items-center justify-center w-8 h-8 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                  showReaderTools
                    ? "bg-[#0071E3]/10 text-[#0071E3]"
                    : `${ts.muted} hover:bg-current/[0.07]`
                }`}
              >
                <Ellipsis size={17} />
                {focusMode && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#0071E3]"
                  />
                )}
              </button>

              {showReaderTools && (
                <div
                  role="menu"
                  aria-label="更多阅读工具"
                  onClick={(e) => {
                    if ((e.target as Element).closest("button, a")) setShowReaderTools(false);
                  }}
                  className={`absolute left-0 top-10 w-56 rounded-2xl p-1.5 z-50 space-y-0.5 ${
                    isDarkSurface
                      ? "bg-[#242427] text-zinc-100 border border-white/10 shadow-2xl"
                      : "apple-popover"
                  }`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    aria-pressed={focusMode}
                    onClick={() => {
                      const next = !focusMode;
                      updateFocusMode(next);
                      showToast(next ? "已开启专注逐段模式 (F)" : "已关闭专注模式");
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] transition-colors ${
                      focusMode
                        ? isDarkSurface
                          ? "bg-[#64D2FF]/15 text-[#64D2FF] font-medium"
                          : "bg-[#0071E3]/10 text-[#0071E3] font-medium"
                        : "hover:bg-current/[0.07]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Focus size={15} className="opacity-75" />
                      <span>专注逐段模式</span>
                    </span>
                    <kbd className="text-[11px] opacity-55 font-sans">F</kbd>
                  </button>

                  {tocItems.length >= 2 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleToggleReaderLeftTab("toc")}
                      className="w-full sm:hidden flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <List size={15} className="opacity-75" />
                        <span>章节目录</span>
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleToggleReaderLeftTab("marks")}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors ${
                      renderUnifiedLeftSidebar && !leftSidebarCollapsed ? "lg:hidden" : ""
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <MarkStyleGlyph style="highlight" className="w-4 h-4 opacity-75" />
                      <span>划线与批注</span>
                    </span>
                    {docSentences.length > 0 && (
                      <span className="text-[11px] tabular-nums opacity-55">{docSentences.length}</span>
                    )}
                  </button>

                  <div className={`my-1 border-t ${ts.border}`} />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const md = exportArticleToObsidianMarkdown({
                        doc: activeDoc,
                        highlights,
                        vocabCards,
                        cornellNote,
                        concepts,
                        guideAnnotations: buildMergedGuideAnnotationsForExport(),
                      });
                      downloadTextFile(buildObsidianFilename(activeDoc.title), md);
                      showToast("已导出 Obsidian Markdown 笔记（含讲解拆解）");
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors"
                  >
                    <Download size={15} className="opacity-75" />
                    <span>导出 Obsidian 笔记</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const html = exportArticleToPrintableHtml({
                        doc: activeDoc,
                        highlights,
                        vocabCards,
                        cornellNote,
                        concepts,
                        translations,
                        guideAnnotations: buildMergedGuideAnnotationsForExport(),
                      });
                      if (!openPrintableHtmlWindow(html)) {
                        downloadTextFile(
                          buildObsidianFilename(activeDoc.title).replace(/\.md$/i, ".html"),
                          html,
                          "text/html;charset=utf-8"
                        );
                        showToast("浏览器拦截了打印窗口，已下载精读讲义 HTML");
                      }
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors"
                  >
                    <Printer size={15} className="opacity-75" />
                    <span>打印精读讲义 (PDF)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setAction({ mode: "history" })}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors"
                  >
                    <History size={15} className="opacity-75" />
                    <span>版本历史</span>
                  </button>

                  <div className={`my-1 border-t ${ts.border}`} />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setShowShortcutsModal(true)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Keyboard size={15} className="opacity-75" />
                      <span>快捷键速查</span>
                    </span>
                    <kbd className="text-[11px] opacity-55 font-sans">?</kbd>
                  </button>

                  {activeDoc.sourceUrl && /^https?:\/\//i.test(activeDoc.sourceUrl) && (
                    <a
                      href={activeDoc.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      role="menuitem"
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] hover:bg-current/[0.07] transition-colors"
                    >
                      <ExternalLink size={15} className="opacity-75" />
                      <span>打开原文网页</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {isPdf ? (
            <button className="shrink-0 rounded-lg px-2 sm:px-3 py-1 text-sm font-medium text-[#0071E3] bg-[#0071E3]/10"
              aria-label="本段讲解" onClick={() => openGuide()}><span className="@max-[460px]:hidden">本段</span>讲解</button>
          ) : <div className="apple-segmented shrink-0 @max-[360px]:[&>button]:!px-2">
            <button
              data-active={readerMode === "original"}
              onClick={() => switchReaderMode("original")}
            >
              原文
            </button>
            <button
              data-active={readerMode === "guide"}
              onClick={() => switchReaderMode("guide")}
            >
              讲解
            </button>
          </div>}

          {/* Right controls */}
          <div className={`flex items-center justify-end gap-1 flex-1 min-w-0 relative [&>button]:shrink-0 [&>a]:shrink-0 ${isPdf ? "@max-[460px]:!flex-none" : ""}`}>
            <button
              data-appearance-btn
              onClick={() => {
                const next = !showAppearanceMenu;
                if (next) {
                  clearPopup({ stopAudio: true });
                  setShowReaderTools(false);
                }
                setShowAppearanceMenu(next);
              }}
              className={`w-8 h-8 flex items-center justify-center rounded-lg text-[13px] font-semibold transition-colors ${
                showAppearanceMenu
                  ? "bg-[#0071E3]/10 text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/[0.07]`
              }`}
              title="外观与标注设置"
              aria-label="外观设置"
            >
              Aa
            </button>
            <button
              onClick={() => onToggleBookmark(activeDoc.id)}
              className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
                activeDoc.bookmarked
                  ? "text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/[0.07]`
              }`}
              title={activeDoc.bookmarked ? "取消收藏" : "收藏文章"}
              aria-label="收藏文章"
            >
              <Bookmark className="w-4 h-4" fill={activeDoc.bookmarked ? "currentColor" : "none"} />
            </button>
            {activeDoc.sourceUrl && /^https?:\/\//i.test(activeDoc.sourceUrl) && (
              <a
                href={activeDoc.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className={`hidden @[450px]:inline-flex w-8 h-8 items-center justify-center rounded-lg ${ts.muted} hover:bg-current/[0.07]`}
                title="打开原文网页"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              onClick={() => {
                const next = !showAISidebar;
                if (next) {
                  dispatchRightPanelTab({ type: "open-sidebar", hasSelection: Boolean(popup) });
                }
                setShowAISidebar(next);
              }}
              className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
                showAISidebar ? "text-[#0071E3]" : `${ts.muted} hover:bg-current/[0.07]`
              }`}
              title={showAISidebar ? "收起伴读" : "打开伴读"}
              aria-label="伴读面板"
            >
              {showAISidebar ? (
                <PanelRightClose className="w-4 h-4" />
              ) : (
                <PanelRightOpen className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        {/* Appearance Popover lifted outside <header z-20> so it is never trapped below popup/drawer */}
        {showAppearanceMenu && (
          <div
            data-appearance-popover
            onClick={(e) => e.stopPropagation()}
            className={`absolute right-3 top-[58px] w-72 max-h-[calc(100vh-76px)] overflow-y-auto popup-scroll rounded-2xl p-4 space-y-4 z-40 ${
              isDarkSurface
                ? "bg-[#242427] text-zinc-100 border border-white/10 shadow-2xl"
                : "apple-popover"
            }`}
          >
            {isPdf && <div className="apple-segmented w-full" aria-label="PDF 阅读方式">
              <button className="flex-1" data-active={viewingPdf} onClick={() => switchReaderMode("pdf")}>原版阅读</button>
              <button className="flex-1" data-active={!viewingPdf} onClick={() => switchReaderMode("original")}>流式阅读</button>
            </div>}
            <div className="space-y-2.5">
              {(() => {
                type UnifiedSwatch =
                  | { kind: "theme"; theme: ReaderTheme; label: string; swatch: string; isDark: boolean }
                  | { kind: "hex"; hex: string; label: string; swatch: string; isDark: boolean };
                const swatches: UnifiedSwatch[] = [
                  { kind: "theme", theme: "white", label: THEME_STYLES.white.label, swatch: "#ffffff", isDark: false },
                  { kind: "theme", theme: "warm", label: THEME_STYLES.warm.label, swatch: "#f3ecde", isDark: false },
                  { kind: "theme", theme: "green", label: THEME_STYLES.green.label, swatch: "#d9eddc", isDark: false },
                  { kind: "hex", hex: "#dceaf7", label: "雾霭蓝", swatch: "#dceaf7", isDark: false },
                  { kind: "hex", hex: "#fbe5e5", label: "蜜桃粉", swatch: "#fbe5e5", isDark: false },
                  { kind: "hex", hex: "#152820", label: "深墨绿", swatch: "#152820", isDark: true },
                  { kind: "hex", hex: "#17233b", label: "午夜蓝", swatch: "#17233b", isDark: true },
                  { kind: "theme", theme: "dark", label: THEME_STYLES.dark.label, swatch: "#1c1c1e", isDark: true },
                ];
                const normalizedCustom = (customPageColor || "").toLowerCase();
                const isCustomNonPreset =
                  Boolean(normalizedCustom) &&
                  !swatches.some((s) => s.kind === "hex" && s.hex === normalizedCustom);
                const activeLabel = customPageColor
                  ? pageColorLabel(customPageColor)
                  : THEME_STYLES[theme].label;
                const ringOffset = isDarkSurface ? "ring-offset-[#242427]" : "ring-offset-white";

                return (
                  <>
                    <div className="flex items-center justify-between">
                      <div className={`text-[11.5px] font-medium ${isDarkSurface ? "text-[#a1a1aa]" : "text-[#86868b]"}`}>
                        页面颜色
                      </div>
                      <span className={`text-[11px] ${isDarkSurface ? "text-[#a1a1aa]" : "text-[#86868b]"}`}>
                        {activeLabel}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-1.5">
                      {swatches.map((s) => {
                        const active =
                          s.kind === "theme"
                            ? !customPageColor && theme === s.theme
                            : normalizedCustom === s.hex;
                        return (
                          <button
                            key={s.kind === "theme" ? s.theme : s.hex}
                            type="button"
                            onClick={() =>
                              s.kind === "theme" ? updateTheme(s.theme) : updateCustomPageColor(s.hex)
                            }
                            title={s.label}
                            aria-label={`页面颜色：${s.label}`}
                            aria-pressed={active}
                            style={{ backgroundColor: s.swatch }}
                            className={`w-6 h-6 rounded-full flex items-center justify-center border transition-transform ${
                              active
                                ? `ring-2 ring-[#0071E3] ring-offset-2 ${ringOffset} scale-105 border-transparent`
                                : isDarkSurface
                                ? "border-white/20 hover:scale-110"
                                : "border-black/15 hover:scale-110"
                            }`}
                          >
                            {active && (
                              <Check
                                className="w-3 h-3"
                                style={{ color: s.isDark ? "#ffffff" : "#1d1d1f" }}
                              />
                            )}
                          </button>
                        );
                      })}
                      <label
                        title="自定义页面颜色"
                        className={`w-6 h-6 rounded-full shrink-0 cursor-pointer border border-black/10 flex items-center justify-center transition-transform hover:scale-110 ${
                          isCustomNonPreset
                            ? `ring-2 ring-[#0071E3] ring-offset-2 ${ringOffset} scale-105`
                            : ""
                        }`}
                        style={{
                          background:
                            "conic-gradient(#ff375f, #ff9f0a, #ffd60a, #30d158, #0a84ff, #bf5af2, #ff375f)",
                        }}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-white/90 block" />
                        <input
                          type="color"
                          value={customPageColor || "#c7edcc"}
                          onChange={(e) => updateCustomPageColor(e.target.value)}
                          className="sr-only"
                          aria-label="自定义页面颜色取色器"
                        />
                      </label>
                    </div>

                    {isCustomNonPreset && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <input
                          type="text"
                          value={hexInputDraft}
                          onChange={(e) => {
                            const v = e.target.value;
                            setHexInputDraft(v);
                            const norm = normalizeHex(v);
                            if (norm) {
                              setCustomPageColor(norm);
                              try {
                                window.localStorage.setItem("lexitrace.pageColor", norm);
                              } catch {}
                            }
                          }}
                          onBlur={() => {
                            if (!updateCustomPageColor(hexInputDraft)) {
                              setHexInputDraft(customPageColor || "");
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              if (updateCustomPageColor(hexInputDraft)) {
                                (e.target as HTMLInputElement).blur();
                              } else {
                                setHexInputDraft(customPageColor || "");
                              }
                            }
                          }}
                          placeholder="#C7EDCC"
                          spellCheck={false}
                          aria-label="自定义颜色 Hex 值"
                          className={`flex-1 min-w-0 px-2.5 py-1 rounded-lg text-[11.5px] font-mono outline-none border transition-all ${
                            isDarkSurface
                              ? "bg-white/[0.06] border-white/10 text-zinc-100"
                              : "bg-black/[0.03] border-black/10 text-[#1d1d1f]"
                          } focus:border-[#0071E3] focus-visible:ring-2 focus-visible:ring-[#0071E3]/25`}
                        />
                        <button
                          type="button"
                          onClick={() => updateTheme(theme)}
                          className="text-[11px] text-[#0071E3] hover:underline shrink-0"
                        >
                          重置
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {!viewingPdf && <>
            <div className="space-y-2">
              <div className={`text-[11.5px] font-medium ${isDarkSurface ? "text-[#a1a1aa]" : "text-[#86868b]"}`}>
                字号
              </div>
              <div className="apple-segmented w-full flex">
                {(
                  [
                    ["sm", "小"],
                    ["md", "标准"],
                    ["lg", "大"],
                    ["xl", "特大"],
                  ] as const
                ).map(([sz, label]) => (
                  <button
                    key={sz}
                    className="flex-1"
                    data-active={fontSize === sz}
                    onClick={() => updateFontSize(sz)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className={`text-[11.5px] font-medium ${isDarkSurface ? "text-[#a1a1aa]" : "text-[#86868b]"}`}>
                行距
              </div>
              <div className="apple-segmented w-full flex">
                {(
                  [
                    ["compact", "紧凑"],
                    ["normal", "标准"],
                    ["relaxed", "舒展"],
                  ] as const
                ).map(([sp, label]) => (
                  <button
                    key={sp}
                    className="flex-1"
                    data-active={lineSpacing === sp}
                    onClick={() => updateLineSpacing(sp)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            </>}
            <div className={`pt-3 border-t ${ts.border} space-y-3 text-[12.5px]`}>
              <label className="flex items-center justify-between cursor-pointer">
                <span className={ts.title}>点击单词查词</span>
                <input
                  type="checkbox"
                  checked={tapLookupEnabled}
                  onChange={(e) => updateTapLookupEnabled(e.target.checked)}
                  className="accent-[#0071E3] w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className={ts.title}>查词自动朗读</span>
                <input
                  type="checkbox"
                  checked={autoSpeakOnLookup}
                  onChange={(e) => updateAutoSpeakOnLookup(e.target.checked)}
                  className="accent-[#0071E3] w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className={ts.title}>显示划线标注</span>
                <input
                  type="checkbox"
                  checked={showMarks}
                  onChange={(e) => updateShowMarks(e.target.checked)}
                  className="accent-[#0071E3] w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className={ts.title}>专注逐段模式 (F)</span>
                <input
                  type="checkbox"
                  checked={focusMode}
                  onChange={(e) => updateFocusMode(e.target.checked)}
                  className="accent-[#0071E3] w-4 h-4"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className={ts.title}>新词自动 AI 解析</div>
                  <div className={`text-[11px] ${ts.muted} leading-snug mt-0.5`}>
                    默认关闭，优先使用词典
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoAILookup && aiReady}
                  onChange={(e) => {
                    if (e.target.checked && !aiReady) {
                      showToast("请先在设置中连接 AI 服务");
                      onOpenSettings();
                      return;
                    }
                    updateAutoAILookup(e.target.checked);
                  }}
                  className="accent-[#0071E3] w-4 h-4 mt-0.5 shrink-0"
                />
              </label>
            </div>

            <div className={`pt-3 border-t ${ts.border} space-y-1.5 text-[11.5px] ${ts.muted}`}>
              <div className="flex items-center gap-2">
                <span className="looked-up-word px-0.5">蓝色点线</span>
                <span>查过的词</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="vocab-underline px-0.5">琥珀细线</span>
                <span>单词本生词</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="sentence-underline px-0.5">浅蓝底线</span>
                <span>收藏的句子</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-0.5 rounded-sm" style={{ backgroundColor: "#ffd60a55" }}>
                  彩色标记
                </span>
                <span>荧光笔 / 下划线 / 批注</span>
              </div>
            </div>
          </div>
        )}

        {!viewingPdf && (paged || pdfTotalPages > 0) && (
          <nav aria-label="阅读分页与原版页码" className={`flex flex-wrap shrink-0 items-center justify-center gap-x-4 gap-y-1 border-b py-1 px-3 text-xs tabular-nums ${ts.border} ${ts.body}`}>
            {paged && (
              <div className="flex items-center gap-2">
                <button className="rounded-lg px-2 py-1.5 hover:bg-current/5 disabled:opacity-35" disabled={page === 0}
                  onClick={() => turnPage(page - 1)}>上一页</button>
                <form key={page} className="flex items-center gap-1" onSubmit={(event) => {
                  event.preventDefault();
                  turnPage(Number(new FormData(event.currentTarget).get("page")) - 1);
                }}>
                  <input aria-label="跳转页码" title="输入阅读页码，按回车跳转" name="page" type="number" inputMode="numeric" required
                    min={1} max={starts.length} defaultValue={page + 1}
                    onFocus={(event) => event.target.select()}
                    onBlur={(event) => { event.target.value = String(page + 1); }}
                    className={`w-14 rounded-md border bg-transparent py-0.5 text-center ${ts.border}`} />
                  <span className={ts.muted}>/ {starts.length} 页</span>
                </form>
                <button className="rounded-lg px-2 py-1.5 hover:bg-current/5 disabled:opacity-35" disabled={page === starts.length - 1}
                  onClick={() => turnPage(page + 1)}>下一页</button>
              </div>
            )}
            {pdfTotalPages > 0 && (
              <form
                key={`pdf-p-${sourcePage(activeDoc, scrollParaIdx)}`}
                className="flex items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  const raw = Number(new FormData(event.currentTarget).get("pdfPage"));
                  const targetIdx = paragraphForPdfPage(activeDoc, raw);
                  if (targetIdx !== null) {
                    jumpToTocItem({ title: `PDF P.${raw}`, paragraphIndex: targetIdx, level: 1 });
                  } else {
                    showToast(`未找到 PDF 第 ${raw} 页对应段落`);
                  }
                }}
              >
                <span className={`text-[11px] ${ts.muted}`}>原版 PDF</span>
                <input
                  aria-label="跳转原版 PDF 页码"
                  title="输入原版 PDF 页码，按回车直达对应段落"
                  name="pdfPage"
                  type="number"
                  inputMode="numeric"
                  required
                  min={1}
                  max={pdfTotalPages}
                  defaultValue={sourcePage(activeDoc, scrollParaIdx)}
                  onFocus={(event) => event.target.select()}
                  onBlur={(event) => { event.target.value = String(sourcePage(activeDoc, scrollParaIdx)); }}
                  className={`w-12 rounded-md border bg-transparent py-0.5 text-center ${ts.border}`}
                />
                <span className={ts.muted}>/ P.{pdfTotalPages}</span>
              </form>
            )}
          </nav>
        )}

        {docSearchOpen && (
          <div className={`shrink-0 border-b px-3 sm:px-5 py-2 text-xs ${ts.border} ${ts.body}`}>
            <div className="max-w-3xl mx-auto space-y-2">
              <div className="flex items-center gap-2 rounded-lg px-2 py-1 -mx-2 transition-all focus-within:ring-2 focus-within:ring-[#0071E3]/25">
                <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
                <input
                  ref={docSearchInputRef}
                  value={docSearchQuery}
                  onChange={(e) => setDocSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && docSearchHits.length > 0) {
                      e.preventDefault();
                      const nextIdx = e.shiftKey
                        ? (docSearchIdx - 1 + docSearchHits.length) % docSearchHits.length
                        : (docSearchIdx + 1) % docSearchHits.length;
                      setDocSearchIdx(nextIdx);
                      jumpToTocItem({
                        title: docSearchQuery,
                        paragraphIndex: docSearchHits[nextIdx].paragraphIndex,
                        level: 1,
                      });
                    }
                  }}
                  placeholder={isPdf ? "跨页搜索整本 PDF（突破浏览器 Cmd+F 分页限制）…" : "全文搜索本文所有段落…"}
                  className={`flex-1 bg-transparent text-[13px] focus:outline-none ${ts.body}`}
                />
                {docSearchQuery.trim() && (
                  <span className={`text-[11px] tabular-nums shrink-0 ${ts.muted}`}>
                    {docSearchHits.length > 0 ? `${docSearchIdx + 1} / ${docSearchHits.length}` : "0 匹配"}
                  </span>
                )}
                {docSearchHits.length > 0 && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="上一处 (Shift+Enter)"
                      onClick={() => {
                        const prevIdx = (docSearchIdx - 1 + docSearchHits.length) % docSearchHits.length;
                        setDocSearchIdx(prevIdx);
                        jumpToTocItem({ title: docSearchQuery, paragraphIndex: docSearchHits[prevIdx].paragraphIndex, level: 1 });
                      }}
                      className="p-1 rounded hover:bg-current/10"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="下一处 (Enter)"
                      onClick={() => {
                        const nextIdx = (docSearchIdx + 1) % docSearchHits.length;
                        setDocSearchIdx(nextIdx);
                        jumpToTocItem({ title: docSearchQuery, paragraphIndex: docSearchHits[nextIdx].paragraphIndex, level: 1 });
                      }}
                      className="p-1 rounded hover:bg-current/10"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setDocSearchOpen(false)}
                  className="p-1 rounded hover:bg-current/10 shrink-0"
                  aria-label="关闭全文搜索"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {docSearchHits.length > 0 && (
                <div className="max-h-36 overflow-y-auto divide-y divide-current/[0.08] rounded-lg border border-current/10 bg-current/[0.03]">
                  {docSearchHits.slice(0, 20).map((hit, i) => (
                    <button
                      key={`${hit.paragraphIndex}-${i}`}
                      type="button"
                      onClick={() => {
                        setDocSearchIdx(i);
                        jumpToTocItem({ title: docSearchQuery, paragraphIndex: hit.paragraphIndex, level: 1 });
                      }}
                      className={`w-full text-left px-2.5 py-1.5 flex items-center gap-2 text-[11.5px] transition-colors ${
                        i === docSearchIdx ? "bg-[#0071E3]/10 text-[#0071E3]" : "hover:bg-current/[0.06]"
                      }`}
                    >
                      <span className="text-[10.5px] opacity-70 tabular-nums shrink-0">
                        {hit.pdfPage ? `P.${hit.pdfPage}` : `第 ${hit.paragraphIndex + 1} 段`}
                      </span>
                      <span className="truncate">{hit.snippet}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Subtle top reading progress hairline */}
        <div
          role="progressbar"
          aria-label="阅读进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPct}
          aria-valuetext={`${progressPct}%`}
          className="h-[2px] w-full bg-transparent overflow-hidden shrink-0"
        >
          <div
            className={`h-full w-full origin-left transition-transform duration-150 ease-out will-change-transform ${
              isDarkSurface ? "bg-[#64D2FF]/70" : "bg-[#0071E3]/65"
            }`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})` }}
          />
        </div>

        {viewingPdf ? (
          <PdfOriginal
            key={pdfScope + ":" + activeDoc.id}
            sourceKey={pdfScope + ":" + activeDoc.id}
            userId={pdfUserId}
            onSync={onSyncOriginal}
            doc={activeDoc}
            startPage={sourcePage(activeDoc, resumeIndex)}
            startIndex={resumeIndex}
            target={pdfTarget}
            highlights={showMarks ? docHighlights : []}
            notice={showToast}
            onPosition={(number, index, text, indices) => {
              if (number !== pdfPage?.number && region) { setRegion(undefined); setChatQuote(null); }
              setPdfPage({ number, text, indices });
              if (index !== undefined && index >= 0 && index !== scrollParaIdx) recordPosition(index);
            }}
            onSelect={(idx, start, end, rect, tap) => {
              if (tap && !tapLookupEnabled) return;
              if (region) { setRegion(undefined); setChatQuote(null); }
              if (idx !== scrollParaIdx) recordPosition(idx);
              selectText(idx, activeDoc.paragraphs[idx], start, end, rect);
            }}
            onGuide={openGuide}
            activeGuide={pdfGuide ? guideIndex : undefined}
            onRegion={(image, page) => {
              clearPopup();
              setRegion(image);
              setChatQuote("原版 PDF 第 " + page + " 页 · 框选");
              setShowAISidebar(true);
            }}
            onDismiss={() => { if (!pdfGuide) clearPopup({ stopAudio: true }); }}
          />
        ) : (
        <div
          ref={scrollContainerRef}
          data-blur-chinese={readerMode === "guide" && blurChinese ? "true" : undefined}
          onScroll={handleReaderScroll}
          onClick={() => {
            if (showAppearanceMenu) setShowAppearanceMenu(false);
            if (Date.now() - lastSelectionOpenAtRef.current < 120) return;
            if (window.getSelection()?.isCollapsed) {
              if (popup) {
                clearPopup({ stopAudio: true });
              } else if (rightPanelTab === "lookup") {
                dispatchRightPanelTab({ type: "clear" });
              }
            }
          }}
          className="flex-1 overflow-y-auto py-7 sm:py-8"
          style={{
            paddingLeft: "clamp(42px, 3.5%, 56px)",
            paddingRight: readerMode === "original" && Object.keys(translations).length
              ? "clamp(42px, 3.5%, 56px)" : "clamp(18px, 3.5%, 56px)",
          }}
        >
          <article
            className={`${
              readerMode === "guide" && showTranslations && bilingualLayout === "split"
                ? "max-w-[1040px] mx-auto w-full"
                : "reading-measure"
            } pb-10`}
            data-dark={isDarkSurface}
          >
            {/* Resume Reading Banner */}
            {!paged && readingProgress &&
              readingProgress.lastParagraphIndex > 1 &&
              resumeDismissedDocId !== activeDoc.id &&
              !hasScrolledSinceOpen &&
              !jumpBanner && (
                <div
                  className={`mb-6 px-4 py-2.5 rounded-xl border ${ts.subtleCard} text-xs ${ts.muted} flex items-center justify-between gap-3`}
                >
                  <span className="flex items-center gap-2">
                    <History className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                    上次读到第 <strong>{readingProgress.lastParagraphIndex + 1}</strong> 段（进度{" "}
                    {readingProgress.progressPercent}%）
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => {
                        const el = document.getElementById(
                          `para-${readingProgress.lastParagraphIndex}`
                        );
                        el?.scrollIntoView({ behavior: "smooth", block: "center" });
                        setFlashedPara(readingProgress.lastParagraphIndex);
                        setTimeout(() => setFlashedPara(null), 2200);
                        setResumeDismissedDocId(activeDoc.id);
                      }}
                      className="px-3 py-1 rounded-full bg-[#0071E3] text-white font-medium hover:bg-[#0077ED]"
                    >
                      继续阅读
                    </button>
                    <button
                      onClick={() => setResumeDismissedDocId(activeDoc.id)}
                      className="opacity-60 hover:opacity-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

            {/* Anchor jump toast banner */}
            {jumpBanner && (
              <div className="mb-6 px-4 py-2.5 rounded-xl bg-[#0071E3]/[0.06] text-[#0071E3] text-xs flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                <span>{jumpBanner}</span>
              </div>
            )}

            {/* Editorial Header */}
            {page === 0 && (() => {
              const rawSubtitle = (activeDoc.subtitle || "").trim();
              const isMechanicalSubtitle =
                !rawSubtitle ||
                /^本地文件\s*[:：]/.test(rawSubtitle) ||
                rawSubtitle.toLowerCase().startsWith(activeDoc.title.trim().slice(0, 20).toLowerCase());
              const displaySubtitle = isMechanicalSubtitle ? "" : rawSubtitle;
              return (
              <div className="mb-8">
                <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] ${ts.muted} mb-3`}>
                  {activeDoc.author && <span>{activeDoc.author}</span>}
                  {activeDoc.author && <span>·</span>}
                  {formatPublishedAt(activeDoc.meta?.publishedAt) ? (
                    <span title={`导入于 ${activeDoc.createdAt.slice(0, 10)}`}>
                      发布于 {formatPublishedAt(activeDoc.meta?.publishedAt)}
                    </span>
                  ) : (
                    <span title="导入日期">{activeDoc.createdAt.slice(0, 10)}</span>
                  )}
                  {displaySubtitle && (
                    <>
                      <span>·</span>
                      <span className="truncate max-w-[260px]">{displaySubtitle}</span>
                    </>
                  )}
                  {readingMetrics && readingMetrics.wordCount > 0 && (
                    <>
                      <span>·</span>
                      <span
                        title={`约 ${readingMetrics.wordCount.toLocaleString()} 英文词${readingMetrics.avgSentenceWords > 0 ? ` · 平均句长 ${readingMetrics.avgSentenceWords} 词` : ""}`}
                      >
                        约 {readingMetrics.estimatedMinutes} 分钟 · {readingMetrics.difficultyLabel}
                      </span>
                    </>
                  )}
                </div>

                {readerMode === "original" ? (
                  <h1
                    className={`font-serif-reading text-balance text-[clamp(26px,2.25vw,40px)] font-semibold ${ts.title} tracking-[-0.02em] leading-[1.2]`}
                  >
                    {activeDoc.title}
                  </h1>
                ) : (
                  <>
                    <h1
                      className={`${
                        guide?.zhTitle ? "" : "font-serif-reading "
                      }text-balance text-[clamp(24px,2vw,34px)] font-semibold ${ts.title} tracking-[-0.02em] leading-[1.26]`}
                    >
                      {guide?.zhTitle || activeDoc.title}
                    </h1>
                    {guide?.zhTitle && (
                      <p className={`font-serif-reading text-balance text-[16px] ${ts.muted} mt-2.5 leading-snug`}>
                        {activeDoc.title}
                      </p>
                    )}
                  </>
                )}
              </div>
              );
            })()}

            {/* GUIDE MODE TOP SECTIONS — Steve Jobs Editorial Minimalism */}
            {readerMode === "guide" && (() => {
              let pagePhraseCount = 0;
              let pageStructureCount = 0;
              let pageAdvancedCount = 0;
              for (let i = pageStart; i < pageEnd; i++) {
                const pText = activeDoc.paragraphs[i] || "";
                if (!pText.trim() || isNonTextParagraph(pText) || /^#{1,3}\s+/.test(pText)) continue;
                const m = mergeParagraphGuideAnnotations(
                  pText,
                  currentDictPhrases[String(i)],
                  guide?.paragraphAnnotations?.[String(i)],
                  { includeRuleStructures: true }
                );
                pagePhraseCount += m.phrases.length;
                pageStructureCount += m.structures.length;
                if (guideVocabLevel !== "off") {
                  const adv = (currentDictAdvanced[String(i)] || []).filter(
                    (aw) => !masteredWordSet.has(normalizeVocabLemma(aw.lemma || aw.word))
                  );
                  pageAdvancedCount += adv.length;
                }
              }
              const dictSourceLabel =
                currentDictScan?.source === "oxford" ? "牛津词典" : "核心词典";
              const totalAnnCount = pagePhraseCount + pageStructureCount;
              const readability = computeArticleReadability(
                activeDoc.paragraphs.slice(pageStart, pageEnd),
                pageAdvancedCount
              );
              const activeGuideOptionCount = [
                showInlineGloss && guideVocabLevel !== "off",
                showChunking,
                quizFirstMode,
                blurChinese,
                clozeRereadMode,
                bilingualLayout === "split",
              ].filter(Boolean).length;
              const accentClass = isDarkSurface
                ? "bg-[#64D2FF]/15 text-[#64D2FF] border-[#64D2FF]/35 font-medium"
                : "bg-[#0071E3]/10 text-[#0071E3] border-[#0071E3]/30 font-medium";
              const idleClass = `${ts.border} ${ts.muted} hover:bg-current/[0.06]`;
              const conciseZone = readability.zoneLabel.replace(/\s*i\+1$/, "");
              const metaParts = [
                readability.wordCount > 0 ? conciseZone : "",
                pagePhraseCount > 0 ? `${pagePhraseCount} 词组` : "",
                pageAdvancedCount > 0 ? `${pageAdvancedCount} 生词` : "",
                pageStructureCount > 0 ? `${pageStructureCount} 句式` : "",
              ].filter(Boolean);
              const metaTitleParts = [
                readability.wordCount > 0
                  ? `${readability.zoneLabel} · 已知覆盖 ~${readability.knownCoveragePct}% · 本页约 ${readability.wordCount} 词 · 平均句长 ${readability.avgSentenceWords} 词`
                  : "双语精读讲解",
                pagePhraseCount > 0 ? `${dictSourceLabel} ${pagePhraseCount} 词组` : "",
                pageAdvancedCount > 0 ? `${guideVocabLevelLabel(guideVocabLevel)} ${pageAdvancedCount} 词` : "",
              ].filter(Boolean);

              return (
              <div className="mb-9 space-y-8">
                {/* Quiet single-line Apple editorial bar */}
                <div className={`relative border-y ${ts.border} py-2.5`}>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div
                      className={`text-[12px] tracking-[-0.005em] ${ts.muted} tabular-nums flex items-center gap-2 min-w-0`}
                      title={metaTitleParts.join(" · ")}
                    >
                      {scanningPhrases ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin opacity-70" />
                          <span>正在扫描本页词组与生词…</span>
                        </span>
                      ) : metaParts.length > 0 ? (
                        <span className="truncate">{metaParts.join(" · ")}</span>
                      ) : (
                        <span>双语精读 · 自动标注词组与生词</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {clozeRereadMode && docWordCards.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setClozeRereadMode(false);
                            setRevealedClozeKeys(new Set());
                          }}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] tabular-nums transition-colors ${accentClass}`}
                          title="点击退出挖空重读模式 (C)"
                        >
                          <span>挖空重读 · 已回忆 {revealedClozeKeys.size}</span>
                          <X className="w-3 h-3 opacity-70" />
                        </button>
                      )}

                      {guide && (
                        <button
                          type="button"
                          onClick={() => setShowTranslations((v) => !v)}
                          className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[12px] transition-colors ${ts.muted} hover:bg-current/[0.06]`}
                          title={showTranslations ? "隐藏中文译文" : "显示中文译文"}
                        >
                          {showTranslations ? (
                            <EyeOff className="w-3.5 h-3.5 opacity-75" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 opacity-75" />
                          )}
                          <span>{showTranslations ? "隐藏译文" : "显示译文"}</span>
                        </button>
                      )}

                      <div className="relative">
                        <button
                          type="button"
                          data-guide-options-btn
                          aria-expanded={showGuideOptions}
                          aria-label="精读选项"
                          onClick={() => {
                            const next = !showGuideOptions;
                            if (next) {
                              setShowAppearanceMenu(false);
                              setShowReaderTools(false);
                            }
                            setShowGuideOptions(next);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[12px] transition-colors ${
                            showGuideOptions
                              ? isDarkSurface
                                ? "bg-[#64D2FF]/15 text-[#64D2FF] font-medium"
                                : "bg-[#0071E3]/10 text-[#0071E3] font-medium"
                              : `${ts.muted} hover:bg-current/[0.06]`
                          }`}
                          title="配置词组标注、超纲词、防剧透、挖空重读与讲解视角"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 opacity-75" />
                          <span>精读选项</span>
                          {activeGuideOptionCount > 0 && (
                            <span className="text-[11px] tabular-nums opacity-65">
                              · {activeGuideOptionCount}
                            </span>
                          )}
                        </button>

                        {showGuideOptions && (
                          <div
                            data-guide-options-popover
                            onClick={(e) => e.stopPropagation()}
                            className={`absolute right-0 top-10 w-[308px] max-w-[calc(100vw-32px)] rounded-2xl p-4 space-y-4 z-40 ${
                              isDarkSurface
                                ? "bg-[#242427] text-zinc-100 border border-white/10 shadow-2xl"
                                : "apple-popover"
                            }`}
                          >
                            {/* Section 1: 词组与标注 */}
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between">
                                <span className={`text-[11px] font-medium tracking-wide ${ts.muted}`}>
                                  词组与标注
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateShowGuideAnnotations(!showGuideAnnotations)}
                                  aria-pressed={showGuideAnnotations}
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] transition-colors ${
                                    showGuideAnnotations ? accentClass : idleClass
                                  }`}
                                >
                                  <span>词组与句式</span>
                                  {totalAnnCount > 0 && (
                                    <span className="tabular-nums opacity-80">{totalAnnCount}</span>
                                  )}
                                </button>
                              </div>

                              {showGuideAnnotations && (
                                <>
                                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                                    <span className={ts.muted}>超纲词阈值</span>
                                    <select
                                      aria-label="超纲词分级阈值"
                                      value={guideVocabLevel}
                                      onChange={(e) =>
                                        updateGuideVocabLevel(e.target.value as GuideVocabLevel)
                                      }
                                      className="apple-select !py-1 !pl-2.5 !pr-7 !text-[12px] !rounded-lg"
                                    >
                                      <option value="off">关闭</option>
                                      <option value="cet4">CET-4 以上</option>
                                      <option value="cet6">CET-6 以上</option>
                                      <option value="ielts">雅思/托福以上</option>
                                      <option value="gre">GRE 难度</option>
                                      <option value="collins2">柯林斯 ≤2 星</option>
                                    </select>
                                  </div>

                                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                                    {guideVocabLevel !== "off" && (
                                      <button
                                        type="button"
                                        onClick={() => updateShowInlineGloss(!showInlineGloss)}
                                        aria-pressed={showInlineGloss}
                                        className={`px-2.5 py-1 rounded-full border text-[11.5px] transition-colors ${
                                          showInlineGloss ? accentClass : idleClass
                                        }`}
                                        title="在超纲词旁直接显示简短中文释义"
                                      >
                                        内联释义
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => updateShowDiscourseMap(!showDiscourseMap)}
                                      aria-pressed={showDiscourseMap}
                                      className={`px-2.5 py-1 rounded-full border text-[11.5px] transition-colors ${
                                        showDiscourseMap ? accentClass : idleClass
                                      }`}
                                      title="按逻辑关系（转折/因果/让步/递进/总结）高亮连接词"
                                    >
                                      逻辑脉络
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateShowChunking(!showChunking)}
                                      aria-pressed={showChunking}
                                      className={`px-2.5 py-1 rounded-full border text-[11.5px] transition-colors ${
                                        showChunking ? accentClass : idleClass
                                      }`}
                                      title="按意群插入 / 断句符号辅助停顿与跟读"
                                    >
                                      意群断句
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>

                            <div className={`border-t ${ts.border}`} />

                            {/* Section 2: 排版与主动回忆 */}
                            <div className="space-y-2.5">
                              <span className={`block text-[11px] font-medium tracking-wide ${ts.muted}`}>
                                阅读与主动回忆
                              </span>

                              {guide && showTranslations && (
                                <div className="hidden md:flex items-center justify-between gap-2 text-[12.5px]">
                                  <span className={ts.muted}>双语对照</span>
                                  <div
                                    className="inline-flex apple-segmented !p-0.5 [&>button]:!px-2.5 [&>button]:!py-1 [&>button]:!text-[11.5px] [&>button]:!gap-1"
                                    role="group"
                                    aria-label="双语对照布局"
                                  >
                                    <button
                                      type="button"
                                      data-active={bilingualLayout === "stacked"}
                                      onClick={() => updateBilingualLayout("stacked")}
                                      title="逐段上下对照"
                                    >
                                      <List className="w-3 h-3" />
                                      <span>逐段</span>
                                    </button>
                                    <button
                                      type="button"
                                      data-active={bilingualLayout === "split"}
                                      onClick={() => updateBilingualLayout("split")}
                                      title="左右双栏中英对照精读"
                                    >
                                      <Columns2 className="w-3 h-3" />
                                      <span>双栏</span>
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => updateBlurChinese(!blurChinese)}
                                  aria-pressed={blurChinese}
                                  className={`px-2.5 py-1 rounded-full border text-[11.5px] transition-colors ${
                                    blurChinese ? accentClass : idleClass
                                  }`}
                                  title="模糊中文译文与内联释义，先读英文再悬停查看 (H)"
                                >
                                  防剧透 (H)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateQuizFirstMode(!quizFirstMode)}
                                  aria-pressed={quizFirstMode}
                                  className={`px-2.5 py-1 rounded-full border text-[11.5px] transition-colors ${
                                    quizFirstMode ? accentClass : idleClass
                                  }`}
                                  title="先完成段落微测验，再揭示译文与拆解"
                                >
                                  先猜后讲
                                </button>
                                {docWordCards.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setClozeRereadMode((prev) => !prev);
                                      setRevealedClozeKeys(new Set());
                                    }}
                                    aria-pressed={clozeRereadMode}
                                    className={`px-2.5 py-1 rounded-full border text-[11.5px] transition-colors ${
                                      clozeRereadMode ? accentClass : idleClass
                                    }`}
                                    title="将本篇生词在原句中原地挖空，点击揭示进行第 2 遍语境提取 (C)"
                                  >
                                    {clozeRereadMode
                                      ? `挖空重读 · 已回忆 ${revealedClozeKeys.size}`
                                      : "挖空重读 (C)"}
                                  </button>
                                )}
                              </div>

                              {hardParagraphIndices.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextIdx =
                                      hardParagraphIndices.find((p) => p > scrollParaIdx) ??
                                      hardParagraphIndices[0];
                                    const el = document.getElementById(`para-${nextIdx}`);
                                    if (el) {
                                      el.scrollIntoView({ behavior: "smooth", block: "center" });
                                      setScrollParaIdx(nextIdx);
                                      setFlashedPara(nextIdx);
                                      setTimeout(() => setFlashedPara(null), 1500);
                                    }
                                    setShowGuideOptions(false);
                                  }}
                                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl border text-[12px] transition-colors ${ts.border} ${ts.title} hover:bg-current/[0.06]`}
                                  title={`本页共 ${hardParagraphIndices.length} 个高密难段，点击或按 N 直跳下一难段`}
                                >
                                  <span>跳至下一难段 ({hardParagraphIndices.length})</span>
                                  <kbd className="text-[11px] opacity-55 font-sans">N</kbd>
                                </button>
                              )}
                            </div>

                            <div className={`border-t ${ts.border}`} />

                            {/* Section 3: AI 精讲视角 */}
                            <div className="space-y-2">
                              <span className={`block text-[11px] font-medium tracking-wide ${ts.muted}`}>
                                AI 讲解视角
                              </span>
                              <div
                                className="flex apple-segmented w-full !p-0.5 [&>button]:flex-1 [&>button]:!px-2 [&>button]:!py-1 [&>button]:!text-[11.5px]"
                                role="group"
                                aria-label="AI 讲解视角"
                              >
                                {(["intensive", "skim", "writing"] as GuideStyle[]).map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    data-active={guideStyle === st}
                                    onClick={() => updateGuideStyle(st)}
                                    title={`切换 AI 讲解风格：${guideStyleLabel(st)}`}
                                  >
                                    {guideStyleLabel(st)}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleGenerateStudyGuide}
                        disabled={generatingGuide}
                        aria-busy={generatingGuide}
                        className={
                          !guide
                            ? "apple-btn-primary !h-7 !py-0 !px-3 !text-[12px] disabled:opacity-60"
                            : `inline-flex items-center gap-1.5 h-7 px-3 rounded-full border ${ts.border} text-[12px] font-medium transition-colors disabled:opacity-60 ${ts.title} hover:bg-current/[0.06]`
                        }
                        title={
                          aiReady
                            ? `按「${guideStyleLabel(guideStyle)}」生成导读、译文、X-Ray 句式与微测验`
                            : "点击前往设置连接 AI"
                        }
                      >
                        {generatingGuide ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                        )}
                        <span className="tabular-nums">
                          {generatingGuide && guideProgress
                            ? `精讲中 ${guideProgress.batch}/${guideProgress.totalBatches}…`
                            : generatingGuide
                            ? "生成中…"
                            : !guide
                            ? "AI 精讲"
                            : pageMissingAnnotations
                            ? "补全精讲"
                            : "重新精讲"}
                        </span>
                      </button>
                    </div>
                  </div>

                  {generatingGuide && guideProgress && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`pt-2.5 flex items-center justify-between gap-3 text-[12px] ${ts.muted}`}
                    >
                      <span className="tabular-nums">
                        正在按「{guideStyleLabel(guideStyle)}」分批生成导读、思考题与逐段精讲（第 {guideProgress.batch}/{guideProgress.totalBatches} 批，已完成 {guideProgress.doneParagraphs}/{guideProgress.totalParagraphs} 段）…
                      </span>
                      <button
                        type="button"
                        onClick={() => guideAbortRef.current?.abort()}
                        className="shrink-0 text-[#6e6e73] hover:text-current underline underline-offset-2"
                      >
                        停止
                      </button>
                    </div>
                  )}

                  {guideError && !generatingGuide && (
                    <div
                      role="alert"
                      className="mt-2.5 rounded-xl border border-[#FF3B30]/20 bg-[#FF3B30]/[0.05] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                    >
                      <span className="text-[#D70015] leading-snug">{guideError}</span>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={handleGenerateStudyGuide}
                          className="text-[#0071E3] font-medium hover:underline"
                        >
                          重试
                        </button>
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className={`${ts.muted} hover:text-current`}
                        >
                          检查 AI 设置
                        </button>
                        <button
                          type="button"
                          onClick={() => setGuideError(null)}
                          aria-label="关闭错误提示"
                          className={`${ts.muted} hover:text-current`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {!aiReady && !guide && !guideError && (
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className={ts.muted}>
                        词典词组已自动标注；连接 AI 后可补充导读、译文与长难句结构拆解。
                      </span>
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="text-[#0071E3] font-medium hover:underline"
                      >
                        去设置
                      </button>
                    </div>
                  )}
                </div>

                {(guide?.intro || activeDoc.summary) && (
                  <section className="space-y-2">
                    <h2 className={`text-[13px] font-semibold tracking-wide uppercase ${ts.muted}`}>
                      导读
                    </h2>
                    <p className={`text-[15.5px] leading-[1.85] ${ts.body}`}>
                      {guide?.intro || activeDoc.summary}
                    </p>
                  </section>
                )}

                {guide?.questions && guide.questions.length > 0 && (
                  <section className="space-y-2.5">
                    <h2 className={`text-[13px] font-semibold tracking-wide uppercase ${ts.muted}`}>
                      思考题
                    </h2>
                    <div className={`divide-y ${ts.border} border-y ${ts.border}`}>
                      {guide.questions.map((q, qIdx) => {
                        const open = Boolean(expandedQuestionIdx[qIdx]);
                        return (
                          <div key={qIdx} className="py-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedQuestionIdx((prev) => ({
                                  ...prev,
                                  [qIdx]: !prev[qIdx],
                                }))
                              }
                              className="w-full text-left flex items-start justify-between gap-4 group"
                            >
                              <span
                                className={`text-[14.5px] font-medium leading-relaxed ${ts.title} group-hover:text-[#0071E3] transition-colors`}
                              >
                                {q.question}
                              </span>
                              <span
                                className={`text-[12px] ${ts.muted} shrink-0 flex items-center gap-0.5 pt-0.5`}
                              >
                                {open ? "收起" : "提示"}
                                {open ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </span>
                            </button>
                            {open && q.hint && (
                              <p
                                className={`mt-2.5 pl-3 text-[13px] ${ts.muted} leading-relaxed border-l-2 border-current/20`}
                              >
                                {q.hint}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showGuideAnnotations && (() => {
                  const warmupItems = preReadWarmupItems;
                  if (warmupItems.length === 0 && !lastKnownUndo) return null;
                  return (
                    <section className="space-y-3" data-warmup-ledger>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2">
                          <span className={`text-[12.5px] font-semibold tracking-[-0.01em] ${ts.title}`}>
                            60 秒读前词块热身
                          </span>
                          {warmupItems.length > 0 && (
                            <span className={`text-[12px] tabular-nums ${ts.muted}`}>
                              {warmupItems.length} 项
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          {lastKnownUndo && (
                            <button
                              type="button"
                              onClick={undoMarkWordAsKnown}
                              className="text-[12px] text-[#0071E3] hover:underline"
                            >
                              撤销已熟「{lastKnownUndo}」
                            </button>
                          )}
                          {warmupItems.length > 0 && !warmupCollapsed && (
                            <button
                              type="button"
                              onClick={() => {
                                for (const item of warmupItems) {
                                  if (item.kind === "phrase" && item.phrase) {
                                    saveGuidePhraseToVocab(item.paragraphIndex, item.paragraphText, item.phrase, true);
                                  } else if (item.kind === "word" && item.word) {
                                    saveGuideAdvancedWordToVocab(item.paragraphIndex, item.paragraphText, item.word, true);
                                  }
                                }
                                showToast(`已将 ${warmupItems.length} 个热身词块全部加入单词本`);
                              }}
                              className={`text-[12px] ${ts.muted} hover:text-[#0071E3] transition-colors`}
                            >
                              全部加入词本
                            </button>
                          )}
                          {warmupItems.length > 0 && (
                            <button
                              type="button"
                              aria-expanded={!warmupCollapsed}
                              aria-controls="warmup-ledger-grid"
                              onClick={() => updateWarmupCollapsed(!warmupCollapsed)}
                              className={`inline-flex items-center gap-0.5 text-[12px] ${ts.muted} hover:text-current transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1`}
                            >
                              {warmupCollapsed ? "展开" : "收起"}
                              {warmupCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>
                      {!warmupCollapsed && warmupItems.length > 0 && (
                        <div id="warmup-ledger-grid" className={`grid grid-cols-1 sm:grid-cols-2 gap-x-8 border-t ${ts.border}`}>
                          {warmupItems.map((item) => (
                            <div
                              key={`${item.kind}-${item.key}`}
                              className={`group flex items-center justify-between gap-3 py-2.5 border-b ${ts.border}`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline gap-1.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const el = document.getElementById(`para-${item.paragraphIndex}`);
                                      if (el) {
                                        el.scrollIntoView({ behavior: "smooth", block: "center" });
                                        setFlashedPara(item.paragraphIndex);
                                        setTimeout(() => setFlashedPara(null), 1500);
                                      }
                                    }}
                                    className={`text-[13.5px] font-semibold tracking-[-0.01em] ${ts.title} hover:text-[#0071E3] transition-colors truncate text-left`}
                                    title="点击跳到首次出现段落"
                                  >
                                    {item.label}
                                  </button>
                                  {item.count > 1 && (
                                    <span className={`text-[11px] tabular-nums ${ts.muted} opacity-60 shrink-0`}>
                                      ×{item.count}
                                    </span>
                                  )}
                                </div>
                                {item.meaning && (
                                  <p className={`mt-0.5 text-[12px] leading-snug ${ts.muted} truncate`} title={item.meaning}>
                                    {item.meaning}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => markWordAsKnown(item.key)}
                                  className={`text-[11px] px-2 py-1 rounded-full ${ts.muted} opacity-70 group-hover:opacity-100 hover:bg-current/[0.07] transition-all`}
                                  title="已认识此词，不再高亮"
                                >
                                  已熟
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (item.kind === "phrase" && item.phrase) {
                                      saveGuidePhraseToVocab(item.paragraphIndex, item.paragraphText, item.phrase);
                                    } else if (item.kind === "word" && item.word) {
                                      saveGuideAdvancedWordToVocab(item.paragraphIndex, item.paragraphText, item.word);
                                    }
                                  }}
                                  className={`w-7 h-7 rounded-full inline-flex items-center justify-center ${ts.muted} opacity-75 group-hover:opacity-100 hover:bg-current/[0.07] hover:text-[#0071E3] transition-all`}
                                  title="加入单词本"
                                  aria-label={`将 ${item.label} 加入单词本`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })()}
              </div>
              );
            })()}

            <div className={`mb-8 border-b ${ts.border}`} />

            {/* MAIN FLOWING EDITORIAL PARAGRAPHS */}
            <div
              className={
                lineSpacing === "compact"
                  ? "space-y-5"
                  : lineSpacing === "relaxed"
                  ? "space-y-9"
                  : "space-y-7"
              }
            >
              {activeDoc.paragraphs.slice(pageStart, pageEnd).map((para, offset) => {
                const idx = pageStart + offset;
                const isH1 = para.startsWith("# ");
                const isH2 = para.startsWith("## ");
                const isH3 = para.startsWith("### ");
                const isHeading = isH1 || isH2 || isH3;
                const isQuote = para.startsWith("> ");
                const isBulletPara = para.startsWith("• ") || para.startsWith("•");
                const isOrderedPara = /^\d{1,2}[.)]\s+\S/.test(para);
                const isListPara = (isBulletPara || isOrderedPara) && !isHeading;
                const prevPara = idx > 0 ? activeDoc.paragraphs[idx - 1] : "";
                const prevIsList = prevPara.startsWith("•") || /^\d{1,2}[.)]\s+\S/.test(prevPara);
                const isCode = para.startsWith("[代码块]\n");
                const imageBlock = parseImageParagraph(para);
                const tableData = activeDoc.meta?.tables?.[idx];
                const isCalloutCard = Boolean(activeDoc.meta?.cards?.[idx]);
                const nearChapterStart = (() => {
                  if (!imageBlock) return false;
                  if (!(activeDoc.meta?.contentType === "book" || (activeDoc.meta?.chapters && activeDoc.meta.chapters.length > 0))) return false;
                  for (let k = idx - 1; k >= Math.max(0, idx - 3); k--) {
                    const p = activeDoc.paragraphs[k] || "";
                    if (p.startsWith("# ")) return true;
                    if (p.trim().length > 0 && !p.startsWith("## ")) return false;
                  }
                  return false;
                })();

                const paraTranslation = translations[String(idx)];
                const paraHasUnansweredQuiz =
                  readerMode === "guide" &&
                  quizFirstMode &&
                  Boolean(guide?.paragraphAnnotations?.[String(idx)]?.quiz) &&
                  !revealedQuizParas[idx];
                const showSingleParaTrans =
                  readerMode === "guide"
                    ? showTranslations && Boolean(paraTranslation) && !paraHasUnansweredQuiz
                    : Boolean(revealedParaTrans[idx]) && Boolean(paraTranslation);
                const isCurrentlySpoken = status !== "idle" && playingParaIdx === idx;
                const activeFocusIdx = status !== "idle" ? playingParaIdx : scrollParaIdx;
                const isDimmedByFocus = focusMode && idx !== activeFocusIdx;
                const focusDimClass = isDimmedByFocus
                  ? "opacity-30 hover:opacity-95 transition-opacity duration-200"
                  : "transition-opacity duration-200";
                const speechLabel = !isCurrentlySpoken ? "朗读本段" : isPlaying ? "暂停本段" : "继续本段";

                const isBilingualSplit =
                  readerMode === "guide" && showTranslations && bilingualLayout === "split";

                if (isHeading) {
                  const headingText = para.replace(/^#{1,3}\s+/, "");
                  const showHeadingTrans = readerMode === "guide" && showTranslations && Boolean(paraTranslation);
                  return (
                    <div
                      key={idx}
                      id={`para-${idx}`} data-para-index={idx}
                      className={`${isPdf && /^#{1,3} /.test(prevPara) ? "!mt-2" : isH3 ? "pt-3 pb-0.5" : "pt-6 pb-1"} ${isListPara ? "!mt-2" : ""} ${flashedPara === idx ? "anchor-flash" : ""} ${focusDimClass} ${
                        isBilingualSplit && showHeadingTrans ? "md:grid md:grid-cols-2 md:gap-7 md:items-baseline" : ""
                      }`}
                    >
                      <h2
                        className={`${isH3 ? "font-sans" : "font-serif-reading"} font-semibold ${ts.title} tracking-tight ${
                          isH1 ? "!font-serif-reading !font-bold text-2xl" : isH2 ? "!font-serif-reading !font-bold text-[21px]" : "text-[16.5px]"
                        }`}
                      >
                        {headingText}
                      </h2>
                      {showHeadingTrans && (
                        <p className={`text-sm ${ts.muted} mt-1 ${isBilingualSplit ? "md:mt-0 md:border-l md:border-current/10 md:pl-5" : ""}`}>
                          {paraTranslation}
                        </p>
                      )}
                    </div>
                  );
                }

                if (imageBlock) {
                  const caption = sanitizeImageCaption(imageBlock.alt, imageBlock.url);
                  return (
                    <figure
                      key={idx}
                      id={`para-${idx}`} data-para-index={idx}
                      className={`my-2 rounded-xl overflow-hidden ${
                        nearChapterStart ? "flex flex-col items-center" : `border ${ts.border}`
                      } ${flashedPara === idx ? "anchor-flash" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxImage({ url: imageBlock.url, alt: caption })}
                        className={`${nearChapterStart ? "inline-block w-auto max-w-full" : "block w-full"} text-left cursor-zoom-in group/img`}
                        title="点击查看大图"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imageBlock.url}
                          referrerPolicy="no-referrer"
                          alt={caption || "文章插图"}
                          loading="lazy"
                          className={
                            nearChapterStart
                              ? "mx-auto w-auto max-w-full max-h-[250px] sm:max-h-[290px] object-contain rounded-lg transition-transform duration-200 group-hover/img:opacity-95"
                              : "w-full max-h-[440px] object-contain mx-auto bg-white/40 transition-transform duration-200 group-hover/img:scale-[1.005]"
                          }
                        />
                      </button>
                      {caption && (
                        <figcaption className={`px-4 py-2 text-xs text-center ${ts.muted} border-t ${ts.border}`}>
                          {caption}
                        </figcaption>
                      )}
                    </figure>
                  );
                }

                if (tableData && Array.isArray(tableData.headers) && Array.isArray(tableData.rows)) {
                  return (
                    <div
                      key={idx}
                      id={`para-${idx}`} data-para-index={idx}
                      className={`my-3 overflow-x-auto ${flashedPara === idx ? "anchor-flash" : ""}`}
                    >
                      <table className="w-full border-collapse text-left text-[13px] sm:text-[13.5px] leading-[1.65]">
                        <thead>
                          <tr>
                            {tableData.headers.map((h, ci) => (
                              <th
                                key={ci}
                                className={`py-2.5 px-3 font-semibold ${ts.title} border-b-2 ${ts.border} whitespace-nowrap`}
                                style={{ minWidth: ci === 0 ? "9em" : undefined }}
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {tableData.rows.map((row, ri) => (
                            <tr key={ri}>
                              {tableData.headers.map((_, ci) => (
                                <td
                                  key={ci}
                                  className={`py-2.5 px-3 align-top border-b last:border-b-0 ${ts.border} ${ts.body} ${ci === 1 && tableData.headers.length >= 3 ? `font-medium ${ts.title}` : ""}`}
                                >
                                  {row[ci] || ""}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                if (isCode) {
                  const codeBody = para.replace(/^\[代码块\]\n/, "");
                  return (
                    <pre
                      key={idx}
                      id={`para-${idx}`} data-para-index={idx}
                      className={`p-4 rounded-xl bg-stone-900 text-stone-100 text-xs overflow-x-auto leading-relaxed ${
                        flashedPara === idx ? "anchor-flash" : ""
                      }`}
                    >
                      <code>{codeBody}</code>
                    </pre>
                  );
                }

                const mergedGuide =
                  readerMode === "guide" && showGuideAnnotations
                    ? mergeParagraphGuideAnnotations(
                        para,
                        currentDictPhrases[String(idx)],
                        guide?.paragraphAnnotations?.[String(idx)],
                        { includeRuleStructures: true }
                      )
                    : null;
                const paraDiscourseMarkers =
                  readerMode === "guide" && showGuideAnnotations && showDiscourseMap
                    ? scanDiscourseMarkers(para)
                    : undefined;
                const paraAdvancedWords =
                  readerMode === "guide" && showGuideAnnotations && guideVocabLevel !== "off"
                    ? (currentDictAdvanced[String(idx)] || []).filter(
                        (aw) => !masteredWordSet.has(normalizeVocabLemma(aw.lemma || aw.word))
                      )
                    : undefined;

                return (
                  <div
                    key={idx}
                    id={`para-${idx}`} data-para-index={idx}
                    onClick={() => {
                      if (focusMode && scrollParaIdx !== idx) setScrollParaIdx(idx);
                    }}
                    className={`group/para reader-paragraph ${ts.body} ${focusDimClass} ${
                      isCalloutCard
                        ? `rounded-2xl border ${ts.subtleCard} !mt-6 px-5 py-4 sm:px-6 sm:py-5`
                        : isListPara && prevIsList
                        ? "rounded-xl !mt-2.5"
                        : "rounded-xl"
                    } ${flashedPara === idx ? "anchor-flash -mx-3 px-3 py-2" : isCurrentlySpoken ? (isDarkSurface ? "ring-1 ring-[#64D2FF]/25 bg-[#64D2FF]/[0.05] -mx-3 px-3 py-2" : "ring-1 ring-[#0071E3]/20 bg-[#0071E3]/[0.03] -mx-3 px-3 py-2") : ""} ${
                      isBilingualSplit && showSingleParaTrans ? "md:grid md:grid-cols-2 md:gap-8 md:items-start" : ""
                    }`}
                  >
                    <div className={`relative ${isCalloutCard ? "text-[0.94em] leading-[1.8]" : fontClass}`}>
                      <button
                        aria-label={speechLabel}
                        title={speechLabel}
                        data-active={isCurrentlySpoken}
                        onClick={() => isCurrentlySpoken ? toggleAudioPlay(idx) : play(idx, 0, undefined, true)}
                        className={`reader-action ${isCalloutCard ? "-left-11 sm:-left-[54px]" : "-left-10"}`}
                      >
                        {!isCurrentlySpoken ? <AudioLines size={20} strokeWidth={1.8} /> : isPlaying
                          ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                      </button>
                      <p
                        onMouseUp={(e) => handleParagraphMouseUp(e, idx, para, isQuote)}
                        style={
                          isBulletPara
                            ? { paddingLeft: "1.35em", textIndent: "-1.35em" }
                            : isOrderedPara
                            ? { paddingLeft: "1.75em", textIndent: "-1.75em" }
                            : undefined
                        }
                        className={`${isCalloutCard ? "font-sans" : "font-serif-reading"} ${ts.body} selection:bg-[#0071E3]/15 ${
                          isQuote ? "pl-4 border-l-2 border-current/25" : ""
                        }`}
                      >
                        {renderHighlightedParagraph(para, idx, isQuote, mergedGuide?.phrases, {
                          discourseMarkers: paraDiscourseMarkers,
                          advancedWords: paraAdvancedWords,
                          showInlineGloss: showInlineGloss && guideVocabLevel !== "off",
                        })}
                      </p>
                      {readerMode === "guide" && showGuideAnnotations && showChunking && (
                        <div
                          className={`mt-2 px-3 py-2 rounded-xl border ${ts.subtleCard} font-serif-reading text-[13px] leading-relaxed ${ts.muted}`}
                        >
                          <span className="text-[10.5px] font-sans font-medium uppercase tracking-wide opacity-70 mr-2">
                            意群断句
                          </span>
                          {formatChunkedSentence(para)}
                        </div>
                      )}
                      {readerMode === "original" && paraTranslation && (
                        <button
                          onClick={() => setRevealedParaTrans(prev => ({ ...prev, [idx]: !prev[idx] }))}
                          className={`reader-action ${isCalloutCard ? "-right-11 sm:-right-[54px]" : "-right-10"}`}
                          title={revealedParaTrans[idx] ? "收起译文" : "查看译文"}
                          aria-label={revealedParaTrans[idx] ? "收起本段译文" : "显示本段译文"}
                          aria-expanded={Boolean(revealedParaTrans[idx])}
                        >
                          <Languages size={18} strokeWidth={1.65} />
                        </button>
                      )}
                    </div>

                    {/* Paragraph Translation (in Guide mode or toggled per-paragraph in Original mode) */}
                    {showSingleParaTrans && (
                      <p
                        tabIndex={readerMode === "guide" && blurChinese ? 0 : undefined}
                        className={`${
                          isBilingualSplit
                            ? "mt-3 md:mt-0 border-l border-current/12 md:border-current/10 pl-4 md:pl-6"
                            : "mt-3 border-l border-current/15 pl-4"
                        } text-[clamp(14.5px,1.02vw,16px)] leading-[1.82] ${ts.muted} ${
                          readerMode === "guide" && blurChinese ? "blur-spoiler" : ""
                        }`}
                        title={readerMode === "guide" && blurChinese ? "悬停或点击查看中文译文" : undefined}
                      >
                        {paraTranslation}
                      </p>
                    )}

                    {/* Per-paragraph Guide Annotations: Zero-AI + AI Deep Intensive Reading Coach */}
                    {mergedGuide && (
                      <div className={isBilingualSplit && showSingleParaTrans ? "md:col-span-2" : ""}>
                        {renderAnnotations(idx, para, mergedGuide, paraDiscourseMarkers)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* GUIDE MODE FOOTER: 本页词组与超纲词汇总 / 生词 / 划线句子 / 拓展阅读 */}
            {readerMode === "guide" && (
              <div className={`mt-14 pt-10 border-t ${ts.border} space-y-12`}>
                {(() => {
                  const phraseMap = new Map<
                    string,
                    { phrase: GuidePhraseAnnotation; paragraphIndex: number; paragraphText: string }
                  >();
                  const advMap = new Map<
                    string,
                    { word: GuideAdvancedWord; paragraphIndex: number; paragraphText: string }
                  >();
                  for (let i = pageStart; i < pageEnd; i++) {
                    const pText = activeDoc.paragraphs[i] || "";
                    if (!pText.trim() || isNonTextParagraph(pText) || /^#{1,3}\s+/.test(pText)) continue;
                    const m = mergeParagraphGuideAnnotations(
                      pText,
                      currentDictPhrases[String(i)],
                      guide?.paragraphAnnotations?.[String(i)]
                    );
                    for (const p of m.phrases) {
                      const k = normalizeVocabLemma(p.lemma || p.text);
                      if (!phraseMap.has(k)) {
                        phraseMap.set(k, { phrase: p, paragraphIndex: i, paragraphText: pText });
                      }
                    }
                    if (guideVocabLevel !== "off") {
                      for (const aw of currentDictAdvanced[String(i)] || []) {
                        const k = normalizeVocabLemma(aw.lemma || aw.word);
                        if (!masteredWordSet.has(k) && !advMap.has(k)) {
                          advMap.set(k, { word: aw, paragraphIndex: i, paragraphText: pText });
                        }
                      }
                    }
                  }
                  const allPhrases = Array.from(phraseMap.values());
                  const filteredPhrases =
                    footerPhraseFilter === "all"
                      ? allPhrases
                      : allPhrases.filter((item) => item.phrase.source === footerPhraseFilter);
                  const unsavedFiltered = filteredPhrases.filter(
                    (item) => !savedWordSet.has(normalizeVocabLemma(item.phrase.lemma || item.phrase.text))
                  );
                  const allAdv = Array.from(advMap.values());
                  const unsavedAdv = allAdv.filter(
                    (item) => !savedWordSet.has(normalizeVocabLemma(item.word.lemma || item.word.word))
                  );
                  if (allPhrases.length === 0 && allAdv.length === 0) return null;
                  const pageDomain = detectArticleDomain(activeDoc.paragraphs.slice(pageStart, pageEnd));
                  return (
                    <section className="space-y-5" data-footer-glossary>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className={`text-[18px] font-semibold tracking-[-0.015em] ${ts.title}`}>本页词组与超纲词汇总</h2>
                        <div className="flex flex-wrap items-center gap-2">
                          {allPhrases.length > 0 && (
                            <div className="inline-flex apple-segmented !p-0.5 [&>button]:!px-2 [&>button]:!py-1 [&>button]:!text-[11px]">
                              {([
                                ["all", "全部"],
                                ["oxford", "牛津"],
                                ["dict", "核心"],
                                ["ai", "AI"],
                              ] as const).map(([val, label]) => (
                                <button
                                  key={val}
                                  type="button"
                                  data-active={footerPhraseFilter === val}
                                  onClick={() => setFooterPhraseFilter(val)}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          )}
                          {unsavedFiltered.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                for (const item of unsavedFiltered) {
                                  saveGuidePhraseToVocab(item.paragraphIndex, item.paragraphText, item.phrase, true);
                                }
                                showToast(`已批量加入 ${unsavedFiltered.length} 条词组到单词本`);
                              }}
                              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full border ${ts.border} text-[11.5px] ${ts.title} hover:bg-current/[0.06] transition-colors`}
                            >
                              <Plus className="w-3 h-3" />
                              <span>批量加入单词本 ({unsavedFiltered.length})</span>
                            </button>
                          )}
                        </div>
                      </div>
                      {filteredPhrases.length > 0 && (
                        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-8 border-t ${ts.border}`}>
                          {filteredPhrases.map(({ phrase: p, paragraphIndex: pIdx, paragraphText: pText }) => {
                            const saved = savedWordSet.has(normalizeVocabLemma(p.lemma || p.text));
                            const srcLabel = p.source === "oxford" ? "牛津" : p.source === "ai" ? "AI" : "核心";
                            const cleanMeaning =
                              p.source === "ai"
                                ? p.meaning
                                : resolveContextualGloss(p.lemma || p.text, p.meaning || "", pageDomain, pText);
                            return (
                              <div
                                key={`${p.text}-${pIdx}`}
                                className={`group flex items-center justify-between gap-3 py-2.5 border-b ${ts.border}`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-baseline gap-1.5 min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const el = document.getElementById(`para-${pIdx}`);
                                        if (el) {
                                          el.scrollIntoView({ behavior: "smooth", block: "center" });
                                          setFlashedPara(pIdx);
                                          setTimeout(() => setFlashedPara(null), 1500);
                                        }
                                      }}
                                      className={`text-[13.5px] font-semibold tracking-[-0.01em] ${ts.title} hover:text-[#0071E3] transition-colors truncate text-left`}
                                      title="点击跳到原文段落"
                                    >
                                      {p.text}
                                    </button>
                                    <span className={`text-[10.5px] ${ts.muted} opacity-60 shrink-0`}>
                                      {srcLabel}
                                    </span>
                                  </div>
                                  {cleanMeaning && (
                                    <p className={`mt-0.5 text-[12px] leading-snug ${ts.muted} truncate`} title={cleanMeaning}>
                                      {cleanMeaning}
                                    </p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  disabled={saved}
                                  onClick={() => !saved && saveGuidePhraseToVocab(pIdx, pText, { ...p, meaning: cleanMeaning || p.meaning })}
                                  className={`w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 transition-all ${
                                    saved
                                      ? `${ts.muted} opacity-60`
                                      : `${ts.muted} opacity-75 group-hover:opacity-100 hover:bg-current/[0.07] hover:text-[#0071E3]`
                                  }`}
                                  title={saved ? "已在单词本" : "加入单词本"}
                                >
                                  {saved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {allAdv.length > 0 && (
                        <div className="space-y-3 pt-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className={`text-[12.5px] font-semibold tracking-[-0.01em] ${ts.title}`}>
                              {guideVocabLevelLabel(guideVocabLevel)}超纲词
                              <span className={`ml-1.5 text-[12px] font-normal tabular-nums ${ts.muted}`}>
                                {allAdv.length} 项
                              </span>
                            </div>
                            {unsavedAdv.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  for (const item of unsavedAdv) {
                                    saveGuideAdvancedWordToVocab(item.paragraphIndex, item.paragraphText, item.word, true);
                                  }
                                  showToast(`已批量加入 ${unsavedAdv.length} 个超纲词到单词本`);
                                }}
                                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full border ${ts.border} text-[11.5px] ${ts.title} hover:bg-current/[0.06] transition-colors`}
                              >
                                <Plus className="w-3 h-3" />
                                <span>批量加入超纲词 ({unsavedAdv.length})</span>
                              </button>
                            )}
                          </div>
                          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-8 border-t ${ts.border}`}>
                            {allAdv.map(({ word: aw, paragraphIndex: pIdx, paragraphText: pText }) => {
                              const saved = savedWordSet.has(normalizeVocabLemma(aw.lemma || aw.word));
                              const cleanMeaning = resolveContextualGloss(
                                aw.lemma || aw.word,
                                aw.shortMeaning || "",
                                pageDomain,
                                pText
                              );
                              return (
                                <div
                                  key={`${aw.lemma}-${pIdx}`}
                                  className={`group flex items-center justify-between gap-3 py-2.5 border-b ${ts.border}`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const el = document.getElementById(`para-${pIdx}`);
                                        if (el) {
                                          el.scrollIntoView({ behavior: "smooth", block: "center" });
                                          setFlashedPara(pIdx);
                                          setTimeout(() => setFlashedPara(null), 1500);
                                        }
                                      }}
                                      className={`text-[13.5px] font-semibold tracking-[-0.01em] ${ts.title} hover:text-[#0071E3] transition-colors truncate text-left block max-w-full`}
                                      title="点击跳到原文段落"
                                    >
                                      {aw.word}
                                    </button>
                                    {cleanMeaning && (
                                      <p className={`mt-0.5 text-[12px] leading-snug ${ts.muted} truncate`} title={cleanMeaning}>
                                        {cleanMeaning}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={saved}
                                    onClick={() =>
                                      !saved && saveGuideAdvancedWordToVocab(pIdx, pText, { ...aw, shortMeaning: cleanMeaning || aw.shortMeaning })
                                    }
                                    className={`w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 transition-all ${
                                      saved
                                        ? `${ts.muted} opacity-60`
                                        : `${ts.muted} opacity-75 group-hover:opacity-100 hover:bg-current/[0.07] hover:text-[#0071E3]`
                                    }`}
                                    title={saved ? "已在单词本" : "加入单词本"}
                                  >
                                    {saved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </section>
                  );
                })()}

                <section className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h2 className={`text-[18px] font-semibold ${ts.title}`}>生词</h2>
                    <span className={`text-xs ${ts.muted}`}>共 {docWordCards.length} 词</span>
                  </div>
                  {docWordCards.length === 0 ? (
                    <p className={`text-sm ${ts.muted}`}>
                      在原文单击生词并加入单词本后，会自动汇总到这里。
                    </p>
                  ) : (
                    <div className="space-y-5">
                      {docWordCards.map(({ card, firstHighlight, totalOccurrences }) => (
                        <div
                          key={card.id}
                          className={`pb-5 border-b ${ts.border} last:border-b-0 flex items-start justify-between gap-4`}
                        >
                          <div className="space-y-1.5 flex-1">
                            <div className="flex items-center gap-2.5">
                              <span className={`text-lg font-bold ${ts.title}`}>{card.word}</span>
                              {card.phonetic && (
                                <span className={`text-sm ${ts.muted}`}>{card.phonetic}</span>
                              )}
                            </div>
                            <p className={`text-sm ${ts.body} pl-3 leading-relaxed`}>
                              {card.pos && (
                                <span className={`${ts.muted} italic mr-1.5`}>{card.pos}</span>
                              )}
                              {card.meaning}
                            </p>
                            <div className="pl-3 pt-1 flex flex-wrap items-center gap-3 text-xs">
                              <button
                                onClick={() => {
                                  setReaderMode("original");
                                  onJumpToSource(
                                    activeDoc.id,
                                    firstHighlight.paragraphIndex,
                                    firstHighlight.id,
                                    firstHighlight.selectedText
                                  );
                                }}
                                className="text-[#0071E3] hover:underline font-medium"
                              >
                                回原文第 {firstHighlight.paragraphIndex + 1} 段定位 ↑
                              </button>
                              <button
                                onClick={() => onOpenWordInVocab(card.lemma)}
                                className={`${ts.muted} hover:underline`}
                              >
                                查看全部 {totalOccurrences} 处跨文章语境 →
                              </button>
                            </div>
                          </div>
                          <button
                            onClick={() => speakOnce(card.word)}
                            className={`p-2 rounded-full ${ts.muted} hover:bg-current/[0.07] shrink-0`}
                            title="听发音"
                          >
                            <Volume2 className="w-5 h-5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h2 className={`text-[18px] font-semibold ${ts.title}`}>划线句子</h2>
                    <span className={`text-xs ${ts.muted}`}>共 {docSentences.length} 句</span>
                  </div>
                  {docSentences.length === 0 ? (
                    <p className={`text-sm ${ts.muted}`}>
                      在原文选中句子并保存后，会显示在这里。
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {docSentences.map((s, sIdx) => (
                        <div key={s.id} className={`rounded-2xl border ${ts.subtleCard} p-5 space-y-2.5`}>
                          <div className="flex items-center justify-between">
                            <span className={`text-xs font-semibold ${isDarkSurface ? "text-[#64D2FF]" : "text-[#0071E3]"}`}>
                              长难句 {sIdx + 1} · P{s.paragraphIndex + 1}
                            </span>
                            <button
                              onClick={() => jumpToHighlightAndOpenPopover(s)}
                              className={`text-xs ${ts.muted} hover:underline`}
                            >
                              跳回原文定位 ↑
                            </button>
                          </div>
                          <p className={`font-serif-reading text-base ${ts.title} leading-relaxed`}>
                            {s.selectedText}
                          </p>
                          {s.translation && (
                            <p className={`text-sm ${ts.muted} leading-relaxed`}>{s.translation}</p>
                          )}
                          {s.grammarNote && (
                            <p className={`text-xs ${ts.muted} pt-1 leading-relaxed`}>
                              <strong className={ts.title}>句法拆解：</strong>
                              {s.grammarNote}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {relatedDocs.length > 0 && (
                <section className="space-y-4">
                  <h2 className={`text-[18px] font-semibold ${ts.title} flex items-center gap-2`}>
                    <Network className={`w-4 h-4 ${ts.muted}`} />
                    知识关联推荐
                  </h2>
                  <div className="space-y-3">
                    {relatedDocs.map((rel) => (
                      <button
                        key={rel.doc.id}
                        onClick={() => {
                          onSelectDoc(rel.doc.id);
                          setReaderMode("original");
                        }}
                        className={`w-full text-left rounded-2xl border ${ts.subtleCard} hover:border-current/25 p-4 transition-colors flex items-center justify-between gap-4`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className={`text-[11.5px] ${ts.muted} flex flex-wrap items-center gap-1.5`}>
                            <BookOpen className="w-3 h-3 shrink-0" />
                            <span>{rel.reason}</span>
                          </div>
                          <div className={`font-semibold text-sm ${ts.title} truncate`}>
                            {rel.doc.title}
                          </div>
                          {rel.sharedWords.length > 0 && (
                            <p className={`text-[11.5px] ${ts.muted} opacity-80 truncate pt-0.5`}>
                              共同词汇：{rel.sharedWords.slice(0, 4).join(" · ")}
                            </p>
                          )}
                        </div>
                        <ArrowUpRight className={`w-4 h-4 ${ts.muted} shrink-0`} />
                      </button>
                    ))}
                  </div>
                </section>
                )}
              </div>
            )}

            {/* Bottom Pagination (intermediate pages of long books) OR End-of-article completion */}
            {paged && page < starts.length - 1 ? (
              <div className={`mt-12 pt-6 border-t ${ts.border} flex items-center justify-between gap-3 text-[13px] tabular-nums`}>
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => turnPage(page - 1)}
                  className={`px-4 py-2 rounded-full border ${ts.border} ${ts.title} hover:bg-current/[0.06] disabled:opacity-35 transition-colors`}
                >
                  上一页
                </button>
                <span className={`text-[12px] ${ts.muted}`}>
                  第 {page + 1} / {starts.length} 页
                </span>
                <button
                  type="button"
                  onClick={() => turnPage(page + 1)}
                  className="apple-btn-primary !px-5 !py-2 !text-[13px]"
                >
                  下一页
                </button>
              </div>
            ) : (
            <div className={`mt-14 pt-8 border-t ${ts.border} text-center space-y-4`}>
              {paged && page > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => turnPage(page - 1)}
                    className={`px-4 py-1.5 rounded-full border ${ts.border} text-[12.5px] ${ts.muted} hover:bg-current/[0.06] transition-colors`}
                  >
                    返回上一页（第 {page} / {starts.length} 页）
                  </button>
                </div>
              )}
              <div className={`text-[12px] tabular-nums ${ts.muted} flex flex-wrap items-center justify-center gap-2`}>
                {readSeconds >= 15 && (
                  <>
                    <span>阅读 {readTimeLabel}</span>
                    <span>·</span>
                  </>
                )}
                <span>查词 {docLookupCount} 次</span>
                <span>·</span>
                <span>生词 {docWordCards.length}</span>
                <span>·</span>
                <span>划线 {docSentences.length}</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => {
                    const nextStatus = activeDoc.status === "done" ? "reading" : "done";
                    onUpdateDocStatus(activeDoc.id, nextStatus);
                    if (nextStatus === "done") {
                      showToast("已标记为已读");
                    }
                  }}
                  className={
                    activeDoc.status === "done"
                      ? isDarkSurface
                        ? "inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-[13px] font-medium bg-[#64D2FF]/16 text-[#64D2FF] transition-colors hover:bg-[#64D2FF]/22"
                        : "inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-[13px] font-medium bg-[#0071E3]/10 text-[#0071E3] transition-colors hover:bg-[#0071E3]/15"
                      : "apple-btn-primary !px-7 !py-2.5 !text-[13px]"
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {activeDoc.status === "done" ? "已读完" : "标记为已读"}
                </button>
              </div>

              {(() => {
                const mastery = computeArticleMasterySummary({
                  docWordCards,
                  docSentencesCount: docSentences.length,
                  hasRetelling: Boolean(cornellNote?.retelling?.trim()),
                });
                const masteryPct = mastery.totalSteps > 0 ? Math.round((mastery.completedSteps / mastery.totalSteps) * 100) : 0;
                return (
                  <div className={`max-w-xl mx-auto rounded-2xl border ${ts.subtleCard} p-4 text-left space-y-3`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className={`text-[13px] font-semibold tracking-[-0.01em] ${ts.title}`}>本篇 2 分钟速通闭环</div>
                      <span className={`text-[11.5px] tabular-nums ${ts.muted}`}>
                        已完成 {mastery.completedSteps}/{mastery.totalSteps} 步
                      </span>
                    </div>
                    <div className="h-1 w-full rounded-full bg-current/[0.08] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${isDarkSurface ? "bg-white/85" : "bg-[#1d1d1f]"}`}
                        style={{ width: `${masteryPct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2 text-[12px]">
                      {mastery.totalWords > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border ${
                            mastery.unreviewedWords === 0
                              ? isDarkSurface
                                ? "border-white/25 bg-white text-[#1d1d1f] font-medium"
                                : "border-[#1d1d1f] bg-[#1d1d1f] text-white font-medium"
                              : `${ts.border} ${ts.muted}`
                          }`}
                        >
                          {mastery.unreviewedWords === 0 && <Check className="w-3 h-3" />}
                          生词核验 {mastery.reviewedWords}/{mastery.totalWords}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border ${
                          mastery.sentencesCount > 0
                            ? isDarkSurface
                              ? "border-white/25 bg-white text-[#1d1d1f] font-medium"
                              : "border-[#1d1d1f] bg-[#1d1d1f] text-white font-medium"
                            : `${ts.border} ${ts.muted}`
                        }`}
                      >
                        {mastery.sentencesCount > 0 && <Check className="w-3 h-3" />}
                        重点句沉淀 {mastery.sentencesCount} 句
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border ${
                          mastery.hasRetelling
                            ? isDarkSurface
                              ? "border-white/25 bg-white text-[#1d1d1f] font-medium"
                              : "border-[#1d1d1f] bg-[#1d1d1f] text-white font-medium"
                            : `${ts.border} ${ts.muted}`
                        }`}
                      >
                        {mastery.hasRetelling && <Check className="w-3 h-3" />}
                        核心复述 {mastery.hasRetelling ? "已完成" : "待写"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {mastery.nextAction === "review" && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenReviewForDoc ? onOpenReviewForDoc(activeDoc.id) : onNavigateTab("review")
                          }
                          className="apple-btn-primary !py-1.5 !px-3.5 !text-[12px]"
                        >
                          花 2 分钟复习本篇新词 ({mastery.unreviewedWords})
                        </button>
                      )}
                      {mastery.nextAction === "retell" && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenNotesForDoc ? onOpenNotesForDoc(activeDoc.id) : onNavigateTab("notes")
                          }
                          className="apple-btn-primary !py-1.5 !px-3.5 !text-[12px]"
                        >
                          去写 3 句核心复述
                        </button>
                      )}
                      {mastery.nextAction !== "review" && mastery.totalWords > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenReviewForDoc ? onOpenReviewForDoc(activeDoc.id) : onNavigateTab("review")
                          }
                          className={`text-[12px] px-2.5 py-1 rounded-full border ${ts.border} ${ts.muted} hover:bg-current/[0.07] transition-colors`}
                        >
                          复习本篇生词 ({mastery.totalWords})
                        </button>
                      )}
                      {mastery.nextAction !== "retell" && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenNotesForDoc ? onOpenNotesForDoc(activeDoc.id) : onNavigateTab("notes")
                          }
                          className={`text-[12px] px-2.5 py-1 rounded-full border ${ts.border} ${ts.muted} hover:bg-current/[0.07] transition-colors`}
                        >
                          打开康奈尔笔记
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {readerMode === "original" && relatedDocs.length > 0 && (
                <div className="pt-6 text-left max-w-2xl mx-auto space-y-3">
                  <div className={`text-[12.5px] font-semibold ${ts.title} flex items-center gap-1.5`}>
                    <Network className={`w-3.5 h-3.5 ${ts.muted}`} />
                    <span>知识关联推荐 · 延伸精读</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {relatedDocs.map((rel) => (
                      <button
                        key={rel.doc.id}
                        type="button"
                        onClick={() => onSelectDoc(rel.doc.id)}
                        className={`text-left rounded-xl border ${ts.subtleCard} hover:border-current/25 p-3 transition-colors flex flex-col justify-between gap-2`}
                      >
                        <div className="space-y-1">
                          <div className={`text-[13px] font-semibold ${ts.title} line-clamp-2`}>
                            {rel.doc.title}
                          </div>
                          <div className={`text-[11px] ${ts.muted}`}>
                            {rel.reason}
                          </div>
                        </div>
                        {rel.sharedWords.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {rel.sharedWords.slice(0, 3).map((w) => (
                              <span
                                key={w}
                                className={`text-[10px] px-1.5 py-0.5 rounded bg-current/[0.06] ${ts.muted}`}
                              >
                                {w}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}
          </article>
        </div>
        )}

        {/* Docked inline vocab drawer (flush above bottom toolbar, aligned to reading measure) */}
        {vocabDrawerOpen && (() => {
          const currentIdx = activeDrawerEntry
            ? docWordCards.findIndex(
                (x) => x.card.lemma.toLowerCase() === activeDrawerEntry.card.lemma.toLowerCase()
              )
            : -1;
          const goStep = (delta: number) => {
            if (docWordCards.length <= 1 || currentIdx < 0) return;
            const nextIdx = (currentIdx + delta + docWordCards.length) % docWordCards.length;
            setDrawerLemma(docWordCards[nextIdx].card.lemma);
          };

          return (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`relative shrink-0 border-t ${ts.border} ${ts.headerBg} z-30`}
            >
              <div className="reading-measure max-h-[42vh] overflow-y-auto py-4">
                {activeDrawerEntry ? (
                  <div className="px-1 py-0.5 space-y-3">
                    {/* Top Row: Editorial Serif Headword + Meta + Counter & Controls */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-baseline gap-2.5 flex-wrap">
                          <h3
                            className={`font-serif-reading text-[22px] font-bold tracking-tight leading-none ${ts.title}`}
                          >
                            {activeDrawerEntry.card.word}
                          </h3>
                          {activeDrawerEntry.card.pos && (
                            <span className="text-xs italic font-medium text-[#0071E3]">
                              {activeDrawerEntry.card.pos}
                            </span>
                          )}
                          {activeDrawerEntry.card.phonetic && (
                            <span className={`text-xs ${ts.muted} tracking-wide`}>
                              {activeDrawerEntry.card.phonetic}
                            </span>
                          )}
                        </div>
                        <p className={`text-[14px] ${ts.body} leading-relaxed`}>
                          {activeDrawerEntry.card.meaning}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => speakOnce(activeDrawerEntry.card.word)}
                          className={`p-1.5 rounded-full border ${ts.border} ${ts.muted} hover:text-[#0071E3] hover:border-[#0071E3]/40 transition-colors`}
                          title="朗读发音"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        {docWordCards.length > 1 && (
                          <div
                            className={`flex items-center rounded-full border ${ts.border} px-1 py-0.5 text-[11px] ${ts.muted}`}
                          >
                            <button
                              onClick={() => goStep(-1)}
                              className="px-1 hover:text-[#0071E3] transition-colors"
                              title="上一个重点词"
                            >
                              ‹
                            </button>
                            <span className="px-1 tabular-nums">
                              {currentIdx + 1}/{docWordCards.length}
                            </span>
                            <button
                              onClick={() => goStep(1)}
                              className="px-1 hover:text-[#0071E3] transition-colors"
                              title="下一个重点词"
                            >
                              ›
                            </button>
                          </div>
                        )}
                        <button
                          onClick={() => setVocabDrawerOpen(false)}
                          className={`p-1.5 rounded-full ${ts.muted} hover:bg-current/[0.07] transition-colors`}
                          title="收起 (Esc)"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Context Sentence from the Article */}
                    {activeDrawerEntry.firstHighlight.contextSentence && (
                      <p
                        className={`font-serif-reading italic text-[13px] leading-relaxed ${ts.muted} border-l-2 border-[#0071E3]/40 pl-3 line-clamp-2`}
                      >
                        “{activeDrawerEntry.firstHighlight.contextSentence}”
                      </p>
                    )}

                    {/* Collocations (subtle editorial chips) */}
                    {activeDrawerEntry.card.collocations &&
                      activeDrawerEntry.card.collocations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[10.5px] uppercase tracking-wider ${ts.muted} mr-0.5`}>
                            搭配
                          </span>
                          {activeDrawerEntry.card.collocations.slice(0, 4).map((c) => (
                            <span
                              key={c}
                              className={`px-2 py-0.5 rounded-md border ${ts.border} bg-black/[0.025] ${ts.body} text-[11.5px]`}
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      )}

                    {/* Bottom Bar: Minimal Word Index + Quiet Action Links */}
                    <div
                      className={`pt-2.5 border-t ${ts.border} flex items-center justify-between gap-3`}
                    >
                      <div className="flex items-center gap-1 overflow-x-auto min-w-0">
                        {docWordCards.map(({ card }) => {
                          const active =
                            card.lemma.toLowerCase() === activeDrawerEntry.card.lemma.toLowerCase();
                          return (
                            <button
                              key={card.id}
                              onClick={() => setDrawerLemma(card.lemma)}
                              className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition-all ${
                                active
                                  ? "bg-[#0071E3] text-white font-medium shadow-xs"
                                  : `${ts.muted} hover:bg-current/[0.07]`
                              }`}
                            >
                              {card.word}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-3 shrink-0 text-[11.5px]">
                        <button
                          onClick={() =>
                            onJumpToSource(
                              activeDoc.id,
                              activeDrawerEntry.firstHighlight.paragraphIndex,
                              activeDrawerEntry.firstHighlight.id,
                              activeDrawerEntry.firstHighlight.selectedText
                            )
                          }
                          className="inline-flex items-center gap-1 text-[#0071E3] hover:underline font-medium"
                        >
                          <MapPin className="w-3 h-3" />
                          P{activeDrawerEntry.firstHighlight.paragraphIndex + 1}
                        </button>
                        <button
                          onClick={() => {
                            onDeleteHighlight(activeDrawerEntry.firstHighlight.id);
                            showToast("已移除该处高亮");
                          }}
                          className={`inline-flex items-center rounded transition-colors active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${ts.muted} ${isDarkSurface ? "hover:text-[#FF453A]" : "hover:text-[#D70015]"}`}
                          title="移除该处划线"
                          aria-label="移除该处划线"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onOpenWordInVocab(activeDrawerEntry.card.lemma)}
                          className={`inline-flex items-center gap-0.5 ${ts.muted} hover:underline font-medium`}
                        >
                          词卡
                          {activeDrawerEntry.totalOccurrences > 1 && (
                            <span className="opacity-70">({activeDrawerEntry.totalOccurrences})</span>
                          )}
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="px-1 py-2 flex items-center justify-between gap-3">
                    <span className={`text-xs ${ts.muted}`}>
                      本篇还没有生词。点击正文单词即可查询并加入单词本。
                    </span>
                    <button
                      onClick={() => setVocabDrawerOpen(false)}
                      className={`p-1 rounded-full ${ts.muted} hover:bg-current/[0.07] shrink-0`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Docked Bottom Toolbar: single 52px flush bar, hairline progress on top edge */}
        <footer
          className={`@container relative shrink-0 h-[52px] px-2 sm:px-6 border-t ${ts.border} ${ts.headerBg} flex items-center justify-between gap-3 z-20`}
        >
          <div
            role="progressbar"
            aria-label="底部阅读进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            aria-valuetext={`${progressPct}%`}
            className="absolute left-0 right-0 top-[-1px] h-[2px] pointer-events-none overflow-hidden"
          >
            <div
              className={`h-full w-full origin-left transition-transform duration-300 ease-out will-change-transform ${
                isDarkSurface ? "bg-[#64D2FF]" : "bg-[#0071E3]"
              }`}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})` }}
            />
          </div>

          <div className={`flex-1 min-w-0 flex items-center gap-1 text-[12px] ${ts.muted}`}>
            <button
              type="button"
              aria-pressed={vocabDrawerOpen}
              onClick={() => {
                const next = !vocabDrawerOpen;
                if (next) clearPopup({ stopAudio: true });
                setVocabDrawerOpen(next);
              }}
              className={`inline-flex items-center gap-1.5 px-1 @[420px]:px-2.5 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                vocabDrawerOpen
                  ? "bg-[#0071E3]/10 text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/[0.07]`
              }`}
              aria-label={`本篇生词 ${docWordCards.length}`}
              title="本篇生词"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden @[480px]:inline whitespace-nowrap">生词 <span className="tabular-nums">{docWordCards.length}</span></span>
            </button>
            <span className="tabular-nums @[480px]:hidden">{progressPct}%</span>
          </div>

          <div className={`flex items-center gap-1 @[480px]:gap-3 shrink-0 ${ts.headerBg} ${ts.title}`}>
            <button
              disabled={previousAudio < 0}
              onClick={() => play(previousAudio)}
              className={`w-8 h-8 flex items-center justify-center rounded-full ${ts.muted} hover:bg-current/[0.07] disabled:opacity-30`}
              title="上一段"
              aria-label="上一段"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => toggleAudioPlay(scrollParaIdx)}
              className="size-9 rounded-full bg-current/5 transition-colors hover:bg-current/10 flex items-center justify-center"
              title={isPlaying ? "暂停朗读" : status === "paused" ? "继续朗读" : "开始朗读"}
              aria-label={isPlaying ? "暂停朗读" : status === "paused" ? "继续朗读" : "开始朗读"}
            >
              {isPlaying ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play className="size-[18px] ml-0.5" fill="currentColor" />
              )}
            </button>
            <button
              disabled={nextAudio < 0}
              onClick={() => play(nextAudio)}
              className={`w-8 h-8 flex items-center justify-center rounded-full ${ts.muted} hover:bg-current/[0.07] disabled:opacity-30`}
              title="下一段"
              aria-label="下一段"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className={`flex-1 min-w-0 flex justify-end items-center gap-1 text-xs tabular-nums ${ts.title} ${ts.headerBg}`}>
            {controls}
            <span className={`hidden @[480px]:inline border-l border-current/20 pl-3 ml-1 whitespace-nowrap ${ts.muted}`}>
              <span className="hidden @[620px]:inline">第 {audioIndex + 1} 段 · </span>
              {progressPct}%
              {remainingMinutes > 0 && (
                <span className="hidden @[740px]:inline"> · 剩约 {remainingMinutes} 分钟</span>
              )}
            </span>
          </div>
        </footer>
      </div>

      {action && (
        <ReaderChanges
          action={action}
          doc={activeDoc}
          dark={isDarkSurface}
          close={() => setAction(null)}
          save={(changes, restored) => {
            if (!onReviseText(activeDoc, changes, restored)) return false;
            stopAudio();
            showToast(restored ? "已恢复正文，可在版本历史中撤回" : "已保存修改");
            return true;
          }}
        />
      )}

      {/* Right sidebar now hosts the unified [词句 | 伴读] panel; no floating popover blocks the article */}

      {/* Deleted Highlight Undo Bar */}
      {deletedUndo && (
        <div
          data-undo-bar="1"
          role="status"
          onClick={(e) => e.stopPropagation()}
          className="apple-toast fixed top-[64px] left-1/2 -translate-x-1/2 z-[45] flex items-center gap-3 pl-4 pr-2 py-1.5 whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full inline-block"
              style={{ backgroundColor: deletedUndo.mark?.color || "#60a5fa" }}
            />
            已删除标注
          </span>
          <button
            onClick={handleUndoDeleteHighlight}
            className="px-2.5 py-1 rounded-full bg-white/[0.14] text-[#64D2FF] font-medium hover:bg-white/[0.22] transition-colors"
          >
            撤销
          </button>
          <button
            onClick={() => {
              if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
              setDeletedUndo(null);
            }}
            aria-label="关闭撤销提示"
            className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Image Lightbox Preview */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.alt || "图片预览"}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-[2px] flex items-center justify-center p-6 cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition-all active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            title="关闭预览"
            aria-label="关闭预览"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl max-h-[88vh] flex flex-col items-center gap-3 cursor-default"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              referrerPolicy="no-referrer"
              alt={lightboxImage.alt || "大图预览"}
              className="max-w-full max-h-[80vh] object-contain rounded-xl shadow-2xl bg-white"
            />
            {lightboxImage.alt && (
              <p className="text-xs text-stone-200 text-center max-w-2xl">{lightboxImage.alt}</p>
            )}
          </div>
        </div>
      )}

      {/* Desktop Companion */}
      {showAISidebar && (
        <div className="hidden lg:flex h-full shrink-0">
          {renderCompanion(false)}
        </div>
      )}
      {/* Mobile / Tablet Companion Drawer */}
      {showAISidebar && (
        <div className={`fixed inset-0 z-50 lg:hidden flex justify-end ${pdfGuide ? "items-end" : ""}`}>
          <div
            className="absolute inset-0 bg-black/20"
            onClick={() => setShowAISidebar(false)}
          />
          <div className={`relative ${pdfGuide ? "h-[58dvh] w-full rounded-t-2xl overflow-hidden" : "h-[100dvh] w-[min(92vw,420px)]"} shadow-2xl [&>aside]:!w-full [&>aside]:!h-full [&>aside]:!border-l-0`}>
            {renderCompanion(true)}
          </div>
        </div>
      )}

      {/* Reader Keyboard Shortcuts Cheat Sheet */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center apple-modal-backdrop p-4"
          onClick={() => setShowShortcutsModal(false)}
        >
          <div
            className="apple-modal w-full max-w-sm p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="阅读器快捷键"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#1d1d1f] flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[#6e6e73]" />
                阅读器快捷键
              </h3>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="apple-icon-btn !w-7 !h-7"
                aria-label="关闭快捷键面板"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-black/[0.06] text-[13px]">
              {[
                { keys: "/", desc: "全文搜索当前文章 / 整本 PDF" },
                { keys: "J / K", desc: "逐段向下 / 向上移动（配合专注模式）" },
                { keys: "[ / ]", desc: "长书上一页 / 下一页" },
                { keys: "A", desc: "收藏当前查词或句子" },
                { keys: "V", desc: "朗读当前查词" },
                { keys: "L", desc: "开始 / 暂停连续听读" },
                { keys: "F", desc: "开启 / 关闭专注逐段模式" },
                { keys: "M", desc: "显示 / 隐藏生词与划线标注" },
                { keys: "T", desc: isPdf ? "打开或收起本段讲解" : "切换原文 / 双语精读讲解（保持阅读位置）" },
                { keys: "N", desc: "讲解模式直跳下一高密难段" },
                { keys: "H", desc: "讲解模式开启 / 关闭防剧透（悬停看中文）" },
                { keys: "C", desc: "讲解模式开启 / 关闭文内挖空重读" },
                { keys: "X", desc: "查词时一键将当前词标为「已熟」消音" },
                { keys: "B", desc: "收藏 / 取消收藏本文" },
                { keys: "S", desc: "展开 / 收起右侧 AI 伴读栏" },
                { keys: "⌘K", desc: "全局搜索文章、生词与金句" },
                { keys: "⌘⇧K", desc: "问知识库 AI（跨文章综合问答）" },
                { keys: "?", desc: "打开 / 关闭本快捷键速查" },
                { keys: "Esc", desc: "关闭最顶层弹窗或面板" },
              ].map((item) => (
                <div
                  key={item.keys}
                  className="py-2 flex items-center justify-between gap-4"
                >
                  <span className="text-[#6e6e73]">{item.desc}</span>
                  <kbd className="apple-kbd !text-[11.5px] !px-2 !py-1 !text-[#1d1d1f]">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
