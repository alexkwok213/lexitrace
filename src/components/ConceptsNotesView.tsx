"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Sparkles,
  Loader2,
  Lightbulb,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { AISettings, ConceptCard, CornellNote, DocumentItem } from "@/lib/types";

import { useConfirm } from "./ConfirmDialog";
interface ConceptsViewProps {
  concepts: ConceptCard[];
  documents: DocumentItem[];
  onOpenWord: (lemma: string) => void;
  onAddConcept: (concept: ConceptCard) => void;
  onDeleteConcept?: (id: string) => void;
}

export function ConceptsView({
  concepts,
  documents,
  onOpenWord,
  onAddConcept,
  onDeleteConcept,
}: ConceptsViewProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [englishTerm, setEnglishTerm] = useState("");
  const [summary, setSummary] = useState("");
  const [example, setExample] = useState("");

  const docMap = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return concepts
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          (c.englishTerm || "").toLowerCase().includes(q) ||
          c.summary.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [concepts, query]);

  const handleSave = () => {
    if (!title.trim() || !summary.trim()) return;
    onAddConcept({
      id: `concept-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: title.trim(),
      englishTerm: englishTerm.trim() || undefined,
      summary: summary.trim(),
      example: example.trim() || undefined,
      relatedWords: [],
      createdAt: new Date().toISOString(),
    });
    setTitle("");
    setEnglishTerm("");
    setSummary("");
    setExample("");
    setAdding(false);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">概念</h1>
            <p className="text-[13px] text-[#6e6e73] mt-1">{concepts.length} 个已保存概念</p>
          </div>
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索概念…"
              className="apple-input !rounded-full sm:!w-52"
            />
            <button onClick={() => setAdding(true)} className="apple-btn-primary shrink-0">
              <Plus className="w-3.5 h-3.5" /> 新建
            </button>
          </div>
        </div>

        {adding && (
          <div className="apple-surface p-5 mb-6 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-[#1d1d1f]">新建概念</h3>
              <button onClick={() => setAdding(false)} className="apple-icon-btn !w-7 !h-7">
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
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setAdding(false)} className="apple-btn">
                取消
              </button>
              <button
                onClick={handleSave}
                disabled={!title.trim() || !summary.trim()}
                className="apple-btn-primary"
              >
                保存
              </button>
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
                  {onDeleteConcept && (
                    <button
                      onClick={async () => {
                        const ok = await confirm({
                          title: "删除这张概念卡？",
                          message: `「${c.title}」将从概念库中移除。`,
                          confirmLabel: "删除",
                        });
                        if (ok) onDeleteConcept(c.id);
                      }}
                      className="apple-icon-btn !w-7 !h-7 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 focus:opacity-100 hover:!text-red-500 shrink-0"
                      title="删除概念"
                      aria-label="删除概念"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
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
                        onClick={() => onOpenWord(w)}
                        className="apple-pill-tag hover:bg-[#0071E3]/10 hover:text-[#0071E3]"
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                  {doc && (
                    <span className="text-[11px] text-[#98989f] truncate max-w-[220px]">
                      出自《{doc.title}》
                    </span>
                  )}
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
  settings: AISettings;
  onSaveCornell: (note: CornellNote) => void;
  onOpenSettings?: () => void;
}

export function CornellNotesView({
  documents,
  cornellNotes,
  settings,
  onSaveCornell,
  onOpenSettings,
}: CornellNotesViewProps) {
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id || "");
  const [hideAnswers, setHideAnswers] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<number>>(new Set());
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsAI, setNeedsAI] = useState(false);
  const [loadingFeedback, setLoadingFeedback] = useState(false);

  const doc = documents.find((d) => d.id === selectedDocId) || documents[0];

  const storedNote = cornellNotes.find((n) => n.documentId === doc?.id);
  const serverSummary = storedNote?.summary ?? doc?.summary ?? "";
  const serverRetelling = storedNote?.retelling ?? "";

  const [summaryDraft, setSummaryDraft] = useState(serverSummary);
  const [retellingDraft, setRetellingDraft] = useState(serverRetelling);
  const lastSavedRef = useRef({ docId: doc?.id, summary: serverSummary, retelling: serverRetelling });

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
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "retell-feedback",
          docTitle: doc.title,
          docSummary: summaryDraft || doc.paragraphs.slice(0, 2).join(" "),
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
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="apple-input !w-auto max-w-[260px] !rounded-full"
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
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
          <div className="grid grid-cols-1 md:grid-cols-3 bg-[#F5F5F7] border-b border-black/[0.06] text-[12px] font-medium text-[#6e6e73]">
            <div className="px-4 py-2.5 md:border-r border-black/[0.06]">问题与线索</div>
            <div className="px-4 py-2.5 md:col-span-2 hidden md:block">答案要点</div>
          </div>
          {!storedNote || storedNote.cues.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#86868b]">
              暂无问答线索。可以在伴读中生成笔记，或先在下方写下总结与复述。
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {storedNote.cues.map((c, idx) => {
                const hidden = hideAnswers && !revealedKeys.has(idx);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-3 text-[13.5px]"
                  >
                    <div className="px-4 py-3.5 md:border-r border-black/[0.06] font-medium text-[#1d1d1f]">
                      {c.question}
                    </div>
                    <div className="px-4 py-3.5 md:col-span-2 text-[#3a3a3e] leading-relaxed">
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
              <div className="text-[13px] font-medium text-[#1d1d1f]">我的复述</div>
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
            <div className="rounded-xl bg-[#0071E3]/[0.05] border border-[#0071E3]/15 p-4 text-[13px] text-[#1d1d1f] leading-relaxed whitespace-pre-wrap">
              <div className="text-[12px] font-semibold text-[#0071E3] mb-1.5">点评</div>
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
