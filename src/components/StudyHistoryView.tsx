"use client";

import React, { useMemo, useState } from "react";
import {
  Search,
  Volume2,
  ArrowUpRight,
  BookA,
  Quote,
  Clock,
  Flame,
  BookOpen,
  Trash2,
  Check,
  History,
} from "lucide-react";
import type {
  DocumentItem,
  HighlightItem,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

interface StudyHistoryViewProps {
  documents: DocumentItem[];
  lookupHistory: LookupHistoryItem[];
  readingProgress: Record<string, ReadingProgress>;
  vocabCards: VocabCard[];
  highlights: HighlightItem[];
  onPromoteWord: (item: LookupHistoryItem) => void;
  onPromoteSentence: (item: LookupHistoryItem) => void;
  onDeleteLookup: (id: string) => void;
  onJumpToSource: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
}

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  window.speechSynthesis.speak(u);
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hours} 小时 ${rem} 分钟`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function StudyHistoryView({
  documents,
  lookupHistory,
  readingProgress,
  vocabCards,
  highlights,
  onPromoteWord,
  onPromoteSentence,
  onDeleteLookup,
  onJumpToSource,
}: StudyHistoryViewProps) {
  const [subTab, setSubTab] = useState<"lookups" | "reading">("lookups");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "word" | "sentence" | "frequent">("all");
  const [toast, setToast] = useState<string | null>(null);

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const vocabLemmas = useMemo(
    () => new Set(vocabCards.map((v) => v.lemma.toLowerCase())),
    [vocabCards]
  );
  const savedSentenceTexts = useMemo(
    () =>
      new Set(
        highlights
          .filter((h) => h.type === "sentence")
          .map((h) => h.selectedText.trim().toLowerCase())
      ),
    [highlights]
  );

  // Count how many times each word/phrase was looked up
  const lookupFreqMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of lookupHistory) {
      const key = (item.lemma || item.selectedText).toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [lookupHistory]);

  const frequentWordsCount = useMemo(() => {
    let c = 0;
    for (const count of lookupFreqMap.values()) {
      if (count >= 2) c++;
    }
    return c;
  }, [lookupFreqMap]);

  const totalReadingSeconds = useMemo(
    () =>
      Object.values(readingProgress).reduce((sum, p) => sum + (p.totalReadingSeconds || 0), 0),
    [readingProgress]
  );

  const readingList = useMemo(() => {
    return Object.values(readingProgress)
      .filter((p) => docMap.has(p.documentId))
      .sort((a, b) => new Date(b.lastReadAt).getTime() - new Date(a.lastReadAt).getTime());
  }, [readingProgress, docMap]);

  const filteredLookups = useMemo(() => {
    return lookupHistory.filter((item) => {
      const key = (item.lemma || item.selectedText).toLowerCase();
      const freq = lookupFreqMap.get(key) || 1;
      if (filter === "word" && item.mode !== "word") return false;
      if (filter === "sentence" && item.mode !== "sentence") return false;
      if (filter === "frequent" && freq < 2) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        item.selectedText.toLowerCase().includes(q) ||
        item.translation.toLowerCase().includes(q) ||
        (item.grammarNote || "").toLowerCase().includes(q) ||
        item.contextSentence.toLowerCase().includes(q)
      );
    });
  }, [lookupHistory, filter, query, lookupFreqMap]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8 relative">
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-stone-900 text-white text-xs px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {toast}
        </div>
      )}

      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-stone-900 flex items-center gap-2">
              <History className="w-6 h-6 text-amber-500" />
              学习记录与查词历史
            </h1>
            <p className="text-sm text-stone-500 mt-1">
              每次 AI 查词、长难句翻译结果与阅读进度都会自动留痕，支持随时回溯原文或一键转正式词卡
            </p>
          </div>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500 flex items-center gap-1">
              <Search className="w-3.5 h-3.5 text-amber-500" /> 查词 / 查句记录
            </div>
            <div className="text-2xl font-bold text-stone-900 mt-1">{lookupHistory.length}</div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500 flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-orange-500" /> 重复查过 (≥2次)
            </div>
            <div className="text-2xl font-bold text-orange-600 mt-1">{frequentWordsCount}</div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-sky-500" /> 累计阅读时长
            </div>
            <div className="text-2xl font-bold text-stone-900 mt-1">
              {formatDuration(totalReadingSeconds)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 p-4">
            <div className="text-xs text-stone-500 flex items-center gap-1">
              <BookOpen className="w-3.5 h-3.5 text-emerald-600" /> 阅读过的文章
            </div>
            <div className="text-2xl font-bold text-stone-900 mt-1">{readingList.length}</div>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex items-center gap-6 border-b border-stone-200">
          <button
            onClick={() => setSubTab("lookups")}
            className={`pb-3 text-sm font-medium relative transition-colors ${
              subTab === "lookups" ? "text-stone-950 font-semibold" : "text-stone-400 hover:text-stone-700"
            }`}
          >
            AI 查词与翻译历史 ({lookupHistory.length})
            {subTab === "lookups" && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-amber-400 rounded-full" />
            )}
          </button>
          <button
            onClick={() => setSubTab("reading")}
            className={`pb-3 text-sm font-medium relative transition-colors ${
              subTab === "reading" ? "text-stone-950 font-semibold" : "text-stone-400 hover:text-stone-700"
            }`}
          >
            阅读进度与足迹 ({readingList.length})
            {subTab === "reading" && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-amber-400 rounded-full" />
            )}
          </button>
        </div>

        {/* Tab 1: Lookup History */}
        {subTab === "lookups" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索查过的单词、AI 译文或原句..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-stone-300"
                />
              </div>
              <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-stone-200">
                {(
                  [
                    ["all", "全部"],
                    ["word", "查单词"],
                    ["sentence", "查长难句"],
                    ["frequent", "高频遗忘 (≥2次)"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setFilter(k)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium ${
                      filter === k ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {filteredLookups.map((item) => {
                const doc = docMap.get(item.documentId);
                const key = (item.lemma || item.selectedText).toLowerCase();
                const freq = lookupFreqMap.get(key) || 1;
                const alreadyInVocab =
                  item.mode === "word" &&
                  vocabLemmas.has((item.lemma || item.selectedText).toLowerCase());
                const alreadyInSentences =
                  item.mode === "sentence" &&
                  savedSentenceTexts.has(item.selectedText.trim().toLowerCase());

                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2.5 hover:border-stone-300 transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            item.mode === "word"
                              ? item.source === "dict"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                                : "bg-amber-100 text-amber-800"
                              : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {item.mode === "word"
                            ? item.source === "dict"
                              ? "离线词典"
                              : "AI 语境"
                            : "查长难句"}
                        </span>
                        <span className="font-bold text-base text-stone-950">
                          {item.selectedText}
                        </span>
                        {item.pos && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                            {item.pos}
                          </span>
                        )}
                        {item.phonetic && (
                          <span className="text-xs text-stone-400">{item.phonetic}</span>
                        )}
                        <button
                          onClick={() => speak(item.selectedText)}
                          className="p-1 rounded hover:bg-stone-100 text-stone-500"
                          title="朗读发音"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        {freq >= 2 && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">
                            累计查过 {freq} 次
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-[11px] text-stone-400 mr-1">
                          {formatTime(item.createdAt)}
                        </span>
                        {item.mode === "word" ? (
                          <button
                            onClick={() => {
                              onPromoteWord(item);
                              showToast(`已将「${item.selectedText}」转入正式单词本并加上原文金线`);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium ${
                              alreadyInVocab
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300"
                            }`}
                          >
                            <BookA className="w-3.5 h-3.5" />
                            {alreadyInVocab ? "已在单词本（再加锚点）" : "转为单词卡"}
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              onPromoteSentence(item);
                              showToast("已转入长难句库并加上原文蓝线");
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium ${
                              alreadyInSentences
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200"
                            }`}
                          >
                            <Quote className="w-3.5 h-3.5" />
                            {alreadyInSentences ? "已在句子库" : "转为长难句"}
                          </button>
                        )}
                        {doc && (
                          <button
                            onClick={() =>
                              onJumpToSource(
                                item.documentId,
                                item.paragraphIndex,
                                "",
                                item.selectedText
                              )
                            }
                            className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800"
                          >
                            跳回原文 <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => onDeleteLookup(item.id)}
                          className="p-1.5 rounded-lg text-stone-300 hover:text-red-500"
                          title="删除此条记录"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Saved AI Translation & Explanation */}
                    <div className="text-sm text-stone-900 font-medium leading-relaxed">
                      {item.translation}
                    </div>
                    {item.grammarNote && (
                      <div className="text-xs text-stone-600 bg-stone-50 p-3 rounded-xl leading-relaxed">
                        {item.grammarNote}
                      </div>
                    )}
                    {item.collocations && item.collocations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {item.collocations.map((c) => (
                          <span
                            key={c}
                            className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 text-[11px]"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Context Sentence & Source */}
                    <div className="pt-2 border-t border-stone-100 text-xs text-stone-500 space-y-1">
                      <p className="font-serif-reading text-stone-700 leading-relaxed">
                        “{item.contextSentence}”
                      </p>
                      <div className="text-[11px] text-stone-400">
                        出自《{doc?.title || "已删除文档"}》 · 第 {item.paragraphIndex + 1} 段
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredLookups.length === 0 && (
                <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-12 text-center text-sm text-stone-400">
                  暂无查词记录。在「沉浸精读」中划选任意英文单词或句子点 **「AI 语境翻译」**，所有翻译结果都会自动保存在这里。
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Reading Footprints */}
        {subTab === "reading" && (
          <div className="space-y-3">
            {readingList.map((prog) => {
              const doc = docMap.get(prog.documentId);
              if (!doc) return null;
              const docLookups = lookupHistory.filter((l) => l.documentId === doc.id).length;

              return (
                <div
                  key={prog.documentId}
                  className="bg-white rounded-2xl border border-stone-200 p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="flex-1 min-w-[240px] space-y-2">
                    <div className="flex items-center gap-2 text-xs text-stone-400">
                      <span>最近阅读：{formatTime(prog.lastReadAt)}</span>
                      <span>·</span>
                      <span>累计阅读 {formatDuration(prog.totalReadingSeconds)}</span>
                      <span>·</span>
                      <span>打开 {prog.openCount} 次</span>
                      {docLookups > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-amber-700 font-medium">查词 {docLookups} 次</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-semibold text-base text-stone-900">{doc.title}</h3>
                    <div className="space-y-1 max-w-md">
                      <div className="flex items-center justify-between text-xs text-stone-500">
                        <span>
                          读到第 {prog.lastParagraphIndex + 1} / {doc.paragraphs.length} 段
                        </span>
                        <span className="font-medium text-stone-700">{prog.progressPercent}%</span>
                      </div>
                      <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-400 rounded-full"
                          style={{ width: `${Math.max(4, prog.progressPercent)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() =>
                      onJumpToSource(
                        doc.id,
                        prog.lastParagraphIndex,
                        "",
                        `上次读到的第 ${prog.lastParagraphIndex + 1} 段`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 shrink-0"
                  >
                    继续精读 <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

            {readingList.length === 0 && (
              <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-12 text-center text-sm text-stone-400">
                还没有阅读足迹。打开一篇文章滚动阅读后，进度和阅读时长会自动记录在这里。
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
