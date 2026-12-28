"use client";

import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { fetchDictionaryCached, peekDictionaryCache } from "@/lib/dict-client-cache";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Search,
  Volume2,
  Square,
  ArrowUpRight,
  Bookmark,
  ArrowLeft,
  RotateCcw,
  Trash2,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  X,
  Pencil,
  Check,
  Plus,
  BookOpen,
  Quote,
  Download,
  FileText,
} from "lucide-react";
import { downloadTextFile, exportSingleVocabCardMarkdown, exportVocabToAnkiTsv } from "@/lib/knowledge-export";
import { buildDocVocabIndex } from "@/lib/knowledge-links";
import type { LocalDictResult } from "@/lib/local-dictionary";
import type { OxfordEntry } from "@/lib/hkoup";
import {
  extractOxfordVocabFields,
  oxfordMediaUrl,
  pickOxfordAccentAudio,
  resolveDefaultVocabDetailTab,
} from "@/lib/oxford-ui";
import { applyManualVocabStatus, describeReviewSchedule, isLeechVocabCard } from "@/lib/srs";
import type { AISettings, ConceptCard, DocumentItem, HighlightItem, VocabCard } from "@/lib/types";
import { isPhraseEntry } from "@/lib/vocab-kind";
import { OxfordEntryPanel } from "./OxfordEntryPanel";
import { useConfirm } from "./ConfirmDialog";

interface VocabViewProps {
  vocabCards: VocabCard[];
  highlights: HighlightItem[];
  documents: DocumentItem[];
  concepts?: ConceptCard[];
  settings: AISettings;
  selectedLemma: string | null;
  onSelectLemma: (lemma: string) => void;
  onJumpToSource: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
  onUpdateVocab: (id: string, patch: Partial<VocabCard>) => void;
  onUpdateHighlight: (id: string, patch: Partial<HighlightItem>) => void;
  onDeleteVocab: (id: string) => void;
  onGoToReview: (docId?: string) => void;
  onOpenConcept?: (title: string) => void;
  onOpenSettings?: () => void;
  onGoToLibrary?: () => void;
  initialBandFilter?: {
    id: string;
    label: string;
    shortLabel: string;
    words: string[];
    nonce: number;
  } | null;
}

function pickPreferredVoice(lang: "en-GB" | "en-US"): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  if (exact) return exact;
  const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
  if (prefix) return prefix;
  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) || null;
}

function renderSentenceWithTargetHighlight(sentence: string, target: string) {
  if (!target.trim()) return sentence;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = sentence.split(regex);
  return parts.map((p, i) =>
    p.toLowerCase() === target.toLowerCase() ? (
      <mark
        key={i}
        className="bg-[#0071E3]/12 text-[#1d1d1f] font-semibold px-0.5 rounded"
      >
        {p}
      </mark>
    ) : (
      <React.Fragment key={i}>{p}</React.Fragment>
    )
  );
}

function cleanIpaDisplay(raw?: string): string {
  const s = (raw || "").replace(/^\/+|\/+$/g, "").trim();
  return s ? `/${s}/` : "";
}

function extractContextMeaningCandidate(occ: HighlightItem): string {
  return (occ.phraseMeaning || occ.translation || "").trim();
}

