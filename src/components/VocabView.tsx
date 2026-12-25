"use client";

import React, { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Search,
  Volume2,
  MapPin,
  Bookmark,
  ArrowUpRight,
  RotateCcw,
  Trash2,
  BookMarked,
  Sparkles,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { LocalDictResult } from "@/lib/local-dictionary";
import type { AISettings, DocumentItem, HighlightItem, VocabCard } from "@/lib/types";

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
        className="bg-amber-200/80 text-stone-950 font-semibold px-1 rounded border-b-2 border-amber-500"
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
}: VocabViewProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "new" | "learning" | "mastered" | "bookmarked"
  >("all");
  const [dictCache, setDictCache] = useState<Record<string, LocalDictResult>>({});
  const [dictLoading, setDictLoading] = useState(false);
  const [showAllSenses, setShowAllSenses] = useState(false);
  const [explainingOccId, setExplainingOccId] = useState<string | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  const filtered = useMemo(() => {
    return vocabCards.filter((v) => {
      if (statusFilter === "bookmarked" && !v.bookmarked) return false;
      if (statusFilter !== "all" && statusFilter !== "bookmarked" && v.status !== statusFilter)
        return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return v.word.toLowerCase().includes(q) || v.meaning.toLowerCase().includes(q);
    });
  }, [vocabCards, statusFilter, query]);

  const activeCard =
    vocabCards.find((v) => v.lemma === selectedLemma) || filtered[0] || vocabCards[0] || null;

  // Auto-fetch full built-in offline dictionary entry whenever active word changes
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
        if (!cancelled) {
          setDictCache((prev) => ({ ...prev, [key]: data }));
        }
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
    return highlights.filter(
      (h) =>
        h.type === "word" &&
        (h.lemma?.toLowerCase() === activeCard.lemma.toLowerCase() ||
          h.selectedText.toLowerCase() === activeCard.word.toLowerCase())
    );
  }, [activeCard, highlights]);

  const handleExplainOccurrence = async (occ: HighlightItem) => {
    if (explainingOccId) return;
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
        setExplainError(data.error || "生成深度解释失败，请检查 AI 设置");
      }
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : "网络请求失败");
    } finally {
      setExplainingOccId(null);
    }
  };

  return (
    <div className="flex-1 flex h-screen overflow-hidden">
      {/* Left List */}
      <div className="w-80 lg:w-96 shrink-0 border-r border-stone-200 bg-white flex flex-col">
        <div className="p-4 border-b border-stone-100 space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold text-stone-900">单词本 ({vocabCards.length})</h1>
            <button
              onClick={onGoToReview}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800"
            >
              <RotateCcw className="w-3.5 h-3.5" /> 去复习
            </button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索单词或中文释义..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["all", "全部"],
                ["new", "新词"],
                ["learning", "复习中"],
                ["mastered", "已掌握"],
                ["bookmarked", "收藏"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setStatusFilter(k)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium ${
                  statusFilter === k ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
          {filtered.map((card) => {
            const occCount = highlights.filter(
              (h) => h.type === "word" && h.lemma?.toLowerCase() === card.lemma.toLowerCase()
            ).length;
            const isSelected = activeCard?.id === card.id;

            return (
              <button
                key={card.id}
                onClick={() => onSelectLemma(card.lemma)}
                className={`w-full text-left px-4 py-3.5 transition-colors ${
                  isSelected ? "bg-amber-50/80" : "hover:bg-stone-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-stone-900">{card.word}</span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-stone-100 text-stone-600">
                    {occCount} 处原文
                  </span>
                </div>
                <p className="text-xs text-stone-500 mt-1 line-clamp-1">{card.meaning}</p>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="p-8 text-center text-xs text-stone-400">
              暂无匹配的单词卡。去「沉浸精读」里单击单词即可一键建卡。
            </div>
          )}
        </div>
      </div>

      {/* Right Detail: Full Authoritative Dictionary Entry + Per-Context AI Explanations */}
      <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8">
        {activeCard ? (
          <div className="max-w-3xl mx-auto space-y-6 pb-16">
            {/* Word Header + Full Dictionary Card */}
            <div className="bg-white rounded-2xl border border-stone-200 p-6 space-y-5">
              {/* Top Row */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2 className="text-3xl font-bold text-stone-950">{activeCard.word}</h2>
                    <button
                      onClick={() => speak(activeCard.word)}
                      className="p-2 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors"
                      title="发音"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <a
                      href={`dict://${encodeURIComponent(activeCard.word)}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs"
                      title="在系统「词典.app」中打开"
                    >
                      词典 App <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {/* Phonetics + Pos + Review Count */}
                  <div className="flex flex-wrap items-center gap-2.5 mt-2 text-xs text-stone-500">
                    {(activeDict?.posSummary || activeCard.pos) && (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-medium">
                        {activeDict?.posSummary || activeCard.pos}
                      </span>
                    )}
                    {activeDict?.brPhonetic && <span>英 {activeDict.brPhonetic}</span>}
                    {activeDict?.amPhonetic && <span>美 {activeDict.amPhonetic}</span>}
                    {!activeDict?.brPhonetic && !activeDict?.amPhonetic && activeCard.phonetic && (
                      <span>{activeCard.phonetic}</span>
                    )}
                    <span className="text-stone-400">· 复习 {activeCard.reviewCount} 次</span>
                  </div>

                  {/* Oxford 3000 / Collins Stars / Exam Badges */}
                  {activeDict &&
                    (activeDict.oxford3000 ||
                      (activeDict.collinsStars || 0) > 0 ||
                      (activeDict.examTags && activeDict.examTags.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                        {activeDict.oxford3000 && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold">
                            牛津3000
                          </span>
                        )}
                        {(activeDict.collinsStars || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
                            柯林斯 {"★".repeat(activeDict.collinsStars || 0)}
                          </span>
                        )}
                        {activeDict.examTags?.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[11px] font-medium"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() =>
                      onUpdateVocab(activeCard.id, { bookmarked: !activeCard.bookmarked })
                    }
                    className={`p-2 rounded-xl border ${
                      activeCard.bookmarked
                        ? "bg-amber-50 border-amber-300 text-amber-600"
                        : "bg-white border-stone-200 text-stone-400"
                    }`}
                  >
                    <Bookmark
                      className="w-4 h-4"
                      fill={activeCard.bookmarked ? "currentColor" : "none"}
                    />
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`确定删除单词卡「${activeCard.word}」吗？`)) {
                        onDeleteVocab(activeCard.id);
                      }
                    }}
                    className="p-2 rounded-xl border border-stone-200 text-stone-400 hover:text-red-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Full Built-in Authoritative Dictionary Panel */}
              <div className="rounded-xl bg-stone-50/90 border border-stone-200/70 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-800 flex items-center gap-1.5">
                    <BookMarked className="w-3.5 h-3.5" />
                    词典详细释义
                    {activeDict?.sourceLabel && (
                      <span className="text-[11px] font-normal text-stone-400">
                        · {activeDict.sourceLabel}
                      </span>
                    )}
                  </span>
                  {dictLoading && (
                    <span className="inline-flex items-center gap-1 text-stone-400">
                      <Loader2 className="w-3 h-3 animate-spin" /> 加载词典...
                    </span>
                  )}
                </div>

                {activeDict?.found ? (
                  <div className="space-y-3 text-sm">
                    {/* Concise Chinese Meanings */}
                    {activeDict.chineseMeanings && activeDict.chineseMeanings.length > 0 && (
                      <div className="space-y-1">
                        {activeDict.chineseMeanings.map((line, i) => (
                          <div key={i} className="text-stone-900 font-medium leading-relaxed">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* English-to-English Definitions */}
                    {activeDict.englishDefinitions && activeDict.englishDefinitions.length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-stone-200/70">
                        <div className="text-[11px] font-semibold text-stone-400">英英原版释义</div>
                        {activeDict.englishDefinitions.map((d, i) => (
                          <div key={i} className="text-xs text-stone-600 leading-relaxed">
                            • {d}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Bilingual Examples / Numbered Oxford Senses */}
                    {activeDict.senses.some((s) => s.examples.length > 0) && (
                      <div className="space-y-2 pt-2 border-t border-stone-200/70">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-stone-400">
                            详细义项与权威双语例句
                          </span>
                          {activeDict.senses.length > 2 && (
                            <button
                              onClick={() => setShowAllSenses((v) => !v)}
                              className="text-[11px] text-emerald-700 hover:underline inline-flex items-center gap-0.5"
                            >
                              {showAllSenses
                                ? "收起更多义项"
                                : `展开全部 ${activeDict.senses.length} 条义项`}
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
                            <div key={sIdx} className="space-y-1 text-xs">
                              <div className="text-stone-800 leading-relaxed">
                                <span className="font-semibold text-emerald-700 mr-1.5">
                                  {s.marker}
                                </span>
                                {s.definition}
                              </div>
                              {s.examples.map((ex, exIdx) => (
                                <div
                                  key={exIdx}
                                  className="pl-3.5 text-stone-500 leading-relaxed border-l-2 border-stone-300/70"
                                >
                                  ▸ {ex}
                                </div>
                              ))}
                            </div>
                          )
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-stone-500">
                    {dictLoading ? "正在检索本地词典..." : "词典暂未收录该词，可参考下方你的记忆释义与上下文解析。"}
                  </p>
                )}
              </div>

              {/* Collocations */}
              {activeCard.collocations && activeCard.collocations.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-stone-400 mb-1.5">常见搭配</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeCard.collocations.map((c) => (
                      <span
                        key={c}
                        className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-900 text-xs"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* User Quick Summary & Personal Note */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-stone-100">
                <div>
                  <div className="text-xs font-medium text-stone-400 mb-1">精简记忆释义（用于闪卡复习）</div>
                  <input
                    value={activeCard.meaning}
                    onChange={(e) => onUpdateVocab(activeCard.id, { meaning: e.target.value })}
                    className="w-full text-xs text-stone-800 bg-white rounded-xl px-3 py-2 border border-stone-200 focus:outline-none focus:ring-2 focus:ring-stone-300"
                  />
                </div>
                <div>
                  <div className="text-xs font-medium text-stone-400 mb-1">我的个人标注</div>
                  <input
                    value={activeCard.personalNote || ""}
                    onChange={(e) => onUpdateVocab(activeCard.id, { personalNote: e.target.value })}
                    placeholder="记下你的联想、场景或容易混淆的词..."
                    className="w-full text-xs text-stone-700 bg-white rounded-xl px-3 py-2 border border-stone-200 focus:outline-none focus:ring-2 focus:ring-stone-300"
                  />
                </div>
              </div>
            </div>

            {/* Cross-Article Context Occurrences WITH Per-Context Deep AI Explanations */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-amber-500" />
                  我曾经读到过这个词的地方 ({occurrences.length} 处)
                </h3>
                <span className="text-xs text-stone-400">
                  保留当时原句与基于上下文的 AI 深度解释，点击直接跳回原文
                </span>
              </div>

              <div className="space-y-3.5">
                {explainError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {explainError}
                  </div>
                )}
                {occurrences.map((occ) => {
                  const doc = docMap.get(occ.documentId);
                  const isExplaining = explainingOccId === occ.id;

                  return (
                    <div
                      key={occ.id}
                      className="bg-white rounded-2xl border border-stone-200 p-5 hover:border-amber-300 transition-colors space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-medium text-stone-500 truncate">
                          《{doc?.title || "已删除文档"}》 · 第 {occ.paragraphIndex + 1} 段
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleExplainOccurrence(occ)}
                            disabled={isExplaining}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-50 hover:text-amber-900 text-stone-700 text-xs font-medium transition-colors disabled:opacity-50"
                            title="用「去行话 + 类比 + 场景」深度解释该词在当前原句中的含义"
                          >
                            {isExplaining ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                            )}
                            {occ.explainNote ? "刷新上下文解释" : "AI 深度解释该语境"}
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
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-amber-500 text-white text-xs font-medium hover:bg-amber-600 transition-colors"
                            >
                              跳回原文 <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Highlighted Original Context Sentence */}
                      <p className="font-serif-reading text-[15px] text-stone-900 leading-relaxed bg-[#f9f5eb] border border-[#ece4d2] p-3.5 rounded-xl">
                        {renderSentenceWithTargetHighlight(occ.contextSentence, occ.selectedText)}
                      </p>

                      {/* Context-Specific Phrase + Translation + Deep AI Explanation */}
                      <div className="space-y-2 text-xs">
                        {occ.phrase && (
                          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-900">
                            <span className="font-semibold">当时短语：{occ.phrase}</span>
                            {occ.phraseMeaning && <span>— {occ.phraseMeaning}</span>}
                          </div>
                        )}

                        {occ.translation && (
                          <div className="text-stone-700 leading-relaxed">
                            <span className="font-semibold text-stone-900">当时语境释义：</span>
                            {occ.translation}
                          </div>
                        )}

                        {occ.grammarNote && (
                          <div className="p-3 rounded-xl bg-stone-50 border border-stone-100 text-stone-700 leading-relaxed">
                            <span className="font-semibold text-stone-900">上下文用法解析：</span>
                            {occ.grammarNote}
                          </div>
                        )}

                        {occ.explainNote && (
                          <div className="p-3.5 rounded-xl bg-amber-50/55 border border-amber-200/70 space-y-1">
                            <div className="text-[11px] font-semibold text-amber-900 flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-amber-600" />
                              AI 深度语境解释（Explain · 去行话 / 类比 / 场景）
                            </div>
                            <div className="ai-markdown text-xs">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {occ.explainNote}
                              </ReactMarkdown>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {occurrences.length === 0 && (
                  <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-400">
                    暂未关联原文位置。在精读文章时单击生词并保存即可自动记录原文语境。
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="h-full flex items-center justify-center text-sm text-stone-400">
            选择一个单词卡查看完整词典详情与历史阅读语境
          </div>
        )}
      </div>
    </div>
  );
}
