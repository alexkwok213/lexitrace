"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  ArrowUpRight,
  Eye,
  EyeOff,
  Sparkles,
  Loader2,
  Lightbulb,
  Plus,
  Pencil,
  Trash2,
  X,
  Download,
  Copy,
  Check,
} from "lucide-react";
import type { AISettings, ConceptCard, CornellNote, DocumentItem, HighlightItem, VocabCard } from "@/lib/types";
import { collectDocTargetExpressions, isExpressionUsedInText } from "@/lib/learner-flow";
import {
  buildObsidianFilename,
  downloadTextFile,
  exportConceptsToMarkdown,
  exportCornellNoteToMarkdown,
  exportSingleConceptCardMarkdown,
} from "@/lib/knowledge-export";

import { useConfirm } from "./ConfirmDialog";
interface ConceptsViewProps {
  concepts: ConceptCard[];
  documents: DocumentItem[];
  initialQuery?: { q: string; nonce: number } | null;
  onOpenWord: (lemma: string) => void;
  onOpenDoc?: (docId: string) => void;
  onAddConcept: (concept: ConceptCard) => void;
  onUpdateConcept?: (id: string, patch: Partial<ConceptCard>) => void;
  onDeleteConcept?: (id: string) => void;
}

export function ConceptsView({
  concepts,
  documents,
  initialQuery,
  onOpenWord,
  onOpenDoc,
  onAddConcept,
  onUpdateConcept,
  onDeleteConcept,
}: ConceptsViewProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedConceptId, setCopiedConceptId] = useState<string | null>(null);
  const [query, setQuery] = useState(() => initialQuery?.q || "");
  const [unthoughtOnly, setUnthoughtOnly] = useState(false);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery.q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery?.nonce]);
  const [title, setTitle] = useState("");
  const [englishTerm, setEnglishTerm] = useState("");
  const [summary, setSummary] = useState("");
  const [example, setExample] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [relatedWordsInput, setRelatedWordsInput] = useState("");

  const docMap = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  const deferredQuery = useDeferredValue(query);
  const unthoughtCount = useMemo(
    () => concepts.filter((c) => !c.summary.trim()).length,
    [concepts]
  );

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return concepts
      .filter((c) => {
        if (unthoughtOnly && c.summary.trim()) return false;
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          (c.englishTerm || "").toLowerCase().includes(q) ||
          c.summary.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [concepts, deferredQuery, unthoughtOnly]);

  const resetForm = () => {
    setTitle("");
    setEnglishTerm("");
    setSummary("");
    setExample("");
    setDocumentId("");
    setRelatedWordsInput("");
    setEditingId(null);
    setAdding(false);
  };

  const startEdit = (c: ConceptCard) => {
    setEditingId(c.id);
    setTitle(c.title);
    setEnglishTerm(c.englishTerm || "");
    setSummary(c.summary);
    setExample(c.example || "");
    setDocumentId(c.documentId || "");
    setRelatedWordsInput((c.relatedWords || []).join(", "));
    setAdding(true);
  };

  const handleSave = () => {
    if (!title.trim() || !summary.trim()) return;
    const relatedWords = relatedWordsInput
      .split(/[,，\n]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    if (editingId && onUpdateConcept) {
      onUpdateConcept(editingId, {
        title: title.trim(),
        englishTerm: englishTerm.trim() || undefined,
        summary: summary.trim(),
        example: example.trim() || undefined,
        documentId: documentId || undefined,
        relatedWords,
      });
      resetForm();
      return;
    }
    onAddConcept({
      id: `concept-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: title.trim(),
      englishTerm: englishTerm.trim() || undefined,
      summary: summary.trim(),
      example: example.trim() || undefined,
      documentId: documentId || undefined,
      relatedWords,
      createdAt: new Date().toISOString(),
    });
    resetForm();
  };

  useEffect(() => {
    if (!adding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        resetForm();
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, title, englishTerm, summary, example, documentId, relatedWordsInput, editingId]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">概念</h1>
            <p className="text-[13px] text-[#6e6e73] mt-1 tabular-nums">
              {query.trim()
                ? `匹配 ${filtered.length} / ${concepts.length} 个概念`
                : `${concepts.length} 个已保存概念`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-initial sm:w-52">
              <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索概念…"
                aria-label="搜索概念"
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
            {unthoughtCount > 0 && (
              <button
                type="button"
                aria-pressed={unthoughtOnly}
                onClick={() => setUnthoughtOnly((v) => !v)}
                className={`px-2.5 py-1.5 rounded-full text-[12px] font-medium tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                  unthoughtOnly
                    ? "bg-[#1d1d1f] text-white"
                    : "bg-white text-[#6e6e73] border border-black/[0.08] hover:bg-black/[0.03]"
                }`}
              >
                待思考 {unthoughtCount}
              </button>
            )}
            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(
                    `lexitrace-concepts-${new Date().toISOString().slice(0, 10)}.md`,
                    exportConceptsToMarkdown(filtered, documents)
                  );
                }}
                className="apple-btn shrink-0"
                title="导出当前概念为 Obsidian Markdown"
              >
                <Download className="w-3.5 h-3.5" /> 导出概念
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                resetForm();
                setAdding(true);
              }}
              className="apple-btn-primary shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> 新建
            </button>
          </div>
        </div>

        {adding && (
          <div className="apple-surface p-5 mb-6 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-[#1d1d1f]">
                {editingId ? "编辑概念" : "新建概念"}
              </h3>
              <button type="button" onClick={resetForm} aria-label="关闭表单" className="apple-icon-btn !w-7 !h-7">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="概念名称"
                className="apple-input"
              />
              <input
                value={englishTerm}
                onChange={(e) => setEnglishTerm(e.target.value)}
                placeholder="英文术语（可选）"
                className="apple-input"
              />
            </div>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="用一两句话说清核心意思"
              className="apple-input"
            />
            <input
              value={example}
              onChange={(e) => setExample(e.target.value)}
              placeholder="例子（可选）"
              className="apple-input"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                value={relatedWordsInput}
                onChange={(e) => setRelatedWordsInput(e.target.value)}
                placeholder="关联词条，逗号分隔（如：leverage, flywheel）"
                className="apple-input"
              />
              <select
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
                className="apple-input"
              >
                <option value="">不关联特定文章</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[#86868b] hidden sm:inline">⌘/Ctrl+Enter 保存 · Esc 取消</span>
              <div className="flex justify-end gap-2 ml-auto">
                <button type="button" onClick={resetForm} className="apple-btn">
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={!title.trim() || !summary.trim()}
                  className="apple-btn-primary"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((c) => {
            const doc = c.documentId ? docMap.get(c.documentId) : undefined;
            return (
              <article key={c.id} className="apple-surface p-5 space-y-3 group flex flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {c.englishTerm && (
                      <div className="text-[12px] text-[#0071E3] font-medium mb-0.5 truncate">
                        {c.englishTerm}
                      </div>
                    )}
                    <h3 className="font-semibold text-[15px] text-[#1d1d1f] leading-snug">
                      {c.title}
                    </h3>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const md = exportSingleConceptCardMarkdown(c, doc);
                        try {
                          await navigator.clipboard.writeText(md);
                          setCopiedConceptId(c.id);
                          setTimeout(() => setCopiedConceptId((prev) => (prev === c.id ? null : prev)), 1600);
                        } catch {}
                      }}
                      className="apple-icon-btn !w-7 !h-7 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 focus:opacity-100 shrink-0"
                      title="复制概念卡 Markdown（Obsidian 格式）"
                      aria-label="复制概念卡"
                    >
                      {copiedConceptId === c.id ? (
                        <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {onUpdateConcept && (
                      <button
                        type="button"
                        onClick={() => startEdit(c)}
                        className="apple-icon-btn !w-7 !h-7 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 focus:opacity-100 shrink-0"
                        title="编辑概念"
                        aria-label="编辑概念"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDeleteConcept && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirm({
                            title: "删除这张概念卡？",
                            message: `「${c.title}」将从概念库中移除。`,
                            confirmLabel: "删除",
                          });
                          if (ok) onDeleteConcept(c.id);
                        }}
                        className="apple-icon-btn !w-7 !h-7 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 focus:opacity-100 hover:!text-[#D70015] active:scale-[0.95] shrink-0"
                        title="删除概念"
                        aria-label="删除概念"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[13.5px] text-[#3a3a3e] leading-relaxed flex-1">{c.summary}</p>
                {c.example && (
                  <div className="p-3 rounded-xl bg-[#F5F5F7] text-[12.5px] text-[#6e6e73] leading-relaxed">
                    {c.example}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {c.relatedWords.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onOpenWord(w)}
                        className="apple-pill-tag hover:bg-[#0071E3]/10 hover:text-[#0071E3] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                  {doc && (onOpenDoc ? (
                    <button
                      type="button"
                      onClick={() => onOpenDoc(doc.id)}
                      className="text-[11px] text-[#0071E3] hover:underline truncate max-w-[220px]"
                    >
                      出自《{doc.title}》
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#98989f] truncate max-w-[220px]">
                      出自《{doc.title}》
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        {filtered.length === 0 && (
          <div className="apple-surface p-12 text-center space-y-3">
            <Lightbulb className="w-7 h-7 text-[#c7c7cc] mx-auto" />
            <p className="text-[14px] text-[#6e6e73]">
              {query ? "没有匹配的概念" : "还没有保存的概念"}
            </p>
            {!query && (
              <p className="text-[12px] text-[#98989f]">
                阅读时手动新建，或在伴读中提炼保存。
              </p>
            )}
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}

interface CornellNotesViewProps {
  documents: DocumentItem[];
  cornellNotes: CornellNote[];
  vocabCards?: VocabCard[];
  highlights?: HighlightItem[];
  settings: AISettings;
  initialDocId?: string | null;
  onSaveCornell: (note: CornellNote) => void;
  onOpenDoc?: (docId: string) => void;
  onOpenSettings?: () => void;
}

export function CornellNotesView({
  documents,
  cornellNotes,
  vocabCards = [],
  highlights = [],
  settings,
  initialDocId,
  onSaveCornell,
  onOpenDoc,
  onOpenSettings,
}: CornellNotesViewProps) {
  const [selectedDocId, setSelectedDocId] = useState(
    () => (initialDocId && documents.some((d) => d.id === initialDocId) ? initialDocId : documents[0]?.id || "")
  );

  useEffect(() => {
    if (initialDocId && documents.some((d) => d.id === initialDocId)) {
      setSelectedDocId(initialDocId);
    }
  }, [initialDocId, documents]);
  const [hideAnswers, setHideAnswers] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<number>>(new Set());
  const [addingCue, setAddingCue] = useState(false);
  const [cueQuestion, setCueQuestion] = useState("");
  const [cueAnswer, setCueAnswer] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsAI, setNeedsAI] = useState(false);
  const [loadingFeedback, setLoadingFeedback] = useState(false);

  const doc = documents.find((d) => d.id === selectedDocId) || documents[0];

  const storedNote = cornellNotes.find((n) => n.documentId === doc?.id);
  const serverSummary = storedNote?.summary ?? doc?.summary ?? "";
  const serverRetelling = storedNote?.retelling ?? "";

  const [summaryDraft, setSummaryDraft] = useState(serverSummary);
  const [retellingDraft, setRetellingDraft] = useState(serverRetelling);

  const targetExpressions = useMemo(
    () => (doc ? collectDocTargetExpressions(doc.id, vocabCards, highlights, 8) : []),
    [doc, vocabCards, highlights]
  );
  const activatedCount = useMemo(
    () => targetExpressions.filter((e) => isExpressionUsedInText(retellingDraft, e.label)).length,
    [targetExpressions, retellingDraft]
  );
  const lastSavedRef = useRef({ docId: doc?.id, summary: serverSummary, retelling: serverRetelling });
  const pendingDraftRef = useRef<{ docId?: string; storedId?: string; cues: CornellNote["cues"]; summary: string; retelling: string }>({
    docId: doc?.id,
    storedId: storedNote?.id,
    cues: storedNote?.cues || [],
    summary: serverSummary,
    retelling: serverRetelling,
  });
  pendingDraftRef.current = {
    docId: doc?.id,
    storedId: storedNote?.id,
    cues: storedNote?.cues || [],
    summary: summaryDraft,
    retelling: retellingDraft,
  };

  const flushPendingDraft = () => {
    const p = pendingDraftRef.current;
    if (!p.docId) return;
    if (
      p.docId === lastSavedRef.current.docId &&
      p.summary === lastSavedRef.current.summary &&
      p.retelling === lastSavedRef.current.retelling
    ) {
      return;
    }
    lastSavedRef.current = { docId: p.docId, summary: p.summary, retelling: p.retelling };
    onSaveCornell({
      id: p.storedId || `cn-${p.docId}`,
      documentId: p.docId,
      cues: p.cues,
      summary: p.summary,
      retelling: p.retelling,
      updatedAt: new Date().toISOString(),
    });
  };

  useEffect(() => {
    return () => {
      flushPendingDraft();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!doc) return;
    lastSavedRef.current = {
      docId: doc.id,
      summary: serverSummary,
      retelling: serverRetelling,
    };
    setSummaryDraft(serverSummary);
    setRetellingDraft(serverRetelling);
    setFeedback(null);
    setErrorMsg(null);
    setNeedsAI(false);
    setRevealedKeys(new Set());
    // Reset only when switching documents; blur/flush saves edits back into state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id]);

  const buildNote = (summary: string, retelling: string): CornellNote | null => {
    if (!doc) return null;
    return {
      id: storedNote?.id || `cn-${doc.id}`,
      documentId: doc.id,
      cues: storedNote?.cues || [],
      summary,
      retelling,
      updatedAt: new Date().toISOString(),
    };
  };

  useEffect(() => {
    if (!doc) return;
    if (
      summaryDraft === lastSavedRef.current.summary &&
      retellingDraft === lastSavedRef.current.retelling
    ) {
      return;
    }
    const t = setTimeout(() => {
      const n = buildNote(summaryDraft, retellingDraft);
      if (n) {
        lastSavedRef.current = { docId: doc.id, summary: summaryDraft, retelling: retellingDraft };
        onSaveCornell(n);
      }
    }, 650);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaryDraft, retellingDraft, doc?.id]);

  const handleRetellFeedback = async () => {
    if (!doc || !retellingDraft.trim() || loadingFeedback) return;
    setLoadingFeedback(true);
    setFeedback(null);
    setErrorMsg(null);
    setNeedsAI(false);
    const toSave = buildNote(summaryDraft, retellingDraft);
    if (toSave) {
      lastSavedRef.current = {
        docId: doc.id,
        summary: summaryDraft,
        retelling: retellingDraft,
      };
      onSaveCornell(toSave);
    }
    const fallbackSummary =
      summaryDraft.trim() ||
      doc.summary?.trim() ||
      doc.paragraphs.slice(0, 2).join(" ").trim() ||
      doc.meta?.chapters?.slice(0, 8).map((c) => c.title).join(" / ") ||
      doc.title;
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "retell-feedback",
          docTitle: doc.title,
          docSummary: fallbackSummary,
          retelling: retellingDraft,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.code === "AI_NOT_CONFIGURED") {
        if (data.code === "AI_NOT_CONFIGURED") setNeedsAI(true);
        setErrorMsg(data.error || "点评暂时不可用，请稍后再试。");
        return;
      }
      if (typeof data.feedback === "string" && data.feedback.trim()) {
        setFeedback(data.feedback);
      } else {
        setErrorMsg(data.error || "未收到有效点评，请重试。");
      }
    } catch {
      setErrorMsg("网络请求失败，请检查连接后重试。");
    } finally {
      setLoadingFeedback(false);
    }
  };

  if (!doc) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#F5F5F7] text-[13px] text-[#86868b]">
        还没有文章。导入文章后即可整理笔记。
      </div>
    );
  }

  const hasAIConfigured =
    Boolean(settings.apiKey?.trim()) || settings.chatEngine === "local-cli";

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">笔记</h1>
            <p className="text-[13px] text-[#6e6e73] mt-1">线索自测与复述回顾</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={doc.id}
              onChange={(e) => {
                flushPendingDraft();
                setSelectedDocId(e.target.value);
              }}
              className="apple-input !w-auto max-w-[260px] !py-1.5 !rounded-full"
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            {onOpenDoc && (
              <button
                type="button"
                onClick={() => {
                  flushPendingDraft();
                  onOpenDoc(doc.id);
                }}
                className="apple-btn !text-[#0071E3]"
                title="返回阅读这篇文章"
              >
                原文 <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                downloadTextFile(
                  buildObsidianFilename(`${doc.title}-康奈尔笔记`),
                  exportCornellNoteToMarkdown(
                    {
                      cues: storedNote?.cues || [],
                      summary: summaryDraft,
                      retelling: retellingDraft,
                      updatedAt: storedNote?.updatedAt || new Date().toISOString(),
                    },
                    doc
                  )
                );
              }}
              className="apple-btn"
              title="导出当前文章的康奈尔笔记为 Obsidian Markdown"
            >
              <Download className="w-3.5 h-3.5" /> 导出笔记
            </button>
            <button
              type="button"
              onClick={async () => {
                const md = exportCornellNoteToMarkdown(
                  {
                    cues: storedNote?.cues || [],
                    summary: summaryDraft,
                    retelling: retellingDraft,
                    updatedAt: storedNote?.updatedAt || new Date().toISOString(),
                  },
                  doc
                );
                try {
                  await navigator.clipboard.writeText(md);
                  setCopiedMarkdown(true);
                  setTimeout(() => setCopiedMarkdown(false), 1600);
                } catch {}
              }}
              className="apple-btn"
              title="一键复制康奈尔笔记 Markdown 到剪贴板（可直接粘贴到 Obsidian）"
            >
              {copiedMarkdown ? (
                <><Check className="w-3.5 h-3.5 text-[#0071E3]" /> 已复制</>
              ) : (
                <><Copy className="w-3.5 h-3.5" /> 复制 MD</>
              )}
            </button>
            {(storedNote?.cues.length || 0) > 0 && (
              <button
                onClick={() => {
                  setHideAnswers((h) => !h);
                  setRevealedKeys(new Set());
                }}
                className="apple-btn"
              >
                {hideAnswers ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                {hideAnswers ? "显示答案" : "遮住答案"}
              </button>
            )}
          </div>
        </div>

        <section className="apple-surface overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 bg-[#F5F5F7] border-b border-black/[0.06] text-[12px] font-medium text-[#6e6e73] items-center">
            <div className="px-4 py-2.5 md:border-r border-black/[0.06]">问题与线索</div>
            <div className="px-4 py-2.5 md:col-span-2 flex items-center justify-between gap-2">
              <span className="hidden md:inline">答案要点</span>
              <button
                type="button"
                onClick={() => setAddingCue((v) => !v)}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#0071E3] hover:underline font-medium ml-auto cursor-pointer"
              >
                <Plus className="w-3 h-3" /> {addingCue ? "收起" : "添加线索"}
              </button>
            </div>
          </div>
          {addingCue && (
            <div className="p-4 bg-[#FAFBFD] border-b border-black/[0.06] space-y-2.5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <input
                  value={cueQuestion}
                  onChange={(e) => setCueQuestion(e.target.value)}
                  placeholder="问题或关键词线索…"
                  className="apple-input !bg-white !text-[13px]"
                />
                <input
                  value={cueAnswer}
                  onChange={(e) => setCueAnswer(e.target.value)}
                  placeholder="对应的核心答案要点…"
                  className="apple-input !bg-white !text-[13px] md:col-span-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddingCue(false);
                    setCueQuestion("");
                    setCueAnswer("");
                  }}
                  className="apple-btn !py-1 !px-3 !text-[12px]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!cueQuestion.trim() || !cueAnswer.trim()}
                  onClick={() => {
                    const nextCues = [
                      ...(storedNote?.cues || []),
                      { question: cueQuestion.trim(), answer: cueAnswer.trim() },
                    ];
                    lastSavedRef.current = {
                      docId: doc.id,
                      summary: summaryDraft,
                      retelling: retellingDraft,
                    };
                    onSaveCornell({
                      id: storedNote?.id || `cn-${doc.id}`,
                      documentId: doc.id,
                      cues: nextCues,
                      summary: summaryDraft,
                      retelling: retellingDraft,
                      updatedAt: new Date().toISOString(),
                    });
                    setCueQuestion("");
                    setCueAnswer("");
                    setAddingCue(false);
                  }}
                  className="apple-btn-primary !py-1 !px-3 !text-[12px]"
                >
                  保存线索
                </button>
              </div>
            </div>
          )}
          {!storedNote || storedNote.cues.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#86868b]">
              暂无问答线索。可点右上角「添加线索」手动记录自测题，或在伴读中自动提炼。
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {storedNote.cues.map((c, idx) => {
                const hidden = hideAnswers && !revealedKeys.has(idx);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-3 text-[13.5px] group"
                  >
                    <div className="px-4 py-3.5 md:border-r border-black/[0.06] font-medium text-[#1d1d1f]">
                      {c.question}
                    </div>
                    <div className="px-4 py-3.5 md:col-span-2 text-[#3a3a3e] leading-relaxed flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {hidden ? (
                          <button
                            onClick={() =>
                              setRevealedKeys((prev) => new Set(prev).add(idx))
                            }
                            className="w-full text-left rounded-lg bg-[#F2F2F5] hover:bg-[#E8E8ED] transition-colors px-3 py-2 text-[12px] text-[#6e6e73]"
                          >
                            点击显示答案
                          </button>
                        ) : (
                          c.answer
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextCues = storedNote.cues.filter((_, i) => i !== idx);
                          lastSavedRef.current = {
                            docId: doc.id,
                            summary: summaryDraft,
                            retelling: retellingDraft,
                          };
                          onSaveCornell({
                            id: storedNote.id,
                            documentId: doc.id,
                            cues: nextCues,
                            summary: summaryDraft,
                            retelling: retellingDraft,
                            updatedAt: new Date().toISOString(),
                          });
                        }}
                        className="apple-icon-btn !w-6 !h-6 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 focus:opacity-100 hover:!text-[#D70015] active:scale-[0.95] shrink-0"
                        title="删除线索"
                        aria-label="删除线索"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="apple-surface p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-medium text-[#1d1d1f]">核心总结</div>
            <span className="text-[11px] text-[#98989f]">自动保存</span>
          </div>
          <textarea
            rows={3}
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            onBlur={() => {
              const n = buildNote(summaryDraft, retellingDraft);
              if (n && (summaryDraft !== lastSavedRef.current.summary || retellingDraft !== lastSavedRef.current.retelling)) {
                lastSavedRef.current = { docId: doc.id, summary: summaryDraft, retelling: retellingDraft };
                onSaveCornell(n);
              }
            }}
            placeholder="用两三句话概括这篇文章讲了什么…"
            className="apple-input"
          />
        </section>

        <section className="apple-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[#1d1d1f]">我的复述</span>
                {retellingDraft.trim().length > 0 && (
                  <span className="text-[11px] tabular-nums px-1.5 py-0.5 rounded-md bg-black/[0.04] text-[#6e6e73]">
                    {retellingDraft.trim().length} 字 · {retellingDraft.trim().split(/\s+/).filter(Boolean).length} 词
                  </span>
                )}
              </div>
              <div className="text-[12px] text-[#86868b]">合上原文，用自己的话讲一遍</div>
            </div>
            <button
              onClick={handleRetellFeedback}
              disabled={loadingFeedback || !retellingDraft.trim()}
              className="apple-btn-primary"
            >
              {loadingFeedback ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              点评复述
            </button>
          </div>
          {targetExpressions.length > 0 && (
            <div className="rounded-xl border border-black/[0.05] bg-[#FAFAFC] px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#6e6e73]">
                <span>本篇待激活表达（复述时用出即自动打卡，点击可插入）</span>
                <span className="font-medium tabular-nums text-[#0071E3]">
                  已激活 {activatedCount}/{targetExpressions.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {targetExpressions.map((expr) => {
                  const used = isExpressionUsedInText(retellingDraft, expr.label);
                  return (
                    <button
                      key={expr.key}
                      type="button"
                      onClick={() => {
                        setRetellingDraft((prev) => {
                          const sep = prev.trim().length > 0 && !/\s$/.test(prev) ? " " : "";
                          return `${prev}${sep}${expr.label} `;
                        });
                      }}
                      title={expr.meaning ? `${expr.label}：${expr.meaning}（点击插入）` : "点击插入到复述"}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] border transition-colors cursor-pointer ${
                        used
                          ? "border-[#1d1d1f] bg-[#1d1d1f] text-white font-medium"
                          : "border-black/[0.08] bg-white text-[#3a3a3e] hover:border-[#0071E3]/40 hover:text-[#0071E3]"
                      }`}
                    >
                      {used && <Check className="w-3 h-3 shrink-0" />}
                      <span>{expr.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <textarea
            rows={4}
            value={retellingDraft}
            onChange={(e) => setRetellingDraft(e.target.value)}
            onBlur={() => {
              const n = buildNote(summaryDraft, retellingDraft);
              if (n && (summaryDraft !== lastSavedRef.current.summary || retellingDraft !== lastSavedRef.current.retelling)) {
                lastSavedRef.current = { docId: doc.id, summary: summaryDraft, retelling: retellingDraft };
                onSaveCornell(n);
              }
            }}
            placeholder="在这里写下你的复述…"
            className="apple-input"
          />

          {errorMsg && (
            <div className="rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-[#3a3a3e]">
              <span>{errorMsg}</span>
              {needsAI && onOpenSettings && (
                <button onClick={onOpenSettings} className="apple-btn-primary !py-1.5 !px-3 !text-[12px]">
                  配置 AI
                </button>
              )}
            </div>
          )}

          {feedback && (
            <div className="rounded-xl bg-[#F5F5F7] border-l-2 border-[#1d1d1f]/25 p-4 text-[13px] text-[#1d1d1f] leading-relaxed whitespace-pre-wrap">
              <div className="text-[11.5px] font-semibold text-[#6e6e73] mb-1.5">复述点评</div>
              {feedback}
            </div>
          )}
          {!hasAIConfigured && !needsAI && (
            <p className="text-[11.5px] text-[#98989f]">
              在「设置」中连接 AI 后可使用点评功能。
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
