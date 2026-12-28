"use client";

import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUpRight, Search, Square, Volume2, Trash2, Quote, Copy, Check, Pencil, Sparkles, Download, FileText, Loader2, Eye, EyeOff, X } from "lucide-react";
import type { AISettings, DocumentItem, HighlightItem, VocabCard } from "@/lib/types";
import { MARK_COLORS, markColorLabel, markStyleLabel } from "@/lib/highlight-marks";
import { downloadTextFile, exportSentencesToMarkdown, exportSingleSentenceCardMarkdown } from "@/lib/knowledge-export";
import { findVocabInSentence } from "@/lib/knowledge-links";

import { useConfirm } from "./ConfirmDialog";
interface SentencesViewProps {
  highlights: HighlightItem[];
  documents: DocumentItem[];
  vocabCards?: VocabCard[];
  settings?: AISettings;
  onJumpToSource: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
  onOpenWord?: (lemma: string) => void;
  onOpenSettings?: () => void;
  onDeleteHighlight: (id: string) => void;
  onUpdateHighlight?: (id: string, patch: Partial<HighlightItem>) => void;
  onGoToLibrary?: () => void;
}



export function SentencesView({
  highlights,
  documents,
  vocabCards = [],
  settings,
  onJumpToSource,
  onOpenWord,
  onOpenSettings,
  onDeleteHighlight,
  onUpdateHighlight,
  onGoToLibrary,
}: SentencesViewProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "marks" | "saved">("all");
  const [recallMode, setRecallMode] = useState<"off" | "hide-en" | "hide-zh">("off");
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [notesOnly, setNotesOnly] = useState(false);
  const [unnotedOnly, setUnnotedOnly] = useState(false);
  const [longOnly, setLongOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"recent" | "longest" | "doc">("recent");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [docFilter, setDocFilter] = useState<string>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [expandedExplain, setExpandedExplain] = useState<Set<string>>(() => new Set());
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainError, setExplainError] = useState<{ id: string; message: string; aiMissing?: boolean } | null>(null);
  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const getDocMark = (h: HighlightItem) =>
    docMap.get(h.documentId)?.meta?.highlightMarks?.[h.id];

  const allSentenceItems = useMemo(
    () => highlights.filter((h) => h.type === "sentence"),
    [highlights]
  );
  const markTotal = useMemo(
    () => allSentenceItems.filter((h) => Boolean(getDocMark(h))).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allSentenceItems, docMap]
  );
  const savedTotal = allSentenceItems.length - markTotal;

  const sentenceDocs = useMemo(() => {
    const ids = new Set(allSentenceItems.map((h) => h.documentId));
    return documents.filter((d) => ids.has(d.id));
  }, [allSentenceItems, documents]);

  const toggleSpeak = (s: HighlightItem, rate = 0.94) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const key = rate < 0.8 ? `${s.id}:slow` : s.id;
    if (playingId === key) {
      setPlayingId(null);
      return;
    }
    const u = new SpeechSynthesisUtterance(s.selectedText);
    u.lang = "en-US";
    u.rate = rate;
    u.onend = () => setPlayingId((cur) => (cur === key ? null : cur));
    u.onerror = () => setPlayingId((cur) => (cur === key ? null : cur));
    setPlayingId(key);
    window.speechSynthesis.speak(u);
  };

  const countSentenceWords = (text: string) =>
    (text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).length;

  const notedCount = useMemo(
    () => allSentenceItems.filter((h) => Boolean(h.userNote?.trim())).length,
    [allSentenceItems]
  );

  const longSentenceCount = useMemo(
    () => allSentenceItems.filter((h) => countSentenceWords(h.selectedText) >= 20).length,
    [allSentenceItems]
  );

  const deferredQuery = useDeferredValue(query);
  const sentences = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return allSentenceItems
      .filter((h) => {
        if (docFilter !== "all" && h.documentId !== docFilter) return false;
        const mark = getDocMark(h);
        const isMark = Boolean(mark);
        if (filterMode === "marks" && !isMark) return false;
        if (filterMode === "saved" && isMark) return false;
        if (notesOnly && !h.userNote?.trim()) return false;
        if (unnotedOnly && h.userNote?.trim()) return false;
        if (longOnly && countSentenceWords(h.selectedText) < 20) return false;
        if (colorFilter && (mark?.color || "").toLowerCase() !== colorFilter.toLowerCase()) {
          return false;
        }
        return true;
      })
      .filter((h) => {
        if (!q) return true;
        return (
          h.selectedText.toLowerCase().includes(q) ||
          (h.userNote || "").toLowerCase().includes(q) ||
          (h.translation || "").toLowerCase().includes(q) ||
          (h.grammarNote || "").toLowerCase().includes(q) ||
          (h.explainNote || "").toLowerCase().includes(q) ||
          (docMap.get(h.documentId)?.title || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === "longest") {
          const diff = countSentenceWords(b.selectedText) - countSentenceWords(a.selectedText);
          if (diff !== 0) return diff;
        } else if (sortBy === "doc") {
          const da = docMap.get(a.documentId)?.title || "";
          const db = docMap.get(b.documentId)?.title || "";
          const cmp = da.localeCompare(db);
          if (cmp !== 0) return cmp;
          if (a.paragraphIndex !== b.paragraphIndex) return a.paragraphIndex - b.paragraphIndex;
        }
        return b.createdAt.localeCompare(a.createdAt);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSentenceItems, deferredQuery, filterMode, colorFilter, notesOnly, unnotedOnly, longOnly, sortBy, docFilter, docMap]);

  const handleCopy = async (s: HighlightItem) => {
    try {
      await navigator.clipboard.writeText(
        s.translation ? `${s.selectedText}\n${s.translation}` : s.selectedText
      );
      setCopiedId(s.id);
      setTimeout(() => setCopiedId((cur) => (cur === s.id ? null : cur)), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);

  const handleCopyMarkdownCard = async (s: HighlightItem, doc?: DocumentItem) => {
    try {
      await navigator.clipboard.writeText(exportSingleSentenceCardMarkdown(s, doc));
      setCopiedCardId(s.id);
      setTimeout(() => setCopiedCardId((cur) => (cur === s.id ? null : cur)), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleExportSentences = () => {
    if (sentences.length === 0) return;
    downloadTextFile(
      `lexitrace-sentences-${new Date().toISOString().slice(0, 10)}.md`,
      exportSentencesToMarkdown(sentences, documents)
    );
  };

  const handleExplainSentence = async (s: HighlightItem, doc?: DocumentItem) => {
    if (explainingId || !onUpdateHighlight || !settings) return;
    const hasAI = Boolean(settings.apiKey?.trim()) || settings.chatEngine === "local-cli";
    if (!hasAI) {
      setExplainError({
        id: s.id,
        message: "连接 AI 后可对长难句进行深度语法与结构拆解。",
        aiMissing: true,
      });
      return;
    }
    setExplainingId(s.id);
    setExplainError(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "explain",
          selectedText: s.selectedText,
          contextSentence: s.contextSentence || s.selectedText,
          docTitle: doc?.title,
          settings,
        }),
      });
      const data = await res.json();
      if (res.ok && data.explanation) {
        onUpdateHighlight(s.id, { explainNote: data.explanation });
        setExpandedExplain((prev) => new Set(prev).add(s.id));
      } else {
        setExplainError({
          id: s.id,
          message: data.error || "暂时无法生成拆解，请稍后再试。",
          aiMissing: data.code === "AI_NOT_CONFIGURED",
        });
      }
    } catch {
      setExplainError({ id: s.id, message: "网络请求失败，请稍后再试。" });
    } finally {
      setExplainingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">句子</h1>
            <p className="text-[13px] text-[#6e6e73] mt-1">
              {filterMode === "marks"
                ? `共 ${sentences.length} 条划线标记`
                : filterMode === "saved"
                ? `共收藏 ${sentences.length} 句`
                : `共 ${sentences.length} 条（划线标记 ${markTotal} · 收藏句子 ${savedTotal}）`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
            {sentences.length > 0 && (
              <button
                type="button"
                onClick={handleExportSentences}
                className="apple-btn !py-1.5 !px-3 !text-[12.5px] shrink-0"
                title="导出当前筛选的句子为 Obsidian Markdown"
              >
                <Download className="w-3.5 h-3.5" /> 导出金句
              </button>
            )}
            <div className="apple-segmented shrink-0">
              <button data-active={filterMode === "all"} onClick={() => setFilterMode("all")}>
                全部
              </button>
              <button data-active={filterMode === "marks"} onClick={() => setFilterMode("marks")}>
                划线标记
              </button>
              <button data-active={filterMode === "saved"} onClick={() => setFilterMode("saved")}>
                收藏句子
              </button>
            </div>
            <div className="apple-segmented shrink-0" role="group" aria-label="长难句盲测复现模式">
              <button
                type="button"
                data-active={recallMode === "off"}
                onClick={() => {
                  setRecallMode("off");
                  setRevealedIds(new Set());
                }}
                title="正常浏览"
              >
                浏览
              </button>
              <button
                type="button"
                data-active={recallMode === "hide-en"}
                onClick={() => {
                  setRecallMode("hide-en");
                  setRevealedIds(new Set());
                }}
                title="遮盖英文原句，看译文/批注回译复现"
              >
                遮英文
              </button>
              <button
                type="button"
                data-active={recallMode === "hide-zh"}
                onClick={() => {
                  setRecallMode("hide-zh");
                  setRevealedIds(new Set());
                }}
                title="遮盖中文译文，盲读英文自测理解"
              >
                遮译文
              </button>
            </div>
            {recallMode !== "off" && sentences.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (revealedIds.size >= sentences.length) {
                    setRevealedIds(new Set());
                  } else {
                    setRevealedIds(new Set(sentences.map((s) => s.id)));
                  }
                }}
                className="apple-btn !py-1.5 !px-3 !text-[12px] tabular-nums shrink-0"
                title="一键揭示或重新遮盖当前筛选出的所有句子"
              >
                {revealedIds.size >= sentences.length ? (
                  <><EyeOff className="w-3.5 h-3.5" /> 全部遮盖</>
                ) : (
                  <><Eye className="w-3.5 h-3.5" /> 全部揭示 ({revealedIds.size}/{sentences.length})</>
                )}
              </button>
            )}
            {sentenceDocs.length > 1 && (
              <select
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                className="apple-input !w-auto max-w-[180px] !py-1.5 !rounded-full !bg-white !text-[12.5px]"
                aria-label="按文章筛选"
              >
                <option value="all">全部文章</option>
                {sentenceDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            )}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "recent" | "longest" | "doc")}
              className="apple-input !w-auto !py-1.5 !rounded-full !bg-white !text-[12.5px]"
              aria-label="句子排序方式"
            >
              <option value="recent">最新收藏</option>
              <option value="longest">最长优先</option>
              <option value="doc">按文章顺序</option>
            </select>
            <div className="relative w-full sm:w-60">
              <Search className="w-4 h-4 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query) {
                    e.preventDefault();
                    setQuery("");
                  }
                }}
                placeholder="搜索句子、批注或文章…"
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
          </div>
        </div>

        {allSentenceItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <button
              type="button"
              onClick={() => {
                setColorFilter(null);
                setNotesOnly(false);
                setLongOnly(false);
              }}
              className={`px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                colorFilter === null && !notesOnly && !longOnly
                  ? "bg-[#1d1d1f] text-white"
                  : "bg-white text-[#6e6e73] border border-black/[0.07] hover:bg-black/[0.03]"
              }`}
            >
              全部颜色
            </button>
            {notedCount > 0 && (
              <button
                type="button"
                aria-pressed={notesOnly}
                onClick={() => {
                  setNotesOnly((v) => !v);
                  setUnnotedOnly(false);
                }}
                className={`px-2.5 py-1 rounded-full text-[12px] font-medium tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                  notesOnly
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-white text-[#6e6e73] border border-black/[0.07] hover:bg-black/[0.03]"
                }`}
              >
                有批注 {notedCount}
              </button>
            )}
            {allSentenceItems.length - notedCount > 0 && (
              <button
                type="button"
                aria-pressed={unnotedOnly}
                onClick={() => {
                  setUnnotedOnly((v) => !v);
                  setNotesOnly(false);
                }}
                className={`px-2.5 py-1 rounded-full text-[12px] font-medium tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                  unnotedOnly
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-white text-[#6e6e73] border border-black/[0.07] hover:bg-black/[0.03]"
                }`}
              >
                未批注 {allSentenceItems.length - notedCount}
              </button>
            )}
            {longSentenceCount > 0 && (
              <button
                type="button"
                aria-pressed={longOnly}
                onClick={() => setLongOnly((v) => !v)}
                title="仅看 20 词以上的英文长难句"
                className={`px-2.5 py-1 rounded-full text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                  longOnly
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-white text-[#6e6e73] border border-black/[0.07] hover:bg-black/[0.03]"
                }`}
              >
                长难句 ≥20词 ({longSentenceCount})
              </button>
            )}
            <div className="flex items-center gap-1.5 pl-1">
              {MARK_COLORS.map((c) => {
                const active = (colorFilter || "").toLowerCase() === c.color.toLowerCase();
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setColorFilter(active ? null : c.color)}
                    title={`按${c.label}划线筛选`}
                    aria-label={`按${c.label}筛选`}
                    aria-pressed={active}
                    style={{ backgroundColor: c.color }}
                    className={`w-4.5 h-4.5 rounded-full border border-black/15 transition-transform cursor-pointer ${
                      active ? "ring-2 ring-[#0071E3] ring-offset-2 scale-110" : "hover:scale-110"
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-3">
          {sentences.map((s) => {
            const doc = docMap.get(s.documentId);
            const mark = getDocMark(s);
            const linkedVocab = findVocabInSentence(s.selectedText, vocabCards);
            const isExplaining = explainingId === s.id;
            const rowErr = explainError?.id === s.id ? explainError : null;
            return (
              <article key={s.id} className="apple-surface p-5 sm:p-6 group">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="inline-flex items-center gap-2 text-[12px] text-[#86868b] truncate min-w-0">
                    {mark && (
                      <span className="inline-flex items-center gap-1.5 shrink-0 text-[#424245] font-medium">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: mark.color }}
                        />
                        {markStyleLabel(mark.style)} · {markColorLabel(mark.color)}
                      </span>
                    )}
                    <span className="truncate tabular-nums">
                      {doc ? doc.title : "已删除的文章"} · 第 {s.paragraphIndex + 1} 段
                      {countSentenceWords(s.selectedText) > 0 && ` · ${countSentenceWords(s.selectedText)} 词`}
                    </span>
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleSpeak(s, 0.94)}
                      className={`apple-icon-btn !w-7 !h-7 ${
                        playingId === s.id ? "!bg-[#0071E3]/12 !text-[#0071E3]" : ""
                      }`}
                      title={playingId === s.id ? "停止朗读" : "朗读句子"}
                      aria-label={playingId === s.id ? "停止朗读" : "朗读句子"}
                    >
                      {playingId === s.id ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSpeak(s, 0.7)}
                      className={`px-1.5 h-7 rounded-full text-[11px] font-medium tabular-nums transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                        playingId === `${s.id}:slow`
                          ? "bg-[#0071E3]/12 text-[#0071E3]"
                          : "text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                      }`}
                      title={playingId === `${s.id}:slow` ? "停止慢速朗读" : "0.7× 慢速跟读"}
                      aria-label="0.7倍速慢读句子"
                    >
                      0.7×
                    </button>
                    {onUpdateHighlight && settings && (
                      <button
                        type="button"
                        disabled={isExplaining}
                        onClick={() => handleExplainSentence(s, doc)}
                        className="apple-icon-btn !w-7 !h-7"
                        title={s.explainNote ? "重新 AI 精读拆解" : "AI 精读拆解"}
                        aria-label="AI 精读拆解"
                      >
                        {isExplaining ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[#0071E3]" />
                        )}
                      </button>
                    )}
                    {onUpdateHighlight && (
                      <button
                        onClick={() => {
                          if (editingNoteId === s.id) {
                            setEditingNoteId(null);
                          } else {
                            setEditingNoteId(s.id);
                            setNoteDraft(s.userNote || "");
                          }
                        }}
                        className="apple-icon-btn !w-7 !h-7"
                        title={s.userNote ? "编辑批注" : "添加批注"}
                        aria-label="编辑批注"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => handleCopy(s)}
                      className="apple-icon-btn !w-7 !h-7"
                      title="复制原句与译文"
                      aria-label="复制句子"
                    >
                      {copiedId === s.id ? (
                        <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyMarkdownCard(s, doc)}
                      className="apple-icon-btn !w-7 !h-7"
                      title="复制 Obsidian 长难句卡片 (.md)"
                      aria-label="复制 Obsidian 长难句卡片"
                    >
                      {copiedCardId === s.id ? (
                        <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                      ) : (
                        <FileText className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {doc && (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToSource(
                            s.documentId,
                            s.paragraphIndex,
                            s.id,
                            s.selectedText.slice(0, 20)
                          )
                        }
                        className="apple-icon-btn !w-7 !h-7"
                        title="回到原文"
                        aria-label="回到原文"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirm({
                          title: mark ? "删除这条划线标记？" : "删除这条划线句子？",
                          message: "原文中对应的高亮也会一并移除。",
                          confirmLabel: "删除",
                        });
                        if (ok) onDeleteHighlight(s.id);
                      }}
                      className="apple-icon-btn !w-7 !h-7 hover:!text-[#D70015] active:scale-[0.95]"
                      title="删除"
                      aria-label="删除句子"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {(() => {
                  const maskEn = recallMode === "hide-en" && !revealedIds.has(s.id);
                  return (
                    <div
                      role={maskEn ? "button" : undefined}
                      tabIndex={maskEn ? 0 : undefined}
                      onClick={maskEn ? () => setRevealedIds((prev) => new Set(prev).add(s.id)) : undefined}
                      onKeyDown={maskEn ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setRevealedIds((prev) => new Set(prev).add(s.id)); } } : undefined}
                      className={maskEn ? "relative cursor-pointer group/mask rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" : undefined}
                      title={maskEn ? "点击或按回车揭示英文原句" : undefined}
                    >
                      <p
                        className={`font-serif-reading text-[17px] sm:text-[18px] text-[#1d1d1f] leading-[1.65] transition-all ${
                          maskEn ? "blur-[6px] select-none opacity-60" : ""
                        }`}
                        style={mark ? { borderLeft: `3px solid ${mark.color}`, paddingLeft: "12px" } : undefined}
                      >
                        {s.selectedText}
                      </p>
                      {maskEn && (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 border border-black/10 px-3 py-1 text-[12px] font-medium text-[#1d1d1f] shadow-sm group-hover/mask:border-[#0071E3]/40">
                            <Eye className="w-3.5 h-3.5 text-[#0071E3]" />
                            点击揭示英文原句
                          </span>
                        </span>
                      )}
                      {recallMode === "hide-en" && !maskEn && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => {
                              const next = new Set(prev);
                              next.delete(s.id);
                              return next;
                            })
                          }
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#86868b] hover:text-[#1d1d1f]"
                        >
                          <EyeOff className="w-3 h-3" />
                          重新遮盖
                        </button>
                      )}
                    </div>
                  );
                })()}

                {editingNoteId === s.id && onUpdateHighlight ? (
                  <div className="mt-2.5 space-y-2">
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          onUpdateHighlight(s.id, { userNote: noteDraft.trim() || undefined });
                          setEditingNoteId(null);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setEditingNoteId(null);
                        }
                      }}
                      placeholder="写下你的理解、联想或使用场景… (⌘+Enter 保存 · Esc 取消)"
                      className="apple-input !text-[13px]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="apple-btn !py-1 !px-2.5 !text-[12px]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateHighlight(s.id, { userNote: noteDraft.trim() || undefined });
                          setEditingNoteId(null);
                        }}
                        className="apple-btn-primary !py-1 !px-2.5 !text-[12px]"
                      >
                        保存批注
                      </button>
                    </div>
                  </div>
                ) : (
                  s.userNote && (
                    <p className="mt-2.5 px-3 py-2 rounded-lg bg-black/[0.03] text-[13px] text-[#424245] leading-relaxed whitespace-pre-wrap">
                      <span className="text-[#86868b] font-medium mr-1.5">批注</span>
                      {s.userNote}
                    </p>
                  )
                )}

                {s.translation && (() => {
                  const maskZh = recallMode === "hide-zh" && !revealedIds.has(s.id);
                  return (
                    <div
                      role={maskZh ? "button" : undefined}
                      tabIndex={maskZh ? 0 : undefined}
                      onClick={maskZh ? () => setRevealedIds((prev) => new Set(prev).add(s.id)) : undefined}
                      onKeyDown={
                        maskZh
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setRevealedIds((prev) => new Set(prev).add(s.id));
                              }
                            }
                          : undefined
                      }
                      className={
                        maskZh
                          ? "relative mt-2.5 cursor-pointer group/mask rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
                          : "mt-2.5"
                      }
                      title={maskZh ? "点击或按回车揭示译文" : undefined}
                    >
                      <p
                        className={`text-[14px] text-[#424245] leading-relaxed transition-all ${
                          maskZh ? "blur-[5px] select-none opacity-60" : ""
                        }`}
                      >
                        {s.translation}
                      </p>
                      {maskZh && (
                        <span className="absolute inset-0 flex items-center justify-start">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 border border-black/10 px-2.5 py-0.5 text-[11.5px] font-medium text-[#1d1d1f] shadow-sm group-hover/mask:border-[#0071E3]/40">
                            <Eye className="w-3 h-3 text-[#0071E3]" />
                            点击揭示译文
                          </span>
                        </span>
                      )}
                      {recallMode === "hide-zh" && !maskZh && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => {
                              const next = new Set(prev);
                              next.delete(s.id);
                              return next;
                            })
                          }
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#86868b] hover:text-[#1d1d1f]"
                        >
                          <EyeOff className="w-3 h-3" />
                          重新遮盖
                        </button>
                      )}
                    </div>
                  );
                })()}

                {s.grammarNote && (
                  <div className="mt-3 pt-3 border-t border-black/[0.05] text-[12.5px] text-[#6e6e73] leading-relaxed whitespace-pre-line">
                    {s.grammarNote}
                  </div>
                )}

                {rowErr && (
                  <div role="alert" className="mt-3 apple-alert-error flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span>{rowErr.message}</span>
                    {rowErr.aiMissing && onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="text-[#0071E3] font-medium hover:underline"
                      >
                        打开设置
                      </button>
                    )}
                  </div>
                )}

                {s.explainNote && (
                  <div className="mt-3 pt-3 border-t border-black/[0.05]">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedExplain((prev) => {
                          const next = new Set(prev);
                          if (next.has(s.id)) next.delete(s.id);
                          else next.add(s.id);
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0071E3] hover:underline"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {expandedExplain.has(s.id) ? "收起深度英文解释" : "展开已保存的深度英文解释"}
                    </button>
                    {expandedExplain.has(s.id) && (
                      <div className="mt-2 rounded-xl bg-[#F5F5F7] p-3.5 text-[12.5px] text-[#1d1d1f] ai-markdown">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {s.explainNote}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                )}

                {linkedVocab.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-black/[0.05] flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[#86868b] mr-0.5">关联生词</span>
                    {linkedVocab.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onOpenWord?.(v.lemma || v.word)}
                        className="apple-pill-tag hover:bg-[#0071E3]/[0.08] hover:text-[#0071E3] transition-colors cursor-pointer"
                        title={`${v.word}：${v.meaning || "查看词卡"}`}
                      >
                        <span>{v.word}</span>
                        {onOpenWord && <ArrowUpRight className="w-3 h-3 opacity-70" />}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}

          {sentences.length === 0 && (
            <div className="apple-surface p-12 text-center space-y-3">
              <Quote className="w-7 h-7 text-[#c7c7cc] mx-auto" />
              <p className="text-[14px] text-[#6e6e73]">
                {query.trim()
                  ? "没有找到匹配的内容"
                  : filterMode === "marks"
                  ? "还没有划线标记"
                  : "还没有收藏句子"}
              </p>
              {!query.trim() && (
                <>
                  <p className="text-[12px] text-[#98989f]">
                    {filterMode === "marks"
                      ? "在阅读页选中文字，点弹窗顶部的颜色笔即可添加荧光笔或下划线标记。"
                      : "在阅读中划选句子，点击「保存句子」即可保存到这里。"}
                  </p>
                  {onGoToLibrary && (
                    <button onClick={onGoToLibrary} className="apple-btn-primary mt-2">
                      去选择文章
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {confirmDialog}
    </div>
  );
}
