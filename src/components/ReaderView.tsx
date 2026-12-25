"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bookmark,
  Check,
  ExternalLink,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Volume2,
  BookA,
  Quote,
  MessageSquarePlus,
  Loader2,
  X,
  MapPin,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Trash2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  BookOpen,
  Eye,
  EyeOff,
  History,
  CheckCircle2,
  RefreshCw,
  Layers,
  BookMarked,
} from "lucide-react";
import { AICompanionSidebar } from "@/components/AICompanionSidebar";
import type { NavTab } from "@/components/Sidebar";
import type { LocalDictResult } from "@/lib/local-dictionary";
import type {
  AISettings,
  ArticleStudyGuide,
  ChatMessage,
  CustomReadingSkill,
  DocumentItem,
  HighlightItem,
  JumpTarget,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

interface ReaderViewProps {
  documents: DocumentItem[];
  activeDoc: DocumentItem | null;
  highlights: HighlightItem[];
  vocabCards: VocabCard[];
  lookupHistory: LookupHistoryItem[];
  readingProgress?: ReadingProgress;
  customSkills: CustomReadingSkill[];
  chatMessages: ChatMessage[];
  settings: AISettings;
  jumpTarget: JumpTarget | null;
  onSelectDoc: (docId: string) => void;
  onToggleBookmark: (docId: string) => void;
  onUpdateDocStatus: (docId: string, status: DocumentItem["status"]) => void;
  onUpdateStudyGuide: (docId: string, guide: ArticleStudyGuide) => void;
  onRecordLookup: (item: LookupHistoryItem) => void;
  onUpdateReadingProgress: (
    docId: string,
    payload: { paragraphIndex?: number; addSeconds?: number; bumpOpen?: boolean; totalParagraphs: number }
  ) => void;
  onAddCustomSkill: (skill: CustomReadingSkill) => void;
  onDeleteCustomSkill: (id: string) => void;
  onSaveSingleMessageAsNote: (docTitle: string, message: ChatMessage) => void;
  onOpenSettings: () => void;
  onNavigateTab: (tab: NavTab) => void;
  leftSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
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

interface OtherContextMatch {
  id: string;
  documentId: string;
  docTitle: string;
  isSameDoc: boolean;
  paragraphIndex: number;
  startOffset: number;
  selectedText: string;
  translation: string;
  contextSentence: string;
  source: "vocab" | "ai" | "dict";
  highlightId?: string;
  createdAt: string;
}

interface SelectionPopupState {
  selectedText: string;
  contextSentence: string;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  mode: "word" | "sentence";
  activeCardTab: "word" | "phrase";
  sourceTab: "ai" | "dict" | "explain";
  cacheTier: "same-sentence" | "other-contexts" | "new";
  top: number;
  left: number;
  anchorRect: { top: number; bottom: number; left: number; width: number };
  loading: boolean;
  dictLoading?: boolean;
  dictResult?: LocalDictResult | null;
  explainLoading?: boolean;
  explainText?: string;
  result?: {
    lemma?: string;
    phonetic?: string;
    pos?: string;
    translation?: string;
    grammarNote?: string;
    phrase?: string | null;
    phraseMeaning?: string | null;
    synonyms?: string[];
    collocations?: string[];
    usedMock?: boolean;
  };
  otherContexts: OtherContextMatch[];
  showOtherContexts: boolean;
  error?: string;
  savedTag?: string;
  loggedToHistory?: boolean;
  priorLookupCount?: number;
}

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
    label: "纸白",
    swatch: "#ffffff",
    bg: "bg-white",
    headerBg: "bg-white/95",
    border: "border-stone-100",
    title: "text-stone-950",
    body: "text-stone-900",
    muted: "text-stone-500",
    subtleCard: "bg-stone-50 border-stone-100",
  },
  warm: {
    label: "暖米",
    swatch: "#f9f5eb",
    bg: "bg-[#f9f5eb]",
    headerBg: "bg-[#f9f5eb]/95",
    border: "border-[#ece4d2]",
    title: "text-[#2c251b]",
    body: "text-[#322b20]",
    muted: "text-[#7c715e]",
    subtleCard: "bg-[#f3ede0] border-[#e6dcc8]",
  },
  green: {
    label: "护眼绿",
    swatch: "#eef5ee",
    bg: "bg-[#eef5ee]",
    headerBg: "bg-[#eef5ee]/95",
    border: "border-[#d8e7d8]",
    title: "text-[#1d2b1f]",
    body: "text-[#233326]",
    muted: "text-[#58705c]",
    subtleCard: "bg-[#e4efe4] border-[#d0e2d0]",
  },
  dark: {
    label: "暗夜",
    swatch: "#18181b",
    bg: "bg-zinc-900",
    headerBg: "bg-zinc-900/95",
    border: "border-zinc-800",
    title: "text-zinc-100",
    body: "text-zinc-200",
    muted: "text-zinc-400",
    subtleCard: "bg-zinc-800/80 border-zinc-700",
  },
};

