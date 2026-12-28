"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Search,
  Sparkles,
  X,
  FileText,
  BookA,
  Quote,
  Lightbulb,
  NotebookPen,
  MessageSquare,
  CornerDownLeft,
  Loader2,
  Send,
  Copy,
  Check,
  RotateCcw,
  Settings,
  BookmarkPlus,
} from "lucide-react";
import {
  buildLibraryAskContext,
  searchKnowledgeBase,
  type GlobalSearchEntityType,
  type GlobalSearchResult,
} from "@/lib/global-search";
import type { KnowledgeState } from "@/lib/types";

interface GlobalSearchModalProps {
  open: boolean;
  initialMode?: ModalMode;
  state: KnowledgeState;
  onClose: () => void;
  onSelectResult: (result: GlobalSearchResult) => void;
  onOpenSettings?: () => void;
  onSaveAnswerAsNote?: (question: string, answer: string, citations: GlobalSearchResult[]) => void;
}

type ModalMode = "search" | "ask";

interface AskTurn {
  id: string;
  question: string;
  answer: string;
  citations: GlobalSearchResult[];
  matchedByQuery: number;
  error?: string;
  needsConfig?: boolean;
}

const TYPE_META: Record<
  GlobalSearchEntityType,
  { label: string; icon: React.ReactNode }
> = {
  document: { label: "文章与书籍", icon: <FileText className="w-4 h-4 text-[#6e6e73]" /> },
  vocab: { label: "单词本", icon: <BookA className="w-4 h-4 text-[#6e6e73]" /> },
  sentence: { label: "划线与批注", icon: <Quote className="w-4 h-4 text-[#6e6e73]" /> },
  concept: { label: "概念卡", icon: <Lightbulb className="w-4 h-4 text-[#6e6e73]" /> },
  cornell: { label: "康奈尔笔记", icon: <NotebookPen className="w-4 h-4 text-[#6e6e73]" /> },
  chat: { label: "AI 伴读记录", icon: <MessageSquare className="w-4 h-4 text-[#6e6e73]" /> },
};

const QUICK_ASK_PROMPTS = [
  "总结我最近读过的核心主题，并指出不同文章之间的共同观点或分歧",
  "把我的概念卡和康奈尔笔记串联起来，梳理成一份清晰的知识脉络",
  "从我收藏的划线金句和生词备注里，提炼 5 个最值得复用的地道英文表达",
];

