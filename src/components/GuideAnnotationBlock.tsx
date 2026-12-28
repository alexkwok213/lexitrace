"use client";

import React, { useState } from "react";
import {
  Bookmark,
  Check,
  CheckCircle2,
  Eye,
  HelpCircle,
  Loader2,
  Plus,
  Sparkles,
  Volume2,
} from "lucide-react";
import {
  discourseKindLabel,
  formatChunkedSentence,
  phraseKindLabel,
} from "@/lib/guide-annotations";
import type {
  GuideDiscourseKind,
  GuideDiscourseMarker,
  GuideNuancedWord,
  GuideParagraphQuiz,
  GuidePhraseAnnotation,
  GuideReferenceItem,
  GuideStructureAnnotation,
} from "@/lib/types";

interface GuideAnnotationBlockProps {
  paragraphIndex: number;
  paragraphText: string;
  phrases: GuidePhraseAnnotation[];
  structures: GuideStructureAnnotation[];
  discourseMarkers?: GuideDiscourseMarker[];
  discourseRole?: string;
  subtext?: string;
  references?: GuideReferenceItem[];
  nuancedWords?: GuideNuancedWord[];
  quiz?: GuideParagraphQuiz;
  showDiscourseMap?: boolean;
  showChunking?: boolean;
  quizFirstMode?: boolean;
  quizAnswered?: boolean;
  aiReady?: boolean;
  generatingParagraph?: boolean;
  isDarkSurface?: boolean;
  savedWordSet: Set<string>;
  savedSentenceSet: Set<string>;
  onLookupPhrase: (phrase: GuidePhraseAnnotation, event?: React.MouseEvent) => void;
  onSavePhrase: (phrase: GuidePhraseAnnotation) => void;
  onSaveNuancedWord: (nw: GuideNuancedWord) => void;
  onSaveStructureSentence: (sentence: string, note: string) => void;
  onGenerateParagraphGuide?: (paragraphIndex: number) => void;
  onQuizAnswered?: (paragraphIndex: number) => void;
  onCheckImitation?: (payload: {
    originalSentence: string;
    pattern: string;
    imitationTemplate?: string;
    userSentence: string;
  }) => Promise<{
    score: number;
    isNatural: boolean;
    feedback: string;
    polished: string;
  }>;
}

function speakWithRate(text: string, rate = 1): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = rate;
    window.speechSynthesis.speak(u);
  } catch {
    // ignore speech errors in unsupported browsers
  }
}

const DISCOURSE_BADGE_LIGHT: Record<GuideDiscourseKind, string> = {
  contrast: "bg-[#ff3b30]/12 text-[#d70015]",
  cause: "bg-[#0071e3]/12 text-[#0071e3]",
  concession: "bg-[#ff9500]/14 text-[#b25000]",
  addition: "bg-[#34c759]/14 text-[#1e7e34]",
  summary: "bg-[#af52de]/12 text-[#8944ab]",
};

const DISCOURSE_BADGE_DARK: Record<GuideDiscourseKind, string> = {
  contrast: "bg-[#ff453a]/18 text-[#ff6961]",
  cause: "bg-[#0a84ff]/18 text-[#64d2ff]",
  concession: "bg-[#ff9f0a]/18 text-[#ffb340]",
  addition: "bg-[#30d158]/18 text-[#5dd879]",
  summary: "bg-[#bf5af2]/18 text-[#da8fff]",
};

