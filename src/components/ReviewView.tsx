"use client";

import React, { useMemo, useState } from "react";
import { Volume2, ArrowUpRight, CheckCircle2, RotateCcw, Sparkles } from "lucide-react";
import { computeNextReview, isDueForReview, SRS_INTERVAL_DAYS } from "@/lib/srs";
import type { DocumentItem, HighlightItem, VocabCard } from "@/lib/types";

interface ReviewViewProps {
  vocabCards: VocabCard[];
  highlights: HighlightItem[];
  documents: DocumentItem[];
  onUpdateVocab: (id: string, patch: Partial<VocabCard>) => void;
  onJumpToSource: (docId: string, paragraphIndex: number, highlightId: string, selectedText: string) => void;
}

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  window.speechSynthesis.speak(u);
}

export function ReviewView({
  vocabCards,
  highlights,
  documents,
  onUpdateVocab,
  onJumpToSource,
}: ReviewViewProps) {
  const [practiceAll, setPracticeAll] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [index, setIndex] = useState(0);

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const dueCards = useMemo(
    () => vocabCards.filter((v) => isDueForReview(v.nextReviewAt)),
    [vocabCards]
  );

  const queue = practiceAll ? vocabCards : dueCards;
  const current = queue[index] || null;

  const currentOccurrences = useMemo(() => {
    if (!current) return [];
    return highlights.filter(
      (h) => h.type === "word" && h.lemma?.toLowerCase() === current.lemma.toLowerCase()
    );
  }, [current, highlights]);

  const handleAnswer = (remembered: boolean) => {
    if (!current) return;
    const next = computeNextReview(current.srsStage, remembered);
    onUpdateVocab(current.id, {
      ...next,
      reviewCount: current.reviewCount + 1,
    });
    setRevealed(false);
    setIndex((i) => (i + 1 < queue.length ? i + 1 : 0));
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">间隔重复复习中心</h1>
          <p className="text-sm text-stone-500 mt-1">
            遵循 1 / 3 / 7 / 14 / 30 天记忆曲线，结合真实读过的原句语境复习单词
          </p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500">今日到期</div>
            <div className="text-2xl font-bold text-amber-600 mt-1">{dueCards.length}</div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500">全部词卡</div>
            <div className="text-2xl font-bold text-stone-900 mt-1">{vocabCards.length}</div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500">复习中</div>
            <div className="text-2xl font-bold text-sky-600 mt-1">
              {vocabCards.filter((v) => v.status === "learning").length}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500">已掌握</div>
            <div className="text-2xl font-bold text-emerald-600 mt-1">
              {vocabCards.filter((v) => v.status === "mastered").length}
            </div>
          </div>
        </div>

        {/* Flashcard */}
        {current ? (
          <div className="bg-white rounded-3xl border border-stone-200 p-8 shadow-sm space-y-6">
            <div className="flex items-center justify-between text-xs text-stone-400">
              <span>
                第 {index + 1} / {queue.length} 张 · 记忆阶段 {current.srsStage} /{" "}
                {SRS_INTERVAL_DAYS.length}
              </span>
              <button
                onClick={() => speak(current.word)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-100 text-stone-700 hover:bg-stone-200"
              >
                <Volume2 className="w-3.5 h-3.5" /> 听发音
              </button>
            </div>

            <div className="text-center py-6">
              <div className="text-4xl font-bold text-stone-900">{current.word}</div>
              {current.phonetic && (
                <div className="text-sm text-stone-400 mt-2">{current.phonetic}</div>
              )}
            </div>

            {!revealed ? (
              <div className="text-center">
                <button
                  onClick={() => setRevealed(true)}
                  className="px-6 py-3 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800"
                >
                  显示释义与历史阅读原句
                </button>
              </div>
            ) : (
              <div className="space-y-5 border-t border-stone-100 pt-5">
                <div className="text-center">
                  <p className="text-base font-medium text-stone-900">{current.meaning}</p>
                  {current.personalNote && (
                    <p className="text-xs text-stone-500 mt-1.5">标注：{current.personalNote}</p>
                  )}
                </div>

                {currentOccurrences.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-stone-400">曾读过的原文语境：</div>
                    {currentOccurrences.map((occ) => {
                      const doc = docMap.get(occ.documentId);
                      return (
                        <div
                          key={occ.id}
                          className="p-3 rounded-xl bg-stone-50 text-xs text-stone-700 flex items-start justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <p className="leading-relaxed">{occ.contextSentence}</p>
                            <div className="text-[11px] text-stone-400">
                              《{doc?.title}》 · P{occ.paragraphIndex + 1}
                            </div>
                          </div>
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
                              className="shrink-0 inline-flex items-center gap-0.5 text-amber-700 hover:underline font-medium"
                            >
                              跳回原文 <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    onClick={() => handleAnswer(false)}
                    className="py-3 rounded-xl border border-stone-200 text-stone-700 text-sm font-medium hover:bg-stone-50 flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" /> 没记住（明天再练）
                  </button>
                  <button
                    onClick={() => handleAnswer(true)}
                    className="py-3 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" /> 记住了（进入下一周期）
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-3">
            <Sparkles className="w-8 h-8 text-emerald-500 mx-auto" />
            <div className="text-base font-semibold text-stone-900">今日到期单词已全部复习完成！</div>
            <p className="text-xs text-stone-500">你可以继续精读新文章积累生词，或者再刷一遍全部词卡。</p>
            {vocabCards.length > 0 && (
              <button
                onClick={() => {
                  setPracticeAll(true);
                  setIndex(0);
                  setRevealed(false);
                }}
                className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800"
              >
                练习全部 {vocabCards.length} 张词卡
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
