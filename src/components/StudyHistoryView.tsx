"use client";

import React, { useDeferredValue, useMemo, useState } from "react";
import {
  Search,
  Volume2,
  ArrowUpRight,
  Trash2,
  Check,
  History,
  Sparkles,
  Plus,
  X,
  Download,
  Copy,
} from "lucide-react";
import { findFrequentUnsavedLookups } from "@/lib/knowledge-links";
import { downloadTextFile, exportLookupHistoryMarkdown } from "@/lib/knowledge-export";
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
  onOpenVocab?: (word?: string) => void;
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
  return `${hours} 小时 ${rem > 0 ? `${rem} 分` : ""}`;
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
  onOpenVocab,
}: StudyHistoryViewProps) {
  const [subTab, setSubTab] = useState<"lookups" | "reading">("lookups");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "word" | "sentence" | "frequent">("all");
  const [toast, setToast] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const frequentUnsaved = useMemo(
    () => findFrequentUnsavedLookups(lookupHistory, vocabCards, 2, 8),
    [lookupHistory, vocabCards]
  );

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

  const deferredQuery = useDeferredValue(query);
  const filteredLookups = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return lookupHistory.filter((item) => {
      const key = (item.lemma || item.selectedText).toLowerCase();
      const freq = lookupFreqMap.get(key) || 1;
      if (filter === "word" && item.mode !== "word") return false;
      if (filter === "sentence" && item.mode !== "sentence") return false;
      if (filter === "frequent" && freq < 2) return false;
      if (!q) return true;
      return (
        item.selectedText.toLowerCase().includes(q) ||
        (item.translation || "").toLowerCase().includes(q) ||
        (item.grammarNote || "").toLowerCase().includes(q) ||
        item.contextSentence.toLowerCase().includes(q)
      );
    });
  }, [lookupHistory, filter, deferredQuery, lookupFreqMap]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full relative">
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="apple-toast fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 flex items-center gap-2"
        >
          <Check className="w-3.5 h-3.5 text-[#64D2FF]" />
          {toast}
        </div>
      )}

      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">记录</h1>
            <p className="text-[13px] text-[#6e6e73] mt-1">查词历史与阅读进度</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {subTab === "lookups" && filteredLookups.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(
                    `lexitrace-lookups-${new Date().toISOString().slice(0, 10)}.md`,
                    exportLookupHistoryMarkdown(filteredLookups, documents)
                  );
                  showToast(`已导出 ${filteredLookups.length} 条查词记录`);
                }}
                className="apple-btn"
                title="导出当前查词记录为 Obsidian Markdown"
              >
                <Download className="w-3.5 h-3.5" /> 导出记录
              </button>
            )}
            <div className="apple-segmented">
              <button type="button" data-active={subTab === "lookups"} onClick={() => setSubTab("lookups")} className="tabular-nums">
                查词（{lookupHistory.length}）
              </button>
              <button type="button" data-active={subTab === "reading"} onClick={() => setSubTab("reading")} className="tabular-nums">
                阅读（{readingList.length}）
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="apple-surface p-4">
            <div className="text-[12px] text-[#86868b]">查词次数</div>
            <div className="text-[24px] font-semibold tracking-tight text-[#1d1d1f] mt-1 tabular-nums">
              {lookupHistory.length}
            </div>
          </div>
          <div className="apple-surface p-4">
            <div className="text-[12px] text-[#86868b]">重复查过 ≥2 次</div>
            <div className="text-[24px] font-semibold tracking-tight text-[#1d1d1f] mt-1 tabular-nums">
              {frequentWordsCount}
            </div>
          </div>
          <div className="apple-surface p-4">
            <div className="text-[12px] text-[#86868b]">阅读时长</div>
            <div className="text-[20px] font-semibold tracking-tight text-[#1d1d1f] mt-1.5 tabular-nums">
              {formatDuration(totalReadingSeconds)}
            </div>
          </div>
          <div className="apple-surface p-4">
            <div className="text-[12px] text-[#86868b]">读过文章</div>
            <div className="text-[24px] font-semibold tracking-tight text-[#1d1d1f] mt-1 tabular-nums">
              {readingList.length}
            </div>
          </div>
        </div>

        {subTab === "lookups" && (
          <div className="space-y-4">
            {frequentUnsaved.length > 0 && (
              <div className="apple-surface p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#1d1d1f] shrink-0" />
                    <span className="text-[13.5px] font-semibold text-[#1d1d1f]">
                      高频漏网生词（反复查过 ≥2 次但尚未收入词本）
                    </span>
                  </div>
                  {frequentUnsaved.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        for (const entry of frequentUnsaved) {
                          onPromoteWord(entry.latest);
                        }
                        showToast(`已一键收入 ${frequentUnsaved.length} 个高频生词`);
                      }}
                      className="apple-btn-primary !py-1 !px-3 !text-[12px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      一键全部收入（{frequentUnsaved.length} 词）
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {frequentUnsaved.map((entry) => (
                    <button
                      key={entry.lemma}
                      type="button"
                      onClick={() => {
                        onPromoteWord(entry.latest);
                        showToast(`已将「${entry.latest.selectedText}」收入单词本`);
                      }}
                      title={entry.latest.translation || "点击加入单词本"}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-[#0071E3]/[0.08] border border-black/[0.08] hover:border-[#0071E3]/30 text-[12.5px] text-[#1d1d1f] transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
                    >
                      <span className="font-serif-reading font-medium text-[13.5px]">{entry.latest.selectedText}</span>
                      <span className="text-[11px] text-[#86868b] tabular-nums">
                        ×{entry.count}
                      </span>
                      <Plus className="w-3.5 h-3.5 text-[#0071E3]" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-1 min-w-[200px] max-w-lg">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && query) {
                        e.preventDefault();
                        setQuery("");
                      }
                    }}
                    placeholder="搜索查过的词、释义或原句…"
                    aria-label="搜索查词记录"
                    className="apple-input !pl-9 !pr-8 !py-1.5 !rounded-full !bg-white"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="清空搜索"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.06] transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {(query.trim() || filter !== "all") && (
                  <span role="status" aria-live="polite" className="inline-flex items-center gap-2 text-[11.5px] text-[#86868b] tabular-nums shrink-0">
                    <span
                      aria-hidden="true"
                      className="inline-block w-10 h-1 rounded-full bg-black/[0.08] overflow-hidden align-middle"
                    >
                      <span
                        className="block h-full w-full bg-[#1d1d1f]/60 origin-left transition-transform duration-200"
                        style={{
                          transform: `scaleX(${
                            lookupHistory.length > 0
                              ? Math.max(0.04, Math.min(1, filteredLookups.length / lookupHistory.length))
                              : 0
                          })`,
                        }}
                      />
                    </span>
                    {filteredLookups.length} / {lookupHistory.length} 条
                  </span>
                )}
              </div>
              <div className="apple-segmented">
                {(
                  [
                    ["all", "全部"],
                    ["word", "单词"],
                    ["sentence", "句子"],
                    ["frequent", "常查"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    data-active={filter === k}
                    onClick={() => setFilter(k)}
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
                  <article key={item.id} className="apple-surface p-5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                        <span className="font-serif-reading font-semibold text-[17px] text-[#1d1d1f] break-words">
                          {item.selectedText}
                        </span>
                        {item.pos && (
                          <span className="font-serif-reading italic text-[12.5px] text-[#6e6e73]">{item.pos}</span>
                        )}
                        {item.phonetic && (
                          <span className="text-[12px] text-[#86868b]">{item.phonetic}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => speak(item.selectedText)}
                          className="apple-icon-btn !w-7 !h-7"
                          title="朗读"
                          aria-label="朗读"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(item.selectedText);
                              setCopiedId(item.id);
                              setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1400);
                            } catch {}
                          }}
                          className="apple-icon-btn !w-7 !h-7"
                          title="复制词条"
                          aria-label="复制词条"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <span className="text-[11px] text-[#98989f] tabular-nums">
                          {item.mode === "sentence"
                            ? "句子"
                            : item.source === "dict"
                            ? "词典"
                            : "语境"}
                          {freq >= 2 ? ` · 查过 ${freq} 次` : ""}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap text-[12px]">
                        <span className="text-[11px] text-[#98989f] mr-1 tabular-nums">
                          {formatTime(item.createdAt)}
                        </span>
                        {item.mode === "word" ? (
                          alreadyInVocab ? (
                            <button
                              type="button"
                              onClick={() => onOpenVocab?.(item.lemma || item.selectedText)}
                              className="apple-pill-tag !py-1 hover:bg-[#0071E3]/10 hover:text-[#0071E3] transition-colors"
                              title={onOpenVocab ? "已在单词本，点击直达词卡" : "已在单词本"}
                            >
                              <Check className="w-3 h-3 text-[#0071E3]" /> 已收藏
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onPromoteWord(item);
                                showToast("已加入单词本");
                              }}
                              className="apple-btn !py-1 !px-3 !text-[12px]"
                            >
                              加入单词
                            </button>
                          )
                        ) : alreadyInSentences ? (
                          <span className="apple-pill-tag !py-1">
                            <Check className="w-3 h-3 text-[#0071E3]" /> 已收藏
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onPromoteSentence(item);
                              showToast("已收藏句子");
                            }}
                            className="apple-btn !py-1 !px-3 !text-[12px]"
                          >
                            收藏句子
                          </button>
                        )}
                        {doc && (
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToSource(
                                item.documentId,
                                item.paragraphIndex,
                                "",
                                item.selectedText
                              )
                            }
                            className="apple-btn !py-1 !px-3 !text-[12px] !text-[#0071E3]"
                          >
                            原文 <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteLookup(item.id)}
                          className="apple-icon-btn !w-7 !h-7 hover:!text-[#D70015] active:scale-[0.95]"
                          title="删除记录"
                          aria-label="删除记录"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {item.translation && (
                      <div className="text-[14px] text-[#1d1d1f] leading-relaxed whitespace-pre-line">
                        {item.translation}
                      </div>
                    )}
                    {item.grammarNote && (
                      <div className="text-[12.5px] text-[#5e5e63] bg-[#F5F5F7] p-3 rounded-xl leading-relaxed">
                        {item.grammarNote}
                      </div>
                    )}

                    <div className="pt-2 border-t border-black/[0.05] text-[12px] text-[#86868b] space-y-1">
                      <p className="font-serif-reading text-[13.5px] text-[#5e5e63] leading-relaxed">
                        {item.contextSentence}
                      </p>
                      <div className="text-[11px] text-[#98989f]">
                        {doc ? doc.title : "文章已删除"} · 第 {item.paragraphIndex + 1} 段
                      </div>
                    </div>
                  </article>
                );
              })}

              {filteredLookups.length === 0 && (
                <div className="apple-surface p-12 text-center space-y-2">
                  <History className="w-6 h-6 text-[#c7c7cc] mx-auto" />
                  <p className="text-[13.5px] text-[#86868b]">
                    {lookupHistory.length === 0 ? "还没有查词记录" : "没有匹配的记录"}
                  </p>
                  {lookupHistory.length === 0 && (
                    <p className="text-[12px] text-[#98989f]">在阅读中点选单词即可离线查词。</p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === "reading" && (
          <div className="space-y-3">
            {readingList.map((prog) => {
              const doc = docMap.get(prog.documentId);
              if (!doc) return null;
              return (
                <div
                  key={prog.documentId}
                  className="apple-surface p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="flex-1 min-w-[220px] space-y-2.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 text-[11.5px] text-[#86868b] tabular-nums">
                      <span>最近 {formatTime(prog.lastReadAt)}</span>
                      <span>·</span>
                      <span>{formatDuration(prog.totalReadingSeconds)}</span>
                      <span>·</span>
                      <span>打开 {prog.openCount} 次</span>
                    </div>
                    <h3 className="font-semibold text-[15px] text-[#1d1d1f]">{doc.title}</h3>
                    <div className="flex items-center gap-3 max-w-md">
                      <div className="flex-1 h-1.5 bg-black/[0.06] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#1d1d1f] rounded-full"
                          style={{ width: `${Math.max(2, prog.progressPercent)}%` }}
                        />
                      </div>
                      <span className="text-[12px] text-[#6e6e73] tabular-nums shrink-0">
                        {prog.progressPercent}%
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onJumpToSource(
                        doc.id,
                        prog.lastParagraphIndex,
                        "",
                        ""
                      )
                    }
                    className="apple-btn-primary shrink-0"
                  >
                    继续阅读 <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

            {readingList.length === 0 && (
              <div className="apple-surface p-12 text-center text-[13.5px] text-[#86868b]">
                滚动阅读文章后，进度会自动记录在这里。
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