export function VocabView({
  vocabCards,
  highlights,
  documents,
  concepts = [],
  settings,
  selectedLemma,
  onSelectLemma,
  onJumpToSource,
  onUpdateVocab,
  onUpdateHighlight,
  onDeleteVocab,
  onGoToReview,
  onOpenConcept,
  onOpenSettings,
  onGoToLibrary,
  initialBandFilter,
}: VocabViewProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [entryKindFilter, setEntryKindFilter] = useState<"all" | "word" | "phrase">("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "new" | "learning" | "mastered" | "bookmarked" | "leech"
  >("all");
  const [docFilter, setDocFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"recent" | "due" | "freq" | "alpha">("recent");
  const [activeBandFilter, setActiveBandFilter] = useState<
    NonNullable<VocabViewProps["initialBandFilter"]> | null
  >(() => initialBandFilter ?? null);

  useEffect(() => {
    if (initialBandFilter) {
      setActiveBandFilter(initialBandFilter);
      setEntryKindFilter("all");
      setStatusFilter("all");
      setQuery("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBandFilter?.nonce]);

  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [dictCache, setDictCache] = useState<Record<string, LocalDictResult>>({});
  const [dictLoading, setDictLoading] = useState(false);
  const [activeOxford, setActiveOxford] = useState<OxfordEntry | null>(null);
  const [showAllSenses, setShowAllSenses] = useState(false);
  const [showBriefSupplement, setShowBriefSupplement] = useState(false);
  const [detailTab, setDetailTab] = useState<"dict" | "context">("dict");
  const detailTabManualRef = useRef<string | null>(null);

  // Reading-first memory editor state
  const [editingMemory, setEditingMemory] = useState(false);
  const [draftMeaning, setDraftMeaning] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [saveFeedback, setSaveFeedback] = useState("");
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const saveFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Unified audio controller (Oxford MP3 + UK/US TTS + sentence TTS)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingKey, setPlayingKey] = useState("");
  const [audioError, setAudioError] = useState("");

  // Oxford illustration lightbox
  const [lightboxImage, setLightboxImage] = useState<{ url: string; alt: string } | null>(null);
  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxImage(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxImage]);

  // Context AI explain state
  const [explainingOccId, setExplainingOccId] = useState<string | null>(null);
  const [explainError, setExplainError] = useState<{
    occId: string;
    message: string;
    aiMissing?: boolean;
  } | null>(null);

  const stopAllAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingKey("");
  }, []);

  useEffect(() => {
    return () => {
      stopAllAudio();
      if (saveFeedbackTimerRef.current) clearTimeout(saveFeedbackTimerRef.current);
    };
  }, [stopAllAudio]);

  const flashSaved = useCallback((msg: string) => {
    setSaveFeedback(msg);
    if (saveFeedbackTimerRef.current) clearTimeout(saveFeedbackTimerRef.current);
    saveFeedbackTimerRef.current = setTimeout(() => setSaveFeedback(""), 2200);
  }, []);

  const playOxfordAudio = useCallback(
    (key: string) => {
      const wasSame = playingKey === key;
      stopAllAudio();
      if (wasSame) return;
      setAudioError("");
      const audio = new Audio(oxfordMediaUrl(key));
      audioRef.current = audio;
      setPlayingKey(key);
      audio.onended = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingKey("");
        }
      };
      audio.onerror = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingKey("");
          setAudioError("牛津录音暂时无法播放，请重试。");
        }
      };
      audio.play().catch(() => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingKey("");
          setAudioError("录音播放受阻，请重试。");
        }
      });
    },
    [playingKey, stopAllAudio]
  );

  const speakWithAccent = useCallback(
    (text: string, lang: "en-GB" | "en-US", key: string, rate = 0.94) => {
      const wasSame = playingKey === key;
      stopAllAudio();
      if (wasSame) return;
      setAudioError("");
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setAudioError("当前浏览器不支持语音朗读。");
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = rate;
      const voice = pickPreferredVoice(lang);
      if (voice) u.voice = voice;
      setPlayingKey(key);
      u.onend = () => setPlayingKey((cur) => (cur === key ? "" : cur));
      u.onerror = () => setPlayingKey((cur) => (cur === key ? "" : cur));
      window.speechSynthesis.speak(u);
    },
    [playingKey, stopAllAudio]
  );

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  const occCountByLemma = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of highlights) {
      if (h.type !== "word") continue;
      const k = (h.lemma || h.selectedText).toLowerCase();
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [highlights]);

  const bandWordSet = useMemo(
    () =>
      activeBandFilter
        ? new Set(activeBandFilter.words.map((w) => w.toLowerCase()))
        : null,
    [activeBandFilter]
  );

  const { wordCount, phraseCount } = useMemo(() => {
    let words = 0;
    let phrases = 0;
    for (const v of vocabCards) {
      if (isPhraseEntry(v)) phrases++;
      else words++;
    }
    return { wordCount: words, phraseCount: phrases };
  }, [vocabCards]);

  const { docLemmaMap, lemmaFreqMap, vocabDocs } = useMemo(() => {
    const { byDoc, freq } = buildDocVocabIndex(highlights);
    const docsWithVocab = documents.filter((d) => (byDoc.get(d.id)?.size || 0) > 0);
    return { docLemmaMap: byDoc, lemmaFreqMap: freq, vocabDocs: docsWithVocab };
  }, [highlights, documents]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = vocabCards.filter((v) => {
      if (entryKindFilter === "word" && isPhraseEntry(v)) return false;
      if (entryKindFilter === "phrase" && !isPhraseEntry(v)) return false;
      if (bandWordSet) {
        if (
          !bandWordSet.has(v.lemma.toLowerCase()) &&
          !bandWordSet.has(v.word.toLowerCase())
        ) {
          return false;
        }
      }
      if (docFilter !== "all") {
        const docLemmas = docLemmaMap.get(docFilter);
        if (
          !docLemmas ||
          (!docLemmas.has(v.lemma.toLowerCase()) && !docLemmas.has(v.word.toLowerCase()))
        ) {
          return false;
        }
      }
      if (statusFilter === "bookmarked" && !v.bookmarked) return false;
      if (statusFilter === "leech" && !isLeechVocabCard(v)) return false;
      if (
        statusFilter !== "all" &&
        statusFilter !== "bookmarked" &&
        statusFilter !== "leech" &&
        v.status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        v.word.toLowerCase().includes(q) ||
        v.lemma.toLowerCase().includes(q) ||
        v.meaning.toLowerCase().includes(q) ||
        (v.personalNote || "").toLowerCase().includes(q)
      );
    });
    if (sortBy === "due") {
      return [...list].sort((a, b) => {
        const ta = Date.parse(a.nextReviewAt) || 0;
        const tb = Date.parse(b.nextReviewAt) || 0;
        if (ta !== tb) return ta - tb;
        return b.createdAt.localeCompare(a.createdAt);
      });
    }
    if (sortBy === "freq") {
      return [...list].sort((a, b) => {
        const fa = lemmaFreqMap.get(a.lemma.toLowerCase()) || 0;
        const fb = lemmaFreqMap.get(b.lemma.toLowerCase()) || 0;
        if (fb !== fa) return fb - fa;
        return b.createdAt.localeCompare(a.createdAt);
      });
    }
    if (sortBy === "alpha") {
      return [...list].sort((a, b) => a.word.localeCompare(b.word));
    }
    return list;
  }, [vocabCards, entryKindFilter, bandWordSet, docFilter, docLemmaMap, statusFilter, query, sortBy, lemmaFreqMap]);

  const leechCount = useMemo(
    () => vocabCards.filter((v) => isLeechVocabCard(v)).length,
    [vocabCards]
  );

  const activeCard = useMemo(() => {
    const sel = (selectedLemma || "").toLowerCase();
    return (
      filtered.find(
        (v) => v.lemma.toLowerCase() === sel || v.word.toLowerCase() === sel
      ) ||
      filtered[0] ||
      null
    );
  }, [filtered, selectedLemma]);

  const occurrences = useMemo(() => {
    if (!activeCard) return [];
    const lemma = activeCard.lemma.toLowerCase();
    const word = activeCard.word.toLowerCase();
    return highlights
      .filter(
        (h) =>
          h.type === "word" &&
          ((h.lemma && h.lemma.toLowerCase() === lemma) ||
            h.selectedText.toLowerCase() === word)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [activeCard, highlights]);

  const linkedConcepts = useMemo(() => {
    if (!activeCard || concepts.length === 0) return [];
    const lemma = activeCard.lemma.toLowerCase();
    const word = activeCard.word.toLowerCase();
    return concepts.filter((c) =>
      (c.relatedWords || []).some((w) => {
        const low = w.trim().toLowerCase();
        return low === lemma || low === word;
      })
    );
  }, [activeCard, concepts]);

  const activeWordKey = activeCard ? activeCard.word.toLowerCase() : "";
  const activeDict = activeWordKey ? dictCache[activeWordKey] : undefined;

  // Reset per-card UI states cleanly on card switch
  useEffect(() => {
    stopAllAudio();
    setAudioError("");
    setShowAllSenses(false);
    setShowBriefSupplement(false);
    setEditingMemory(false);
    setSaveFeedback("");
    detailTabManualRef.current = null;
    if (!activeCard) {
      setActiveOxford(null);
      return;
    }
    const cached = dictCache[activeCard.word.toLowerCase()];
    setActiveOxford(cached?.oxford || null);
    setDetailTab(
      resolveDefaultVocabDetailTab(
        isPhraseEntry(activeCard),
        Boolean(cached?.found || cached?.oxford),
        occurrences.length > 0
      )
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard?.id]);

  // Fetch full dictionary entry (including Oxford HKOUP when authorized) with AbortController
  useEffect(() => {
    if (!activeCard) return;
    const key = activeCard.word.toLowerCase();
    const cached = dictCache[key];
    if (cached) {
      setDictLoading(false);
      setActiveOxford((prev) => prev || cached.oxford || null);
      return;
    }

    const sharedCached = peekDictionaryCache(activeCard.word);
    if (sharedCached) {
      setDictCache((prev) => ({ ...prev, [key]: sharedCached }));
      setDictLoading(false);
      setActiveOxford(sharedCached.oxford || null);
      if (detailTabManualRef.current !== activeCard.id) {
        setDetailTab(
          resolveDefaultVocabDetailTab(
            isPhraseEntry(activeCard),
            Boolean(sharedCached.found || sharedCached.oxford),
            occurrences.length > 0
          )
        );
      }
      return;
    }

    let cancelled = false;
    setDictLoading(true);
    fetchDictionaryCached(activeCard.word)
      .then((data: LocalDictResult) => {
        if (cancelled || !data) return;
        setDictCache((prev) => ({ ...prev, [key]: data }));
        setActiveOxford(data.oxford || null);
        if (detailTabManualRef.current !== activeCard.id) {
          setDetailTab(
            resolveDefaultVocabDetailTab(
              isPhraseEntry(activeCard),
              Boolean(data.found || data.oxford),
              occurrences.length > 0
            )
          );
        }
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
      })
      .finally(() => {
        if (!cancelled) setDictLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard?.id, activeCard?.word]);

  const isPhrase = activeCard ? isPhraseEntry(activeCard) : false;
  const oxfordAudio = useMemo(
    () => pickOxfordAccentAudio(activeOxford?.audio || activeDict?.oxford?.audio),
    [activeOxford, activeDict]
  );

  const brPhonetic = cleanIpaDisplay(
    activeOxford?.brPhonetic || activeDict?.brPhonetic
  );
  const amPhonetic = cleanIpaDisplay(
    activeOxford?.amPhonetic || activeDict?.amPhonetic || (!brPhonetic ? activeCard?.phonetic : "")
  );

  const suggestedDictMeaning = useMemo(() => {
    if (!activeCard) return "";
    return extractOxfordVocabFields(activeOxford || activeDict?.oxford, activeDict, activeCard.word)
      .meaning;
  }, [activeCard, activeOxford, activeDict]);

  const handlePlayAccent = (accent: "uk" | "us") => {
    if (!activeCard) return;
    const oxfordKey = accent === "uk" ? oxfordAudio.uk : oxfordAudio.us;
    if (oxfordKey) {
      playOxfordAudio(oxfordKey);
      return;
    }
    if (accent === "uk" && !oxfordAudio.uk && !oxfordAudio.us && oxfordAudio.fallback) {
      playOxfordAudio(oxfordAudio.fallback);
      return;
    }
    speakWithAccent(
      activeCard.word,
      accent === "uk" ? "en-GB" : "en-US",
      `tts:${accent}:${activeCard.id}`
    );
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected = filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((c) => c.id)));
    }
  };

  const handleBatchStatus = (nextStatus: "learning" | "mastered") => {
    const targets = filtered.filter((c) => selectedIds.has(c.id));
    if (targets.length === 0) return;
    for (const c of targets) {
      onUpdateVocab(c.id, applyManualVocabStatus(c.srsStage, nextStatus));
    }
    flashSaved(
      nextStatus === "mastered"
        ? `已将 ${targets.length} 个词标为已掌握`
        : `已将 ${targets.length} 个词标为学习中`
    );
    setSelectedIds(new Set());
    setBatchMode(false);
  };

  const handleBatchDelete = async () => {
    const targets = filtered.filter((c) => selectedIds.has(c.id));
    if (targets.length === 0) return;
    const ok = await confirm({
      title: `批量删除 ${targets.length} 张词卡？`,
      message: "删除后原文中对应的生词高亮也会一并移除，且无法撤回。",
      confirmLabel: `删除 ${targets.length} 张`,
    });
    if (!ok) return;
    stopAllAudio();
    for (const c of targets) {
      onDeleteVocab(c.id);
    }
    setSelectedIds(new Set());
    setBatchMode(false);
  };

  const handleCopyVocabCard = useCallback(
    async (card: VocabCard) => {
      try {
        const md = exportSingleVocabCardMarkdown(card, highlights, documents);
        await navigator.clipboard.writeText(md);
        setCopiedCardId(card.id);
        flashSaved("已复制 Obsidian 词卡");
        setTimeout(() => setCopiedCardId((cur) => (cur === card.id ? null : cur)), 1600);
      } catch {
        // ignore clipboard denial
      }
    },
    [highlights, documents, flashSaved]
  );

  // Keyboard navigation in VocabView: ↑/↓ or J/K step words, R pronounce, M toggle mastered, B bookmark, C copy Obsidian card
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (editingMemory || lightboxImage || filtered.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      const key = e.key;
      if (
        key === "ArrowDown" ||
        key === "j" ||
        key === "J" ||
        key === "ArrowUp" ||
        key === "k" ||
        key === "K"
      ) {
        e.preventDefault();
        const curIdx = activeCard ? filtered.findIndex((c) => c.id === activeCard.id) : -1;
        const delta = key === "ArrowDown" || key === "j" || key === "J" ? 1 : -1;
        const nextIdx =
          curIdx < 0 ? 0 : Math.max(0, Math.min(filtered.length - 1, curIdx + delta));
        const nextCard = filtered[nextIdx];
        if (nextCard && nextCard.id !== activeCard?.id) {
          onSelectLemma(nextCard.lemma);
          requestAnimationFrame(() => {
            document
              .querySelector<HTMLElement>(`[data-vocab-id="${nextCard.id}"]`)
              ?.scrollIntoView({ block: "nearest" });
          });
        }
        return;
      }
      if (!activeCard) return;
      if (key === "r" || key === "R") {
        e.preventDefault();
        const oxfordKey = oxfordAudio.us || oxfordAudio.uk || oxfordAudio.fallback;
        if (oxfordKey) playOxfordAudio(oxfordKey);
        else speakWithAccent(activeCard.word, "en-US", `tts:us:${activeCard.id}`);
        return;
      }
      if (key === "m" || key === "M") {
        e.preventDefault();
        const nextSt = activeCard.status === "mastered" ? "learning" : "mastered";
        onUpdateVocab(activeCard.id, applyManualVocabStatus(activeCard.srsStage, nextSt));
        flashSaved(
          nextSt === "mastered" ? "已标为已掌握（30 天后复查）" : "已标为学习中（明天复习）"
        );
        return;
      }
      if (key === "b" || key === "B") {
        e.preventDefault();
        onUpdateVocab(activeCard.id, { bookmarked: !activeCard.bookmarked });
        return;
      }
      if (key === "c" || key === "C") {
        e.preventDefault();
        void handleCopyVocabCard(activeCard);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    editingMemory,
    lightboxImage,
    filtered,
    activeCard,
    onSelectLemma,
    onUpdateVocab,
    oxfordAudio,
    playOxfordAudio,
    speakWithAccent,
    flashSaved,
    handleCopyVocabCard,
  ]);

  const openMemoryEditor = (focusNote = false) => {
    if (!activeCard) return;
    setDraftMeaning(activeCard.meaning || "");
    setDraftNote(activeCard.personalNote || "");
    setEditingMemory(true);
    if (focusNote) {
      setTimeout(() => noteInputRef.current?.focus(), 30);
    }
  };

  const saveMemoryEditor = () => {
    if (!activeCard) return;
    const nextMeaning = draftMeaning.trim() || activeCard.meaning;
    const nextNote = draftNote.trim();
    const patch: Partial<VocabCard> = {};
    if (nextMeaning !== activeCard.meaning) patch.meaning = nextMeaning;
    if (nextNote !== (activeCard.personalNote || "")) patch.personalNote = nextNote || undefined;
    if (Object.keys(patch).length > 0) {
      onUpdateVocab(activeCard.id, patch);
      flashSaved("已保存并同步");
    }
    setEditingMemory(false);
  };

  const handleStatusChange = (nextStatus: "new" | "learning" | "mastered") => {
    if (!activeCard || activeCard.status === nextStatus) return;
    const patch = applyManualVocabStatus(activeCard.srsStage, nextStatus);
    onUpdateVocab(activeCard.id, patch);
    flashSaved(
      nextStatus === "mastered"
        ? "已标为已掌握（30 天后复查）"
        : nextStatus === "learning"
        ? "已标为学习中（明天复习）"
        : "已重置为新词（今日待复习）"
    );
  };

  const handleExplainOccurrence = async (occ: HighlightItem) => {
    if (explainingOccId) return;
    const hasAI =
      Boolean(settings.apiKey?.trim()) || settings.chatEngine === "local-cli";
    if (!hasAI) {
      setExplainError({
        occId: occ.id,
        message: "连接 AI 后可解释该词在原句中的具体含义。",
        aiMissing: true,
      });
      return;
    }
    setExplainingOccId(occ.id);
    setExplainError(null);
    try {
      const doc = docMap.get(occ.documentId);
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "explain",
          selectedText: occ.selectedText,
          contextSentence: occ.contextSentence,
          docTitle: doc?.title,
          settings,
        }),
      });
      const data = await res.json();
      if (res.ok && data.explanation) {
        onUpdateHighlight(occ.id, { explainNote: data.explanation });
      } else {
        setExplainError({
          occId: occ.id,
          message: data.error || "暂时无法生成解释，请稍后再试。",
          aiMissing: data.code === "AI_NOT_CONFIGURED",
        });
      }
    } catch {
      setExplainError({ occId: occ.id, message: "网络请求失败，请稍后再试。" });
    } finally {
      setExplainingOccId(null);
    }
  };

  const selectCardOnMobile = (card: VocabCard) => {
    onSelectLemma(card.lemma);
    setMobileShowDetail(true);
  };

  const latestOcc = occurrences[0];
  const latestDoc = latestOcc ? docMap.get(latestOcc.documentId) : undefined;
  const ukPlaying =
    (oxfordAudio.uk && playingKey === oxfordAudio.uk) ||
    (activeCard && playingKey === `tts:uk:${activeCard.id}`);
  const usPlaying =
    (oxfordAudio.us && playingKey === oxfordAudio.us) ||
    (activeCard && playingKey === `tts:us:${activeCard.id}`);

  return (
    <div className="flex-1 flex h-full min-h-0 bg-[#F5F5F7] overflow-hidden">
      {/* Left List */}
      <div
        className={`${
          mobileShowDetail ? "hidden" : "flex"
        } lg:flex w-full lg:w-[330px] xl:w-[360px] shrink-0 border-r border-black/[0.07] bg-white flex-col h-full`}
      >
        <div className="p-4 space-y-3 border-b border-black/[0.06]">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">单词</h1>
              <p className="text-[12px] text-[#86868b]">
                {phraseCount > 0
                  ? `${wordCount} 词 · ${phraseCount} 词组`
                  : `${vocabCards.length} 个词`}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {vocabCards.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setBatchMode((v) => !v);
                      setSelectedIds(new Set());
                    }}
                    className={`px-2.5 py-1.5 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                      batchMode
                        ? "bg-[#0071E3]/12 text-[#0071E3]"
                        : "bg-[#F2F2F5] text-[#5e5e63] hover:bg-[#E8E8ED]"
                    }`}
                    title="批量管理词卡"
                  >
                    {batchMode ? "完成" : "批量"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `lexitrace-anki-${new Date().toISOString().slice(0, 10)}.tsv`,
                        exportVocabToAnkiTsv(filtered.length > 0 ? filtered : vocabCards, highlights),
                        "text/tab-separated-values;charset=utf-8"
                      );
                    }}
                    className="apple-icon-btn !w-8 !h-8"
                    title="导出当前词表为 Anki TSV"
                    aria-label="导出 Anki TSV"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button onClick={() => onGoToReview(docFilter !== "all" ? docFilter : undefined)} className="apple-btn-primary !py-1.5 !px-3.5 !text-[12px]">
                <RotateCcw className="w-3.5 h-3.5" /> 去复习
              </button>
            </div>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="搜索单词、词组、释义或备注…"
              className="apple-input !pl-8 !pr-7 !py-1.5 !text-[12.5px] !bg-[#F5F5F7] !border-transparent focus:!bg-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="清空搜索"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-4.5 h-4.5 rounded-full flex items-center justify-center text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.06] transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {(query.trim() || entryKindFilter !== "all" || statusFilter !== "all" || docFilter !== "all") && (
            <div role="status" aria-live="polite" className="text-[11px] text-[#86868b] tabular-nums px-0.5">
              当前显示 {filtered.length} / {vocabCards.length} 条
            </div>
          )}
          <div className="apple-segmented w-full !grid grid-cols-3">
            {(
              [
                ["all", `全部 ${vocabCards.length}`],
                ["word", `单词 ${wordCount}`],
                ["phrase", `词组 ${phraseCount}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                data-active={entryKindFilter === k}
                onClick={() => setEntryKindFilter(k)}
                className="justify-center !px-2 !text-[11.5px] tabular-nums"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                ["all", "全部"],
                ["new", "新词"],
                ["learning", "学习中"],
                ["mastered", "已掌握"],
                ["bookmarked", "收藏"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={statusFilter === k}
                onClick={() => setStatusFilter(k)}
                className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                  statusFilter === k
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-[#F2F2F5] text-[#5e5e63] hover:bg-[#E8E8ED]"
                }`}
              >
                {label}
              </button>
            ))}
            {leechCount > 0 && (
              <button
                type="button"
                aria-pressed={statusFilter === "leech"}
                onClick={() => setStatusFilter(statusFilter === "leech" ? "all" : "leech")}
                title="筛选多次复习仍易忘的顽固词"
                className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium tabular-nums transition-colors cursor-pointer ${
                  statusFilter === "leech"
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-[#F2F2F5] text-[#5e5e63] hover:bg-[#E8E8ED]"
                }`}
              >
                顽固词 {leechCount}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {vocabDocs.length > 0 && (
              <select
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                className="apple-input !py-1.5 !pl-2.5 !pr-7 !text-[11.5px] !rounded-lg flex-1 min-w-0"
                title="按来源文章筛选"
              >
                <option value="all">全部文章</option>
                {vocabDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            )}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "recent" | "due" | "freq" | "alpha")}
              className="apple-input !w-auto !py-1.5 !pl-2.5 !pr-7 !text-[11.5px] !rounded-lg shrink-0"
              title="排序方式"
            >
              <option value="recent">最新</option>
              <option value="due">复习到期优先</option>
              <option value="freq">高频优先</option>
              <option value="alpha">A–Z</option>
            </select>
          </div>
          {activeBandFilter && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#0071E3]/[0.08] text-[#0071E3] text-[12px]">
              <span className="truncate font-medium">
                词表筛选：{activeBandFilter.shortLabel}（{filtered.length} 词）
              </span>
              <button
                type="button"
                onClick={() => setActiveBandFilter(null)}
                className="inline-flex items-center gap-0.5 text-[11.5px] font-medium hover:underline shrink-0"
              >
                清除
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {batchMode && filtered.length > 0 && (
          <div className="px-3 py-2 border-b border-black/[0.06] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-1.5 text-[11.5px]">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="text-[#0071E3] font-medium hover:underline cursor-pointer"
            >
              {filtered.every((c) => selectedIds.has(c.id))
                ? "取消全选"
                : `全选 (${filtered.length})`}
            </button>
            <div className="flex items-center gap-1.5">
              <span className="text-[#86868b] tabular-nums">已选 {selectedIds.size}</span>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => handleBatchStatus("mastered")}
                className="px-2 py-0.5 rounded-md bg-[#1d1d1f] text-white font-medium hover:bg-[#1d1d1f]/88 disabled:opacity-40 cursor-pointer"
              >
                已掌握
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => handleBatchStatus("learning")}
                className="px-2 py-0.5 rounded-md bg-black/[0.06] text-[#1d1d1f] font-medium hover:bg-black/[0.1] disabled:opacity-40 cursor-pointer"
              >
                学习中
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={handleBatchDelete}
                className="px-2 py-0.5 rounded-md bg-[#FF3B30]/10 text-[#D70015] font-medium hover:bg-[#FF3B30]/16 active:scale-[0.98] disabled:opacity-40 transition-all cursor-pointer"
              >
                删除
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
          {filtered.map((card) => {
            const occCount = occCountByLemma.get(card.lemma.toLowerCase()) || 0;
            const isSelected = activeCard?.id === card.id;
            const isChecked = selectedIds.has(card.id);
            const cardIsPhrase = isPhraseEntry(card);
            return (
              <button
                key={card.id}
                data-vocab-id={card.id}
                onClick={() => {
                  if (batchMode) toggleSelectId(card.id);
                  else selectCardOnMobile(card);
                }}
                className={`w-full text-left px-4 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0071E3]/40 ${
                  batchMode && isChecked
                    ? "bg-[#0071E3]/[0.08]"
                    : !batchMode && isSelected
                    ? "bg-[#0071E3]/[0.08]"
                    : "hover:bg-[#F7F7F9]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {batchMode && (
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          isChecked
                            ? "bg-[#0071E3] border-[#0071E3] text-white"
                            : "border-black/20 bg-white"
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3" />}
                      </span>
                    )}
                    <span
                      className={`text-[14.5px] font-semibold truncate ${
                        isSelected ? "text-[#0071E3]" : "text-[#1d1d1f]"
                      }`}
                    >
                      {card.word}
                    </span>
                    {cardIsPhrase && (
                      <span className="px-1.5 py-0.5 rounded bg-black/[0.05] text-[#6e6e73] text-[10px] font-medium shrink-0">
                        词组
                      </span>
                    )}
                    {card.status === "mastered" && (
                      <span className="px-1.5 py-0.5 rounded bg-black/[0.06] text-[#6e6e73] text-[10px] font-medium shrink-0">
                        已掌握
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {card.bookmarked && (
                      <Bookmark className="w-3 h-3 text-[#0071E3]" fill="currentColor" />
                    )}
                    {occCount > 0 && (
                      <span className="text-[11px] text-[#98989f] tabular-nums">{occCount} 处</span>
                    )}
                    <ChevronLeft className="w-3.5 h-3.5 rotate-180 text-[#c7c7cc] lg:hidden" />
                  </div>
                </div>
                <p className="text-[12.5px] text-[#6e6e73] mt-0.5 line-clamp-1">{card.meaning}</p>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="p-10 text-center space-y-3">
              <p className="text-[13px] text-[#86868b]">
                {vocabCards.length === 0
                  ? "还没有生词"
                  : activeBandFilter
                  ? `生词本中暂无属于「${activeBandFilter.shortLabel}」的词卡`
                  : "没有匹配的词卡"}
              </p>
              {activeBandFilter && (
                <button
                  type="button"
                  onClick={() => setActiveBandFilter(null)}
                  className="apple-btn"
                >
                  查看全部生词
                </button>
              )}
              {!activeBandFilter && vocabCards.length === 0 && onGoToLibrary && (
                <button onClick={onGoToLibrary} className="apple-btn">
                  去阅读选词
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Detail */}
      <div
        className={`${
          mobileShowDetail ? "flex" : "hidden"
        } lg:flex flex-1 min-w-0 overflow-y-auto px-4 sm:px-8 py-5 sm:py-7 flex-col`}
      >
        {activeCard ? (
          <div className="max-w-3xl w-full mx-auto space-y-4 pb-16">
            <div className="flex items-center justify-between lg:hidden mb-1">
              <button
                onClick={() => setMobileShowDetail(false)}
                className="inline-flex items-center gap-1 text-[13px] text-[#0071E3] font-medium"
              >
                <ArrowLeft className="w-4 h-4" /> 单词列表
              </button>
              {filtered.length > 0 && (
                <span className="text-[11px] text-[#86868b]">
                  {filtered.length} 个筛选结果
                </span>
              )}
            </div>

            {/* Layer 1 + Layer 2: Headword, Audio, Mastery & Personal Memory Anchor */}
            <div className="apple-surface p-5 sm:p-6 space-y-5">
              {/* Top row: Headword + Actions */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <h2 className="font-serif-reading text-[32px] sm:text-[36px] font-semibold tracking-[-0.02em] text-[#1d1d1f] leading-tight">
                      {activeCard.word}
                    </h2>
                    {isPhrase ? (
                      <span className="px-2 py-0.5 rounded-full bg-black/[0.05] text-[#6e6e73] text-[11.5px] font-medium">
                        词组
                      </span>
                    ) : (
                      (activeOxford?.posSummary || activeDict?.posSummary || activeCard.pos) && (
                        <span className="font-serif-reading italic text-[14.5px] text-[#6e6e73]">
                          {activeOxford?.posSummary || activeDict?.posSummary || activeCard.pos}
                        </span>
                      )
                    )}
                  </div>

                  {/* Prominent clickable pronunciation capsules */}
                  <div className="flex flex-wrap items-center gap-2">
                    {isPhrase ? (
                      <button
                        type="button"
                        onClick={() => handlePlayAccent("us")}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                          usPlaying
                            ? "bg-[#0071E3] text-white"
                            : "bg-[#F2F2F5] text-[#1d1d1f] hover:bg-[#0071E3]/12 hover:text-[#0071E3]"
                        }`}
                        title="朗读词组"
                      >
                        {usPlaying ? (
                          <Square className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>朗读词组</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePlayAccent("uk")}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                            ukPlaying
                              ? "bg-[#0071E3] text-white"
                              : "bg-[#F2F2F5] text-[#1d1d1f] hover:bg-[#0071E3]/12 hover:text-[#0071E3]"
                          }`}
                          title={oxfordAudio.uk ? "播放牛津真人英音" : "朗读英音"}
                        >
                          {ukPlaying ? (
                            <Square className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>英 {brPhonetic || "音"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePlayAccent("us")}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                            usPlaying
                              ? "bg-[#0071E3] text-white"
                              : "bg-[#F2F2F5] text-[#1d1d1f] hover:bg-[#0071E3]/12 hover:text-[#0071E3]"
                          }`}
                          title={oxfordAudio.us ? "播放牛津真人美音" : "朗读美音"}
                        >
                          {usPlaying ? (
                            <Square className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>美 {amPhonetic || "音"}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        speakWithAccent(activeCard.word, "en-US", `slow:${activeCard.word}`, 0.7)
                      }
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-medium tabular-nums bg-[#F2F2F5] text-[#5e5e63] hover:bg-[#0071E3]/12 hover:text-[#0071E3] transition-colors cursor-pointer"
                      title="0.7× 慢速跟读发音"
                      aria-label="0.7倍慢速发音"
                    >
                      0.7×
                    </button>
                    {audioError && (
                      <span role="alert" className="text-[11.5px] text-[#D70015]">{audioError}</span>
                    )}
                  </div>

                  {/* Frequency / Exam tags */}
                  {activeDict &&
                    (activeDict.oxford3000 ||
                      (activeDict.collinsStars || 0) > 0 ||
                      (activeDict.examTags && activeDict.examTags.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {activeDict.oxford3000 && (
                          <span className="apple-pill-tag">牛津核心词</span>
                        )}
                        {(activeDict.collinsStars || 0) > 0 && (
                          <span className="apple-pill-tag">
                            柯林斯 {"★".repeat(activeDict.collinsStars || 0)}
                          </span>
                        )}
                        {activeDict.examTags?.map((t) => (
                          <span key={t} className="apple-pill-tag">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                  {/* Bidirectional Vocab <-> Concept links */}
                  {linkedConcepts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] text-[#86868b] mr-0.5">关联概念</span>
                      {linkedConcepts.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onOpenConcept?.(c.title)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/[0.045] text-[#1d1d1f] hover:bg-[#0071E3]/10 hover:text-[#0071E3] text-[11.5px] font-medium transition-colors cursor-pointer"
                          title={`跳转到概念卡「${c.title}」`}
                        >
                          <span>{c.title}</span>
                          {onOpenConcept && <ArrowUpRight className="w-3 h-3 opacity-65" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right column: Mastery toggle + Copy / Bookmark / Delete */}
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyVocabCard(activeCard)}
                      className="apple-icon-btn"
                      title="复制 Obsidian 词卡 (.md) (C)"
                      aria-label="复制 Obsidian 词卡"
                    >
                      {copiedCardId === activeCard.id ? (
                        <Check className="w-4 h-4 text-[#0071E3]" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#86868b]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateVocab(activeCard.id, { bookmarked: !activeCard.bookmarked })
                      }
                      className="apple-icon-btn"
                      title={activeCard.bookmarked ? "取消收藏" : "收藏"}
                      aria-label="收藏单词"
                    >
                      <Bookmark
                        className={`w-4 h-4 ${
                          activeCard.bookmarked ? "text-[#0071E3]" : "text-[#86868b]"
                        }`}
                        fill={activeCard.bookmarked ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      onClick={async () => {
                        const label = isPhrase ? "词组卡" : "单词卡";
                        const ok = await confirm({
                          title: `删除${label}「${activeCard.word}」？`,
                          message: "原文中对应的标注也会一并移除。",
                          confirmLabel: `删除${label}`,
                        });
                        if (ok) {
                          stopAllAudio();
                          onDeleteVocab(activeCard.id);
                          setMobileShowDetail(false);
                        }
                      }}
                      className="apple-icon-btn hover:!text-[#D70015] active:scale-[0.95]"
                      title="删除"
                      aria-label="删除单词卡"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="inline-flex items-center rounded-xl bg-[#F2F2F5] p-0.5 text-[11.5px]">
                    {(
                      [
                        ["new", "新词"],
                        ["learning", "学习中"],
                        ["mastered", "已掌握"],
                      ] as const
                    ).map(([st, label]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleStatusChange(st)}
                        className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                          activeCard.status === st
                            ? st === "mastered"
                              ? "bg-[#1d1d1f] text-white shadow-xs"
                              : "bg-white text-[#1d1d1f] shadow-xs"
                            : "text-[#6e6e73] hover:text-[#1d1d1f]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="text-[11.5px] text-[#86868b] tabular-nums">
                    复习 {activeCard.reviewCount} 次 ·{" "}
                    {describeReviewSchedule(activeCard.nextReviewAt, activeCard.status)}
                  </div>
                </div>
              </div>

              {/* Layer 2: Personal Memory Card (Reading-first, edit on demand) */}
              <div className="rounded-2xl bg-[#F8F9FB] border border-black/[0.06] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[12.5px] font-semibold text-[#1d1d1f]">我的释义</span>
                    <span className="text-[11.5px] text-[#86868b] truncate">
                      用于左侧列表与复习翻面
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {saveFeedback && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] text-[#0071E3] font-medium">
                        <Check className="w-3 h-3" /> {saveFeedback}
                      </span>
                    )}
                    {!editingMemory && (
                      <button
                        type="button"
                        onClick={() => openMemoryEditor(false)}
                        className="inline-flex items-center gap-1 text-[12px] text-[#0071E3] hover:underline font-medium cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> 编辑
                      </button>
                    )}
                  </div>
                </div>

                {!editingMemory ? (
                  <div className="space-y-2.5">
                    {activeCard.meaning ? (
                      <p
                        onDoubleClick={() => openMemoryEditor(false)}
                        title="双击或点右上角编辑"
                        className="text-[15px] text-[#1d1d1f] font-medium leading-[1.65] whitespace-pre-line break-words"
                      >
                        {activeCard.meaning}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#86868b]">
                        <span>暂无个人释义</span>
                        {suggestedDictMeaning && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateVocab(activeCard.id, { meaning: suggestedDictMeaning });
                              flashSaved("已填入词典核心义");
                            }}
                            className="text-[#0071E3] font-medium hover:underline cursor-pointer"
                          >
                            一键填入词典释义
                          </button>
                        )}
                      </div>
                    )}

                    {activeCard.personalNote ? (
                      <div
                        onDoubleClick={() => openMemoryEditor(true)}
                        className="rounded-xl bg-white border border-black/[0.06] border-l-2 border-l-[#1d1d1f]/30 px-3.5 py-2.5 text-[13px] text-[#3a3a3e] leading-relaxed whitespace-pre-line"
                      >
                        <span className="font-semibold text-[#1d1d1f] mr-1.5">记忆备注</span>
                        {activeCard.personalNote}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openMemoryEditor(true)}
                        className="inline-flex items-center gap-1 text-[12px] text-[#6e6e73] hover:text-[#0071E3] transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> 添加记忆备注（易混词、场景联想…）
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11.5px] font-medium text-[#5e5e63]">
                          核心释义（复习卡背面展示）
                        </label>
                        {suggestedDictMeaning &&
                          suggestedDictMeaning !== draftMeaning.trim() && (
                            <button
                              type="button"
                              onClick={() => setDraftMeaning(suggestedDictMeaning)}
                              className="text-[11.5px] text-[#0071E3] hover:underline cursor-pointer"
                            >
                              填入词典核心义
                            </button>
                          )}
                      </div>
                      <textarea
                        rows={2}
                        value={draftMeaning}
                        onChange={(e) => setDraftMeaning(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && draftMeaning.trim()) {
                            e.preventDefault();
                            saveMemoryEditor();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingMemory(false);
                          }
                        }}
                        placeholder="写下你最想记住的释义… (⌘+Enter 保存 · Esc 取消)"
                        className="apple-input !bg-white !text-[13.5px] leading-relaxed"
                      />
                    </div>
                    <div>
                      <label className="text-[11.5px] font-medium text-[#5e5e63] block mb-1">
                        记忆备注（复习翻面时同步展示，可选）
                      </label>
                      <textarea
                        ref={noteInputRef}
                        rows={2}
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && draftMeaning.trim()) {
                            e.preventDefault();
                            saveMemoryEditor();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingMemory(false);
                          }
                        }}
                        placeholder="记一下易混词、工程语境或个人联想… (⌘+Enter 保存 · Esc 取消)"
                        className="apple-input !bg-white !text-[13px] leading-relaxed"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingMemory(false)}
                        className="apple-btn !py-1.5 !px-3 !text-[12px]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={saveMemoryEditor}
                        disabled={!draftMeaning.trim()}
                        className="apple-btn-primary !py-1.5 !px-3.5 !text-[12px]"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                )}

                {/* Quick source preview strip */}
                {latestOcc && (
                  <div className="pt-2.5 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6e6e73]">
                    <span className="truncate min-w-0">
                      最近出处：{latestDoc ? `《${latestDoc.title}》` : "原文章"} 第{" "}
                      {latestOcc.paragraphIndex + 1} 段
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      {detailTab !== "context" && (
                        <button
                          type="button"
                          onClick={() => {
                            detailTabManualRef.current = activeCard.id;
                            setDetailTab("context");
                          }}
                          className="text-[#0071E3] hover:underline font-medium cursor-pointer"
                        >
                          查看全部 {occurrences.length} 处语境
                        </button>
                      )}
                      {latestDoc && (
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToSource(
                              latestOcc.documentId,
                              latestOcc.paragraphIndex,
                              latestOcc.id,
                              latestOcc.selectedText
                            )
                          }
                          className="inline-flex items-center gap-0.5 text-[#0071E3] hover:underline font-medium cursor-pointer"
                        >
                          原文 <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Layer 3: Segmented Tabs [权威词典 | 原文语境 (N)] */}
            <div className="apple-segmented w-full grid grid-cols-2 p-1 rounded-xl">
              <button
                type="button"
                data-active={detailTab === "dict"}
                onClick={() => {
                  detailTabManualRef.current = activeCard.id;
                  setDetailTab("dict");
                }}
                className="py-2 text-[13px] font-medium gap-1.5"
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>{activeOxford ? "牛津词典" : "权威词典"}</span>
              </button>
              <button
                type="button"
                data-active={detailTab === "context"}
                onClick={() => {
                  detailTabManualRef.current = activeCard.id;
                  setDetailTab("context");
                }}
                className="py-2 text-[13px] font-medium gap-1.5 tabular-nums"
              >
                <Quote className="w-4 h-4 shrink-0" />
                <span>原文语境（{occurrences.length}）</span>
              </button>
            </div>

            {detailTab === "dict" ? (
              <div className="apple-surface p-5 sm:p-6 space-y-5">
                {dictLoading && !activeDict ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-[13px] text-[#86868b]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0071E3]" />
                    <span>正在加载完整词典词条…</span>
                  </div>
                ) : activeOxford && activeDict?.oxford ? (
                  <>
                    <OxfordEntryPanel
                      initialEntry={activeDict.oxford}
                      entry={activeOxford}
                      playingKey={playingKey}
                      onPlayAudio={playOxfordAudio}
                      onEntryChange={setActiveOxford}
                      onOpenImage={(url, alt) => setLightboxImage({ url, alt })}
                      onPickSenseMeaning={(meaning) => {
                        onUpdateVocab(activeCard.id, { meaning });
                        flashSaved("已设为我的释义");
                      }}
                      onSpeakText={(text) =>
                        speakWithAccent(text, "en-US", `ex:${text.slice(0, 32)}`, 0.92)
                      }
                      onSpeakSlowText={(text) =>
                        speakWithAccent(text, "en-US", `ex-slow:${text.slice(0, 32)}`, 0.7)
                      }
                    />

                    {/* Optional collocations + collapsible brief ECDICT supplement */}
                    {((activeCard.collocations && activeCard.collocations.length > 0) ||
                      (activeDict.englishDefinitions && activeDict.englishDefinitions.length > 0)) && (
                      <div className="pt-4 border-t border-black/[0.06] space-y-3">
                        {activeCard.collocations && activeCard.collocations.length > 0 && (
                          <div>
                            <div className="text-[11.5px] text-[#86868b] mb-1.5">阅读中记录的搭配</div>
                            <div className="flex flex-wrap gap-1.5">
                              {activeCard.collocations.map((c) => (
                                <span key={c} className="apple-pill-tag !text-[12px] !py-1">
                                  {c}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {activeDict.englishDefinitions && activeDict.englishDefinitions.length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setShowBriefSupplement((v) => !v)}
                              className="inline-flex items-center gap-1 text-[12px] text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
                            >
                              {showBriefSupplement ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                              <span>简明英英释义补充</span>
                            </button>
                            {showBriefSupplement && (
                              <div className="mt-2 space-y-1 text-[12.5px] text-[#5e5e63] leading-relaxed">
                                {activeDict.englishDefinitions.slice(0, 6).map((d, i) => (
                                  <div key={i}>• {d}</div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : activeDict?.found ? (
                  <div className="space-y-4 text-[13.5px]">
                    <div className="flex items-center justify-between text-[12px] text-[#86868b]">
                      <span>{activeDict.sourceLabel || "内置词典释义"}</span>
                    </div>

                    {activeDict.chineseMeanings && activeDict.chineseMeanings.length > 0 && (
                      <div className="space-y-1.5">
                        {activeDict.chineseMeanings.map((line, i) => (
                          <div key={i} className="text-[#1d1d1f] font-medium leading-relaxed">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}

                    {activeDict.englishDefinitions && activeDict.englishDefinitions.length > 0 && (
                      <div className="space-y-1 pt-3 border-t border-black/[0.06]">
                        <div className="text-[11.5px] text-[#86868b]">英文释义</div>
                        {activeDict.englishDefinitions.slice(0, 6).map((d, i) => (
                          <div key={i} className="text-[13px] text-[#5e5e63] leading-relaxed">
                            • {d}
                          </div>
                        ))}
                      </div>
                    )}

                    {activeDict.senses.some((s) => s.examples.length > 0) && (
                      <div className="space-y-2.5 pt-3 border-t border-black/[0.06]">
                        <div className="flex items-center justify-between">
                          <span className="text-[11.5px] text-[#86868b]">义项与例句</span>
                          {activeDict.senses.length > 3 && (
                            <button
                              onClick={() => setShowAllSenses((v) => !v)}
                              className="text-[12px] text-[#0071E3] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              {showAllSenses ? "收起" : `全部 ${activeDict.senses.length} 条`}
                              {showAllSenses ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                        {(showAllSenses ? activeDict.senses : activeDict.senses.slice(0, 3)).map(
                          (s, sIdx) => (
                            <div key={sIdx} className="space-y-1 text-[12.5px]">
                              <div className="text-[#3a3a3e] leading-relaxed">
                                <span className="font-semibold text-[#0071E3] mr-1.5">
                                  {s.marker}
                                </span>
                                {s.definition}
                              </div>
                              {s.examples.map((ex, exIdx) => (
                                <div
                                  key={exIdx}
                                  className="pl-3 text-[#6e6e73] leading-relaxed border-l border-black/10"
                                >
                                  {ex}
                                </div>
                              ))}
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {activeCard.collocations && activeCard.collocations.length > 0 && (
                      <div className="pt-3 border-t border-black/[0.06]">
                        <div className="text-[11.5px] text-[#86868b] mb-1.5">常见搭配</div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeCard.collocations.map((c) => (
                            <span key={c} className="apple-pill-tag !text-[12px] !py-1">
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-6 text-center space-y-2.5">
                    <p className="text-[13px] text-[#6e6e73]">
                      {isPhrase
                        ? "该词组暂未收录于离线词典，建议结合原文语境记忆。"
                        : "词典暂未收录该词条，可参考上方「我的释义」与原文语境。"}
                    </p>
                    {occurrences.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          detailTabManualRef.current = activeCard.id;
                          setDetailTab("context");
                        }}
                        className="apple-btn !text-[12.5px]"
                      >
                        查看 {occurrences.length} 处原文语境
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {occurrences.map((occ) => {
                  const doc = docMap.get(occ.documentId);
                  const isExplaining = explainingOccId === occ.id;
                  const occErr = explainError?.occId === occ.id ? explainError : null;
                  const sentKey = `sent:${occ.id}`;
                  const sentPlaying = playingKey === sentKey;
                  const candidateMeaning = extractContextMeaningCandidate(occ);
                  const isAlreadyMeaning =
                    Boolean(candidateMeaning) &&
                    candidateMeaning === activeCard.meaning.trim();

                  return (
                    <div key={occ.id} className="apple-surface p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[12px] text-[#86868b] truncate">
                          {doc ? doc.title : "文章已删除"} · 第 {occ.paragraphIndex + 1} 段
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              speakWithAccent(occ.contextSentence, "en-US", sentKey, 0.92)
                            }
                            className={`apple-btn !py-1 !px-2.5 !text-[12px] ${
                              sentPlaying ? "!bg-[#0071E3] !text-white" : ""
                            }`}
                            title={sentPlaying ? "停止朗读" : "朗读原句"}
                          >
                            {sentPlaying ? (
                              <Square className="w-3 h-3 fill-current" />
                            ) : (
                              <Volume2 className="w-3 h-3" />
                            )}
                            {sentPlaying ? "停止" : "听原句"}
                          </button>
                          <button
                            onClick={() => handleExplainOccurrence(occ)}
                            disabled={isExplaining}
                            className="apple-btn !py-1 !px-2.5 !text-[12px]"
                          >
                            {isExplaining ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3 text-[#0071E3]" />
                            )}
                            {occ.explainNote ? "重新解释" : "解释语境"}
                          </button>
                          {doc && (
                            <button
                              onClick={() =>
                                onJumpToSource(
                                  occ.documentId,
                                  occ.paragraphIndex,
                                  occ.id,
                                  occ.selectedText
                                )
                              }
                              className="apple-btn !py-1 !px-2.5 !text-[12px] !text-[#0071E3]"
                            >
                              原文 <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="font-serif-reading text-[16px] text-[#1d1d1f] leading-[1.65]">
                        {renderSentenceWithTargetHighlight(occ.contextSentence, occ.selectedText)}
                      </p>

                      {occErr && (
                        <div className="rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#3a3a3e]">
                          <span>{occErr.message}</span>
                          {occErr.aiMissing && onOpenSettings && (
                            <button
                              onClick={onOpenSettings}
                              className="text-[#0071E3] font-medium hover:underline"
                            >
                              打开设置
                            </button>
                          )}
                        </div>
                      )}

                      <div className="space-y-2 text-[12.5px]">
                        {occ.phrase && (
                          <div className="text-[#0071E3]">
                            搭配：{occ.phrase}
                            {occ.phraseMeaning ? `（${occ.phraseMeaning}）` : ""}
                          </div>
                        )}
                        {occ.translation && (
                          <p className="text-[#3a3a3e] leading-relaxed">{occ.translation}</p>
                        )}
                        {candidateMeaning && (
                          <div>
                            <button
                              type="button"
                              disabled={isAlreadyMeaning}
                              onClick={() => {
                                onUpdateVocab(activeCard.id, { meaning: candidateMeaning });
                                flashSaved("已设为我的释义");
                              }}
                              className={`inline-flex items-center gap-1 text-[11.5px] font-medium ${
                                isAlreadyMeaning
                                  ? "text-[#6e6e73] cursor-default"
                                  : "text-[#0071E3] hover:underline cursor-pointer"
                              }`}
                            >
                              <Check className="w-3 h-3" />
                              {isAlreadyMeaning ? "当前已作为我的释义" : "将此语境义设为我的释义"}
                            </button>
                          </div>
                        )}
                        {occ.grammarNote && (
                          <div className="p-3 rounded-xl bg-[#F5F5F7] text-[#5e5e63] leading-relaxed">
                            {occ.grammarNote}
                          </div>
                        )}
                        {occ.explainNote && (
                          <div className="p-3.5 rounded-xl bg-[#F5F5F7] text-[#1d1d1f] ai-markdown">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {occ.explainNote}
                            </ReactMarkdown>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {occurrences.length === 0 && (
                  <div className="apple-surface p-8 text-center text-[13px] text-[#86868b]">
                    暂无关联的原文语境。在阅读页选词保存后，原句会自动沉淀到这里。
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-[13.5px] text-[#86868b]">
            从左侧选择一个单词查看详情
          </div>
        )}
      </div>

      {/* Lightbox for Oxford dictionary illustrations */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="词典插图预览"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[3px] flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-3xl max-h-[85vh] flex flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="self-end p-1.5 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              aria-label="关闭大图"
            >
              <X className="w-4 h-4" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              alt={lightboxImage.alt}
              className="max-w-full max-h-[75vh] object-contain rounded-xl bg-white p-2"
            />
          </div>
        </div>
      )}

      {confirmDialog}
    </div>
  );
}
