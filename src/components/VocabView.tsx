"use client";

import React, { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Search,
  Volume2,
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
} from "lucide-react";
import type { LocalDictResult } from "@/lib/local-dictionary";
import type { AISettings, DocumentItem, HighlightItem, VocabCard } from "@/lib/types";
import { isPhraseEntry } from "@/lib/vocab-kind";

import { useConfirm } from "./ConfirmDialog";
interface VocabViewProps {
  vocabCards: VocabCard[];
  highlights: HighlightItem[];
  documents: DocumentItem[];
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
  onGoToReview: () => void;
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

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  window.speechSynthesis.speak(u);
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

export function VocabView({
  vocabCards,
  highlights,
  documents,
  settings,
  selectedLemma,
  onSelectLemma,
  onJumpToSource,
  onUpdateVocab,
  onUpdateHighlight,
  onDeleteVocab,
  onGoToReview,
  onOpenSettings,
  onGoToLibrary,
  initialBandFilter,
}: VocabViewProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [query, setQuery] = useState("");
  const [entryKindFilter, setEntryKindFilter] = useState<"all" | "word" | "phrase">("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "new" | "learning" | "mastered" | "bookmarked"
  >("all");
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
  }, [initialBandFilter?.nonce]);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [dictCache, setDictCache] = useState<Record<string, LocalDictResult>>({});
  const [dictLoading, setDictLoading] = useState(false);
  const [showAllSenses, setShowAllSenses] = useState(false);
  const [explainingOccId, setExplainingOccId] = useState<string | null>(null);
  const [explainError, setExplainError] = useState<{
    occId: string;
    message: string;
    aiMissing?: boolean;
  } | null>(null);

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  // Precompute occurrence counts by lemma once per highlights change (no O(N*M) per row).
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vocabCards.filter((v) => {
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
      if (statusFilter === "bookmarked" && !v.bookmarked) return false;
      if (statusFilter !== "all" && statusFilter !== "bookmarked" && v.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        v.word.toLowerCase().includes(q) ||
        v.lemma.toLowerCase().includes(q) ||
        v.meaning.toLowerCase().includes(q)
      );
    });
  }, [vocabCards, entryKindFilter, bandWordSet, statusFilter, query]);

  // activeCard is always inside the visible filtered list; never leaks an unrelated card.
  const activeCard = useMemo(() => {
    const sel = (selectedLemma || "").toLowerCase();
    return (
      filtered.find(
        (v) =>
          v.lemma.toLowerCase() === sel || v.word.toLowerCase() === sel
      ) ||
      filtered[0] ||
      null
    );
  }, [filtered, selectedLemma]);

  useEffect(() => {
    if (!activeCard) return;
    const key = activeCard.word.toLowerCase();
    setShowAllSenses(false);
    if (dictCache[key]) return;

    let cancelled = false;
    setDictLoading(true);
    fetch(`/api/dictionary?word=${encodeURIComponent(activeCard.word)}`)
      .then((r) => r.json())
      .then((data: LocalDictResult) => {
        if (!cancelled) setDictCache((prev) => ({ ...prev, [key]: data }));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setDictLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeCard, dictCache]);

  const activeDict = activeCard ? dictCache[activeCard.word.toLowerCase()] : undefined;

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
            <button onClick={onGoToReview} className="apple-btn-primary !py-1.5 !px-3.5 !text-[12px]">
              <RotateCcw className="w-3.5 h-3.5" /> 去复习
            </button>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索单词、词组或释义…"
              className="apple-input !pl-8 !py-1.5 !text-[12.5px] !bg-[#F5F5F7] !border-transparent focus:!bg-white"
            />
          </div>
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
                onClick={() => setStatusFilter(k)}
                className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium transition-colors ${
                  statusFilter === k
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-[#F2F2F5] text-[#5e5e63] hover:bg-[#E8E8ED]"
                }`}
              >
                {label}
              </button>
            ))}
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

        <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
          {filtered.map((card) => {
            const occCount =
              occCountByLemma.get(card.lemma.toLowerCase()) || 0;
            const isSelected = activeCard?.id === card.id;
            const isPhrase = isPhraseEntry(card);
            return (
              <button
                key={card.id}
                onClick={() => selectCardOnMobile(card)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  isSelected
                    ? "bg-[#0071E3]/[0.08]"
                    : "hover:bg-[#F7F7F9]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`text-[14px] font-semibold truncate ${
                        isSelected ? "text-[#0071E3]" : "text-[#1d1d1f]"
                      }`}
                    >
                      {card.word}
                    </span>
                    {isPhrase && (
                      <span className="px-1.5 py-0.5 rounded bg-[#0071E3]/10 text-[#0071E3] text-[10px] font-medium shrink-0">
                        词组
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
                <p className="text-[12px] text-[#6e6e73] mt-0.5 line-clamp-1">{card.meaning}</p>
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
          <div className="max-w-3xl w-full mx-auto space-y-5 pb-16">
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

            <div className="apple-surface p-5 sm:p-7 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-serif-reading text-[32px] sm:text-[36px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                      {activeCard.word}
                    </h2>
                    <button
                      onClick={() => speak(activeCard.word)}
                      className="apple-icon-btn"
                      title="发音"
                      aria-label="发音"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[13px] text-[#6e6e73]">
                    {isPhraseEntry(activeCard) ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[11.5px] font-medium">
                        词组
                      </span>
                    ) : (
                      (activeDict?.posSummary || activeCard.pos) && (
                        <span className="font-medium text-[#0071E3]">
                          {activeDict?.posSummary || activeCard.pos}
                        </span>
                      )
                    )}
                    {!isPhraseEntry(activeCard) && activeDict?.brPhonetic && (
                      <span>英 /{activeDict.brPhonetic.replace(/^\/|\/$/g, "")}/</span>
                    )}
                    {!isPhraseEntry(activeCard) && activeDict?.amPhonetic && (
                      <span>美 /{activeDict.amPhonetic.replace(/^\/|\/$/g, "")}/</span>
                    )}
                    {!isPhraseEntry(activeCard) &&
                      !activeDict?.brPhonetic &&
                      !activeDict?.amPhonetic &&
                      activeCard.phonetic && <span>{activeCard.phonetic}</span>}
                    <span className="text-[#98989f]">复习 {activeCard.reviewCount} 次</span>
                  </div>

                  {activeDict &&
                    (activeDict.oxford3000 ||
                      (activeDict.collinsStars || 0) > 0 ||
                      (activeDict.examTags && activeDict.examTags.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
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
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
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
                      const label = isPhraseEntry(activeCard) ? "词组卡" : "单词卡";
                      const ok = await confirm({
                        title: `删除${label}「${activeCard.word}」？`,
                        message: "原文中对应的标注也会一并移除。",
                        confirmLabel: `删除${label}`,
                      });
                      if (ok) {
                        onDeleteVocab(activeCard.id);
                        setMobileShowDetail(false);
                      }
                    }}
                    className="apple-icon-btn hover:!text-red-500"
                    title="删除"
                    aria-label="删除单词卡"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Offline Dictionary / Phrase Meaning */}
              <div className="rounded-2xl bg-[#F5F5F7] p-4 space-y-3">
                <div className="flex items-center justify-between text-[12px] text-[#6e6e73]">
                  <span className="font-medium">
                    {isPhraseEntry(activeCard) && !activeDict?.found ? "词组释义" : "词典释义"}
                  </span>
                  {dictLoading && (
                    <span className="inline-flex items-center gap-1 text-[#98989f]">
                      <Loader2 className="w-3 h-3 animate-spin" /> 查询中
                    </span>
                  )}
                </div>

                {activeDict?.found ? (
                  <div className="space-y-3 text-[13.5px]">
                    {activeDict.chineseMeanings && activeDict.chineseMeanings.length > 0 && (
                      <div className="space-y-1">
                        {activeDict.chineseMeanings.map((line, i) => (
                          <div key={i} className="text-[#1d1d1f] font-medium leading-relaxed">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}

                    {activeDict.englishDefinitions && activeDict.englishDefinitions.length > 0 && (
                      <div className="space-y-1 pt-2.5 border-t border-black/[0.06]">
                        <div className="text-[11px] text-[#86868b]">英文释义</div>
                        {activeDict.englishDefinitions.slice(0, 6).map((d, i) => (
                          <div key={i} className="text-[12.5px] text-[#5e5e63] leading-relaxed">
                            • {d}
                          </div>
                        ))}
                      </div>
                    )}

                    {activeDict.senses.some((s) => s.examples.length > 0) && (
                      <div className="space-y-2 pt-2.5 border-t border-black/[0.06]">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#86868b]">义项与例句</span>
                          {activeDict.senses.length > 2 && (
                            <button
                              onClick={() => setShowAllSenses((v) => !v)}
                              className="text-[11.5px] text-[#0071E3] hover:underline inline-flex items-center gap-0.5"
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
                        {(showAllSenses ? activeDict.senses : activeDict.senses.slice(0, 2)).map(
                          (s, sIdx) => (
                            <div key={sIdx} className="space-y-1 text-[12px]">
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
                  </div>
                ) : isPhraseEntry(activeCard) && activeCard.meaning ? (
                  <p className="text-[13.5px] font-medium text-[#1d1d1f] leading-relaxed">
                    {activeCard.meaning}
                  </p>
                ) : (
                  <p className="text-[12.5px] text-[#6e6e73]">
                    {dictLoading ? "正在查词典…" : "离线词典暂未收录，可参考下方释义。"}
                  </p>
                )}
              </div>

              {activeCard.collocations && activeCard.collocations.length > 0 && (
                <div>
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

              {/* Local-edit inputs saved on blur */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-black/[0.06]">
                <div>
                  <div className="text-[11.5px] text-[#86868b] mb-1">闪卡释义（失焦保存）</div>
                  <input
                    key={`m-${activeCard.id}`}
                    defaultValue={activeCard.meaning}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== activeCard.meaning) {
                        onUpdateVocab(activeCard.id, { meaning: v });
                      } else if (!v) {
                        e.target.value = activeCard.meaning;
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                    className="apple-input"
                  />
                </div>
                <div>
                  <div className="text-[11.5px] text-[#86868b] mb-1">我的备注（失焦保存）</div>
                  <input
                    key={`n-${activeCard.id}`}
                    defaultValue={activeCard.personalNote || ""}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v !== (activeCard.personalNote || "")) {
                        onUpdateVocab(activeCard.id, { personalNote: v || undefined });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                    placeholder="记一下易混点或场景…"
                    className="apple-input"
                  />
                </div>
              </div>
            </div>

            {/* Context occurrences */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold text-[#1d1d1f]">
                  原文语境（{occurrences.length}）
                </h3>
              </div>

              {occurrences.map((occ) => {
                const doc = docMap.get(occ.documentId);
                const isExplaining = explainingOccId === occ.id;
                const occErr = explainError?.occId === occ.id ? explainError : null;

                return (
                  <div key={occ.id} className="apple-surface p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[12px] text-[#86868b] truncate">
                        {doc ? doc.title : "文章已删除"} · 第 {occ.paragraphIndex + 1} 段
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => handleExplainOccurrence(occ)}
                          disabled={isExplaining}
                          className="apple-btn !py-1 !px-3 !text-[12px]"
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
                            className="apple-btn !py-1 !px-3 !text-[12px] !text-[#0071E3]"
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
                <div className="apple-surface p-6 text-center text-[12.5px] text-[#98989f]">
                  暂无关联原文位置。阅读时点选该词并加入生词即可自动记录原句。
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="h-full flex items-center justify-center p-8 text-center text-[13.5px] text-[#86868b]">
            {query || statusFilter !== "all" || activeBandFilter
              ? "当前筛选条件下没有单词。可切换或清除筛选查看其他词卡。"
              : "在左侧选择一个单词查看详情。"}
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}
