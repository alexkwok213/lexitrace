"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Pencil,
  RotateCcw,
  Shuffle,
  Undo2,
  Volume2,
  Sparkles,
  BookOpen,
  Lightbulb,
} from "lucide-react";
import {
  computeLeechCards,
  computeNextReview,
  computeReviewSessionForecast,
  describeNextReview,
  isDueForReview,
  type ReviewQuality,
} from "@/lib/srs";
import { isPhraseEntry } from "@/lib/vocab-kind";
import {
  buildClozeSentence,
  buildDocVocabIndex,
  checkClozeAnswer,
  type ClozeCheckStatus,
} from "@/lib/knowledge-links";
import type { DocumentItem, HighlightItem, VocabCard } from "@/lib/types";

interface ReviewViewProps {
  vocabCards: VocabCard[];
  highlights: HighlightItem[];
  documents: DocumentItem[];
  onUpdateVocab: (id: string, patch: Partial<VocabCard>) => void;
  onJumpToSource: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
  initialDocFilter?: { docId: string; nonce: number } | null;
  onGoToVocab?: () => void;
  onGoToLibrary?: () => void;
}

function getDueIds(cards: VocabCard[]): string[] {
  return cards.filter((c) => isDueForReview(c.nextReviewAt)).map((c) => c.id);
}

function speakText(text: string, lang: "en-GB" | "en-US" = "en-US", rate = 0.92) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = rate;
  const voices = window.speechSynthesis.getVoices();
  const match =
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
  if (match) u.voice = match;
  window.speechSynthesis.speak(u);
}