export function GuideAnnotationBlock({
  paragraphIndex,
  phrases,
  structures,
  discourseMarkers = [],
  discourseRole,
  subtext,
  references = [],
  nuancedWords = [],
  quiz,
  showDiscourseMap = true,
  showChunking = false,
  quizFirstMode = false,
  quizAnswered = false,
  aiReady = false,
  generatingParagraph = false,
  isDarkSurface = false,
  savedWordSet,
  savedSentenceSet,
  onLookupPhrase,
  onSavePhrase,
  onSaveNuancedWord,
  onSaveStructureSentence,
  onGenerateParagraphGuide,
  onQuizAnswered,
  onCheckImitation,
}: GuideAnnotationBlockProps) {
  const [xrayMap, setXrayMap] = useState<Record<number, boolean>>({});
  const [chunkOverrideMap, setChunkOverrideMap] = useState<Record<number, boolean>>({});
  const [selectedQuizIdx, setSelectedQuizIdx] = useState<number | null>(null);
  const [imitationOpen, setImitationOpen] = useState<Record<number, boolean>>({});
  const [imitationDrafts, setImitationDrafts] = useState<Record<number, string>>({});
  const [imitationLoading, setImitationLoading] = useState<Record<number, boolean>>({});
  const [imitationResults, setImitationResults] = useState<
    Record<number, { score: number; isNatural: boolean; feedback: string; polished: string; error?: string }>
  >({});

  const uniqueDiscourseKinds = showDiscourseMap
    ? Array.from(new Set(discourseMarkers.map((d) => d.kind)))
    : [];

  const hasContent =
    phrases.length > 0 ||
    structures.length > 0 ||
    nuancedWords.length > 0 ||
    Boolean(discourseRole) ||
    Boolean(subtext) ||
    references.length > 0 ||
    Boolean(quiz) ||
    uniqueDiscourseKinds.length > 0;

  if (!hasContent) {
    if (!onGenerateParagraphGuide || !aiReady) return null;
    return (
      <div
        className={`mt-1 flex justify-end transition-opacity ${
          generatingParagraph
            ? "opacity-100"
            : "opacity-0 group-hover/para:opacity-100 focus-within:opacity-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={generatingParagraph}
          onClick={() => onGenerateParagraphGuide(paragraphIndex)}
          title="仅对本段调用 AI 深度精讲（省 Token）"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-current/[0.07] disabled:opacity-40 transition-colors"
        >
          {generatingParagraph ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Sparkles className="w-3 h-3" />
          )}
          <span>{generatingParagraph ? "精讲中..." : "AI 精讲本段"}</span>
        </button>
      </div>
    );
  }

  const discourseBadgeClass = isDarkSurface ? DISCOURSE_BADGE_DARK : DISCOURSE_BADGE_LIGHT;
  const isQuizLocked = Boolean(quizFirstMode && quiz && !quizAnswered && selectedQuizIdx === null);
  const quizPicked = selectedQuizIdx !== null;

  const handleSelectQuiz = (idx: number) => {
    if (selectedQuizIdx !== null) return;
    setSelectedQuizIdx(idx);
    onQuizAnswered?.(paragraphIndex);
  };

  return (
    <div
      className="mt-2.5 pl-4 border-l-2 border-[#ff9500]/45 space-y-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header strip: discourse role + zero-AI discourse badges + single-paragraph AI trigger */}
      {(discourseRole || uniqueDiscourseKinds.length > 0 || onGenerateParagraphGuide) && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {discourseRole && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--accent)]/12 text-[var(--accent)]">
                段落功能 · {discourseRole}
              </span>
            )}
            {uniqueDiscourseKinds.map((kind) => (
              <span
                key={kind}
                className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium ${discourseBadgeClass[kind]}`}
              >
                {discourseKindLabel(kind)}
              </span>
            ))}
          </div>
          {onGenerateParagraphGuide && (
            <button
              type="button"
              disabled={!aiReady || generatingParagraph}
              onClick={() => onGenerateParagraphGuide(paragraphIndex)}
              title={aiReady ? "仅对本段调用 AI 深度精讲（省 Token）" : "请先在设置中配置 AI API Key"}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-current/[0.07] disabled:opacity-40 transition-colors"
            >
              {generatingParagraph ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{generatingParagraph ? "精讲中..." : "AI 精讲本段"}</span>
            </button>
          )}
        </div>
      )}

      {/* Phrase chips (always visible — zero-AI Oxford / core + AI phrases) */}
      {phrases.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {phrases.map((p, pIdx) => {
            const phraseKey = (p.lemma || p.text).toLowerCase();
            const isSaved = savedWordSet.has(phraseKey) || savedWordSet.has(p.text.toLowerCase());
            const badgeText =
              p.source === "oxford" ? "牛津" : p.source === "ai" ? "AI" : "核心";
            const sourceBadgeStyle =
              p.source === "oxford"
                ? isDarkSurface
                  ? "bg-[#ff9f0a]/18 text-[#ffb340]"
                  : "bg-[#ff9500]/14 text-[#b25000]"
                : p.source === "ai"
                ? isDarkSurface
                  ? "bg-[#5e5ce6]/20 text-[#a5a3ff]"
                  : "bg-[#5856d6]/12 text-[#5856d6]"
                : "bg-current/[0.07] text-[var(--text-secondary)]";
            return (
              <div
                key={`${p.text}-${pIdx}`}
                className="inline-flex items-center gap-1.5 max-w-full rounded-xl px-2.5 py-1 text-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xs"
              >
                <span
                  className={`shrink-0 text-[10px] font-medium px-1.5 py-0.2 rounded-full ${sourceBadgeStyle}`}
                >
                  {badgeText}
                </span>
                {p.separable && (
                  <span
                    className={`shrink-0 text-[10px] px-1 py-0.2 rounded ${
                      isDarkSurface
                        ? "bg-[#0a84ff]/18 text-[#64d2ff]"
                        : "bg-[#0071e3]/10 text-[#0071e3]"
                    }`}
                  >
                    可分离
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => onLookupPhrase(p, e)}
                  className="font-serif-reading font-medium text-[var(--text-main)] hover:text-[var(--accent)] transition-colors truncate"
                  title={`${phraseKindLabel(p.kind)} · 点击查词典详情`}
                >
                  {p.text}
                </button>
                <span className="text-[var(--text-tertiary)] truncate max-w-[220px]" title={p.meaning}>
                  {p.meaning}
                </span>
                <button
                  type="button"
                  onClick={() => onSavePhrase(p)}
                  className={`shrink-0 p-0.5 rounded-full transition-colors ${
                    isSaved
                      ? "text-[#34c759]"
                      : "text-[var(--text-tertiary)] hover:text-[var(--accent)] hover:bg-current/[0.07]"
                  }`}
                  title={isSaved ? "已在生词本" : "一键加入生词本"}
                >
                  {isSaved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive micro-quiz (先猜后讲) */}
      {quiz && (
        <div className="rounded-xl p-3 border border-[var(--accent)]/25 bg-[var(--bg-surface)] space-y-2 text-[12.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)]">
              <HelpCircle className="w-3.5 h-3.5" />
              先猜后讲 · 理解微测
            </span>
            {isQuizLocked && (
              <button
                type="button"
                onClick={() => onQuizAnswered?.(paragraphIndex)}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--accent)] transition-colors"
              >
                跳过直接看讲解
              </button>
            )}
          </div>
          <p className="text-[var(--text-main)] font-medium leading-snug">{quiz.question}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {quiz.options.map((opt, oIdx) => {
              const isCorrect = oIdx === quiz.answerIndex;
              const isSelected = oIdx === selectedQuizIdx;
              let btnStyle =
                "border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-current/[0.07]";
              if (quizPicked) {
                if (isCorrect) {
                  btnStyle = isDarkSurface
                    ? "border-[#30d158]/60 bg-[#30d158]/16 text-[#5dd879]"
                    : "border-[#34c759]/60 bg-[#34c759]/12 text-[#1e7e34]";
                } else if (isSelected) {
                  btnStyle = isDarkSurface
                    ? "border-[#ff453a]/60 bg-[#ff453a]/16 text-[#ff6961]"
                    : "border-[#ff3b30]/60 bg-[#ff3b30]/12 text-[#d70015]";
                } else {
                  btnStyle = "border-[var(--border-subtle)] text-[var(--text-tertiary)] opacity-60";
                }
              }
              return (
                <button
                  key={oIdx}
                  type="button"
                  disabled={quizPicked}
                  onClick={() => handleSelectQuiz(oIdx)}
                  className={`text-left px-2.5 py-1.5 rounded-lg border text-[12px] leading-snug transition-colors ${btnStyle}`}
                >
                  <span className="font-medium mr-1.5">
                    {String.fromCharCode(65 + oIdx)}.
                  </span>
                  {opt}
                </button>
              );
            })}
          </div>
          {quizPicked && (
            <div className="flex items-start gap-1.5 pt-1 text-[12px] text-[var(--text-secondary)]">
              <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#34c759]" />
              <span>{quiz.explanation}</span>
            </div>
          )}
        </div>
      )}

      {/* Detailed breakdown (gated when quizFirstMode is active and quiz unanswered) */}
      {isQuizLocked ? (
        <div className="text-[11.5px] text-[var(--text-tertiary)] italic">
          完成上方微测后自动展开本段译文、熟词僻义与长难句拆解。
        </div>
      ) : (
        <>
          {/* Nuanced words (熟词僻义) */}
          {nuancedWords.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {nuancedWords.map((nw, idx) => {
                const isSaved = savedWordSet.has(nw.word.toLowerCase());
                return (
                  <div
                    key={`${nw.word}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[12px] border border-[#af52de]/25 bg-[#af52de]/[0.06]"
                  >
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                        isDarkSurface
                          ? "bg-[#bf5af2]/20 text-[#da8fff]"
                          : "bg-[#af52de]/15 text-[#8944ab]"
                      }`}
                    >
                      熟词僻义
                    </span>
                    <span className="font-serif-reading font-medium text-[var(--text-main)]">{nw.word}</span>
                    <span className="text-[var(--text-tertiary)] line-through">{nw.commonMeaning}</span>
                    <span className="text-[var(--text-tertiary)]">→</span>
                    <span className="text-[var(--text-main)]">{nw.contextMeaning}</span>
                    {nw.note && (
                      <span className="text-[11px] text-[var(--text-tertiary)]">（{nw.note}）</span>
                    )}
                    <button
                      type="button"
                      onClick={() => onSaveNuancedWord(nw)}
                      className={`shrink-0 p-0.5 rounded-full transition-colors ${
                        isSaved
                          ? "text-[#34c759]"
                          : "text-[var(--text-tertiary)] hover:text-[var(--accent)] hover:bg-current/[0.07]"
                      }`}
                      title={isSaved ? "已在生词本" : "加入生词本（含本文熟词僻义）"}
                    >
                      {isSaved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Sentence structure X-Ray cards */}
          {structures.length > 0 && (
            <div className="space-y-2">
              {structures.map((st, sIdx) => {
                const isSentSaved = savedSentenceSet.has(st.sentence.trim().toLowerCase());
                const xrayOn = Boolean(xrayMap[sIdx]);
                const chunkOn =
                  chunkOverrideMap[sIdx] !== undefined ? chunkOverrideMap[sIdx] : showChunking;
                const hasSegments = Boolean(st.segments && st.segments.length >= 2);
                const noteText = [
                  `【${st.pattern}】`,
                  st.skeleton ? `主干：${st.skeleton}` : "",
                  st.breakdown,
                  st.imitation ? `仿写：${st.imitation}` : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <div
                    key={sIdx}
                    className="rounded-xl p-3 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12.5px] leading-relaxed space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            isDarkSurface
                              ? "bg-[#5e5ce6]/20 text-[#a5a3ff]"
                              : "bg-[#5856d6]/12 text-[#5856d6]"
                          }`}
                        >
                          句式 · {st.pattern}
                        </span>
                        {st.source === "rule" && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-current/[0.07] text-[var(--text-tertiary)]">
                            规则雷达
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {hasSegments && (
                          <button
                            type="button"
                            onClick={() =>
                              setXrayMap((prev) => ({ ...prev, [sIdx]: !prev[sIdx] }))
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] transition-colors ${
                              xrayOn
                                ? isDarkSurface
                                  ? "bg-[#0a84ff] text-white"
                                  : "bg-[#0071e3] text-white"
                                : "text-[var(--text-secondary)] hover:bg-current/[0.07]"
                            }`}
                            title="只突出句子主干，淡化修饰从句"
                          >
                            <Eye className="w-3 h-3" />
                            <span>只看主干</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setChunkOverrideMap((prev) => ({ ...prev, [sIdx]: !chunkOn }))
                          }
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] transition-colors ${
                            chunkOn
                              ? isDarkSurface
                                ? "bg-[#ff9f0a]/20 text-[#ffb340]"
                                : "bg-[#ff9500]/16 text-[#b25000]"
                              : "text-[var(--text-secondary)] hover:bg-current/[0.07]"
                          }`}
                          title="按意群插入 / 断句停顿"
                        >
                          意群 /
                        </button>
                        <button
                          type="button"
                          onClick={() => speakWithRate(st.sentence, 1)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-current/[0.07] transition-colors"
                          title="常速朗读此句"
                        >
                          <Volume2 className="w-3 h-3" />
                          <span>朗读</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => speakWithRate(st.sentence, 0.7)}
                          className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-current/[0.07] transition-colors"
                          title="0.7x 慢速跟读"
                        >
                          0.7x
                        </button>
                        {aiReady && onCheckImitation && (
                          <button
                            type="button"
                            onClick={() =>
                              setImitationOpen((prev) => ({ ...prev, [sIdx]: !prev[sIdx] }))
                            }
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] transition-colors ${
                              imitationOpen[sIdx]
                                ? "bg-[var(--accent)]/15 text-[var(--accent)] font-medium"
                                : "text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-current/[0.07]"
                            }`}
                            title="照此句型写一句英文并获取 AI 点评"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>仿写</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSaveStructureSentence(st.sentence, noteText)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] transition-colors ${
                            isSentSaved
                              ? "text-[#34c759]"
                              : "text-[var(--text-tertiary)] hover:text-[var(--accent)] hover:bg-current/[0.07]"
                          }`}
                        >
                          {isSentSaved ? <Check className="w-3 h-3" /> : <Bookmark className="w-3 h-3" />}
                          <span>{isSentSaved ? "已收藏" : "收藏"}</span>
                        </button>
                      </div>
                    </div>

                    {/* Sentence display: X-Ray segments vs chunked vs plain */}
                    <p className="font-serif-reading text-[13px] text-[var(--text-main)] leading-relaxed">
                      {hasSegments && xrayOn ? (
                        st.segments!.map((seg, segIdx) => (
                          <span
                            key={segIdx}
                            className={
                              seg.role === "core"
                                ? "font-semibold text-[var(--text-main)] underline decoration-[var(--accent)]/60 decoration-2 underline-offset-4"
                                : seg.role === "connector"
                                ? "text-[#ff9500] font-medium"
                                : "opacity-25 transition-opacity"
                            }
                          >
                            {seg.text}
                          </span>
                        ))
                      ) : chunkOn ? (
                        formatChunkedSentence(st.sentence)
                      ) : (
                        st.sentence
                      )}
                    </p>

                    {st.skeleton && (
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-main)]">主干：</span>
                        <span className="font-serif-reading">{st.skeleton}</span>
                      </p>
                    )}
                    <p className="text-[12px] text-[var(--text-secondary)]">{st.breakdown}</p>
                    {st.imitation && (
                      <div className="text-[12px] text-[var(--accent)] bg-[var(--accent)]/[0.06] rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0">
                          <span className="font-medium">仿写模板：</span>
                          <span className="font-serif-reading">{st.imitation}</span>
                        </p>
                        {aiReady && onCheckImitation && (
                          <button
                            type="button"
                            onClick={() =>
                              setImitationOpen((prev) => ({ ...prev, [sIdx]: !prev[sIdx] }))
                            }
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] text-[11px] font-medium hover:bg-[var(--accent)]/25 transition-colors"
                          >
                            <Sparkles className="w-3 h-3" />
                            {imitationOpen[sIdx] ? "收起练习" : "仿写练一句"}
                          </button>
                        )}
                      </div>
                    )}
                    {imitationOpen[sIdx] && onCheckImitation && (
                      <div className="mt-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2">
                        <textarea
                          rows={2}
                          value={imitationDrafts[sIdx] || ""}
                          onChange={(e) =>
                            setImitationDrafts((prev) => ({ ...prev, [sIdx]: e.target.value }))
                          }
                          onKeyDown={async (e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                              e.preventDefault();
                              const draft = (imitationDrafts[sIdx] || "").trim();
                              if (!draft || imitationLoading[sIdx]) return;
                              setImitationLoading((prev) => ({ ...prev, [sIdx]: true }));
                              try {
                                const res = await onCheckImitation({
                                  originalSentence: st.sentence,
                                  pattern: st.pattern,
                                  imitationTemplate: st.imitation,
                                  userSentence: draft,
                                });
                                setImitationResults((prev) => ({ ...prev, [sIdx]: res }));
                              } catch (err) {
                                setImitationResults((prev) => ({
                                  ...prev,
                                  [sIdx]: {
                                    score: 0,
                                    isNatural: false,
                                    feedback: "",
                                    polished: "",
                                    error: err instanceof Error ? err.message : "点评失败",
                                  },
                                }));
                              } finally {
                                setImitationLoading((prev) => ({ ...prev, [sIdx]: false }));
                              }
                            }
                          }}
                          placeholder="照着上方句型写一句你自己的英文（⌘+Enter 提交 AI 点评）…"
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 py-1.5 text-[12.5px] font-serif-reading text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            AI 将给出评分、纠错与母语润色版
                          </span>
                          <button
                            type="button"
                            disabled={Boolean(imitationLoading[sIdx]) || !(imitationDrafts[sIdx] || "").trim()}
                            onClick={async () => {
                              const draft = (imitationDrafts[sIdx] || "").trim();
                              if (!draft || imitationLoading[sIdx]) return;
                              setImitationLoading((prev) => ({ ...prev, [sIdx]: true }));
                              try {
                                const res = await onCheckImitation({
                                  originalSentence: st.sentence,
                                  pattern: st.pattern,
                                  imitationTemplate: st.imitation,
                                  userSentence: draft,
                                });
                                setImitationResults((prev) => ({ ...prev, [sIdx]: res }));
                              } catch (err) {
                                setImitationResults((prev) => ({
                                  ...prev,
                                  [sIdx]: {
                                    score: 0,
                                    isNatural: false,
                                    feedback: "",
                                    polished: "",
                                    error: err instanceof Error ? err.message : "点评失败",
                                  },
                                }));
                              } finally {
                                setImitationLoading((prev) => ({ ...prev, [sIdx]: false }));
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-white text-[11.5px] font-medium disabled:opacity-40 hover:opacity-95 ${
                              isDarkSurface ? "bg-[#0a84ff]" : "bg-[#0071E3]"
                            }`}
                          >
                            {imitationLoading[sIdx] ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3" />
                            )}
                            AI 点评
                          </button>
                        </div>
                        {imitationResults[sIdx]?.error && (
                          <p className={`text-[11.5px] ${isDarkSurface ? "text-[#ff6961]" : "text-[#d70015]"}`}>
                            {imitationResults[sIdx].error}
                          </p>
                        )}
                        {imitationResults[sIdx] && !imitationResults[sIdx].error && (
                          <div className="rounded-lg bg-[var(--accent)]/[0.06] px-2.5 py-2 space-y-1.5 text-[12px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-main)]">
                                评分 {imitationResults[sIdx].score}/10 ·{" "}
                                {imitationResults[sIdx].isNatural ? "表达地道" : "可进一步优化"}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => speakWithRate(imitationResults[sIdx].polished, 1)}
                                  className="inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-current/[0.07]"
                                  title="朗读润色句"
                                >
                                  <Volume2 className="w-3 h-3" />
                                  朗读
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveStructureSentence(
                                      imitationResults[sIdx].polished,
                                      `【仿写 · ${st.pattern}】原句：${st.sentence} · 润色点评：${imitationResults[sIdx].feedback}`
                                    )
                                  }
                                  className="inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded text-[var(--accent)] hover:bg-current/[0.07]"
                                >
                                  <Bookmark className="w-3 h-3" />
                                  收藏润色句
                                </button>
                              </div>
                            </div>
                            <p className="text-[var(--text-secondary)]">{imitationResults[sIdx].feedback}</p>
                            <p className="font-serif-reading text-[12.5px] text-[var(--text-main)]">
                              <span className="font-sans text-[11px] font-medium text-[var(--accent)] mr-1.5">
                                地道润色
                              </span>
                              {imitationResults[sIdx].polished}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Author subtext & pronoun references */}
          {(subtext || references.length > 0) && (
            <div className="rounded-xl px-3 py-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 space-y-1 text-[12px] text-[var(--text-secondary)]">
              {subtext && (
                <p>
                  <span className="font-medium text-[var(--text-main)]">潜台词 / 隐喻：</span>
                  {subtext}
                </p>
              )}
              {references.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-[var(--text-main)]">指代消解：</span>
                  {references.map((ref, rIdx) => (
                    <span key={rIdx}>
                      <code className="font-serif-reading px-1 py-0.2 rounded bg-current/[0.06] text-[var(--text-main)]">
                        {ref.pronoun}
                      </code>{" "}
                      → {ref.refersTo}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