export function GlobalSearchModal({
  open,
  initialMode = "search",
  state,
  onClose,
  onSelectResult,
  onOpenSettings,
  onSaveAnswerAsNote,
}: GlobalSearchModalProps) {
  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [askTurns, setAskTurns] = useState<AskTurn[]>([]);
  const [askLoading, setAskLoading] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [savedTurnIds, setSavedTurnIds] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLInputElement | null>(null);
  const askEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setAskLoading(false);
      return;
    }
    setMode(initialMode);
    setQuery("");
    setActiveIndex(0);
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [open, initialMode]);

  const results = useMemo(() => {
    if (!open || mode !== "search" || !query.trim()) return [];
    return searchKnowledgeBase(state, query, 6);
  }, [open, mode, state, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, mode]);

  useEffect(() => {
    if (mode === "ask" && (askTurns.length > 0 || askLoading)) {
      askEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [mode, askTurns.length, askLoading]);

  const submitLibraryQuestion = useCallback(
    async (rawQuestion: string) => {
      const q = rawQuestion.trim();
      if (!q || askLoading) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setMode("ask");
      setQuery("");
      setAskLoading(true);

      const { contextText, citations, matchedByQuery } = buildLibraryAskContext(state, q, 14);
      const history = askTurns
        .filter((t) => !t.error && t.answer)
        .slice(-3)
        .flatMap((t) => [
          { role: "user" as const, content: t.question },
          { role: "assistant" as const, content: t.answer },
        ]);

      const turnId = `ask-${Date.now().toString(36)}`;
      try {
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            action: "ask-library",
            question: q,
            libraryContext: contextText,
            history,
            settings: state.settings,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          answer?: string;
          error?: string;
          code?: string;
        };
        if (!res.ok) {
          const needsConfig =
            data.code === "AI_NOT_CONFIGURED" ||
            res.status === 401 ||
            /API Key|配置/i.test(data.error || "");
          setAskTurns((prev) => [
            ...prev,
            {
              id: turnId,
              question: q,
              answer: "",
              citations,
              matchedByQuery,
              error: data.error || `请求失败 (${res.status})`,
              needsConfig,
            },
          ]);
          return;
        }
        setAskTurns((prev) => [
          ...prev,
          {
            id: turnId,
            question: q,
            answer: (data.answer || "").trim() || "暂未生成有效回答，请换个问法重试。",
            citations,
            matchedByQuery,
          },
        ]);
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setAskTurns((prev) => [
          ...prev,
          {
            id: turnId,
            question: q,
            answer: "",
            citations,
            matchedByQuery,
            error: err instanceof Error ? err.message : "网络异常，请稍后重试",
          },
        ]);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setAskLoading(false);
        }
      }
    },
    [askLoading, askTurns, state]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (query.trim()) {
          setQuery("");
          return;
        }
        onClose();
        return;
      }
      if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setMode((m) => (m === "search" ? "ask" : "search"));
        setTimeout(() => inputRef.current?.focus(), 10);
        return;
      }
      if (mode === "search") {
        if (e.key === "ArrowDown") {
          if (results.length === 0) return;
          e.preventDefault();
          setActiveIndex((i) => (i + 1) % results.length);
        } else if (e.key === "ArrowUp") {
          if (results.length === 0) return;
          e.preventDefault();
          setActiveIndex((i) => (i - 1 + results.length) % results.length);
        } else if (e.key === "Enter") {
          if (results[activeIndex]) {
            e.preventDefault();
            onSelectResult(results[activeIndex]);
            onClose();
          } else if (query.trim()) {
            e.preventDefault();
            void submitLibraryQuestion(query);
          }
        }
      } else if (mode === "ask" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        if (query.trim() && !askLoading) {
          e.preventDefault();
          void submitLibraryQuestion(query);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, mode, results, activeIndex, query, askLoading, onClose, onSelectResult, submitLibraryQuestion]);

  const handleCopyAnswer = async (turn: AskTurn) => {
    const refLines = turn.citations.map((c, i) => `[${i + 1}] ${c.title}${c.subtitle ? ` (${c.subtitle})` : ""}`);
    const md = `### Q: ${turn.question}\n\n${turn.answer}${
      refLines.length > 0 ? `\n\n**参考来源**\n${refLines.join("\n")}` : ""
    }`;
    try {
      await navigator.clipboard.writeText(md);
      setCopiedTurnId(turn.id);
      setTimeout(() => setCopiedTurnId((cur) => (cur === turn.id ? null : cur)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!open) return null;

  const sentenceCount = state.highlights.filter((h) => h.type === "sentence").length;

  return (
    <div
      className="fixed inset-0 z-50 apple-modal-backdrop flex items-start justify-center pt-[8vh] px-3 sm:px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="全局搜索与问知识库" className="apple-modal w-full max-w-2xl overflow-hidden flex flex-col max-h-[82vh]">
        {/* Top bar: mode segmented toggle + input */}
        <div className="px-4 pt-3 pb-2.5 border-b border-black/[0.06] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="apple-segmented !p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => {
                  setMode("search");
                  setTimeout(() => inputRef.current?.focus(), 10);
                }}
                className={mode === "search" ? "active" : ""}
              >
                <Search className="w-3.5 h-3.5" />
                <span>搜全库</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("ask");
                  setTimeout(() => inputRef.current?.focus(), 10);
                }}
                className={mode === "ask" ? "active" : ""}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#0071E3]" />
                <span>问知识库 AI</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {mode === "ask" && askTurns.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    setAskLoading(false);
                    setAskTurns([]);
                    setSavedTurnIds({});
                  }}
                  className="text-[11.5px] text-[#6e6e73] hover:text-[#1d1d1f] px-2 py-1 rounded-lg hover:bg-black/[0.04] inline-flex items-center gap-1 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>新对话</span>
                </button>
              )}
              <kbd className="hidden sm:inline-flex apple-kbd">
                ESC
              </kbd>
            </div>
          </div>

          <div className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 -mx-1 transition-all focus-within:bg-black/[0.025] focus-within:ring-2 focus-within:ring-[#0071E3]/20">
            {mode === "search" ? (
              <Search className="w-4.5 h-4.5 text-[#86868b] shrink-0" />
            ) : (
              <Sparkles className="w-4.5 h-4.5 text-[#0071E3] shrink-0" />
            )}
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={mode === "search" ? "搜索知识库" : "向知识库 AI 提问"}
              aria-controls={mode === "search" && results.length > 0 ? "global-search-results" : undefined}
              aria-activedescendant={
                mode === "search" && results[activeIndex] ? `global-search-opt-${activeIndex}` : undefined
              }
              placeholder={
                mode === "search"
                  ? "搜索文章、生词、划线批注、概念、笔记与伴读记录…"
                  : "向你的全部阅读文章、生词、金句与笔记提问…"
              }
              className="flex-1 bg-transparent text-[15px] text-[#1d1d1f] placeholder:text-[#86868b] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="apple-icon-btn !w-7 !h-7"
                aria-label="清空输入"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {mode === "ask" && (
              <button
                type="button"
                disabled={!query.trim() || askLoading}
                onClick={() => void submitLibraryQuestion(query)}
                className="apple-btn-primary !px-3 !py-1.5 !text-[12px] disabled:opacity-40 shrink-0"
              >
                {askLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>提问</span>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3">
          {mode === "search" ? (
            !query.trim() ? (
              <div className="py-10 px-4 text-center space-y-2.5">
                <p className="text-[13.5px] font-medium text-[#1d1d1f]">
                  全库秒搜你的英语阅读知识库
                </p>
                <p className="text-[12px] text-[#86868b] tabular-nums">
                  支持关键词与多词自然语言检索 · 共索引 {state.documents.length} 篇文库、
                  {state.vocabCards.length} 张词卡、{sentenceCount} 条金句、{state.concepts.length} 个概念
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("ask");
                      setTimeout(() => inputRef.current?.focus(), 10);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-medium text-[#0071E3] bg-[#0071E3]/[0.08] hover:bg-[#0071E3]/[0.14] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 transition-all"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>切换「问知识库 AI」跨文章综合问答</span>
                  </button>
                </div>
              </div>
            ) : results.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-3">
                <p className="text-[13px] text-[#86868b]">
                  没有找到与「{query.trim()}」直接匹配的字面条目
                </p>
                <button
                  type="button"
                  onClick={() => void submitLibraryQuestion(query)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-medium text-[#0071E3] bg-[#0071E3]/[0.08] hover:bg-[#0071E3]/[0.14] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 transition-all"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>直接用 AI 问全库：「{query.trim().slice(0, 32)}」</span>
                </button>
              </div>
            ) : (
              <div id="global-search-results" role="listbox" aria-label="搜索结果" className="space-y-1">
                <div role="status" aria-live="polite" className="px-3 pb-1 text-[11px] text-[#86868b] tabular-nums">
                  找到 {results.length} 条匹配结果
                </div>
                {results.map((item, idx) => {
                  const meta = TYPE_META[item.type];
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`global-search-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onSelectResult(item);
                        onClose();
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl flex items-start gap-3 transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                        active ? "bg-[#0071E3]/[0.08]" : "hover:bg-black/[0.03]"
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">{meta.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-medium text-[#1d1d1f] truncate">
                            {item.title}
                          </span>
                          <span className="text-[11px] text-[#86868b] shrink-0">
                            {meta.label}
                          </span>
                        </div>
                        {item.subtitle && (
                          <div className="text-[11.5px] text-[#6e6e73] truncate mt-0.5">
                            {item.subtitle}
                          </div>
                        )}
                        {item.snippet && (
                          <div className="text-[12px] text-[#86868b] line-clamp-2 mt-0.5 leading-relaxed">
                            {item.snippet}
                          </div>
                        )}
                      </div>
                      {active && (
                        <CornerDownLeft className="w-3.5 h-3.5 text-[#0071E3] mt-1 shrink-0" />
                      )}
                    </button>
                  );
                })}
                <div className="pt-1.5 mt-1 border-t border-black/[0.05]">
                  <button
                    type="button"
                    onClick={() => void submitLibraryQuestion(query)}
                    className="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[12.5px] text-[#0071E3] hover:bg-[#0071E3]/[0.06] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 truncate">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        基于这 {results.length} 条相关素材，让 AI 综合回答「{query.trim()}」
                      </span>
                    </span>
                    <span className="text-[11px] text-[#86868b] shrink-0">Ask AI</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              {askTurns.length === 0 && !askLoading ? (
                <div className="py-5 px-2 space-y-4">
                  <div className="text-center space-y-1">
                    <p className="text-[13.5px] font-medium text-[#1d1d1f]">
                      跨文章综合问答 · 每一条结论可一键溯源
                    </p>
                    <p className="text-[12px] text-[#86868b] tabular-nums">
                      自动检索你的 {state.documents.length} 篇文章、{state.vocabCards.length} 张词卡、
                      {sentenceCount} 条金句、{state.concepts.length} 个概念与 {state.cornellNotes.length} 份笔记
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {QUICK_ASK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void submitLibraryQuestion(prompt)}
                        className="text-left px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] hover:bg-[#0071E3]/[0.08] border border-black/[0.05] text-[12.5px] text-[#1d1d1f] flex items-center justify-between gap-2 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 transition-all"
                      >
                        <span>{prompt}</span>
                        <Sparkles className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {askTurns.map((turn) => (
                    <div key={turn.id} className="space-y-2.5">
                      <div className="flex justify-end">
                        <div className="max-w-[85%] px-3.5 py-2 rounded-2xl rounded-br-md bg-[#0071E3] text-white text-[13px] leading-relaxed">
                          {turn.question}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[#F5F5F7] border border-black/[0.05] p-3.5 space-y-3" role="status" aria-live="polite">
                        {turn.error ? (
                          <div role="alert" className="apple-alert-error text-[12.5px] flex items-center justify-between gap-3">
                            <span>{turn.error}</span>
                            {turn.needsConfig && onOpenSettings && (
                              <button
                                type="button"
                                onClick={onOpenSettings}
                                className="apple-btn !py-1 !px-2.5 !text-[12px] shrink-0"
                              >
                                <Settings className="w-3.5 h-3.5" />
                                <span>配置 AI</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="text-[13px] text-[#1d1d1f] leading-relaxed ai-markdown">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {turn.answer}
                              </ReactMarkdown>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/[0.06]">
                              <span className="text-[11px] text-[#86868b] tabular-nums">
                                引用 {turn.citations.length} 条知识库素材
                                {turn.matchedByQuery > 0 ? `（直接命中 ${turn.matchedByQuery} 条）` : "（按最近阅读综合）"}
                              </span>
                              <div className="flex items-center gap-1">
                                {onSaveAnswerAsNote && (
                                  <button
                                    type="button"
                                    disabled={Boolean(savedTurnIds[turn.id])}
                                    onClick={() => {
                                      if (savedTurnIds[turn.id]) return;
                                      onSaveAnswerAsNote(turn.question, turn.answer, turn.citations);
                                      setSavedTurnIds((prev) => ({ ...prev, [turn.id]: true }));
                                    }}
                                    className="inline-flex items-center gap-1 text-[11.5px] text-[#0071E3] hover:bg-[#0071E3]/[0.08] disabled:opacity-80 px-2 py-0.5 rounded-md transition-colors"
                                    title="保存为知识笔记到文库，支持全库搜索与 Obsidian 导出"
                                  >
                                    {savedTurnIds[turn.id] ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#1d1d1f]" />
                                        <span className="text-[#1d1d1f]">已存文库</span>
                                      </>
                                    ) : (
                                      <>
                                        <BookmarkPlus className="w-3 h-3" />
                                        <span>存为笔记</span>
                                      </>
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleCopyAnswer(turn)}
                                  className="inline-flex items-center gap-1 text-[11.5px] text-[#6e6e73] hover:text-[#1d1d1f] px-2 py-0.5 rounded-md hover:bg-black/[0.04] transition-colors"
                                >
                                  {copiedTurnId === turn.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-[#1d1d1f]" />
                                      <span className="text-[#1d1d1f]">已复制</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>复制 Markdown</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </>
                        )}

                        {turn.citations.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {turn.citations.map((c, idx) => {
                              const meta = TYPE_META[c.type];
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    onSelectResult(c);
                                    onClose();
                                  }}
                                  title={`${meta.label}：${c.title}${c.snippet ? `\n${c.snippet}` : ""}`}
                                  className="inline-flex items-center gap-1.5 max-w-[260px] px-2.5 py-1 rounded-lg bg-white hover:bg-[#0071E3]/[0.08] border border-black/[0.07] text-[11.5px] text-[#1d1d1f] transition-colors"
                                >
                                  <span className="text-[10.5px] font-semibold text-[#0071E3] shrink-0">
                                    [{idx + 1}]
                                  </span>
                                  <span className="truncate">{c.title}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {askLoading && (
                    <div className="rounded-2xl bg-[#F5F5F7] border border-black/[0.05] px-4 py-3 flex items-center gap-2.5 text-[12.5px] text-[#6e6e73]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#0071E3]" />
                      <span>正在检索全库并综合提炼答案…</span>
                    </div>
                  )}
                  <div ref={askEndRef} />
                </>
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-2 border-t border-black/[0.06] bg-[#F5F5F7] flex items-center justify-between text-[11px] text-[#86868b]">
          <span>
            {mode === "search"
              ? "↑↓ 选择 · Enter 跳转 · Tab 切换问知识库 AI"
              : "Enter 发送 · 点击 [编号] 卡片直达原文 · Tab 切回搜全库"}
          </span>
          <span className="inline-flex items-center gap-1.5 shrink-0">
            <kbd className="px-1.5 py-0.5 rounded bg-black/[0.05] text-[#6e6e73] font-sans text-[10px]">
              {query.trim() ? "Esc 清空" : "Esc 关闭"}
            </kbd>
            <span className="text-[#aeaeb2]">⌘K</span>
          </span>
        </div>
      </div>
    </div>
  );
}