function speakOnce(text: string, rate = 1.0) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "en-US";
  utter.rate = rate;
  window.speechSynthesis.speak(utter);
}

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
  documents,
  activeDoc,
  highlights,
  vocabCards,
  lookupHistory,
  readingProgress,
  customSkills,
  chatMessages,
  settings,
  jumpTarget,
  onSelectDoc,
  onToggleBookmark,
  onUpdateDocStatus,
  onUpdateStudyGuide,
  onRecordLookup,
  onUpdateReadingProgress,
  onAddCustomSkill,
  onDeleteCustomSkill,
  onSaveSingleMessageAsNote,
  onOpenSettings,
  onNavigateTab,
  leftSidebarCollapsed,
  onToggleLeftSidebar,
  onSaveWordHighlight,
  onSaveSentenceHighlight,
  onUpdateHighlight,
  onDeleteHighlight,
  onAppendChat,
  onApplyAISummary,
  onOpenWordInVocab,
  onJumpToSource,
}: ReaderViewProps) {
  // 流利说双 Tab：原文 vs 讲解
  const [readerMode, setReaderMode] = useState<"original" | "guide">("original");
  // 扇贝阅读外观配置：纸色 + 字号 + 标注开关 + 单击查词开关
  const [theme, setTheme] = useState<ReaderTheme>("warm");
  const [fontSize, setFontSize] = useState<"sm" | "md" | "lg" | "xl">("md");
  const [showAppearanceMenu, setShowAppearanceMenu] = useState(false);
  const [tapLookupEnabled, setTapLookupEnabled] = useState(true);
  const [autoAILookup, setAutoAILookup] = useState(false);
  const [showMarks, setShowMarks] = useState(true);

  const [showAISidebar, setShowAISidebar] = useState(true);
  const [showTranslations, setShowTranslations] = useState(true);
  const [revealedParaTrans, setRevealedParaTrans] = useState<Record<number, boolean>>({});
  const [expandedQuestionIdx, setExpandedQuestionIdx] = useState<Record<number, boolean>>({});
  const [expandedHighlightIds, setExpandedHighlightIds] = useState<Record<string, boolean>>({});
  const [analyzingHlId, setAnalyzingHlId] = useState<string | null>(null);
  const [generatingGuide, setGeneratingGuide] = useState(false);

  // 扇贝同款：底部滑出式「重点词汇精讲抽屉」
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [drawerLemma, setDrawerLemma] = useState<string | null>(null);

  // Audio player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playingParaIdx, setPlayingParaIdx] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const isPlayingRef = useRef(false);

  // Popup + tapped word highlight
  const [popup, setPopup] = useState<SelectionPopupState | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [clampedTop, setClampedTop] = useState<number | null>(null);
  const [dragPos, setDragPos] = useState<{ top: number; left: number } | null>(null);
  const [showDictDetails, setShowDictDetails] = useState(false);
  const [activeMdxIdx, setActiveMdxIdx] = useState(0);
  const [showMdxPanel, setShowMdxPanel] = useState(true);
  const [flashedPara, setFlashedPara] = useState<number | null>(null);
  const [jumpBanner, setJumpBanner] = useState<string | null>(null);
  const [resumeDismissedDocId, setResumeDismissedDocId] = useState<string | null>(null);

  // Quote passed to AI Companion & toast
  const [chatQuote, setChatQuote] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore theme, fontSize & autoAILookup from localStorage
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("lexitrace.theme") as ReaderTheme | null;
      const savedSize = window.localStorage.getItem("lexitrace.fontSize") as
        | "sm"
        | "md"
        | "lg"
        | "xl"
        | null;
      const savedAutoAI = window.localStorage.getItem("lexitrace.autoAILookup");
      if (savedTheme && THEME_STYLES[savedTheme]) setTheme(savedTheme);
      if (savedSize) setFontSize(savedSize);
      if (savedAutoAI === "1") setAutoAILookup(true);
    } catch {
      // ignore
    }
  }, []);

  const updateTheme = (t: ReaderTheme) => {
    setTheme(t);
    try {
      window.localStorage.setItem("lexitrace.theme", t);
    } catch {}
  };

  const updateFontSize = (s: "sm" | "md" | "lg" | "xl") => {
    setFontSize(s);
    try {
      window.localStorage.setItem("lexitrace.fontSize", s);
    } catch {}
  };

  const updateAutoAILookup = (enabled: boolean) => {
    setAutoAILookup(enabled);
    try {
      window.localStorage.setItem("lexitrace.autoAILookup", enabled ? "1" : "0");
    } catch {}
  };

  // Reset manual drag position & secondary dict collapse when opening a new word/sentence
  useEffect(() => {
    setDragPos(null);
    setShowDictDetails(false);
    setActiveMdxIdx(0);
  }, [popup?.selectedText, popup?.paragraphIndex, popup?.startOffset]);

  // Clamp popup vertically inside safe viewport area (avoiding top header 64px & bottom bar 84px)
  useLayoutEffect(() => {
    if (!popup || !popupRef.current) {
      setClampedTop(null);
      return;
    }
    if (dragPos) return;
    const SAFE_TOP = 64;
    const SAFE_BOTTOM = 84;
    const GAP = 8;
    const h = popupRef.current.getBoundingClientRect().height;
    const vwH = window.innerHeight;
    const maxTop = Math.max(SAFE_TOP, vwH - SAFE_BOTTOM - h);
    const belowTop = popup.anchorRect.bottom + GAP;
    const aboveTop = popup.anchorRect.top - h - GAP;
    let nextTop: number;
    if (belowTop + h <= vwH - SAFE_BOTTOM) {
      nextTop = Math.max(SAFE_TOP, belowTop);
    } else if (aboveTop >= SAFE_TOP) {
      nextTop = aboveTop;
    } else {
      const spaceBelow = vwH - SAFE_BOTTOM - popup.anchorRect.bottom;
      const spaceAbove = popup.anchorRect.top - SAFE_TOP;
      nextTop = spaceAbove > spaceBelow ? SAFE_TOP : maxTop;
    }
    nextTop = Math.min(Math.max(SAFE_TOP, nextTop), maxTop);
    setClampedTop((prev) => (prev !== null && Math.abs(prev - nextTop) < 2 ? prev : nextTop));
  }, [
    popup?.selectedText,
    popup?.paragraphIndex,
    popup?.startOffset,
    popup?.sourceTab,
    popup?.loading,
    popup?.dictLoading,
    popup?.explainLoading,
    popup?.showOtherContexts,
    popup?.savedTag,
    popup?.anchorRect.top,
    popup?.anchorRect.bottom,
    showDictDetails,
    dragPos,
  ]);

  const handlePopupHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a, input")) return;
    if (!popupRef.current) return;
    e.preventDefault();
    const rect = popupRef.current.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    const onMouseMove = (ev: MouseEvent) => {
      const nextLeft = Math.min(Math.max(8, ev.clientX - offsetX), Math.max(8, window.innerWidth - w - 8));
      const nextTop = Math.min(Math.max(60, ev.clientY - offsetY), Math.max(60, window.innerHeight - h - 12));
      setDragPos({ left: nextLeft, top: nextTop });
    };
    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const vocabByLemma = useMemo(
    () => new Map(vocabCards.map((v) => [v.lemma.toLowerCase(), v])),
    [vocabCards]
  );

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

  const stopAudio = () => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  useEffect(() => {
    return () => stopAudio();
  }, []);

  useEffect(() => {
    stopAudio();
    setPlayingParaIdx(0);
    setExpandedHighlightIds({});
    setExpandedQuestionIdx({});
    setRevealedParaTrans({});
    setVocabDrawerOpen(false);
    setPopup(null);
    if (activeDoc) {
      onUpdateReadingProgress(activeDoc.id, {
        bumpOpen: true,
        totalParagraphs: activeDoc.paragraphs.length,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id]);

  // Passive reading duration tracker (every 15s while tab is visible)
  useEffect(() => {
    if (!activeDoc) return;
    const docId = activeDoc.id;
    const total = activeDoc.paragraphs.length;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) {
        onUpdateReadingProgress(docId, { addSeconds: 15, totalParagraphs: total });
      }
    }, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id]);

  const handleReaderScroll = () => {
    if (!activeDoc || !scrollContainerRef.current) return;
    if (scrollThrottleRef.current) return;
    scrollThrottleRef.current = setTimeout(() => {
      scrollThrottleRef.current = null;
      const container = scrollContainerRef.current;
      if (!container) return;
      const containerTop = container.getBoundingClientRect().top;
      let currentIdx = 0;
      for (let i = 0; i < activeDoc.paragraphs.length; i++) {
        const el = document.getElementById(`para-${i}`);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top - containerTop <= 160) {
          currentIdx = i;
        } else {
          break;
        }
      }
      onUpdateReadingProgress(activeDoc.id, {
        paragraphIndex: currentIdx,
        totalParagraphs: activeDoc.paragraphs.length,
      });
    }, 1200);
  };

  // Smooth jump to paragraph + auto-expand card
  useEffect(() => {
    if (!jumpTarget || !activeDoc || jumpTarget.documentId !== activeDoc.id) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(`para-${jumpTarget.paragraphIndex}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setFlashedPara(jumpTarget.paragraphIndex);
        if (jumpTarget.highlightId) {
          setExpandedHighlightIds((prev) => ({ ...prev, [jumpTarget.highlightId!]: true }));
        }
        setJumpBanner(
          `已定位到${jumpTarget.selectedText ? `「${jumpTarget.selectedText}」所在` : ""}第 ${
            jumpTarget.paragraphIndex + 1
          } 段`
        );
        setTimeout(() => setFlashedPara(null), 2400);
        setTimeout(() => setJumpBanner(null), 5000);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [jumpTarget, activeDoc]);

  // Dismiss lookup popup or appearance menu on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPopup(null);
        setShowAppearanceMenu(false);
        setVocabDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const speakParagraphFrom = (startIdx: number, rate = playbackRate) => {
    if (!activeDoc || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();

    let idx = startIdx;
    while (
      idx < activeDoc.paragraphs.length &&
      activeDoc.paragraphs[idx].startsWith("[代码块]")
    ) {
      idx++;
    }
    if (idx >= activeDoc.paragraphs.length) {
      stopAudio();
      return;
    }

    isPlayingRef.current = true;
    setIsPlaying(true);
    setPlayingParaIdx(idx);

    const el = document.getElementById(`para-${idx}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });

    const cleanText = activeDoc.paragraphs[idx]
      .replace(/^#{1,3}\s+/, "")
      .replace(/^>\s+/, "")
      .replace(/^•\s+/, "");

    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = "en-US";
    utter.rate = rate;
    utter.onend = () => {
      if (isPlayingRef.current) {
        speakParagraphFrom(idx + 1, rate);
      }
    };
    utter.onerror = () => {
      stopAudio();
    };
    window.speechSynthesis.speak(utter);
  };

  const toggleAudioPlay = () => {
    if (isPlaying) {
      stopAudio();
    } else {
      speakParagraphFrom(playingParaIdx, playbackRate);
    }
  };

  const cycleSpeed = () => {
    const speeds = [0.8, 1.0, 1.25, 1.5];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (isPlaying) {
      speakParagraphFrom(playingParaIdx, next);
    }
  };

  const toggleExpandHighlight = (hlId: string) => {
    setExpandedHighlightIds((prev) => ({ ...prev, [hlId]: !prev[hlId] }));
  };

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

      if (activeDoc && data.translation) {
        onRecordLookup({
          id: `lk-${Date.now()}`,
          mode: currentPopup.mode,
          source: "ai",
          documentId: activeDoc.id,
          selectedText: currentPopup.selectedText,
          lemma:
            data.lemma ||
            (currentPopup.mode === "word"
              ? normalizeWordKey(currentPopup.selectedText)
              : undefined),
          phonetic: data.phonetic,
          pos: data.pos,
          translation: data.translation,
          grammarNote: data.grammarNote,
          phrase: data.phrase ?? null,
          phraseMeaning: data.phraseMeaning ?? null,
          synonyms: Array.isArray(data.synonyms) ? data.synonyms : [],
          collocations: Array.isArray(data.collocations) ? data.collocations : [],
          contextSentence: currentPopup.contextSentence,
          paragraphIndex: currentPopup.paragraphIndex,
          startOffset: currentPopup.startOffset,
          endOffset: currentPopup.endOffset,
          usedMock: Boolean(data.usedMock),
          createdAt: new Date().toISOString(),
        });
      }

      setPopup((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              result: data,
              activeCardTab: data.phrase ? "phrase" : "word",
              loggedToHistory: true,
              priorLookupCount: Math.max(1, prev.otherContexts.length + 1),
            }
          : null
      );
    } catch (err) {
      setPopup((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: err instanceof Error ? err.message : "AI 请求失败",
            }
          : null
      );
    }
  };

  const runAIExplain = async (currentPopup: SelectionPopupState) => {
    setPopup((prev) =>
      prev ? { ...prev, sourceTab: "explain", explainLoading: true, error: undefined } : null
    );
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "explain",
          selectedText: currentPopup.selectedText,
          contextSentence: currentPopup.contextSentence,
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
      }

      setPopup((prev) =>
        prev
          ? {
              ...prev,
              explainLoading: false,
              explainText: explanation,
            }
          : null
      );
    } catch (err) {
      setPopup((prev) =>
        prev
          ? {
              ...prev,
              explainLoading: false,
              error: err instanceof Error ? err.message : "AI 解释失败",
            }
          : null
      );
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
    setPopup((prev) => (prev ? { ...prev, dictLoading: true } : null));
    try {
      const res = await fetch(`/api/dictionary?word=${encodeURIComponent(target.selectedText)}`);
      const data = (await res.json()) as LocalDictResult;

      if (recordDict && data.found && activeDoc) {
        const conciseTrans =
          data.chineseMeanings && data.chineseMeanings.length > 0
            ? data.chineseMeanings.slice(0, 2).join("；")
            : data.senses[0]?.definition || "";
        onRecordLookup({
          id: `lk-${Date.now()}`,
          mode: "word",
          source: "dict",
          documentId: activeDoc.id,
          selectedText: target.selectedText,
          lemma: data.matchedWord || normalizeWordKey(target.selectedText),
          phonetic: data.amPhonetic || data.brPhonetic,
          pos: data.posSummary,
          translation: conciseTrans,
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
        // Enrich cross-sentence matches using ECDICT's resolved lemma (handles irregular verbs etc.)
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
      setPopup((prev) => (prev ? { ...prev, dictLoading: false } : null));
    }
  };

  // 三级智能缓存：
  // 1) 同一句再点 -> 0ms 读本地缓存，绝不重调 AI
  // 2) 不同句/不同文章遇到同个词 -> 0ms 秒出离线词典 + 列出跨句历史，不自动烧 Token
  // 3) 全新词 -> 默认 0ms 离线词典（可在 Aa 菜单开启「新词单击自动调 AI」）
  const handleTapWord = (
    e: React.MouseEvent<HTMLSpanElement>,
    paragraphIndex: number,
    paragraphText: string,
    word: string,
    startOffset: number
  ) => {
    if (!tapLookupEnabled) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

    e.stopPropagation();
    const cleaned = word.trim();
    if (cleaned.length < 2) return;
    setVocabDrawerOpen(false);

    const rect = e.currentTarget.getBoundingClientRect();
    const endOffset = startOffset + word.length;
    const contextSentence = extractContextSentence(paragraphText, startOffset, endOffset);

    const popupWidth = 368;
    const paneRect = scrollContainerRef.current?.getBoundingClientRect();
    const minLeft = paneRect && paneRect.width >= popupWidth + 24 ? paneRect.left + 12 : 12;
    const maxLeft =
      paneRect && paneRect.width >= popupWidth + 24
        ? paneRect.right - popupWidth - 12
        : window.innerWidth - popupWidth - 12;
    const left = Math.min(Math.max(minLeft, rect.left + rect.width / 2 - popupWidth / 2), Math.max(minLeft, maxLeft));
    const spaceBelow = window.innerHeight - 84 - rect.bottom;
    const top = spaceBelow > 280 ? Math.max(64, rect.bottom + 8) : Math.max(64, rect.top - 280);
    const anchorRect = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
    };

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

    const shouldAutoCallAI = cacheTier === "new" && autoAILookup;
    const initialTab: SelectionPopupState["sourceTab"] =
      cacheTier === "same-sentence" || shouldAutoCallAI ? "ai" : "dict";

    const nextPopup: SelectionPopupState = {
      selectedText: cleaned,
      contextSentence,
      paragraphIndex,
      startOffset,
      endOffset,
      mode: "word",
      activeCardTab: sameSentenceAI?.phrase ? "phrase" : "word",
      sourceTab: initialTab,
      cacheTier,
      top,
      left,
      anchorRect,
      loading: shouldAutoCallAI,
      dictLoading: true,
      dictResult: null,
      explainText: sameSentenceAI?.explainText || sameSentenceAny?.explainText,
      otherContexts,
      showOtherContexts: false,
      priorLookupCount: otherContexts.length + (sameSentenceAny ? 1 : 0),
      result: sameSentenceAI
        ? {
            lemma: sameSentenceAI.lemma,
            phonetic: sameSentenceAI.phonetic,
            pos: sameSentenceAI.pos,
            translation: sameSentenceAI.translation,
            grammarNote: sameSentenceAI.grammarNote,
            phrase: sameSentenceAI.phrase,
            phraseMeaning: sameSentenceAI.phraseMeaning,
            synonyms: sameSentenceAI.synonyms,
            collocations: sameSentenceAI.collocations,
            usedMock: sameSentenceAI.usedMock,
          }
        : undefined,
    };

    setPopup(nextPopup);
    // Track 1: 0ms Built-in offline ECDICT dictionary
    runLocalDictLookup(
      { selectedText: cleaned, contextSentence, paragraphIndex, startOffset, endOffset },
      !shouldAutoCallAI && !sameSentenceAny
    );
    // Track 2: Only auto-call AI on brand-new words when user enabled autoAILookup in Aa menu
    if (shouldAutoCallAI) {
      runAILookup(nextPopup);
    }
  };

  // Drag-select multi-word phrase or long difficult sentence
  const handleParagraphMouseUp = (paragraphIndex: number, paragraphText: string) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const selectedText = sel.toString().trim();
    if (!selectedText || selectedText.length < 2) return;
    setVocabDrawerOpen(false);

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const startOffset = Math.max(0, paragraphText.indexOf(selectedText));
    const endOffset = startOffset + selectedText.length;
    const contextSentence = extractContextSentence(paragraphText, startOffset, endOffset);
    const wordsInSelection = selectedText.split(/\s+/).filter(Boolean).length;
    const mode: "word" | "sentence" =
      wordsInSelection <= 3 && selectedText.length <= 32 ? "word" : "sentence";

    const popupWidth = 368;
    const paneRect = scrollContainerRef.current?.getBoundingClientRect();
    const minLeft = paneRect && paneRect.width >= popupWidth + 24 ? paneRect.left + 12 : 12;
    const maxLeft =
      paneRect && paneRect.width >= popupWidth + 24
        ? paneRect.right - popupWidth - 12
        : window.innerWidth - popupWidth - 12;
    const left = Math.min(Math.max(minLeft, rect.left + rect.width / 2 - popupWidth / 2), Math.max(minLeft, maxLeft));
    const spaceBelow = window.innerHeight - 84 - rect.bottom;
    const top = spaceBelow > 280 ? Math.max(64, rect.bottom + 8) : Math.max(64, rect.top - 280);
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

    const nextPopup: SelectionPopupState = {
      selectedText,
      contextSentence,
      paragraphIndex,
      startOffset,
      endOffset,
      mode,
      activeCardTab: sameSentenceAI?.phrase ? "phrase" : "word",
      sourceTab: mode === "sentence" || sameSentenceAI ? "ai" : "dict",
      cacheTier,
      top,
      left,
      anchorRect,
      loading: false,
      dictLoading: mode === "word",
      dictResult: null,
      explainText: sameSentenceAI?.explainText,
      otherContexts,
      showOtherContexts: false,
      priorLookupCount: otherContexts.length + (sameSentenceAI ? 1 : 0),
      result: sameSentenceAI
        ? {
            lemma: sameSentenceAI.lemma,
            phonetic: sameSentenceAI.phonetic,
            pos: sameSentenceAI.pos,
            translation: sameSentenceAI.translation,
            grammarNote: sameSentenceAI.grammarNote,
            phrase: sameSentenceAI.phrase,
            phraseMeaning: sameSentenceAI.phraseMeaning,
            synonyms: sameSentenceAI.synonyms,
            collocations: sameSentenceAI.collocations,
            usedMock: sameSentenceAI.usedMock,
          }
        : undefined,
    };

    setPopup(nextPopup);
    if (mode === "word") {
      runLocalDictLookup(
        { selectedText, contextSentence, paragraphIndex, startOffset, endOffset },
        !sameSentenceAI
      );
    }
  };

  const handleGenerateStudyGuide = async () => {
    if (!activeDoc || generatingGuide) return;
    setGeneratingGuide(true);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate-guide",
          docTitle: activeDoc.title,
          paragraphs: activeDoc.paragraphs,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "生成讲解失败");
      onUpdateStudyGuide(activeDoc.id, {
        ...activeDoc.studyGuide,
        zhTitle: data.zhTitle || activeDoc.studyGuide?.zhTitle,
        intro: data.intro || activeDoc.studyGuide?.intro,
        questions: data.questions || activeDoc.studyGuide?.questions,
        paragraphTranslations: {
          ...(activeDoc.studyGuide?.paragraphTranslations || {}),
          ...(data.paragraphTranslations || {}),
        },
      });
      showToast(
        data.usedMock
          ? "已生成双语讲解模板（配置真实引擎后可自动翻译全文）"
          : "已由 AI 自动生成双语导读与逐段翻译！"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGeneratingGuide(false);
    }
  };

  const runAIAnalysisForExistingHighlight = async (hl: HighlightItem) => {
    if (analyzingHlId) return;
    setAnalyzingHlId(hl.id);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "lookup",
          selectedText: hl.selectedText,
          contextSentence: hl.contextSentence,
          mode: hl.type,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI 解析失败");
      onUpdateHighlight(hl.id, {
        translation: data.translation || hl.translation,
        grammarNote: data.grammarNote || hl.grammarNote,
      });
      showToast("已更新 AI 译文与句法拆解");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "解析失败");
    } finally {
      setAnalyzingHlId(null);
    }
  };

  const handleSaveAsWord = () => {
    if (!popup || !activeDoc) return;
    const usePhrase = popup.activeCardTab === "phrase" && Boolean(popup.result?.phrase);
    const wordToSave = usePhrase ? popup.result!.phrase! : popup.selectedText;
    const rawLemma = usePhrase
      ? popup.result!.phrase!.toLowerCase().trim()
      : popup.result?.lemma ||
        popup.dictResult?.matchedWord?.toLowerCase() ||
        popup.selectedText.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "") ||
        popup.selectedText.toLowerCase();
    const dictMeaning =
      popup.dictResult?.chineseMeanings?.slice(0, 2).join("；") ||
      popup.dictResult?.senses?.[0]?.definition;
    const meaningToSave = usePhrase
      ? popup.result?.phraseMeaning || popup.result?.translation || ""
      : popup.result?.translation ||
        dictMeaning ||
        `来自《${activeDoc.title}》的生词`;

    onSaveWordHighlight({
      documentId: activeDoc.id,
      selectedText: wordToSave,
      lemma: rawLemma,
      phonetic: usePhrase
        ? undefined
        : popup.result?.phonetic || popup.dictResult?.amPhonetic || popup.dictResult?.brPhonetic,
      pos: usePhrase ? "phrase." : popup.result?.pos || popup.dictResult?.posSummary,
      meaning: meaningToSave,
      grammarNote: popup.result?.grammarNote,
      explainNote: popup.explainText,
      phrase: popup.result?.phrase || undefined,
      phraseMeaning: popup.result?.phraseMeaning || undefined,
      collocations: popup.result?.collocations || [],
      contextSentence: popup.contextSentence,
      paragraphIndex: popup.paragraphIndex,
      startOffset: popup.startOffset,
      endOffset: popup.endOffset,
    });
    setPopup((prev) => (prev ? { ...prev, savedTag: `已将「${wordToSave}」加入生词本` } : null));
    showToast(`已将「${wordToSave}」加入单词本并在原文加上标记`);
  };

  const handleSaveAsSentence = () => {
    if (!popup || !activeDoc) return;
    onSaveSentenceHighlight({
      documentId: activeDoc.id,
      selectedText: popup.selectedText,
      contextSentence: popup.contextSentence,
      paragraphIndex: popup.paragraphIndex,
      startOffset: popup.startOffset,
      endOffset: popup.endOffset,
      translation: popup.result?.translation,
      grammarNote: popup.explainText || popup.result?.grammarNote,
    });
    setPopup((prev) => (prev ? { ...prev, savedTag: "已划线并存入长难句精讲" } : null));
    showToast("已在原文划线并同步到句子库与讲解页文末长难句");
  };

  // Tokenize plain English chunk into clickable tap-to-lookup words
  const renderTappableChunk = (
    chunk: string,
    chunkStartOffset: number,
    paragraphIndex: number,
    fullParagraph: string
  ) => {
    if (!tapLookupEnabled) return chunk;
    const parts = chunk.split(/([A-Za-z][A-Za-z'-]*)/g);
    let offset = chunkStartOffset;
    return parts.map((part, i) => {
      const thisStart = offset;
      offset += part.length;
      if (!/^[A-Za-z][A-Za-z'-]*$/.test(part)) {
        return <React.Fragment key={i}>{part}</React.Fragment>;
      }
      const isTapped =
        popup &&
        popup.mode === "word" &&
        popup.paragraphIndex === paragraphIndex &&
        popup.startOffset === thisStart &&
        popup.endOffset === thisStart + part.length;
      const exactPosKey = `${paragraphIndex}:${thisStart}:${thisStart + part.length}`;
      const normKey = normalizeWordKey(part);
      const isExactLookedUp = showMarks && docExactLookedUpPos.has(exactPosKey);
      const priorContextCount = showMarks && normKey.length >= 2 ? lookedUpWordCountMap.get(normKey) || 0 : 0;
      const isLookedUp = isExactLookedUp || priorContextCount > 0;
      const wordClass = isTapped
        ? "tap-word-active cursor-pointer"
        : isLookedUp
        ? "tap-word looked-up-word"
        : "tap-word";
      const wordTitle = isExactLookedUp
        ? "本处已查过 · 单击 0 Token 秒出缓存"
        : priorContextCount > 0
        ? `此前在 ${priorContextCount} 处语境查过 · 单击秒查并关联历史语境`
        : undefined;
      return (
        <span
          key={i}
          onClick={(e) => handleTapWord(e, paragraphIndex, fullParagraph, part, thisStart)}
          className={wordClass}
          title={wordTitle}
        >
          {part}
        </span>
      );
    });
  };

  const renderHighlightedParagraph = (text: string, paragraphIndex: number) => {
    const pHighlights = showMarks
      ? docHighlights.filter((h) => h.paragraphIndex === paragraphIndex)
      : [];
    if (pHighlights.length === 0) {
      return renderTappableChunk(text, 0, paragraphIndex, text);
    }

    const points = new Set<number>([0, text.length]);
    for (const hl of pHighlights) {
      const s = Math.max(0, Math.min(hl.startOffset, text.length));
      const e = Math.max(s, Math.min(hl.endOffset, text.length));
      if (e > s) {
        points.add(s);
        points.add(e);
      }
    }
    const sorted = Array.from(points).sort((a, b) => a - b);

    return sorted.slice(0, -1).map((start, idx) => {
      const end = sorted[idx + 1];
      if (end <= start) return null;
      const chunk = text.slice(start, end);

      const coveringWord = pHighlights.find(
        (h) => h.type === "word" && h.startOffset <= start && h.endOffset >= end
      );
      const coveringSentence = pHighlights.find(
        (h) => h.type === "sentence" && h.startOffset <= start && h.endOffset >= end
      );

      if (!coveringWord && !coveringSentence) {
        return (
          <React.Fragment key={`${start}-${end}`}>
            {renderTappableChunk(chunk, start, paragraphIndex, text)}
          </React.Fragment>
        );
      }

      if (coveringWord) {
        return (
          <span
            key={`${start}-${end}`}
            onClick={(e) => {
              if (!window.getSelection()?.isCollapsed) return;
              e.stopPropagation();
              if (coveringWord.lemma) {
                setPopup(null);
                setDrawerLemma(coveringWord.lemma);
                setVocabDrawerOpen(true);
              } else {
                toggleExpandHighlight(coveringWord.id);
              }
            }}
            title={`重点词「${coveringWord.selectedText}」· 点击打开底部重点词精讲抽屉`}
            className="vocab-underline cursor-pointer px-0.5"
          >
            {chunk}
          </span>
        );
      }

      const sent = coveringSentence!;
      return (
        <span
          key={`${start}-${end}`}
          onClick={(e) => {
            if (!window.getSelection()?.isCollapsed) return;
            e.stopPropagation();
            toggleExpandHighlight(sent.id);
          }}
          title="长难句划线 · 点击原地展开译文与句法精讲"
          className="sentence-underline cursor-pointer px-0.5"
        >
          {chunk}
        </span>
      );
    });
  };

  if (!activeDoc) {
    return (
      <div className="flex-1 flex items-center justify-center text-stone-500 bg-white">
        请先从「文章与笔记库」选择或导入一篇文章开始精读。
      </div>
    );
  }

  const ts = THEME_STYLES[theme];
  const guide = activeDoc.studyGuide;
  const translations = guide?.paragraphTranslations || {};
  const relatedDocs = documents.filter((d) => d.id !== activeDoc.id).slice(0, 3);

  const fontClass =
    fontSize === "sm"
      ? "text-[16px] leading-[1.82]"
      : fontSize === "lg"
      ? "text-[20.5px] leading-[1.92]"
      : fontSize === "xl"
      ? "text-[23px] leading-[1.95]"
      : "text-[18.5px] leading-[1.88]";

  const progressPct =
    activeDoc.paragraphs.length > 1
      ? Math.round((playingParaIdx / (activeDoc.paragraphs.length - 1)) * 100)
      : 0;

  const readMins = readingProgress
    ? Math.max(1, Math.round(readingProgress.totalReadingSeconds / 60))
    : 1;

  const popupAlreadyInVocab = Boolean(
    popup &&
      vocabByLemma.has(
        (
          popup.result?.lemma ||
          popup.dictResult?.matchedWord ||
          popup.selectedText.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "")
        ).toLowerCase()
      )
  );

  return (
    <div className={`flex-1 flex h-screen overflow-hidden relative ${ts.bg} transition-colors`}>
      {/* Toast notification */}
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-stone-900 text-white text-xs px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {toast}
        </div>
      )}

      {/* Main Editorial Reading Column */}
      <div className={`flex-1 flex flex-col h-screen overflow-hidden ${ts.bg} relative`}>
        {/* Top Bar: Responsive anti-collision header */}
        <header
          className={`h-14 shrink-0 border-b ${ts.border} px-4 flex items-center justify-between gap-2 ${ts.headerBg} backdrop-blur z-20`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
            {leftSidebarCollapsed && onToggleLeftSidebar && (
              <button
                onClick={onToggleLeftSidebar}
                className={`p-1.5 rounded-lg ${ts.muted} hover:bg-black/5 shrink-0`}
                title="展开左侧导航栏 (⌘\)"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <select
              value={activeDoc.id}
              onChange={(e) => onSelectDoc(e.target.value)}
              className={`text-xs font-medium ${
                theme === "dark"
                  ? "text-zinc-200 bg-zinc-800 border-zinc-700"
                  : "text-stone-600 bg-black/[0.03] hover:bg-black/[0.06] border-stone-200/80"
              } border rounded-lg px-2 py-1.5 w-full max-w-[165px] xl:max-w-[215px] min-w-[70px] truncate focus:outline-none`}
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>

          {/* Center: 原文 | 讲解 Switcher (never wraps or collides) */}
          <div className="flex items-center gap-6 h-full shrink-0 whitespace-nowrap">
            <button
              onClick={() => setReaderMode("original")}
              className={`relative h-full px-1 flex items-center text-[15px] whitespace-nowrap transition-colors ${
                readerMode === "original"
                  ? `${ts.title} font-semibold`
                  : `${ts.muted} opacity-70 hover:opacity-100 font-medium`
              }`}
            >
              原文
              {readerMode === "original" && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-[3px] rounded-full bg-emerald-500" />
              )}
            </button>
            <button
              onClick={() => setReaderMode("guide")}
              className={`relative h-full px-1 flex items-center text-[15px] whitespace-nowrap transition-colors ${
                readerMode === "guide"
                  ? `${ts.title} font-semibold`
                  : `${ts.muted} opacity-70 hover:opacity-100 font-medium`
              }`}
            >
              讲解
              {readerMode === "guide" && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-[3px] rounded-full bg-emerald-500" />
              )}
            </button>
          </div>

          {/* Right: Aa Theme Popover + Bookmark + Source + AI Toggle */}
          <div className="flex items-center justify-end gap-0.5 flex-1 shrink-0 relative">
            <button
              onClick={() => setShowAppearanceMenu((v) => !v)}
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                showAppearanceMenu
                  ? "bg-emerald-600 text-white"
                  : `${ts.muted} hover:bg-black/5`
              }`}
              title="阅读主题、字号与查词开关"
            >
              Aa
            </button>
            <button
              onClick={() => onToggleBookmark(activeDoc.id)}
              className={`p-1.5 rounded-lg transition-colors ${
                activeDoc.bookmarked
                  ? "text-amber-500 bg-amber-500/10"
                  : `${ts.muted} hover:bg-black/5`
              }`}
              title="收藏文章"
            >
              <Bookmark className="w-4 h-4" fill={activeDoc.bookmarked ? "currentColor" : "none"} />
            </button>
            {activeDoc.sourceUrl && (
              <a
                href={activeDoc.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className={`p-1.5 rounded-lg ${ts.muted} hover:bg-black/5`}
                title="外部原网页参考链接"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              onClick={() => setShowAISidebar((s) => !s)}
              className={`p-1.5 rounded-lg ${ts.muted} hover:bg-black/5`}
              title={showAISidebar ? "隐藏右侧 AI 伴读" : "展开右侧 AI 伴读"}
            >
              {showAISidebar ? (
                <PanelRightClose className="w-4 h-4" />
              ) : (
                <PanelRightOpen className="w-4 h-4" />
              )}
            </button>

            {/* Aa Appearance Popover (Shanbay style paper themes + toggles) */}
            {showAppearanceMenu && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-12 w-72 bg-white text-stone-900 rounded-2xl shadow-2xl border border-stone-200 p-4 space-y-4 z-40"
              >
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-stone-400">阅读背景纸色</div>
                  <div className="grid grid-cols-4 gap-2">
                    {(["white", "warm", "green", "dark"] as ReaderTheme[]).map((tKey) => {
                      const info = THEME_STYLES[tKey];
                      const active = theme === tKey;
                      return (
                        <button
                          key={tKey}
                          onClick={() => updateTheme(tKey)}
                          className={`flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-all ${
                            active ? "border-emerald-500 ring-1 ring-emerald-500" : "border-stone-200"
                          }`}
                        >
                          <span
                            style={{ backgroundColor: info.swatch }}
                            className="w-7 h-7 rounded-full border border-stone-300 shadow-inner"
                          />
                          <span className="text-[10px] font-medium text-stone-700">
                            {info.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-stone-400">正文字号</div>
                  <div className="grid grid-cols-4 gap-1.5">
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
                        onClick={() => updateFontSize(sz)}
                        className={`py-1.5 rounded-lg text-xs font-medium border ${
                          fontSize === sz
                            ? "bg-stone-900 text-white border-stone-900"
                            : "bg-stone-50 text-stone-600 border-stone-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-stone-100 space-y-2.5 text-xs">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-stone-700 font-medium">单击任意单词秒查</span>
                    <input
                      type="checkbox"
                      checked={tapLookupEnabled}
                      onChange={(e) => setTapLookupEnabled(e.target.checked)}
                      className="accent-emerald-600 w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-stone-700 font-medium">显示原文划线标注</span>
                    <input
                      type="checkbox"
                      checked={showMarks}
                      onChange={(e) => setShowMarks(e.target.checked)}
                      className="accent-emerald-600 w-4 h-4"
                    />
                  </label>
                  <label className="flex items-start justify-between gap-2 cursor-pointer">
                    <div>
                      <div className="text-stone-700 font-medium">新词单击自动调 AI</div>
                      <div className="text-[10px] text-stone-400 leading-snug">
                        关闭时默认 0 Token 秒出内置词典，按需再点 AI 语境
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={autoAILookup}
                      onChange={(e) => updateAutoAILookup(e.target.checked)}
                      className="accent-emerald-600 w-4 h-4 mt-0.5 shrink-0"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Editorial Article Content */}
        <div
          ref={scrollContainerRef}
          onScroll={handleReaderScroll}
          onClick={() => {
            if (showAppearanceMenu) setShowAppearanceMenu(false);
            if (popup && window.getSelection()?.isCollapsed) setPopup(null);
          }}
          className="flex-1 overflow-y-auto px-6 md:px-12 py-8"
        >
          <article className="max-w-[680px] mx-auto pb-32">
            {/* Resume Reading Banner */}
            {readingProgress &&
              readingProgress.lastParagraphIndex > 1 &&
              resumeDismissedDocId !== activeDoc.id &&
              !jumpBanner && (
                <div
                  className={`mb-6 px-4 py-2.5 rounded-xl border ${ts.subtleCard} text-xs ${ts.muted} flex items-center justify-between gap-3`}
                >
                  <span className="flex items-center gap-2">
                    <History className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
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
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700"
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
              <div className="mb-6 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
                <span>{jumpBanner}</span>
              </div>
            )}

            {/* Editorial Header */}
            <div className="mb-8">
              <div className={`flex items-center gap-2 text-xs font-medium ${ts.muted} mb-3`}>
                <span className="w-[3px] h-3.5 rounded-full bg-emerald-500 inline-block" />
                <span>
                  {activeDoc.createdAt.slice(0, 10)} · {activeDoc.author || "AI 英文精读"} · 全文{" "}
                  {activeDoc.paragraphs.length} 段
                </span>
              </div>

              {readerMode === "original" ? (
                <h1
                  className={`font-serif-reading text-3xl md:text-[36px] font-bold ${ts.title} tracking-tight leading-[1.22]`}
                >
                  {activeDoc.title}
                </h1>
              ) : (
                <>
                  <h1
                    className={`text-2xl md:text-[30px] font-bold ${ts.title} tracking-tight leading-[1.3]`}
                  >
                    {guide?.zhTitle || activeDoc.title}
                  </h1>
                  {guide?.zhTitle && (
                    <p className={`font-serif-reading text-base ${ts.muted} mt-2`}>
                      {activeDoc.title}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* GUIDE MODE TOP SECTIONS */}
            {readerMode === "guide" && (
              <div className="mb-10 space-y-8">
                <div
                  className={`rounded-2xl border ${ts.subtleCard} p-4 flex flex-wrap items-center justify-between gap-4`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-full bg-stone-900 text-amber-300 flex items-center justify-center font-bold text-sm shrink-0">
                      AI
                    </div>
                    <div>
                      <div className={`text-sm font-semibold ${ts.title}`}>
                        AI 双语精读讲解 · LexiTrace
                      </div>
                      <div className={`text-xs ${ts.muted} mt-0.5`}>
                        导读背景 · 思考题 · 逐段双语对照 · 重点词句收尾
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowTranslations((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      {showTranslations ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      {showTranslations ? "隐藏译文" : "显示译文"}
                    </button>
                    <button
                      onClick={handleGenerateStudyGuide}
                      disabled={generatingGuide}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-60"
                    >
                      {generatingGuide ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      )}
                      AI 生成双语讲解
                    </button>
                  </div>
                </div>

                {(guide?.intro || activeDoc.summary) && (
                  <section className="space-y-2.5">
                    <h2 className={`text-lg font-bold ${ts.title}`}>今日导读</h2>
                    <p className={`text-[15.5px] leading-[1.85] ${ts.body} opacity-90`}>
                      {guide?.intro || activeDoc.summary}
                    </p>
                  </section>
                )}

                {guide?.questions && guide.questions.length > 0 && (
                  <section className={`space-y-3 pt-2 border-t ${ts.border}`}>
                    <h2 className={`text-lg font-bold ${ts.title}`}>带着问题读讲解</h2>
                    <div className="space-y-2.5">
                      {guide.questions.map((q, qIdx) => {
                        const open = Boolean(expandedQuestionIdx[qIdx]);
                        return (
                          <div key={qIdx} className={`rounded-xl border ${ts.subtleCard} p-3.5`}>
                            <button
                              onClick={() =>
                                setExpandedQuestionIdx((prev) => ({
                                  ...prev,
                                  [qIdx]: !prev[qIdx],
                                }))
                              }
                              className="w-full text-left flex items-start justify-between gap-3"
                            >
                              <span
                                className={`flex items-start gap-2.5 text-sm font-medium ${ts.title}`}
                              >
                                <span className="w-[3px] h-4 rounded-full bg-emerald-500 mt-0.5 shrink-0" />
                                {q.question}
                              </span>
                              <span
                                className={`text-xs ${ts.muted} shrink-0 flex items-center gap-0.5`}
                              >
                                {open ? "收起" : "看思路"}
                                {open ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </span>
                            </button>
                            {open && q.hint && (
                              <p
                                className={`mt-2.5 pl-3 text-xs ${ts.muted} leading-relaxed border-l-2 border-emerald-400/50`}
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

                <hr className={ts.border} />
              </div>
            )}

            {/* Subtle Hint Bar in Original Mode */}
            {readerMode === "original" && (
              <div
                className={`mb-7 pb-4 border-b ${ts.border} flex flex-wrap items-center justify-between gap-2 text-xs ${ts.muted}`}
              >
                <span>
                  <strong className="text-emerald-600">单击单词</strong>0 Token 秒出离线词典 ·{" "}
                  <span className="looked-up-word mx-0.5">绿虚线</span>=已查过 ·{" "}
                  <span className="vocab-underline mx-0.5">金线</span>=单词本 ·{" "}
                  <span className="sentence-underline mx-0.5">蓝线</span>=长难句
                </span>
                <button
                  onClick={() => setReaderMode("guide")}
                  className="text-emerald-700 hover:underline font-medium"
                >
                  切换到双语讲解 →
                </button>
              </div>
            )}

            {/* MAIN FLOWING EDITORIAL PARAGRAPHS */}
            <div className="space-y-6">
              {activeDoc.paragraphs.map((para, idx) => {
                const isH1 = para.startsWith("# ");
                const isH2 = para.startsWith("## ");
                const isH3 = para.startsWith("### ");
                const isHeading = isH1 || isH2 || isH3;
                const isQuote = para.startsWith("> ");
                const isCode = para.startsWith("[代码块]\n");

                const paraHighlights = docHighlights.filter((h) => h.paragraphIndex === idx);
                const expandedInPara = paraHighlights.filter((h) =>
                  readerMode === "guide"
                    ? h.type === "sentence" || Boolean(expandedHighlightIds[h.id])
                    : Boolean(expandedHighlightIds[h.id])
                );
                const paraTranslation = translations[String(idx)];
                const showSingleParaTrans =
                  readerMode === "guide"
                    ? showTranslations && Boolean(paraTranslation)
                    : Boolean(revealedParaTrans[idx]) && Boolean(paraTranslation);
                const isCurrentlySpoken = isPlaying && playingParaIdx === idx;

                if (isHeading) {
                  const headingText = para.replace(/^#{1,3}\s+/, "");
                  return (
                    <div
                      key={idx}
                      id={`para-${idx}`}
                      className={`pt-6 pb-1 ${flashedPara === idx ? "anchor-flash" : ""}`}
                    >
                      <h2
                        className={`font-serif-reading font-bold ${ts.title} tracking-tight ${
                          isH1 ? "text-2xl" : isH2 ? "text-[22px]" : "text-lg"
                        }`}
                      >
                        {headingText}
                      </h2>
                      {readerMode === "guide" && showTranslations && paraTranslation && (
                        <p className={`text-sm ${ts.muted} mt-1`}>{paraTranslation}</p>
                      )}
                    </div>
                  );
                }

                if (isCode) {
                  const codeBody = para.replace(/^\[代码块\]\n/, "");
                  return (
                    <pre
                      key={idx}
                      id={`para-${idx}`}
                      className={`p-4 rounded-xl bg-stone-900 text-stone-100 text-xs overflow-x-auto leading-relaxed ${
                        flashedPara === idx ? "anchor-flash" : ""
                      }`}
                    >
                      <code>{codeBody}</code>
                    </pre>
                  );
                }

                return (
                  <div
                    key={idx}
                    id={`para-${idx}`}
                    className={`group rounded-xl transition-colors ${
                      isCurrentlySpoken ? "bg-emerald-500/10 -mx-3 px-3 py-2" : ""
                    } ${flashedPara === idx ? "anchor-flash -mx-3 px-3 py-2" : ""}`}
                  >
                    {/* English Paragraph + Shanbay-style tiny inline trailing play/translate icons */}
                    <div
                      onMouseUp={() => handleParagraphMouseUp(idx, para)}
                      className={`relative ${
                        isQuote ? "pl-4 border-l-[3px] border-emerald-500/80" : ""
                      }`}
                    >
                      <p
                        className={`font-serif-reading ${fontClass} ${ts.body} selection:bg-emerald-200/80`}
                      >
                        {renderHighlightedParagraph(para, idx)}
                        {/* Subtle inline trailing micro-controls like Shanbay's green ▶ */}
                        <span className="inline-flex items-center gap-1 ml-1.5 align-middle select-none">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              speakParagraphFrom(idx, playbackRate);
                            }}
                            className="inline-flex items-center justify-center w-4 h-4 rounded-full text-emerald-600/70 hover:text-emerald-700 hover:bg-emerald-500/15 transition-colors"
                            title="朗读本段"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                          </button>
                          {readerMode === "original" && paraTranslation && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setRevealedParaTrans((prev) => ({
                                  ...prev,
                                  [idx]: !prev[idx],
                                }));
                              }}
                              className={`text-[10px] leading-none px-1 py-0.5 rounded transition-colors ${
                                revealedParaTrans[idx]
                                  ? "bg-emerald-600 text-white"
                                  : "text-emerald-700/70 hover:bg-emerald-500/15"
                              }`}
                              title="显示/隐藏本段译文"
                            >
                              译
                            </button>
                          )}
                        </span>
                      </p>
                    </div>

                    {/* Paragraph Translation (in Guide mode or toggled per-paragraph in Original mode) */}
                    {showSingleParaTrans && (
                      <p className={`mt-2.5 text-[15px] leading-[1.8] ${ts.muted}`}>
                        {paraTranslation}
                      </p>
                    )}

                    {/* Inline Expanded Long-Sentence Cards */}
                    {expandedInPara.length > 0 && (
                      <div className="mt-3 space-y-2.5">
                        {expandedInPara
                          .filter((hl) => hl.type === "sentence")
                          .map((hl) => (
                            <div
                              key={hl.id}
                              className={`rounded-xl border p-4 space-y-2 text-[13px] ${
                                theme === "dark"
                                  ? "bg-sky-950/40 border-sky-800/60 text-zinc-200"
                                  : "bg-sky-50/75 border-sky-200/80 text-stone-800"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-sky-700 text-xs">
                                  <Quote className="w-3.5 h-3.5" /> 长难句精讲
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => speakOnce(hl.selectedText, playbackRate)}
                                    className="p-1 rounded hover:bg-black/5 text-stone-500"
                                    title="朗读该句"
                                  >
                                    <Volume2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => runAIAnalysisForExistingHighlight(hl)}
                                    disabled={analyzingHlId === hl.id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-700 text-[11px] hover:bg-stone-50"
                                  >
                                    {analyzingHlId === hl.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Sparkles className="w-3 h-3 text-amber-500" />
                                    )}
                                    AI 刷新
                                  </button>
                                  <button
                                    onClick={() => {
                                      setChatQuote(hl.selectedText);
                                      setShowAISidebar(true);
                                    }}
                                    className="px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-700 text-[11px] hover:bg-stone-50"
                                  >
                                    问 AI
                                  </button>
                                  <button
                                    onClick={() => onDeleteHighlight(hl.id)}
                                    className="p-1 rounded hover:bg-red-50 text-stone-400 hover:text-red-500"
                                    title="删除划线"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              {hl.translation && (
                                <p className="leading-relaxed">
                                  <span className="font-semibold">译文：</span>
                                  {hl.translation}
                                </p>
                              )}
                              {hl.grammarNote && (
                                <p className="opacity-85 leading-relaxed">
                                  <span className="font-semibold text-sky-700">句法：</span>
                                  {hl.grammarNote}
                                </p>
                              )}
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* GUIDE MODE FOOTER: 重点词汇 / 长难句精讲 / 拓展阅读 */}
            {readerMode === "guide" && (
              <div className={`mt-14 pt-10 border-t ${ts.border} space-y-12`}>
                <section className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h2 className={`text-xl font-bold ${ts.title}`}>重点词汇</h2>
                    <span className={`text-xs ${ts.muted}`}>共 {docWordCards.length} 词</span>
                  </div>
                  {docWordCards.length === 0 ? (
                    <p className={`text-sm ${ts.muted}`}>
                      在原文中单击生词并点「+ 加入单词本」，这里会自动生成本篇重点词汇表。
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
                              <span className="w-[3px] h-5 rounded-full bg-amber-400 inline-block" />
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
                                onClick={() =>
                                  onJumpToSource(
                                    activeDoc.id,
                                    firstHighlight.paragraphIndex,
                                    firstHighlight.id,
                                    firstHighlight.selectedText
                                  )
                                }
                                className="text-emerald-700 hover:underline font-medium"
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
                            className={`p-2 rounded-full ${ts.muted} hover:bg-black/5 shrink-0`}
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
                    <h2 className={`text-xl font-bold ${ts.title}`}>长难句精讲</h2>
                    <span className={`text-xs ${ts.muted}`}>共 {docSentences.length} 句</span>
                  </div>
                  {docSentences.length === 0 ? (
                    <p className={`text-sm ${ts.muted}`}>
                      在原文中拖选任意长难句并存入长难句，这里会自动沉淀成精讲卡片。
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {docSentences.map((s, sIdx) => (
                        <div key={s.id} className={`rounded-2xl border ${ts.subtleCard} p-5 space-y-2.5`}>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-sky-700">
                              长难句 {sIdx + 1} · P{s.paragraphIndex + 1}
                            </span>
                            <button
                              onClick={() =>
                                onJumpToSource(
                                  activeDoc.id,
                                  s.paragraphIndex,
                                  s.id,
                                  s.selectedText.slice(0, 20)
                                )
                              }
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

                <section className="space-y-4">
                  <h2 className={`text-xl font-bold ${ts.title}`}>拓展阅读</h2>
                  <div className="space-y-3">
                    {relatedDocs.map((rel) => (
                      <button
                        key={rel.id}
                        onClick={() => {
                          onSelectDoc(rel.id);
                          setReaderMode("original");
                        }}
                        className={`w-full text-left rounded-2xl border ${ts.subtleCard} hover:border-emerald-400 p-4 transition-colors flex items-center justify-between gap-4`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-emerald-700 font-medium mb-1 flex items-center gap-1">
                            <BookOpen className="w-3.5 h-3.5" /> 站内关联全文 ·{" "}
                            {rel.paragraphs.length} 段
                          </div>
                          <div className={`font-semibold text-sm ${ts.title} truncate`}>
                            {rel.title}
                          </div>
                        </div>
                        <ArrowUpRight className={`w-4 h-4 ${ts.muted} shrink-0`} />
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* SHANBAY-STYLE END-OF-ARTICLE COMPLETION CARD ("我读完了") */}
            <div className={`mt-16 pt-8 border-t ${ts.border} text-center space-y-4`}>
              <div className={`text-xs ${ts.muted} flex flex-wrap items-center justify-center gap-3`}>
                <span>累计阅读 {readMins} 分钟</span>
                <span>·</span>
                <span>查词 {docLookupCount} 次</span>
                <span>·</span>
                <span>收藏 {docWordCards.length} 词卡</span>
                <span>·</span>
                <span>{docSentences.length} 句长难句</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => {
                    const nextStatus = activeDoc.status === "done" ? "reading" : "done";
                    onUpdateDocStatus(activeDoc.id, nextStatus);
                    if (nextStatus === "done") {
                      showToast("太棒了！已打卡标记「读完」，去复习一下本篇生词吧");
                    }
                  }}
                  className={`inline-flex items-center gap-2 px-8 py-3 rounded-full text-sm font-semibold shadow-sm transition-all ${
                    activeDoc.status === "done"
                      ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                      : "bg-emerald-600 hover:bg-emerald-700 text-white"
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {activeDoc.status === "done" ? "已完成本篇精读 ✓" : "我读完了"}
                </button>
              </div>

              {activeDoc.status === "done" && (
                <div className="flex items-center justify-center gap-3 pt-1 text-xs">
                  <button
                    onClick={() => onNavigateTab("notes")}
                    className="text-emerald-700 hover:underline font-medium"
                  >
                    去写康奈尔费曼复述 →
                  </button>
                  <span className={ts.muted}>·</span>
                  <button
                    onClick={() => onNavigateTab("review")}
                    className="text-amber-700 hover:underline font-medium"
                  >
                    进入复习中心巩固生词 →
                  </button>
                </div>
              )}
            </div>
          </article>
        </div>

        {/* EDITORIAL FLOATING VOCAB CARD (matches active reading theme & 680px column) */}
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
              className="shrink-0 px-6 pb-2.5 pt-1 z-30"
            >
              <div
                className={`max-w-[680px] mx-auto rounded-2xl border ${ts.border} ${ts.headerBg} backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.08)] overflow-hidden transition-all`}
              >
                {activeDrawerEntry ? (
                  <div className="px-5 py-4 space-y-3">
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
                            <span className="text-xs italic font-medium text-emerald-700/90">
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
                          className={`p-1.5 rounded-full border ${ts.border} ${ts.muted} hover:text-emerald-700 hover:border-emerald-500/40 transition-colors`}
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
                              className="px-1 hover:text-emerald-700 transition-colors"
                              title="上一个重点词"
                            >
                              ‹
                            </button>
                            <span className="px-1 tabular-nums">
                              {currentIdx + 1}/{docWordCards.length}
                            </span>
                            <button
                              onClick={() => goStep(1)}
                              className="px-1 hover:text-emerald-700 transition-colors"
                              title="下一个重点词"
                            >
                              ›
                            </button>
                          </div>
                        )}
                        <button
                          onClick={() => setVocabDrawerOpen(false)}
                          className={`p-1.5 rounded-full ${ts.muted} hover:bg-black/5 transition-colors`}
                          title="收起 (Esc)"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Context Sentence from the Article */}
                    {activeDrawerEntry.firstHighlight.contextSentence && (
                      <p
                        className={`font-serif-reading italic text-[13px] leading-relaxed ${ts.muted} border-l-2 border-emerald-500/40 pl-3 line-clamp-2`}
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
                                  ? "bg-stone-900 text-white font-medium shadow-xs"
                                  : `${ts.muted} hover:bg-black/5`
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
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                        >
                          <MapPin className="w-3 h-3" />
                          P{activeDrawerEntry.firstHighlight.paragraphIndex + 1}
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
                  <div className="px-5 py-4 flex items-center justify-between gap-3">
                    <span className={`text-xs ${ts.muted}`}>
                      本篇暂未收藏重点词。单击正文单词后点「+ 加入单词本」即可出现在这里。
                    </span>
                    <button
                      onClick={() => setVocabDrawerOpen(false)}
                      className={`p-1 rounded-full ${ts.muted} hover:bg-black/5 shrink-0`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Bottom Audio + Vocab Drawer Bar */}
        <footer className={`shrink-0 border-t ${ts.border} ${ts.headerBg} backdrop-blur px-6 py-2.5`}>
          <div className="max-w-[680px] mx-auto space-y-1.5">
            <div className={`flex items-center gap-3 text-[11px] ${ts.muted}`}>
              <span className="w-10">P{playingParaIdx + 1}</span>
              <div className="flex-1 h-1 bg-black/10 rounded-full relative overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
              <span className="w-12 text-right">共 {activeDoc.paragraphs.length} 段</span>
            </div>

            <div className="flex items-center justify-between">
              <button
                onClick={() => {
                  setVocabDrawerOpen((v) => {
                    if (!v) setPopup(null);
                    return !v;
                  });
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  vocabDrawerOpen
                    ? "bg-emerald-600 text-white"
                    : `${ts.muted} hover:bg-black/5`
                }`}
                title="打开底部重点词精讲抽屉"
              >
                <Layers className="w-3.5 h-3.5" />
                重点词 ({docWordCards.length})
              </button>

              <div className="flex items-center gap-5">
                <button
                  onClick={() => speakParagraphFrom(Math.max(0, playingParaIdx - 1), playbackRate)}
                  className={`p-1.5 rounded-full ${ts.muted} hover:bg-black/5`}
                  title="上一段"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  onClick={toggleAudioPlay}
                  className="w-9 h-9 rounded-full bg-stone-950 text-white hover:bg-stone-800 flex items-center justify-center shadow-sm"
                  title={isPlaying ? "暂停朗读" : "朗读英文全文"}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                  )}
                </button>
                <button
                  onClick={() =>
                    speakParagraphFrom(
                      Math.min(activeDoc.paragraphs.length - 1, playingParaIdx + 1),
                      playbackRate
                    )
                  }
                  className={`p-1.5 rounded-full ${ts.muted} hover:bg-black/5`}
                  title="下一段"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={cycleSpeed}
                className={`text-xs font-semibold ${ts.title} hover:bg-black/5 px-2.5 py-1 rounded-lg w-16 text-right`}
                title="切换朗读倍速"
              >
                {playbackRate.toFixed(playbackRate === 1.25 ? 2 : 1)}x
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* 3-TIER LOOKUP POPUP: Bundled Offline ECDICT (0 Token) + Cross-Context History + On-Demand AI */}
      {popup && (() => {
        const sameDocCount = popup.otherContexts.filter((c) => c.isSameDoc).length;
        const otherDocCount = popup.otherContexts.length - sameDocCount;
        const cacheBadge =
          popup.cacheTier === "same-sentence"
            ? { text: "命中本句缓存 · 0 Token", cls: "bg-emerald-50 text-emerald-700 border-emerald-200/80" }
            : popup.cacheTier === "other-contexts"
            ? {
                text: popup.result
                  ? `AI 语境已解析 · 关联 ${popup.otherContexts.length} 处`
                  : `离线词典秒出 · 关联 ${popup.otherContexts.length} 处语境`,
                cls: "bg-sky-50 text-sky-700 border-sky-200/80",
              }
            : popup.result
            ? { text: "AI 当前语境已解析", cls: "bg-amber-50 text-amber-800 border-amber-200/80" }
            : { text: "项目内置离线词典 · 0 Token", cls: "bg-stone-100 text-stone-600 border-stone-200/80" };

        return (
          <div
            ref={popupRef}
            style={{
              top: dragPos ? dragPos.top : clampedTop ?? popup.top,
              left: dragPos ? dragPos.left : popup.left,
              width: 368,
            }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-40 max-w-[calc(100vw-24px)] max-h-[min(380px,calc(100vh-148px))] flex flex-col bg-white rounded-2xl shadow-2xl border border-stone-200/90 text-sm text-stone-900 overflow-hidden"
          >
            {/* Fixed Draggable Header */}
            <div
              onMouseDown={handlePopupHeaderMouseDown}
              title="按住顶部可拖动浮窗位置"
              className="shrink-0 px-3.5 pt-3 pb-2 border-b border-stone-100 bg-white space-y-2 cursor-grab active:cursor-grabbing select-none"
            >
              {/* Top Source Switcher: 内置词典 | AI 语境 | 深度解释 */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-stone-100 p-0.5 rounded-lg">
                  {popup.mode === "word" && (
                    <button
                      onClick={() => setPopup((p) => (p ? { ...p, sourceTab: "dict" } : null))}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-all ${
                        popup.sourceTab === "dict"
                          ? "bg-white text-stone-950 shadow-xs"
                          : "text-stone-500 hover:text-stone-800"
                      }`}
                    >
                      <BookMarked className="w-3 h-3 text-emerald-600" />
                      内置词典
                      {popup.dictResult?.found && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (popup.mode === "word" && !popup.result && !popup.loading) {
                        runAILookup(popup);
                      } else {
                        setPopup((p) => (p ? { ...p, sourceTab: "ai" } : null));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-all ${
                      popup.sourceTab === "ai"
                        ? "bg-white text-stone-950 shadow-xs"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                    title="结合当前所在句子做 AI 语境精析"
                  >
                    <Sparkles className="w-3 h-3 text-amber-500" />
                    {popup.mode === "word" ? "AI 语境" : "译文拆解"}
                    {popup.result && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    )}
                  </button>
                  <button
                    onClick={() => {
                      if (popup.explainText) {
                        setPopup((p) => (p ? { ...p, sourceTab: "explain" } : null));
                      } else {
                        runAIExplain(popup);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-all ${
                      popup.sourceTab === "explain"
                        ? "bg-white text-stone-950 shadow-xs"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                    title="去行话 + 生活类比 + 使用场景深度解释"
                  >
                    深度解释
                    {popup.explainText && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    )}
                  </button>
                </div>

                <button
                  onClick={() => setPopup(null)}
                  className="p-1 rounded-lg hover:bg-stone-100 text-stone-400 hover:text-stone-700 transition-colors"
                  title="关闭 (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Phrase / Word Switcher Tabs when in AI mode & AI detects a collocation phrase */}
              {popup.mode === "word" && popup.sourceTab === "ai" && popup.result?.phrase && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setPopup((p) => (p ? { ...p, activeCardTab: "phrase" } : null))}
                    className={`px-2.5 py-0.5 rounded-lg text-xs font-medium border transition-colors ${
                      popup.activeCardTab === "phrase"
                        ? "bg-emerald-50 border-emerald-400 text-emerald-900"
                        : "bg-stone-50 border-stone-200 text-stone-500"
                    }`}
                  >
                    {popup.result.phrase}
                  </button>
                  <button
                    onClick={() => setPopup((p) => (p ? { ...p, activeCardTab: "word" } : null))}
                    className={`px-2.5 py-0.5 rounded-lg text-xs font-medium border transition-colors ${
                      popup.activeCardTab === "word"
                        ? "bg-emerald-50 border-emerald-400 text-emerald-900"
                        : "bg-stone-50 border-stone-200 text-stone-500"
                    }`}
                  >
                    {popup.selectedText}
                  </button>
                </div>
              )}

              {/* Word / Sentence Title + Phonetic + Cache Status */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-base text-stone-950 truncate">
                      {popup.sourceTab === "ai" && popup.activeCardTab === "phrase" && popup.result?.phrase
                        ? popup.result.phrase
                        : popup.sourceTab === "dict" && popup.dictResult?.matchedWord
                        ? popup.dictResult.matchedWord
                        : popup.selectedText}
                    </span>
                    {popup.mode === "word" && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md border text-[10px] font-medium leading-none ${cacheBadge.cls}`}
                      >
                        {cacheBadge.text}
                      </span>
                    )}
                  </div>
                  {popup.mode === "word" && (
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-stone-500">
                      {(popup.result?.pos || popup.dictResult?.posSummary) && (
                        <span className="font-medium text-emerald-700">
                          {popup.sourceTab === "dict"
                            ? popup.dictResult?.posSummary
                            : popup.result?.pos || popup.dictResult?.posSummary}
                        </span>
                      )}
                      {popup.dictResult?.brPhonetic && (
                        <span>英 {popup.dictResult.brPhonetic}</span>
                      )}
                      {popup.dictResult?.amPhonetic && (
                        <span>美 {popup.dictResult.amPhonetic}</span>
                      )}
                      {!popup.dictResult?.brPhonetic &&
                        !popup.dictResult?.amPhonetic &&
                        popup.result?.phonetic && <span>{popup.result.phonetic}</span>}
                    </div>
                  )}
                  {popup.mode === "sentence" && (
                    <div className="text-[11px] text-sky-700 font-medium mt-0.5">
                      长难句精讲 · P{popup.paragraphIndex + 1}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() =>
                      speakOnce(
                        popup.sourceTab === "ai" &&
                          popup.activeCardTab === "phrase" &&
                          popup.result?.phrase
                          ? popup.result.phrase
                          : popup.selectedText
                      )
                    }
                    className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700 transition-colors"
                    title="朗读发音"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                  {popup.sourceTab === "ai" && (
                    <button
                      onClick={() => runAILookup(popup)}
                      disabled={popup.loading}
                      className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-400 hover:text-stone-700 transition-colors"
                      title="重新调用 AI 按当前语境解析"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${popup.loading ? "animate-spin" : ""}`} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Single Clean Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto popup-scroll px-4 py-3 space-y-3 text-xs">
              {/* Cross-Context Association Bar (same-doc & cross-doc occurrences) */}
              {popup.mode === "word" && popup.otherContexts.length > 0 && (
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/50 overflow-hidden">
                  <button
                    onClick={() =>
                      setPopup((p) => (p ? { ...p, showOtherContexts: !p.showOtherContexts } : null))
                    }
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-sky-50 transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-900">
                      <History className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span>
                        历史语境关联（
                        {sameDocCount > 0 ? `本文 ${sameDocCount} 处` : ""}
                        {sameDocCount > 0 && otherDocCount > 0 ? " · " : ""}
                        {otherDocCount > 0 ? `跨文章 ${otherDocCount} 处` : ""}
                        ）
                      </span>
                    </span>
                    <span className="text-[10.5px] text-sky-700 inline-flex items-center gap-0.5 shrink-0">
                      {popup.showOtherContexts ? "收起" : "展开对比"}
                      {popup.showOtherContexts ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {popup.showOtherContexts && (
                    <div className="px-3 pb-2.5 pt-1 space-y-2 border-t border-sky-200/60 bg-white/75">
                      {popup.otherContexts.map((ctx) => {
                        const srcLabel =
                          ctx.source === "vocab"
                            ? { text: "单词本", cls: "bg-amber-100 text-amber-800" }
                            : ctx.source === "ai"
                            ? { text: "AI 语境", cls: "bg-violet-100 text-violet-800" }
                            : { text: "词典", cls: "bg-emerald-100 text-emerald-800" };
                        return (
                          <div
                            key={ctx.id}
                            className="p-2 rounded-lg bg-white border border-stone-200/80 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                    ctx.isSameDoc
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-stone-100 text-stone-700"
                                  }`}
                                >
                                  {ctx.isSameDoc
                                    ? `本文 P${ctx.paragraphIndex + 1}`
                                    : `《${ctx.docTitle}》P${ctx.paragraphIndex + 1}`}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${srcLabel.cls}`}
                                >
                                  {srcLabel.text}
                                </span>
                              </div>
                              <button
                                onClick={() => {
                                  onJumpToSource(
                                    ctx.documentId,
                                    ctx.paragraphIndex,
                                    ctx.highlightId || "",
                                    ctx.selectedText
                                  );
                                  setPopup(null);
                                }}
                                className="text-[10.5px] font-medium text-sky-700 hover:text-sky-900 inline-flex items-center gap-0.5 shrink-0"
                                title="跳转到该处原句"
                              >
                                定位 <ArrowUpRight className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="text-[12px] font-medium text-stone-800 leading-snug">
                              {ctx.translation}
                            </div>
                            {ctx.contextSentence && (
                              <div className="text-[11px] text-stone-500 leading-relaxed line-clamp-2 italic">
                                “{ctx.contextSentence}”
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {!popup.result && !popup.loading && (
                        <button
                          onClick={() => runAILookup(popup)}
                          className="w-full py-1.5 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Sparkles className="w-3 h-3 text-amber-200" />
                          当前句含义可能不同？用 AI 精析本句语境
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Main Tab Content: Deep Explain | Built-in Dict | AI Context */}
              {popup.sourceTab === "explain" ? (
                popup.explainLoading ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-amber-700">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>正在用「去行话 + 类比 + 场景」深度解释...</span>
                  </div>
                ) : popup.explainText ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-amber-700 font-medium">
                      <span>Explain · 去行话 / 类比 / 场景精讲</span>
                      <button
                        onClick={() => runAIExplain(popup)}
                        className="text-stone-400 hover:text-stone-700 inline-flex items-center gap-0.5"
                      >
                        <RefreshCw className="w-3 h-3" /> 重讲
                      </button>
                    </div>
                    <div className="ai-markdown text-[12.5px] leading-relaxed">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{popup.explainText}</ReactMarkdown>
                    </div>
                    <div className="text-[11px] text-stone-400 pt-1">
                      💡 点下方「+ 加入单词本 / 存长难句」会自动把这份上下文解释一并保存
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => runAIExplain(popup)}
                    className="w-full py-2.5 rounded-xl bg-amber-500 text-white font-medium hover:bg-amber-600 transition-colors"
                  >
                    生成「去行话 + 类比」深度解释
                  </button>
                )
              ) : popup.mode === "word" && popup.sourceTab === "dict" ? (
                popup.dictLoading ? (
                  <div className="py-5 flex items-center justify-center gap-2 text-emerald-700">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>正在查询项目内置离线词典...</span>
                  </div>
                ) : popup.dictResult?.found ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-700 font-medium">
                      <span>{popup.dictResult.sourceLabel}</span>
                      <span className="text-[10px] text-stone-400">跨平台离线 · 0 Token</span>
                    </div>

                    {/* Oxford 3000 / Collins Stars / Exam Tags */}
                    {(popup.dictResult.oxford3000 ||
                      (popup.dictResult.collinsStars || 0) > 0 ||
                      (popup.dictResult.examTags && popup.dictResult.examTags.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {popup.dictResult.oxford3000 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                            牛津3000
                          </span>
                        )}
                        {(popup.dictResult.collinsStars || 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                            柯林斯 {"★".repeat(popup.dictResult.collinsStars || 0)}
                          </span>
                        )}
                        {popup.dictResult.examTags?.map((t) => (
                          <span
                            key={t}
                            className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 text-[10px] font-medium"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Built-in ECDICT concise Chinese meanings */}
                    {popup.dictResult.chineseMeanings && popup.dictResult.chineseMeanings.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
                        {popup.dictResult.chineseMeanings.slice(0, 4).map((m, i) => (
                          <div key={i} className="text-[13px] text-stone-900 leading-relaxed">
                            {m}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Collapsible English definitions & bilingual examples to keep popup compact */}
                    {((popup.dictResult.englishDefinitions && popup.dictResult.englishDefinitions.length > 0) ||
                      popup.dictResult.senses.some((s) => s.examples.length > 0)) && (
                      <div className="space-y-2">
                        <button
                          onClick={() => setShowDictDetails((v) => !v)}
                          className="w-full py-1.5 px-2.5 rounded-lg bg-stone-50 hover:bg-stone-100 border border-stone-200/70 text-[11px] font-medium text-stone-600 flex items-center justify-between transition-colors"
                        >
                          <span>{showDictDetails ? "收起英英释义与双语例句" : "展开英英释义与双语例句"}</span>
                          {showDictDetails ? (
                            <ChevronUp className="w-3.5 h-3.5 text-stone-400" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                          )}
                        </button>

                        {showDictDetails && (
                          <div className="space-y-2.5 pt-0.5">
                            {popup.dictResult.englishDefinitions &&
                              popup.dictResult.englishDefinitions.length > 0 && (
                                <div className="space-y-1">
                                  <div className="text-[10px] font-semibold text-stone-400 uppercase">
                                    英英释义
                                  </div>
                                  {popup.dictResult.englishDefinitions.slice(0, 2).map((d, i) => (
                                    <div key={i} className="text-[12px] text-stone-600 leading-relaxed">
                                      • {d}
                                    </div>
                                  ))}
                                </div>
                              )}

                            {popup.dictResult.senses.some((s) => s.examples.length > 0) && (
                              <div className="space-y-2 pt-1.5 border-t border-stone-100">
                                <div className="text-[10px] font-semibold text-stone-400 uppercase">
                                  详细义项与双语例句
                                </div>
                                {popup.dictResult.senses.slice(0, 4).map((s, sIdx) => (
                                  <div key={sIdx} className="space-y-1">
                                    <div className="text-[12.5px] text-stone-900 leading-relaxed">
                                      <span className="font-semibold text-emerald-700 mr-1.5">
                                        {s.marker}
                                      </span>
                                      {s.definition}
                                    </div>
                                    {s.examples.map((ex, exIdx) => (
                                      <div
                                        key={exIdx}
                                        className="pl-3 text-[11.5px] text-stone-500 leading-relaxed border-l-2 border-stone-200"
                                      >
                                        ▸ {ex}
                                      </div>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Local Drop-in MDX Dictionaries (style-isolated sandboxed iframe) */}
                    {popup.dictResult.mdxEntries && popup.dictResult.mdxEntries.length > 0 ? (
                      <div className="rounded-xl border border-emerald-200/80 bg-white overflow-hidden">
                        <div className="px-2.5 py-1.5 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 flex-wrap min-w-0">
                            <span className="text-[10px] font-semibold text-emerald-800 shrink-0">
                              MDX 词库
                            </span>
                            {popup.dictResult.mdxEntries.map((entry, idx) => (
                              <button
                                key={entry.dictId}
                                onClick={() => {
                                  setActiveMdxIdx(idx);
                                  setShowMdxPanel(true);
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium truncate max-w-[140px] transition-colors ${
                                  activeMdxIdx === idx
                                    ? "bg-emerald-600 text-white"
                                    : "bg-white text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                                }`}
                                title={entry.dictName}
                              >
                                {entry.dictName}
                              </button>
                            ))}
                          </div>
                          <button
                            onClick={() => setShowMdxPanel((v) => !v)}
                            className="text-[10.5px] text-emerald-700 hover:text-emerald-900 inline-flex items-center gap-0.5 shrink-0"
                          >
                            {showMdxPanel ? "收起" : "展开"}
                            {showMdxPanel ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                        {showMdxPanel && (() => {
                          const activeEntry =
                            popup.dictResult.mdxEntries[activeMdxIdx] ||
                            popup.dictResult.mdxEntries[0];
                          if (!activeEntry) return null;
                          const srcDoc = `<!doctype html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:8px 10px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:12.5px;line-height:1.55;color:#1c1917;background:#fff;word-break:break-word;}img{max-width:100%;height:auto;}a{color:#047857;text-decoration:none;}${activeEntry.css || ""}</style></head><body>${activeEntry.html}</body></html>`;
                          return (
                            <iframe
                              key={`${activeEntry.dictId}-${activeEntry.matchedWord}`}
                              title={activeEntry.dictName}
                              sandbox=""
                              srcDoc={srcDoc}
                              className="w-full h-48 border-0 bg-white block"
                            />
                          );
                        })()}
                      </div>
                    ) : (
                      (!popup.dictResult.installedMdxDicts ||
                        popup.dictResult.installedMdxDicts.length === 0) && (
                        <div className="text-[10.5px] text-stone-400 px-1">
                          💡 支持扩展：将任意 <code className="text-stone-600">.mdx</code> 词库放入{" "}
                          <code className="text-stone-600">dictionaries/mdx/</code> 即可自动加载
                        </div>
                      )
                    )}

                    {/* 1-click On-Demand AI Context CTA */}
                    {!popup.result ? (
                      <button
                        onClick={() => runAILookup(popup)}
                        disabled={popup.loading}
                        className="w-full px-3 py-2 rounded-xl bg-amber-50/80 hover:bg-amber-100/80 border border-amber-200/80 text-amber-900 text-[11.5px] font-medium flex items-center justify-between gap-2 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                          需要结合当前句子精准翻译与短语拆解？
                        </span>
                        <span className="shrink-0 font-semibold text-amber-800">AI 语境 →</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => setPopup((p) => (p ? { ...p, sourceTab: "ai" } : null))}
                        className="w-full px-3 py-2 rounded-xl bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200/80 text-emerald-900 text-[11.5px] font-medium flex items-center justify-between gap-2 transition-colors"
                      >
                        <span className="truncate">
                          <strong>本句 AI 缓存：</strong>
                          {popup.result.translation}
                        </span>
                        <span className="shrink-0 font-semibold">查看 →</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="py-4 text-center text-stone-500 space-y-2">
                    <p>内置词典暂未收录「{popup.selectedText}」（可能是专有名词、缩写或新词）</p>
                    <button
                      onClick={() => runAILookup(popup)}
                      className="px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      调用 AI 结合语境解析
                    </button>
                  </div>
                )
              ) : popup.loading ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-amber-700 text-[11.5px] font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>AI 正在结合当前原句做语境精析...</span>
                  </div>
                  {popup.dictResult?.found && (
                    <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200/70 space-y-1">
                      <div className="text-[10px] font-semibold text-emerald-800">
                        项目内置词典 · 秒出释义
                      </div>
                      <p className="text-[13px] text-stone-900 leading-relaxed">
                        {popup.dictResult.chineseMeanings?.[0] ||
                          popup.dictResult.senses[0]?.definition}
                      </p>
                      {popup.dictResult.senses[0]?.examples[0] && (
                        <p className="text-[11px] text-stone-500">
                          ▸ {popup.dictResult.senses[0].examples[0]}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : popup.error ? (
                <div className="p-2.5 rounded-lg bg-red-50 text-red-700">{popup.error}</div>
              ) : popup.result ? (
                <div className="space-y-2.5">
                  <p className="text-[13.5px] text-stone-900 font-semibold leading-relaxed">
                    {popup.activeCardTab === "phrase" && popup.result.phraseMeaning
                      ? popup.result.phraseMeaning
                      : popup.result.translation}
                  </p>
                  {popup.result.grammarNote && (
                    <p className="text-stone-600 leading-relaxed bg-stone-50 border border-stone-100 p-2.5 rounded-xl">
                      {popup.result.grammarNote}
                    </p>
                  )}
                  {popup.result.synonyms && popup.result.synonyms.length > 0 && (
                    <div className="text-[11px] text-stone-500">
                      近义词：{popup.result.synonyms.join(" · ")}
                    </div>
                  )}
                  {popup.mode === "word" && popup.dictResult?.found && (
                    <button
                      onClick={() => setPopup((p) => (p ? { ...p, sourceTab: "dict" } : null))}
                      className="w-full text-left px-2.5 py-2 rounded-xl bg-emerald-50/50 hover:bg-emerald-50 border border-emerald-200/60 text-[11px] text-emerald-900 flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="truncate">
                        <strong>内置词典：</strong>
                        {popup.dictResult.chineseMeanings?.[0] ||
                          popup.dictResult.senses[0]?.definition}
                      </span>
                      <span className="shrink-0 font-semibold">完整词条 →</span>
                    </button>
                  )}
                  <div className="pt-0.5 flex items-center justify-between text-[11px] text-stone-400">
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <Check className="w-3 h-3" />
                      {popup.cacheTier === "same-sentence"
                        ? `命中本句缓存（此前查过 ${popup.priorLookupCount || 1} 次 · 0 Token）`
                        : `已缓存本句解析（累计第 ${popup.priorLookupCount || 1} 次）`}
                    </span>
                    {(popup.priorLookupCount || 0) >= 2 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                        高频查词
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-2 space-y-2">
                  <p className="text-stone-500 leading-relaxed">
                    {popup.mode === "word"
                      ? "为节省 Token，当前尚未对此句调用 AI。点击下方按钮即可结合本句上下文做精准释义与搭配分析："
                      : "点击下方按钮调用 AI 翻译并拆解该句语法结构："}
                  </p>
                  <button
                    onClick={() => runAILookup(popup)}
                    className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-medium hover:bg-stone-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    {popup.mode === "word" ? "AI 结合当前句语境精析" : "AI 翻译与长难句拆解"}
                  </button>
                </div>
              )}
            </div>

            {/* Fixed Footer Action Row */}
            <div className="shrink-0 px-4 py-3 border-t border-stone-100 bg-stone-50/70 space-y-2">
              <div className="flex items-center gap-2">
                {popup.mode === "word" ? (
                  <button
                    onClick={handleSaveAsWord}
                    className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <BookA className="w-3.5 h-3.5" />
                    {popupAlreadyInVocab ? "已在单词本（再加锚点）" : "+ 加入单词本"}
                  </button>
                ) : (
                  <button
                    onClick={handleSaveAsSentence}
                    className="flex-1 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Quote className="w-3.5 h-3.5" />
                    + 蓝线存长难句
                  </button>
                )}

                <button
                  onClick={() => {
                    setChatQuote(popup.selectedText);
                    setShowAISidebar(true);
                    setPopup(null);
                  }}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-medium inline-flex items-center gap-1 transition-colors"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" /> 问 AI
                </button>
              </div>

              {popup.savedTag && (
                <div className="text-[11px] text-emerald-700 flex items-center gap-1 font-medium">
                  <Check className="w-3.5 h-3.5 shrink-0" /> {popup.savedTag}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Right: Modern Resizable AI Companion Sidebar */}
      {showAISidebar && (
        <AICompanionSidebar
          activeDoc={activeDoc}
          chatMessages={chatMessages}
          settings={settings}
          customSkills={customSkills}
          chatQuote={chatQuote}
          onClearQuote={() => setChatQuote(null)}
          onReplaceChat={onAppendChat}
          onSaveSingleMessageAsNote={onSaveSingleMessageAsNote}
          onApplyAISummary={onApplyAISummary}
          onAddCustomSkill={onAddCustomSkill}
          onDeleteCustomSkill={onDeleteCustomSkill}
          onOpenSettings={onOpenSettings}
          onNotify={showToast}
        />
      )}
    </div>
  );
}
