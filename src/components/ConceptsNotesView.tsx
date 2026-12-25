"use client";

import React, { useState } from "react";
import { Eye, EyeOff, Sparkles, Loader2, Lightbulb, Plus } from "lucide-react";
import type { AISettings, ConceptCard, CornellNote, DocumentItem } from "@/lib/types";

interface ConceptsViewProps {
  concepts: ConceptCard[];
  documents: DocumentItem[];
  onOpenWord: (lemma: string) => void;
  onAddConcept: (concept: ConceptCard) => void;
}

export function ConceptsView({
  concepts,
  documents,
  onOpenWord,
  onAddConcept,
}: ConceptsViewProps) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [englishTerm, setEnglishTerm] = useState("");
  const [summary, setSummary] = useState("");
  const [example, setExample] = useState("");

  const docMap = new Map(documents.map((d) => [d.id, d]));

  const handleSave = () => {
    if (!title.trim() || !summary.trim()) return;
    onAddConcept({
      id: `concept-${Date.now()}`,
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
    <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">AI 概念库 ({concepts.length})</h1>
            <p className="text-sm text-stone-500 mt-1">
              阅读文章或与 AI 伴读后沉淀下来的核心技术概念，自动关联单词卡
            </p>
          </div>
          <button
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800"
          >
            <Plus className="w-4 h-4" /> 手动新增概念
          </button>
        </div>

        {adding && (
          <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-6 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="概念名称（如：Context Compaction 上下文压缩）"
                className="rounded-xl border border-stone-200 px-3 py-2 text-sm"
              />
              <input
                value={englishTerm}
                onChange={(e) => setEnglishTerm(e.target.value)}
                placeholder="英文术语（可选）"
                className="rounded-xl border border-stone-200 px-3 py-2 text-sm"
              />
            </div>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="一句话核心解释..."
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
            />
            <input
              value={example}
              onChange={(e) => setExample(e.target.value)}
              placeholder="工程示例（可选）"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setAdding(false)}
                className="px-3 py-1.5 rounded-lg border text-xs"
              >
                取消
              </button>
              <button
                onClick={handleSave}
                className="px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs"
              >
                保存概念
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {concepts.map((c) => {
            const doc = c.documentId ? docMap.get(c.documentId) : undefined;
            return (
              <div
                key={c.id}
                className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-amber-600 text-xs font-medium mb-1">
                      <Lightbulb className="w-3.5 h-3.5" />
                      {c.englishTerm || "AI Concept"}
                    </div>
                    <h3 className="font-semibold text-base text-stone-900">{c.title}</h3>
                  </div>
                </div>
                <p className="text-sm text-stone-700 leading-relaxed">{c.summary}</p>
                {c.example && (
                  <div className="p-3 rounded-xl bg-stone-50 text-xs text-stone-600 leading-relaxed">
                    <strong className="text-stone-800">示例：</strong>
                    {c.example}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                  <div className="flex flex-wrap gap-1.5">
                    {c.relatedWords.map((w) => (
                      <button
                        key={w}
                        onClick={() => onOpenWord(w)}
                        className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 text-xs hover:bg-amber-100"
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                  {doc && <span className="text-[11px] text-stone-400 truncate max-w-[200px]">源自《{doc.title}》</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface CornellNotesViewProps {
  documents: DocumentItem[];
  cornellNotes: CornellNote[];
  settings: AISettings;
  onSaveCornell: (note: CornellNote) => void;
}

export function CornellNotesView({
  documents,
  cornellNotes,
  settings,
  onSaveCornell,
}: CornellNotesViewProps) {
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id || "");
  const [hideAnswers, setHideAnswers] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loadingFeedback, setLoadingFeedback] = useState(false);

  const doc = documents.find((d) => d.id === selectedDocId) || documents[0];
  const note: CornellNote = cornellNotes.find((n) => n.documentId === doc?.id) || {
    id: `cn-${doc?.id || "empty"}`,
    documentId: doc?.id || "",
    cues: [],
    summary: doc?.summary || "",
    retelling: "",
    updatedAt: new Date().toISOString(),
  };

  const handleRetellFeedback = async () => {
    if (!doc || !note.retelling.trim() || loadingFeedback) return;
    setLoadingFeedback(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "retell-feedback",
          docTitle: doc.title,
          docSummary: note.summary || doc.paragraphs.slice(0, 2).join(" "),
          retelling: note.retelling,
          settings,
        }),
      });
      const data = await res.json();
      setFeedback(data.feedback || data.error || "已完成点评");
    } finally {
      setLoadingFeedback(false);
    }
  };

  if (!doc) return null;

  return (
    <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">康奈尔笔记与费曼复述</h1>
            <p className="text-sm text-stone-500 mt-1">
              可一键遮住答案自测，并用自己的话复述让 AI 点评查漏补缺
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={doc.id}
              onChange={(e) => {
                setSelectedDocId(e.target.value);
                setFeedback(null);
              }}
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs max-w-[260px]"
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <button
              onClick={() => setHideAnswers((h) => !h)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium hover:bg-stone-50"
            >
              {hideAnswers ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {hideAnswers ? "显示答案" : "遮住答案自测"}
            </button>
          </div>
        </div>

        {/* Cues & Notes */}
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 bg-stone-50 border-b border-stone-200 text-xs font-semibold text-stone-600">
            <div className="p-3 md:border-r border-stone-200">线索与提问 (Cues)</div>
            <div className="p-3 md:col-span-2">详细笔记 (Notes)</div>
          </div>
          {note.cues.length === 0 ? (
            <div className="p-6 text-xs text-stone-400 text-center">
              这篇文档还没有康奈尔问答。在「沉浸精读」右侧点「一键提炼总结」可自动生成！
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {note.cues.map((c, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-3 text-sm">
                  <div className="p-4 md:border-r border-stone-100 font-medium text-stone-900">
                    {c.question}
                  </div>
                  <div className="p-4 md:col-span-2 text-stone-700 leading-relaxed">
                    {hideAnswers ? (
                      <span className="inline-block bg-stone-200 text-transparent rounded px-2 select-none">
                        答案已遮住，先试着自己回忆一遍
                      </span>
                    ) : (
                      c.answer
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Summary */}
        <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2">
          <div className="text-xs font-semibold text-stone-500">核心总结 (Summary)</div>
          <textarea
            rows={3}
            value={note.summary}
            onChange={(e) =>
              onSaveCornell({ ...note, summary: e.target.value, updatedAt: new Date().toISOString() })
            }
            placeholder="用 2-3 句话概括这篇文章最核心的价值..."
            className="w-full rounded-xl border border-stone-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
          />
        </div>

        {/* Feynman Retelling */}
        <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-stone-900">我的复述（费曼学习法）</div>
              <div className="text-xs text-stone-500">合上原文，试着用自己的话讲给同事听</div>
            </div>
            <button
              onClick={handleRetellFeedback}
              disabled={loadingFeedback || !note.retelling.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-50"
            >
              {loadingFeedback ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              让 AI 点评我的复述
            </button>
          </div>
          <textarea
            rows={4}
            value={note.retelling}
            onChange={(e) =>
              onSaveCornell({
                ...note,
                retelling: e.target.value,
                updatedAt: new Date().toISOString(),
              })
            }
            placeholder="写下你的复述..."
            className="w-full rounded-xl border border-stone-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
          />
          {feedback && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed whitespace-pre-wrap">
              <strong>AI 费曼教练点评：</strong>
              <br />
              {feedback}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
