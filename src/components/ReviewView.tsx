"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  RotateCcw,
  Volume2,
  Sparkles,
  BookOpen,
} from "lucide-react";
import {
  computeNextReview,
  describeNextReview,
  isDueForReview,
} from "@/lib/srs";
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
  onGoToVocab?: () => void;
  onGoToLibrary?: () => void;
}

function getDueIds(cards: VocabCard[]): string[] {
  return cards.filter((c) => isDueForReview(c.nextReviewAt)).map((c) => c.id);
}

function speakWord(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = 0.92;
  window.speechSynthesis.speak(u);
}

export function ReviewView({
  vocabCards,
  highlights,
  documents,
  onUpdateVocab,
  onJumpToSource,
  onGoToVocab,
  onGoToLibrary,
}: ReviewViewProps) {
  const [mode, setMode] = useState<"due" | "all">("due");
  // Lock the session deck by IDs so updating nextReviewAt never shrinks the active queue under the cursor.
  const [sessionIds, setSessionIds] = useState<string[]>(() => getDueIds(vocabCards));
  const [cursor, setCursor] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [rememberedCount, setRememberedCount] = useState(0);
  const [gradedCount, setGradedCount] = useState(0);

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

  const dueTotal = useMemo(
    () => vocabCards.filter((c) => isDueForReview(c.nextReviewAt)).length,
    [vocabCards]
  );

  const startSession = (nextMode: "due" | "all") => {
    const ids =
      nextMode === "due"
        ? getDueIds(vocabCards)
        : vocabCards.map((c) => c.id);
    setMode(nextMode);
    setSessionIds(ids);
    setCursor(0);
    setRevealed(false);
    setRememberedCount(0);
    setGradedCount(0);
  };

  const currentCard = cursor < cards.length ? cards[cursor] : null;
  const finished = sessionIds.length > 0 && cursor >= sessionIds.length;

  const handleGrade = (remembered: boolean) => {
    if (!currentCard) return;
    const next = computeNextReview(currentCard.srsStage, remembered);
    onUpdateVocab(currentCard.id, {
      ...next,
      reviewCount: currentCard.reviewCount + 1,
    });
    setRememberedCount((n) => n + (remembered ? 1 : 0));
    setGradedCount((n) => n + 1);
    setRevealed(false);
    setCursor((c) => c + 1);
  };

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
      if (revealed && (e.key === "1" || e.key === "2")) {
        e.preventDefault();
        handleGrade(e.key === "2");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const contextHl = useMemo(() => {
    if (!currentCard) return undefined;
    const lemma = (currentCard.lemma || currentCard.word).toLowerCase();
    return highlights
      .filter(
        (h) =>
          h.type === "word" &&
          (h.lemma?.toLowerCase() === lemma ||
            h.selectedText.toLowerCase() === lemma)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  }, [currentCard, highlights]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-10 h-full">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">复习</h1>
            <p className="text-[13px] text-[#6e6e73] mt-0.5">
              到期词卡 {dueTotal} 张 · 共 {vocabCards.length} 张
            </p>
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
              <div className="flex flex-col items-center text-center space-y-2.5 pt-2">
                <div className="flex items-center gap-2">
                  <h2 className="font-serif-reading text-[34px] sm:text-[40px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                    {currentCard.word}
                  </h2>
                  <button
                    onClick={() => speakWord(currentCard.word)}
                    className="apple-icon-btn mt-1"
                    title="发音"
                    aria-label="朗读单词"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-[13px] text-[#86868b] flex items-center gap-2 flex-wrap justify-center">
                  {currentCard.phonetic && <span>/{currentCard.phonetic.replace(/^\/|\/$/g, "")}/</span>}
                  {currentCard.pos && <span className="text-[#0071E3]">{currentCard.pos}</span>}
                </div>
                <span className="apple-pill-tag text-[10px]">
                  第 {Math.min(currentCard.srsStage, 5) + 1} 阶段
                </span>
              </div>

              {!revealed ? (
                <div className="pt-4 space-y-4">
                  <div className="rounded-xl bg-[#F5F5F7] px-4 py-3 text-center text-[13px] text-[#6e6e73]">
                    {contextHl?.contextSentence
                      ? `出处例句：${contextHl.contextSentence.slice(0, 150)}${
                          contextHl.contextSentence.length > 150 ? "…" : ""
                        }`
                      : "先在脑海中回忆它的中文释义"}
                  </div>
                  <button
                    onClick={() => setRevealed(true)}
                    className="apple-btn-primary w-full !py-3 !text-[14px]"
                  >
                    显示释义
                  </button>
                  <p className="text-center text-[11px] text-[#98989f]">
                    按空格键翻面 · 翻开后按 1（没记住）或 2（记住了）
                  </p>
                </div>
              ) : (
                <div className="space-y-5 border-t border-black/[0.07] pt-5">
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium text-[#86868b] uppercase tracking-wide">
                      释义
                    </div>
                    <p className="text-[15px] text-[#1d1d1f] leading-relaxed font-medium whitespace-pre-line">
                      {currentCard.meaning}
                    </p>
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
                      <div className="flex items-center justify-between text-[11px] text-[#86868b]">
                        <span className="truncate">
                          {docMap.get(contextHl.documentId)?.title || "原文语境"}
                        </span>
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
                            className="inline-flex items-center gap-0.5 text-[#0071E3] hover:underline shrink-0 ml-2"
                          >
                            原文 <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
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
