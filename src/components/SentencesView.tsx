"use client";

import React, { useMemo, useState } from "react";
import { ArrowUpRight, Search, Volume2, Trash2 } from "lucide-react";
import type { DocumentItem, HighlightItem } from "@/lib/types";

interface SentencesViewProps {
  highlights: HighlightItem[];
  documents: DocumentItem[];
  onJumpToSource: (docId: string, paragraphIndex: number, highlightId: string, selectedText: string) => void;
  onDeleteHighlight: (id: string) => void;
}

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  window.speechSynthesis.speak(u);
}

export function SentencesView({
  highlights,
  documents,
  onJumpToSource,
  onDeleteHighlight,
}: SentencesViewProps) {
  const [query, setQuery] = useState("");
  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  const sentences = useMemo(() => {
    return highlights.filter((h) => {
      if (h.type !== "sentence") return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        h.selectedText.toLowerCase().includes(q) ||
        (h.translation || "").toLowerCase().includes(q) ||
        (h.grammarNote || "").toLowerCase().includes(q)
      );
    });
  }, [highlights, query]);

  return (
    <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">长难句库 ({sentences.length})</h1>
            <p className="text-sm text-stone-500 mt-1">
              所有划选收藏的英文长难句与 AI 句法拆解，随时一键跳回原文上下文
            </p>
          </div>
          <div className="relative w-64">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索原句或译文..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
          </div>
        </div>

        <div className="space-y-4">
          {sentences.map((s) => {
            const doc = docMap.get(s.documentId);
            return (
              <div
                key={s.id}
                className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-500 truncate">
                    《{doc?.title || "未知文章"}》 · 第 {s.paragraphIndex + 1} 段
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => speak(s.selectedText)}
                      className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500"
                      title="朗读句子"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    {doc && (
                      <button
                        onClick={() =>
                          onJumpToSource(s.documentId, s.paragraphIndex, s.id, s.selectedText.slice(0, 20))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600 text-white text-xs font-medium hover:bg-sky-700"
                      >
                        跳回原文 <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => onDeleteHighlight(s.id)}
                      className="p-1.5 rounded-lg text-stone-300 hover:text-red-500"
                      title="删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-base text-stone-900 leading-relaxed font-medium">
                  {s.selectedText}
                </p>

                {s.translation && (
                  <p className="text-sm text-stone-600 leading-relaxed">{s.translation}</p>
                )}

                {s.grammarNote && (
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-100 text-xs text-stone-700 leading-relaxed">
                    <strong className="text-stone-900">句法拆解：</strong>
                    {s.grammarNote}
                  </div>
                )}
              </div>
            );
          })}

          {sentences.length === 0 && (
            <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-12 text-center text-sm text-stone-400">
              还没有收藏长难句。在「沉浸精读」中选中任意英文长句，点击「存长难句」即可自动沉淀到这里。
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
