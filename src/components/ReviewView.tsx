"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  RotateCcw,
  Volume2,
  Sparkles,
  BookOpen,
  Lightbulb,
} from "lucide-react";
import {
  computeNextReview,
  describeNextReview,
  isDueForReview,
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
  const [studyStyle, setStudyStyle] = useState<"flashcard" | "cloze">("flashcard");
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

  const forecast = useMemo(() => {
    const nowMs = Date.now();
    const dayMs = 86_400_000;
    let tomorrow = 0;
    let next7Days = 0;
    for (const c of scopedPool) {
      const t = Date.parse(c.nextReviewAt);
      if (!Number.isFinite(t) || t <= nowMs) continue;
      if (t <= nowMs + dayMs) tomorrow += 1;
      if (t <= nowMs + 7 * dayMs) next7Days += 1;
    }
    return { tomorrow, next7Days };
  }, [scopedPool]);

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
  };

  const currentCard = cursor < cards.length ? cards[cursor] : null;
  const finished = sessionIds.length > 0 && cursor >= sessionIds.length;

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

  const handleGrade = useCallback(
    (remembered: boolean) => {
      if (!currentCard) return;
      stopAudio();
      const next = computeNextReview(currentCard.srsStage, remembered);
      onUpdateVocab(currentCard.id, {
        ...next,
        reviewCount: currentCard.reviewCount + 1,
      });
      setRememberedCount((n) => n + (remembered ? 1 : 0));
      setGradedCount((n) => n + 1);
      setRevealed(false);
      setShowHint(false);
      setClozeInput("");
      setClozeCheck(null);
      setCursor((c) => c + 1);
    },
    [currentCard, onUpdateVocab, stopAudio]
  );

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
      if (!currentCard) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!revealed) setRevealed(true);
        return;
      }
      if (!revealed && isActiveCloze && (e.key === "h" || e.key === "H")) {
        e.preventDefault();
        setShowHint((v) => !v);
        return;
      }
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        if (!revealed && isActiveCloze && contextHl?.contextSentence) {
          speakText(contextHl.contextSentence, "en-US", 0.92);
        } else if (isPhraseEntry(currentCard)) {
          speakText(currentCard.word, "en-US");
        } else {
          void playWordAudio(currentCard.word, "us");
        }
        return;
      }
      if (revealed && (e.key === "1" || e.key === "2")) {
        e.preventDefault();
        handleGrade(e.key === "2");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [currentCard, revealed, isActiveCloze, contextHl, handleGrade, playWordAudio]);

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
            </div>
            <div className="apple-segmented">
              <button data-active={mode === "due"} onClick={() => startSession("due")}>
                到期复习
              </button>
              <button data-active={mode === "all"} onClick={() => startSession("all")}>
                全部词卡
              </button>
            </div>
          </div>
        </div>

        {currentCard ? (
          <>
            <div className="flex items-center justify-between text-[12px] text-[#6e6e73]">
              <span>
                {cursor + 1} / {cards.length}
              </span>
              <span>
                已记对 {rememberedCount}
                {gradedCount > 0 ? ` · 已练 ${gradedCount} 张` : ""}
              </span>
            </div>
            <div className="h-1 w-full rounded-full bg-black/[0.06] overflow-hidden -mt-4">
              <div
                className="h-full bg-[#0071E3] transition-all duration-300"
                style={{ width: `${(cursor / Math.max(1, cards.length)) * 100}%` }}
              />
            </div>

            <div className="apple-surface p-6 sm:p-9 shadow-[0_4px_24px_rgba(0,0,0,0.04)] space-y-6">
              {!revealed && isActiveCloze && cloze ? (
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
                      autoCapitalize="off"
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
                      <span className="text-[#0071E3]">{currentCard.pos}</span>
                    )}
                  </div>
                  <span className="apple-pill-tag text-[10px]">
                    {currentCard.srsStage >= 5 ? "已掌握" : `第 ${currentCard.srsStage + 1} / 5 阶段`}
                  </span>
                </div>
              )}

              {!revealed ? (
                <div className="pt-4 space-y-4">
                  {!isActiveCloze && (
                    <div className="rounded-xl bg-[#F5F5F7] px-4 py-3 text-center text-[13px] text-[#6e6e73]">
                      {contextHl?.contextSentence
                        ? `出处例句：${contextHl.contextSentence.slice(0, 150)}${
                            contextHl.contextSentence.length > 150 ? "…" : ""
                          }`
                        : "先在脑海中回忆它的中文释义"}
                    </div>
                  )}
                  <button
                    onClick={() => setRevealed(true)}
                    className="apple-btn-primary w-full !py-3 !text-[14px]"
                  >
                    {isActiveCloze ? "显示答案与释义" : "显示释义"}
                  </button>
                  <p className="text-center text-[11px] text-[#98989f]">
                    {isActiveCloze
                      ? "按空格翻面 · H 首字母提示 · R 听原句 · 翻开后 1/2 评分"
                      : "按空格键翻面 · R 重听发音 · 翻开后按 1（没记住）或 2（记住了）"}
                  </p>
                </div>
              ) : (
                <div className="space-y-5 border-t border-black/[0.07] pt-5">
                  {clozeCheck && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium flex items-center justify-between gap-2 ${
                        clozeCheck.status === "exact"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                          : clozeCheck.status === "close"
                          ? "bg-amber-50 text-amber-800 border border-amber-200/70"
                          : "bg-rose-50 text-rose-700 border border-rose-200/70"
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
                        {clozeCheck.status === "exact" ? "建议选「记住了」" : "对照原句巩固"}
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
                    {currentCard.personalNote && (
                      <div className="rounded-xl bg-amber-50/80 border border-amber-200/70 px-3.5 py-2.5 text-[13px] text-[#5c4813] leading-relaxed whitespace-pre-line">
                        <span className="font-semibold text-amber-800 mr-1.5">记忆备注</span>
                        {currentCard.personalNote}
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
                      <p className="text-[13px] text-[#3a3a3e] leading-relaxed">
                        {contextHl.contextSentence}
                      </p>
                      {contextHl.translation && (
                        <p className="text-[12px] text-[#6e6e73] leading-relaxed">
                          {contextHl.translation}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      onClick={() => handleGrade(false)}
                      className="flex flex-col items-center justify-center py-3 rounded-2xl border border-black/10 bg-white hover:bg-black/[0.02] transition-colors"
                    >
                      <span className="text-[14px] font-medium text-[#1d1d1f]">没记住</span>
                      <span className="text-[11px] text-[#86868b] mt-0.5">
                        {describeNextReview(currentCard.srsStage, false)}复习
                      </span>
                    </button>
                    <button
                      onClick={() => handleGrade(true)}
                      className="flex flex-col items-center justify-center py-3 rounded-2xl bg-[#0071E3] text-white hover:bg-[#0077ED] transition-colors"
                    >
                      <span className="text-[14px] font-medium">记住了</span>
                      <span className="text-[11px] text-white/80 mt-0.5">
                        {describeNextReview(currentCard.srsStage, true)}复习
                      </span>
                    </button>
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
              <p className="text-[13px] text-[#6e6e73]">
                {finished
                  ? `共练习 ${gradedCount} 张，其中 ${rememberedCount} 张记住了。`
                  : vocabCards.length > 0
                  ? "可以到期的明天再来，或现在提前练习全部词卡。"
                  : "在「阅读」中点选英文单词并加入生词后，就会出现在这里。"}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {vocabCards.length > 0 && (
                <button
                  onClick={() => startSession("all")}
                  className="apple-btn-primary"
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