export function ReviewView({
  vocabCards,
  highlights,
  documents,
  onUpdateVocab,
  onJumpToSource,
  initialDocFilter,
  onGoToVocab,
  onGoToLibrary,
}: ReviewViewProps) {
  const [mode, setMode] = useState<"due" | "all">("due");
  const [docFilter, setDocFilter] = useState<string>(
    () => initialDocFilter?.docId || "all"
  );
  const [studyStyle, setStudyStyle] = useState<"flashcard" | "cloze" | "dictation">("flashcard");
  // Lock the session deck by IDs so updating nextReviewAt never shrinks the active queue under the cursor.
  const [sessionIds, setSessionIds] = useState<string[]>(() => getDueIds(vocabCards));
  const [cursor, setCursor] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [clozeInput, setClozeInput] = useState("");
  const [clozeCheck, setClozeCheck] = useState<{
    status: ClozeCheckStatus;
    typed: string;
    expected: string;
  } | null>(null);
  const [rememberedCount, setRememberedCount] = useState(0);
  const [gradedCount, setGradedCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [sessionStartedAt, setSessionStartedAt] = useState<number>(() => Date.now());
  const [sessionFinishedAt, setSessionFinishedAt] = useState<number | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [gradeHistory, setGradeHistory] = useState<
    Array<{
      cardId: string;
      quality: ReviewQuality;
      prev: {
        srsStage: number;
        nextReviewAt: string;
        status: VocabCard["status"];
        reviewCount: number;
      };
      wasRemembered: boolean;
      prevStreak: number;
      prevBestStreak: number;
    }>
  >([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, { uk?: string; us?: string }>>(new Map());

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const playWordAudio = useCallback(
    async (word: string, accent: "uk" | "us") => {
      stopAudio();
      const lang = accent === "uk" ? "en-GB" : "en-US";
      const key = word.trim().toLowerCase();
      let cached = audioCacheRef.current.get(key);
      if (!cached && !word.includes(" ")) {
        try {
          const res = await fetch(`/api/dictionary?word=${encodeURIComponent(key)}`);
          if (res.ok) {
            const data = (await res.json()) as {
              oxford?: { ukAudio?: string; usAudio?: string } | null;
            };
            cached = {
              uk: data.oxford?.ukAudio || undefined,
              us: data.oxford?.usAudio || undefined,
            };
            audioCacheRef.current.set(key, cached);
          }
        } catch {
          // fall back to speechSynthesis
        }
      }
      const url = accent === "uk" ? cached?.uk : cached?.us;
      if (url && typeof Audio !== "undefined") {
        try {
          const el = new Audio(url);
          audioRef.current = el;
          await el.play();
          return;
        } catch {
          // fall back to speechSynthesis
        }
      }
      speakText(word, lang);
    },
    [stopAudio]
  );

  const docVocabLemmas = useMemo(
    () => buildDocVocabIndex(highlights).byDoc,
    [highlights]
  );

  const reviewableDocs = useMemo(() => {
    return documents
      .map((d) => {
        const lemmas = docVocabLemmas.get(d.id);
        if (!lemmas || lemmas.size === 0) return null;
        const count = vocabCards.filter(
          (c) =>
            lemmas.has((c.lemma || c.word).toLowerCase()) ||
            lemmas.has(c.word.toLowerCase())
        ).length;
        return count > 0 ? { doc: d, count } : null;
      })
      .filter((x): x is { doc: DocumentItem; count: number } => Boolean(x));
  }, [documents, docVocabLemmas, vocabCards]);

  const filterCardsByDoc = useCallback(
    (list: VocabCard[], targetDocId: string) => {
      if (targetDocId === "all") return list;
      const lemmas = docVocabLemmas.get(targetDocId);
      if (!lemmas || lemmas.size === 0) return [];
      return list.filter(
        (c) =>
          lemmas.has((c.lemma || c.word).toLowerCase()) ||
          lemmas.has(c.word.toLowerCase())
      );
    },
    [docVocabLemmas]
  );

  // Apply incoming cross-view document scope (e.g. "复习本篇生词" from ReaderView or VocabView)
  useEffect(() => {
    if (!initialDocFilter?.docId) return;
    stopAudio();
    const targetDocId = initialDocFilter.docId;
    const pool = filterCardsByDoc(vocabCards, targetDocId);
    const dueIds = getDueIds(pool);
    const nextMode: "due" | "all" = dueIds.length > 0 ? "due" : "all";
    const nextIds = nextMode === "due" ? dueIds : pool.map((c) => c.id);
    setDocFilter(targetDocId);
    setMode(nextMode);
    setSessionIds(nextIds);
    setCursor(0);
    setRevealed(false);
    setShowHint(false);
    setClozeInput("");
    setClozeCheck(null);
    setRememberedCount(0);
    setGradedCount(0);
    setStreak(0);
    setBestStreak(0);
    setGradeHistory([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDocFilter?.nonce]);

  // When opening ReviewView directly on cold start, vocabCards may hydrate from cloud after mount.
  // Automatically populate the initial deck if the user hasn't graded any card yet.
  useEffect(() => {
    if (gradedCount > 0 || sessionIds.length > 0) return;
    const pool = filterCardsByDoc(vocabCards, docFilter);
    const nextIds = mode === "due" ? getDueIds(pool) : pool.map((c) => c.id);
    if (nextIds.length > 0) {
      setSessionIds(nextIds);
      setCursor(0);
    }
  }, [vocabCards, mode, docFilter, filterCardsByDoc, gradedCount, sessionIds.length]);

  const cardMap = useMemo(
    () => new Map(vocabCards.map((c) => [c.id, c])),
    [vocabCards]
  );
  const docMap = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  const cards = useMemo(
    () =>
      sessionIds
        .map((id) => cardMap.get(id))
        .filter((c): c is VocabCard => Boolean(c)),
    [sessionIds, cardMap]
  );

  const scopedPool = useMemo(
    () => filterCardsByDoc(vocabCards, docFilter),
    [vocabCards, docFilter, filterCardsByDoc]
  );

  const dueTotal = useMemo(
    () => scopedPool.filter((c) => isDueForReview(c.nextReviewAt)).length,
    [scopedPool]
  );

  const forecast = useMemo(() => computeReviewSessionForecast(scopedPool), [scopedPool]);
  const leechCards = useMemo(() => computeLeechCards(scopedPool), [scopedPool]);

  const startSession = (nextMode: "due" | "all", nextDocId: string = docFilter) => {
    stopAudio();
    const pool = filterCardsByDoc(vocabCards, nextDocId);
    const ids = nextMode === "due" ? getDueIds(pool) : pool.map((c) => c.id);
    setMode(nextMode);
    setDocFilter(nextDocId);
    setSessionIds(ids);
    setCursor(0);
    setRevealed(false);
    setShowHint(false);
    setClozeInput("");
    setClozeCheck(null);
    setRememberedCount(0);
    setGradedCount(0);
    setStreak(0);
    setBestStreak(0);
    setGradeHistory([]);
    setSessionStartedAt(Date.now());
    setSessionFinishedAt(null);
    setEditingNote(false);
  };

  const startCustomSession = (ids: string[]) => {
    stopAudio();
    if (ids.length === 0) return;
    setSessionIds(ids);
    setCursor(0);
    setRevealed(false);
    setShowHint(false);
    setClozeInput("");
    setClozeCheck(null);
    setRememberedCount(0);
    setGradedCount(0);
    setStreak(0);
    setBestStreak(0);
    setGradeHistory([]);
    setSessionStartedAt(Date.now());
    setSessionFinishedAt(null);
    setEditingNote(false);
  };

  const handleShuffleRemaining = useCallback(() => {
    if (sessionIds.length - cursor <= 1) return;
    stopAudio();
    setSessionIds((prev) => {
      const head = prev.slice(0, cursor);
      const tail = prev.slice(cursor);
      for (let i = tail.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tail[i], tail[j]] = [tail[j], tail[i]];
      }
      return [...head, ...tail];
    });
    setRevealed(false);
    setShowHint(false);
    setClozeInput("");
    setClozeCheck(null);
    setEditingNote(false);
  }, [sessionIds.length, cursor, stopAudio]);

  const weakSessionCards = useMemo(() => {
    const map = new Map<string, { card: VocabCard; quality: ReviewQuality }>();
    for (const item of gradeHistory) {
      if (item.quality === "again" || item.quality === "hard") {
        const card = cardMap.get(item.cardId);
        if (card) map.set(item.cardId, { card, quality: item.quality });
      }
    }
    return Array.from(map.values());
  }, [gradeHistory, cardMap]);

  const currentCard = cursor < cards.length ? cards[cursor] : null;
  const finished = sessionIds.length > 0 && cursor >= sessionIds.length;

  useEffect(() => {
    if (finished && sessionFinishedAt === null) {
      setSessionFinishedAt(Date.now());
    }
  }, [finished, sessionFinishedAt]);

  useEffect(() => {
    setEditingNote(false);
    setNoteDraft(currentCard?.personalNote || "");
  }, [currentCard?.id, currentCard?.personalNote]);

  const contextHl = useMemo(() => {
    if (!currentCard) return undefined;
    const lemma = (currentCard.lemma || currentCard.word).toLowerCase();
    const matched = highlights
      .filter(
        (h) =>
          h.type === "word" &&
          (h.lemma?.toLowerCase() === lemma ||
            h.selectedText.toLowerCase() === lemma)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (docFilter !== "all") {
      const inDoc = matched.find((h) => h.documentId === docFilter);
      if (inDoc) return inDoc;
    }
    return matched[0];
  }, [currentCard, highlights, docFilter]);

  const cloze = useMemo(() => {
    if (!currentCard || !contextHl?.contextSentence) return null;
    return buildClozeSentence(
      contextHl.contextSentence,
      currentCard.word,
      currentCard.lemma,
      showHint
    );
  }, [currentCard, contextHl, showHint]);

  const isActiveCloze = studyStyle === "cloze" && Boolean(cloze?.matched);
  const isDictation = studyStyle === "dictation";

  // Auto-play pronunciation when a new card appears in dictation mode
  useEffect(() => {
    if (!isDictation || revealed || !currentCard) return;
    const timer = setTimeout(() => {
      if (isPhraseEntry(currentCard)) {
        speakText(currentCard.word, "en-US", 0.9);
      } else {
        void playWordAudio(currentCard.word, "us");
      }
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDictation, revealed, currentCard?.id]);

  const handleGrade = useCallback(
    (quality: ReviewQuality) => {
      if (!currentCard) return;
      stopAudio();
      const remembered = quality !== "again";
      setGradeHistory((prev) => [
        ...prev,
        {
          cardId: currentCard.id,
          quality,
          prev: {
            srsStage: currentCard.srsStage,
            nextReviewAt: currentCard.nextReviewAt,
            status: currentCard.status,
            reviewCount: currentCard.reviewCount,
          },
          wasRemembered: remembered,
          prevStreak: streak,
          prevBestStreak: bestStreak,
        },
      ]);
      const next = computeNextReview(currentCard.srsStage, remembered, {
        quality,
        reviewCount: currentCard.reviewCount,
      });
      onUpdateVocab(currentCard.id, {
        srsStage: next.srsStage,
        nextReviewAt: next.nextReviewAt,
        status: next.status,
        reviewCount: currentCard.reviewCount + 1,
      });
      const nextStreak = remembered ? streak + 1 : 0;
      setStreak(nextStreak);
      setBestStreak((b) => Math.max(b, nextStreak));
      setRememberedCount((n) => n + (remembered ? 1 : 0));
      setGradedCount((n) => n + 1);
      setRevealed(false);
      setShowHint(false);
      setClozeInput("");
      setClozeCheck(null);
      setCursor((c) => c + 1);
    },
    [currentCard, onUpdateVocab, stopAudio, streak, bestStreak]
  );

  const handleUndoGrade = useCallback(() => {
    if (gradeHistory.length === 0) return;
    const last = gradeHistory[gradeHistory.length - 1];
    stopAudio();
    onUpdateVocab(last.cardId, last.prev);
    setGradeHistory((prev) => prev.slice(0, -1));
    setCursor((c) => Math.max(0, c - 1));
    setGradedCount((n) => Math.max(0, n - 1));
    setRememberedCount((n) => Math.max(0, n - (last.wasRemembered ? 1 : 0)));
    setStreak(last.prevStreak);
    setBestStreak(last.prevBestStreak);
    setRevealed(true);
    setShowHint(false);
    setClozeInput("");
    setClozeCheck(null);
  }, [gradeHistory, onUpdateVocab, stopAudio]);

  const canDefer = Boolean(currentCard) && sessionIds.length - cursor > 1;

  const handleDeferCard = useCallback(() => {
    if (!currentCard || sessionIds.length - cursor <= 1) return;
    stopAudio();
    setSessionIds((prev) => {
      if (cursor >= prev.length - 1) return prev;
      const next = [...prev];
      const [deferred] = next.splice(cursor, 1);
      next.push(deferred);
      return next;
    });
    setRevealed(false);
    setShowHint(false);
    setClozeInput("");
    setClozeCheck(null);
  }, [currentCard, sessionIds.length, cursor, stopAudio]);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      if ((e.key === "z" || e.key === "Z") && gradeHistory.length > 0) {
        e.preventDefault();
        handleUndoGrade();
        return;
      }
      if (!currentCard) return;
      if ((e.key === "s" || e.key === "S") && canDefer) {
        e.preventDefault();
        handleDeferCard();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (!revealed) setRevealed(true);
        return;
      }
      if (!revealed && (isActiveCloze || isDictation) && (e.key === "h" || e.key === "H")) {
        e.preventDefault();
        setShowHint((v) => !v);
        return;
      }
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        const slow = e.shiftKey;
        if (!revealed && isActiveCloze && contextHl?.contextSentence) {
          speakText(contextHl.contextSentence, "en-US", slow ? 0.7 : 0.92);
        } else if (slow) {
          speakText(currentCard.word, "en-US", 0.7);
        } else if (isPhraseEntry(currentCard)) {
          speakText(currentCard.word, "en-US");
        } else {
          void playWordAudio(currentCard.word, "us");
        }
        return;
      }
      if (revealed) {
        const qualityByKey: Record<string, ReviewQuality> = {
          "1": "again",
          "2": "hard",
          "3": "good",
          "4": "easy",
        };
        const quality = qualityByKey[e.key];
        if (quality) {
          e.preventDefault();
          handleGrade(quality);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [currentCard, revealed, isActiveCloze, isDictation, canDefer, contextHl, handleGrade, handleUndoGrade, handleDeferCard, gradeHistory.length, playWordAudio]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-10 h-full">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">复习</h1>
            <p className="text-[13px] text-[#6e6e73] mt-0.5">
              今日到期 {dueTotal} 张 · 明日 {forecast.tomorrow} 张 · 7 日内 {forecast.next7Days} 张（共 {scopedPool.length} 张）
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {reviewableDocs.length > 0 && (
              <select
                value={docFilter}
                onChange={(e) => startSession(mode, e.target.value)}
                className="apple-input !w-auto max-w-[200px] !py-1.5 !text-[12.5px] !rounded-full"
                title="按文章筛选复习生词"
              >
                <option value="all">全部文章（{vocabCards.length}）</option>
                {reviewableDocs.map(({ doc, count }) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}（{count}）
                  </option>
                ))}
              </select>
            )}
            <div className="apple-segmented">
              <button
                type="button"
                data-active={studyStyle === "flashcard"}
                onClick={() => {
                  setStudyStyle("flashcard");
                  setShowHint(false);
                  setClozeInput("");
                  setClozeCheck(null);
                }}
              >
                闪卡
              </button>
              <button
                type="button"
                data-active={studyStyle === "cloze"}
                onClick={() => {
                  setStudyStyle("cloze");
                  setShowHint(false);
                  setClozeInput("");
                  setClozeCheck(null);
                }}
              >
                语境填空
              </button>
              <button
                type="button"
                data-active={studyStyle === "dictation"}
                onClick={() => {
                  setStudyStyle("dictation");
                  setShowHint(false);
                  setClozeInput("");
                  setClozeCheck(null);
                }}
              >
                听写
              </button>
            </div>
            <div className="apple-segmented">
              <button type="button" data-active={mode === "due"} onClick={() => startSession("due")}>
                到期复习
              </button>
              <button type="button" data-active={mode === "all"} onClick={() => startSession("all")}>
                全部词卡
              </button>
            </div>
            {leechCards.length > 0 && (
              <button
                type="button"
                onClick={() => startCustomSession(leechCards.map((c) => c.id))}
                title="专项攻克多次复习仍易忘的顽固词"
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 bg-white border border-black/[0.08] text-[12px] font-medium text-[#1d1d1f] hover:border-[#0071E3]/40 hover:text-[#0071E3] transition-all active:scale-[0.98] tabular-nums cursor-pointer"
              >
                顽固词专项 ({leechCards.length})
              </button>
            )}
          </div>
        </div>

        {currentCard ? (
          <>
            <div className="flex items-center justify-between gap-2 text-[12px] text-[#6e6e73]">
              <div className="flex items-center gap-2">
                <span className="tabular-nums">
                  {cursor + 1} / {cards.length}
                </span>
                {streak >= 2 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#1d1d1f] text-white text-[11px] font-medium tabular-nums">
                    连对 {streak}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <span className="tabular-nums">
                  已记对 {rememberedCount}
                  {gradedCount > 0
                    ? ` / ${gradedCount} (${Math.round((rememberedCount / gradedCount) * 100)}%)`
                    : ""}
                </span>
                {canDefer && (
                  <>
                    <button
                      type="button"
                      onClick={handleShuffleRemaining}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 bg-white border border-black/[0.08] text-[#1d1d1f] hover:bg-black/[0.03] text-[11px] font-medium transition-colors cursor-pointer"
                      title="随机打乱剩余词卡顺序"
                    >
                      <Shuffle className="w-3 h-3" /> 打乱
                    </button>
                    <button
                      type="button"
                      onClick={handleDeferCard}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 bg-white border border-black/[0.08] text-[#1d1d1f] hover:bg-black/[0.03] text-[11px] font-medium transition-colors cursor-pointer"
                      title="将当前词卡移到本轮队尾稍后再看 (S)"
                    >
                      稍后再看 (S)
                    </button>
                  </>
                )}
                {gradeHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoGrade}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 bg-white border border-black/[0.08] text-[#1d1d1f] hover:bg-black/[0.03] text-[11px] font-medium transition-colors cursor-pointer"
                    title="撤回上一张评分 (Z)"
                  >
                    <Undo2 className="w-3 h-3" /> 撤回 (Z)
                  </button>
                )}
              </div>
            </div>
            <div
              role="progressbar"
              aria-label="本轮复习进度"
              aria-valuenow={Math.round((cursor / Math.max(1, cards.length)) * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1 w-full rounded-full bg-black/[0.06] overflow-hidden -mt-4"
            >
              <div
                className="h-full bg-[#0071E3] transition-all duration-300"
                style={{ width: `${(cursor / Math.max(1, cards.length)) * 100}%` }}
              />
            </div>

            <div className="apple-surface p-6 sm:p-9 shadow-[0_4px_24px_rgba(0,0,0,0.04)] space-y-6">
              {!revealed && isDictation ? (
                <div className="flex flex-col items-center text-center space-y-4 pt-2">
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[11px] font-medium">
                      听音拼写
                    </span>
                    {!isPhraseEntry(currentCard) && currentCard.pos && (
                      <span className="apple-pill-tag text-[11px]">{currentCard.pos}</span>
                    )}
                    <span className="apple-pill-tag text-[10px]">
                      {currentCard.srsStage >= 5 ? "已掌握" : `第 ${currentCard.srsStage + 1} / 5 阶段`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPhraseEntry(currentCard)) speakText(currentCard.word, "en-US", 0.9);
                        else void playWordAudio(currentCard.word, "us");
                      }}
                      className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 bg-[#0071E3] text-white hover:bg-[#0077ED] text-[13.5px] font-medium shadow-xs transition-colors cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" /> 播放发音 (R)
                    </button>
                    <button
                      type="button"
                      onClick={() => speakText(currentCard.word, "en-US", 0.72)}
                      className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2.5 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12.5px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                      title="慢速朗读 0.72x"
                    >
                      慢速 0.7x
                    </button>
                  </div>
                  <p className="text-[14px] text-[#424245] leading-relaxed max-w-lg font-medium">
                    {currentCard.meaning.split(/\r?\n/)[0]}
                  </p>
                  {showHint && (
                    <p className="font-mono text-[15px] tracking-widest text-[#0071E3] bg-[#0071E3]/[0.06] px-3.5 py-1.5 rounded-xl">
                      {currentCard.word
                        .split(" ")
                        .map((part) =>
                          part.length <= 1 ? part : `${part[0]}${"_".repeat(part.length - 1)}`
                        )
                        .join("  ")}
                      <span className="text-[11px] font-sans tracking-normal opacity-75 ml-2">
                        ({currentCard.word.replace(/\s+/g, "").length} 字母)
                      </span>
                    </p>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const typed = clozeInput.trim();
                      if (typed) {
                        const status = checkClozeAnswer(
                          typed,
                          currentCard.word,
                          currentCard.word,
                          currentCard.lemma
                        );
                        setClozeCheck({ status, typed, expected: currentCard.word });
                      } else {
                        setClozeCheck(null);
                      }
                      setRevealed(true);
                    }}
                    className="w-full max-w-sm flex items-center gap-2 pt-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={clozeInput}
                      onChange={(e) => setClozeInput(e.target.value)}
                      placeholder="听音输入拼写，按 Enter 核对"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="apple-input flex-1 !py-2 !text-[14px] text-center"
                    />
                    <button
                      type="submit"
                      className="apple-btn !py-2 !px-3.5 !text-[12.5px] shrink-0"
                    >
                      核对
                    </button>
                  </form>
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    {showHint ? "隐藏首字母" : "首字母提示 (H)"}
                  </button>
                </div>
              ) : !revealed && isActiveCloze && cloze ? (
                <div className="flex flex-col items-center text-center space-y-4 pt-2">
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[11px] font-medium">
                      语境填空回忆
                    </span>
                    {!isPhraseEntry(currentCard) && currentCard.pos && (
                      <span className="apple-pill-tag text-[11px]">{currentCard.pos}</span>
                    )}
                    <span className="apple-pill-tag text-[10px]">
                      {currentCard.srsStage >= 5 ? "已掌握" : `第 ${currentCard.srsStage + 1} / 5 阶段`}
                    </span>
                  </div>
                  <p className="font-serif-reading text-[20px] sm:text-[23px] leading-[1.65] text-[#1d1d1f] max-w-xl">
                    {cloze.masked}
                  </p>
                  <p className="text-[13px] text-[#6e6e73] leading-relaxed max-w-lg">
                    释义提示：{currentCard.meaning.split(/\r?\n/)[0]}
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const typed = clozeInput.trim();
                      if (typed) {
                        const status = checkClozeAnswer(
                          typed,
                          cloze.answer,
                          currentCard.word,
                          currentCard.lemma
                        );
                        setClozeCheck({ status, typed, expected: cloze.answer });
                      } else {
                        setClozeCheck(null);
                      }
                      setRevealed(true);
                    }}
                    className="w-full max-w-sm flex items-center gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={clozeInput}
                      onChange={(e) => setClozeInput(e.target.value)}
                      placeholder="输入拼写后按 Enter 核对（可选）"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="apple-input flex-1 !py-2 !text-[13.5px] text-center"
                    />
                    <button
                      type="submit"
                      className="apple-btn !py-2 !px-3.5 !text-[12.5px] shrink-0"
                    >
                      核对
                    </button>
                  </form>
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    <button
                      type="button"
                      onClick={() => setShowHint((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      {showHint ? "隐藏首字母" : "首字母提示 (H)"}
                    </button>
                    {contextHl?.contextSentence && (
                      <button
                        type="button"
                        onClick={() => speakText(contextHl.contextSentence, "en-US", 0.92)}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> 听原句 (R)
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center text-center space-y-2.5 pt-2">
                  {studyStyle === "cloze" && !isActiveCloze && !revealed && (
                    <span className="px-2.5 py-0.5 rounded-full bg-black/[0.05] text-[#6e6e73] text-[11px]">
                      无出处例句，已自动切换为闪卡
                    </span>
                  )}
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    <h2 className="font-serif-reading text-[34px] sm:text-[40px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                      {currentCard.word}
                    </h2>
                    {isPhraseEntry(currentCard) && (
                      <span className="px-2 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[11.5px] font-medium">
                        词组
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    {isPhraseEntry(currentCard) ? (
                      <button
                        type="button"
                        onClick={() => speakText(currentCard.word, "en-US")}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                        aria-label="朗读词组"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> 朗读词组
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => playWordAudio(currentCard.word, "uk")}
                          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                          aria-label="英式发音"
                        >
                          <Volume2 className="w-3.5 h-3.5" /> 英音
                        </button>
                        <button
                          type="button"
                          onClick={() => playWordAudio(currentCard.word, "us")}
                          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 bg-[#F2F2F5] hover:bg-[#0071E3]/12 hover:text-[#0071E3] text-[12px] font-medium text-[#1d1d1f] transition-colors cursor-pointer"
                          aria-label="美式发音"
                        >
                          <Volume2 className="w-3.5 h-3.5" /> 美音
                        </button>
                      </>
                    )}
                  </div>
                  <div className="text-[13px] text-[#86868b] flex items-center gap-2 flex-wrap justify-center">
                    {!isPhraseEntry(currentCard) && currentCard.phonetic && (
                      <span>/{currentCard.phonetic.replace(/^\/|\/$/g, "")}/</span>
                    )}
                    {!isPhraseEntry(currentCard) && currentCard.pos && (
                      <span className="font-serif-reading italic text-[#6e6e73]">{currentCard.pos}</span>
                    )}
                  </div>
                  <span className="apple-pill-tag text-[10px] tabular-nums">
                    {currentCard.srsStage >= 5 ? "已掌握" : `第 ${currentCard.srsStage + 1} / 5 阶段`}
                  </span>
                </div>
              )}

              {!revealed ? (
                <div className="pt-4 space-y-4">
                  {!isActiveCloze && !isDictation && (
                    <div className="rounded-xl bg-[#F5F5F7] px-4 py-3 text-center">
                      {contextHl?.contextSentence ? (
                        <p className="font-serif-reading text-[14px] leading-relaxed text-[#3a3a3e]">
                          {contextHl.contextSentence.slice(0, 160)}
                          {contextHl.contextSentence.length > 160 ? "…" : ""}
                        </p>
                      ) : (
                        <p className="text-[13px] text-[#6e6e73]">先在脑海中回忆它的中文释义</p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="apple-btn-primary w-full !py-3 !text-[14px]"
                  >
                    {isActiveCloze || isDictation ? "显示答案与释义" : "显示释义"}
                  </button>
                  <p className="text-center text-[11px] text-[#98989f]">
                    {isDictation
                      ? "Enter 核对 · R 重播 / Shift+R 慢读 · H 首字母 · S 稍后再看 · 1-4 评分 · Z 撤回"
                      : isActiveCloze
                      ? "空格翻面 · H 首字母 · R / Shift+R 听原句 · S 稍后再看 · 1-4 评分 · Z 撤回"
                      : "空格翻面 · R / Shift+R 听发音 · S 稍后再看 · 1 重来 / 2 模糊 / 3 记得 / 4 秒懂 · Z 撤回"}
                  </p>
                </div>
              ) : (
                <div className="space-y-5 border-t border-black/[0.07] pt-5">
                  {clozeCheck && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium flex items-center justify-between gap-2 bg-white border border-black/[0.07] border-l-2 ${
                        clozeCheck.status === "exact"
                          ? "border-l-[#34C759] text-[#1d1d1f]"
                          : clozeCheck.status === "close"
                          ? "border-l-[#1d1d1f] text-[#3a3a3e]"
                          : "border-l-[#FF3B30] text-[#D70015]"
                      }`}
                    >
                      <span>
                        {clozeCheck.status === "exact"
                          ? `拼写完全正确：${clozeCheck.typed}`
                          : clozeCheck.status === "close"
                          ? `非常接近！你写了「${clozeCheck.typed}」，原句为「${clozeCheck.expected}」`
                          : `你写了「${clozeCheck.typed}」，原句为「${clozeCheck.expected}」`}
                      </span>
                      <span className="text-[11px] opacity-80 shrink-0">
                        {clozeCheck.status === "exact" ? "建议选「记得」或「秒懂」" : "对照原句巩固"}
                      </span>
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium text-[#86868b] uppercase tracking-wide">
                      释义
                    </div>
                    <p className="text-[15px] text-[#1d1d1f] leading-relaxed font-medium whitespace-pre-line">
                      {currentCard.meaning}
                    </p>
                    {editingNote ? (
                      <div className="rounded-xl bg-[#F8F9FB] border border-black/[0.08] p-3 space-y-2">
                        <textarea
                          rows={2}
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                              e.preventDefault();
                              onUpdateVocab(currentCard.id, { personalNote: noteDraft.trim() || undefined });
                              setEditingNote(false);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setNoteDraft(currentCard.personalNote || "");
                              setEditingNote(false);
                            }
                          }}
                          placeholder="记下联想口诀、易混词或例句提示… (⌘+Enter 保存 · Esc 取消)"
                          className="w-full rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1d1d1f] resize-none focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setNoteDraft(currentCard.personalNote || "");
                              setEditingNote(false);
                            }}
                            className="text-[11.5px] text-[#6e6e73] hover:text-[#1d1d1f] px-2 py-0.5"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateVocab(currentCard.id, { personalNote: noteDraft.trim() || undefined });
                              setEditingNote(false);
                            }}
                            className="rounded-full bg-[#0071E3] text-white px-3 py-0.5 text-[11.5px] font-medium"
                          >
                            保存备注
                          </button>
                        </div>
                      </div>
                    ) : currentCard.personalNote ? (
                      <div className="rounded-xl bg-[#F8F9FB] border border-black/[0.06] border-l-2 border-l-[#1d1d1f]/30 px-3.5 py-2.5 text-[13px] text-[#3a3a3e] leading-relaxed whitespace-pre-line flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-[#1d1d1f] mr-1.5">记忆备注</span>
                          {currentCard.personalNote}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setNoteDraft(currentCard.personalNote || "");
                            setEditingNote(true);
                          }}
                          aria-label="编辑记忆备注"
                          title="编辑记忆备注"
                          className="shrink-0 p-1 rounded-md text-[#86868b] hover:text-[#0071E3] hover:bg-black/[0.04] transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {(currentCard.reviewCount || 0) >= 3 && (currentCard.srsStage || 0) <= 1 && (
                          <p
                            role="status"
                            aria-live="polite"
                            className="text-[11.5px] text-[#6e6e73] bg-[#F5F5F7] border border-black/[0.06] rounded-lg px-2.5 py-1.5 leading-snug"
                          >
                            这个词已反复复习多次，建议写一句个人联想或场景备注来打破遗忘循环。
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setNoteDraft("");
                            setEditingNote(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11.5px] text-[#86868b] hover:text-[#0071E3] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1"
                        >
                          <Pencil className="w-3 h-3" /> 添加记忆备注
                        </button>
                      </div>
                    )}
                    {currentCard.collocations && currentCard.collocations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {currentCard.collocations.slice(0, 6).map((col) => (
                          <span key={col} className="apple-pill-tag text-[11px]">
                            {col}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {contextHl && (
                    <div className="rounded-xl bg-[#F5F5F7] p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-[#86868b] gap-2">
                        <span className="truncate">
                          {docMap.get(contextHl.documentId)?.title || "原文语境"}
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => speakText(contextHl.contextSentence, "en-US", 0.92)}
                            className="inline-flex items-center gap-1 text-[#6e6e73] hover:text-[#0071E3] cursor-pointer"
                            title="朗读原句"
                          >
                            <Volume2 className="w-3 h-3" /> 听原句
                          </button>
                          <button
                            type="button"
                            onClick={() => speakText(contextHl.contextSentence, "en-US", 0.7)}
                            className="text-[#6e6e73] hover:text-[#0071E3] tabular-nums cursor-pointer"
                            title="0.7× 慢速朗读原句"
                          >
                            0.7×
                          </button>
                          {docMap.get(contextHl.documentId) && (
                            <button
                              onClick={() =>
                                onJumpToSource(
                                  contextHl.documentId,
                                  contextHl.paragraphIndex,
                                  contextHl.id,
                                  contextHl.selectedText.slice(0, 24)
                                )
                              }
                              className="inline-flex items-center gap-0.5 text-[#0071E3] hover:underline"
                            >
                              原文 <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="font-serif-reading text-[14.5px] text-[#1d1d1f] leading-relaxed">
                        {contextHl.contextSentence}
                      </p>
                      {contextHl.translation && (
                        <p className="text-[12px] text-[#6e6e73] leading-relaxed">
                          {contextHl.translation}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {(
                      [
                        {
                          q: "again" as ReviewQuality,
                          keyHint: "1",
                          label: "重来",
                          cls: "border border-black/[0.08] border-l-2 border-l-[#FF3B30] bg-white hover:bg-[#FF3B30]/[0.05] text-[#D70015]",
                          subCls: "text-[#D70015]/75",
                        },
                        {
                          q: "hard" as ReviewQuality,
                          keyHint: "2",
                          label: "模糊",
                          cls: "border border-black/[0.08] border-l-2 border-l-[#86868b] bg-white hover:bg-black/[0.03] text-[#1d1d1f]",
                          subCls: "text-[#6e6e73]",
                        },
                        {
                          q: "good" as ReviewQuality,
                          keyHint: "3",
                          label: "记得",
                          cls: "bg-[#0071E3] text-white hover:bg-[#0077ED]",
                          subCls: "text-white/80",
                        },
                        {
                          q: "easy" as ReviewQuality,
                          keyHint: "4",
                          label: "秒懂",
                          cls: "border border-black/[0.08] border-l-2 border-l-[#1d1d1f] bg-white hover:bg-black/[0.03] text-[#1d1d1f]",
                          subCls: "text-[#6e6e73]",
                        },
                      ]
                    ).map(({ q, keyHint, label, cls, subCls }) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleGrade(q)}
                        className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-2xl transition-all active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/35 cursor-pointer ${cls}`}
                      >
                        <span className="text-[13.5px] font-medium inline-flex items-center gap-1">
                          <span className="text-[11px] opacity-55 font-mono tabular-nums">{keyHint}</span>
                          {label}
                        </span>
                        <span className={`text-[11px] mt-0.5 tabular-nums ${subCls}`}>
                          {describeNextReview(currentCard.srsStage, q !== "again", {
                            quality: q,
                            reviewCount: currentCard.reviewCount,
                          })}复习
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="apple-surface p-10 text-center space-y-5 shadow-[0_4px_24px_rgba(0,0,0,0.04)]">
            <div className="mx-auto w-12 h-12 rounded-full bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center">
              {finished ? (
                <Check className="w-6 h-6" />
              ) : (
                <Sparkles className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1.5">
              <h2 className="text-[19px] font-semibold text-[#1d1d1f]">
                {finished
                  ? "本轮复习已完成"
                  : mode === "due" && vocabCards.length > 0
                  ? "今天没有到期的词卡"
                  : "还没有可复习的词卡"}
              </h2>
              <p className="text-[13px] text-[#6e6e73] tabular-nums">
                {finished
                  ? (() => {
                      const elapsedSec = Math.max(
                        1,
                        Math.round(((sessionFinishedAt ?? Date.now()) - sessionStartedAt) / 1000)
                      );
                      const avgSec = (elapsedSec / Math.max(1, gradedCount)).toFixed(1);
                      const mins = Math.floor(elapsedSec / 60);
                      const secs = elapsedSec % 60;
                      const durLabel = mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
                      return `共练习 ${gradedCount} 张，记对 ${rememberedCount} 张（正确率 ${Math.round(
                        (rememberedCount / Math.max(1, gradedCount)) * 100
                      )}%）· 用时 ${durLabel}（均 ${avgSec} 秒/张）${bestStreak >= 2 ? ` · 最高连对 ${bestStreak} 张` : ""}。`;
                    })()
                  : vocabCards.length > 0
                  ? "可以到期的明天再来，或现在提前练习全部词卡。"
                  : "在「阅读」中点选英文单词并加入生词后，就会出现在这里。"}
              </p>
            </div>
            {finished && weakSessionCards.length > 0 && (
              <div className="max-w-lg mx-auto rounded-2xl border border-black/[0.06] bg-[#FAFAFC] p-3.5 text-left space-y-2">
                <div className="text-[11.5px] font-medium text-[#6e6e73]">
                  本轮生疏词回顾（{weakSessionCards.length}）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {weakSessionCards.map(({ card, quality }) => (
                    <span
                      key={card.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.06] bg-white px-2.5 py-1 text-[12px]"
                    >
                      <span className="font-serif-reading font-semibold text-[#1d1d1f]">{card.word}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                          quality === "again"
                            ? "bg-[#FF3B30]/10 text-[#D70015]"
                            : "bg-black/[0.06] text-[#6e6e73]"
                        }`}
                      >
                        {quality === "again" ? "重来" : "模糊"}
                      </span>
                      {card.meaning && (
                        <span className="text-[#6e6e73] max-w-[140px] truncate">
                          {card.meaning}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {finished && weakSessionCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => startCustomSession(weakSessionCards.map((w) => w.card.id))}
                  className="apple-btn-primary"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> 重练生疏词 ({weakSessionCards.length})
                </button>
              )}
              {finished && gradeHistory.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndoGrade}
                  className="apple-btn"
                >
                  <Undo2 className="w-3.5 h-3.5" /> 撤回上一张 (Z)
                </button>
              )}
              {vocabCards.length > 0 && (
                <button
                  onClick={() => startSession("all")}
                  className={finished && weakSessionCards.length > 0 ? "apple-btn" : "apple-btn-primary"}
                >
                  <RotateCcw className="w-3.5 h-3.5" /> 练习全部词卡
                </button>
              )}
              {vocabCards.length === 0 && onGoToLibrary && (
                <button onClick={onGoToLibrary} className="apple-btn-primary">
                  <BookOpen className="w-3.5 h-3.5" /> 去阅读
                </button>
              )}
              {onGoToVocab && (
                <button onClick={onGoToVocab} className="apple-btn">
                  打开单词本
                </button>
              )}
            </div>
          </div>
        )}
        {!currentCard && onGoToLibrary && (
          <div className="flex justify-center">
            <button
              onClick={onGoToLibrary}
              className="inline-flex items-center gap-1 text-[12px] text-[#6e6e73] hover:text-[#1d1d1f]"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> 返回阅读
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
