"use client";

import React, { useMemo, useState } from "react";
import {
  Plus,
  Search,
  Bookmark,
  ExternalLink,
  BookOpen,
  Globe,
  FileText,
  Sparkles,
  Loader2,
  X,
  Trash2,
  FolderSync,
  Upload,
} from "lucide-react";
import type {
  DocumentItem,
  HighlightItem,
  KnowledgeState,
  LookupHistoryItem,
  ReadingProgress,
} from "@/lib/types";

interface LibraryViewProps {
  documents: DocumentItem[];
  highlights: HighlightItem[];
  lookupHistory: LookupHistoryItem[];
  readingProgress: Record<string, ReadingProgress>;
  onOpenDoc: (docId: string) => void;
  onAddDoc: (doc: DocumentItem) => void;
  onDeleteDoc: (docId: string) => void;
  onToggleBookmark: (docId: string) => void;
  onReplaceState: (next: KnowledgeState) => void;
}

export function LibraryView({
  documents,
  highlights,
  lookupHistory,
  readingProgress,
  onOpenDoc,
  onAddDoc,
  onDeleteDoc,
  onToggleBookmark,
  onReplaceState,
}: LibraryViewProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "article" | "ai_note" | "bookmarked">("all");
  const [showImport, setShowImport] = useState(false);
  const [syncingFolder, setSyncingFolder] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState(
    typeof window !== "undefined"
      ? window.localStorage.getItem("lexitrace.mdFolder") || ""
      : ""
  );

  // Import modal states
  const [importMode, setImportMode] = useState<"url" | "paste" | "ai_note">("url");
  const [urlInput, setUrlInput] = useState("");
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [tagsInput, setTagsInput] = useState("AI Engineering");
  const [contentInput, setContentInput] = useState("");

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      if (filter === "article" && d.kind !== "article") return false;
      if (filter === "ai_note" && d.kind !== "ai_note") return false;
      if (filter === "bookmarked" && !d.bookmarked) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        d.title.toLowerCase().includes(q) ||
        (d.author || "").toLowerCase().includes(q) ||
        (d.summary || "").toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [documents, filter, query]);

  const handleSyncLocalFolder = async () => {
    if (syncingFolder) return;
    setSyncingFolder(true);
    setSyncBanner(null);
    try {
      const res = await fetch("/api/import-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "同步失败");
      if (data.state) onReplaceState(data.state);
      setSyncBanner(
        `同步完成：共扫描 ${data.totalFound} 个 Markdown 文件（新导入 ${data.importedCount} 篇，更新 ${data.updatedCount} 篇）`
      );
      setTimeout(() => setSyncBanner(null), 5000);
    } catch (err) {
      setSyncBanner(err instanceof Error ? `同步失败：${err.message}` : "同步失败");
    } finally {
      setSyncingFolder(false);
    }
  };

  const handleUploadMarkdownFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await fetch("/api/import-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, markdownContent: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "导入失败");
      if (data.state) onReplaceState(data.state);
      setShowImport(false);
      if (data.imported?.[0]?.id) {
        onOpenDoc(data.imported[0].id);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "上传解析失败");
    }
  };

  const handleFetchUrl = async () => {
    if (!urlInput.trim() || fetchingUrl) return;
    setFetchingUrl(true);
    setImportError(null);
    try {
      const res = await fetch("/api/import-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "抓取失败");
      setTitle(data.title || "");
      setAuthor(data.author || "");
      setContentInput((data.paragraphs || []).join("\n\n"));
      setImportMode("paste");
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "抓取失败");
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleCreateDoc = () => {
    const paragraphs = contentInput
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (!title.trim() || paragraphs.length === 0) {
      setImportError("请填写标题和正文内容");
      return;
    }

    const now = new Date().toISOString();
    const newDoc: DocumentItem = {
      id: `doc-${Date.now()}`,
      title: title.trim(),
      author: author.trim() || (importMode === "ai_note" ? "与 AI 对话总结" : "个人导入"),
      sourceUrl: urlInput.trim() || undefined,
      kind: importMode === "ai_note" ? "ai_note" : "article",
      status: "unread",
      bookmarked: false,
      tags: tagsInput
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean),
      paragraphs,
      createdAt: now,
      updatedAt: now,
    };

    onAddDoc(newDoc);
    setShowImport(false);
    setUrlInput("");
    setTitle("");
    setAuthor("");
    setContentInput("");
    setImportError(null);
    onOpenDoc(newDoc.id);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">文章与 AI 笔记库</h1>
            <p className="text-sm text-stone-500 mt-1">
              导入任何英文 AI 文章开启划词精读，或保存与 AI 聊天后的知识总结
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSyncLocalFolder}
              disabled={syncingFolder}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white border border-stone-200 text-stone-800 text-sm font-medium hover:bg-stone-50 disabled:opacity-60"
              title={`扫描同步 ${folderPath} 下的所有 .md 文件`}
            >
              {syncingFolder ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FolderSync className="w-4 h-4 text-amber-600" />
              )}
              同步本地 Markdown 文件夹
            </button>
            <button
              onClick={() => setShowImport(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              导入文章 / 新建 AI 笔记
            </button>
          </div>
        </div>

        {syncBanner && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-2">
            <span>{syncBanner}</span>
            <button onClick={() => setSyncBanner(null)} className="text-emerald-700">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Search & Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索标题、作者、标签或摘要..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-stone-200">
            {(
              [
                ["all", "全部"],
                ["article", "英文精读"],
                ["ai_note", "AI 总结笔记"],
                ["bookmarked", "已收藏"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filter === k ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((doc) => {
            const wordCount = highlights.filter(
              (h) => h.documentId === doc.id && h.type === "word"
            ).length;
            const sentCount = highlights.filter(
              (h) => h.documentId === doc.id && h.type === "sentence"
            ).length;
            const lookupCount = lookupHistory.filter((l) => l.documentId === doc.id).length;
            const prog = readingProgress[doc.id];
            const readMins = prog ? Math.max(1, Math.round(prog.totalReadingSeconds / 60)) : 0;

            return (
              <div
                key={doc.id}
                className="bg-white rounded-2xl border border-stone-200/90 p-5 hover:border-stone-300 hover:shadow-sm transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                          doc.kind === "ai_note"
                            ? "bg-violet-100 text-violet-700"
                            : "bg-stone-100 text-stone-700"
                        }`}
                      >
                        {doc.kind === "ai_note" ? "AI 笔记" : "英文文章"}
                      </span>
                      <span className="text-xs text-stone-400">
                        {doc.status === "done" ? "已读" : doc.status === "reading" ? "精读中" : "待读"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onToggleBookmark(doc.id)}
                        className={`p-1 rounded-lg ${
                          doc.bookmarked ? "text-amber-500" : "text-stone-300 hover:text-stone-500"
                        }`}
                      >
                        <Bookmark className="w-4 h-4" fill={doc.bookmarked ? "currentColor" : "none"} />
                      </button>
                      <button
                        onClick={() => {
                          if (confirm(`确定删除《${doc.title}》吗？`)) onDeleteDoc(doc.id);
                        }}
                        className="p-1 rounded-lg text-stone-300 hover:text-red-500"
                        title="删除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <h3
                    onClick={() => onOpenDoc(doc.id)}
                    className="font-semibold text-base text-stone-900 hover:underline cursor-pointer line-clamp-2"
                  >
                    {doc.title}
                  </h3>
                  {doc.author && <p className="text-xs text-stone-500 mt-1">{doc.author}</p>}
                  {doc.summary && (
                    <p className="text-xs text-stone-600 mt-2.5 line-clamp-2 leading-relaxed">
                      {doc.summary}
                    </p>
                  )}
                  {prog && (
                    <div className="mt-3 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-stone-400">
                        <span>
                          已读 {prog.progressPercent}% · 第 {prog.lastParagraphIndex + 1}/
                          {doc.paragraphs.length} 段
                        </span>
                        <span>累计 {readMins} 分钟</span>
                      </div>
                      <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-400 rounded-full transition-all"
                          style={{ width: `${Math.max(4, prog.progressPercent)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between">
                  <div className="flex items-center gap-2.5 text-xs text-stone-500">
                    <span>{doc.paragraphs.length} 段</span>
                    <span>{wordCount} 词卡</span>
                    <span>{sentCount} 长难句</span>
                    {lookupCount > 0 && (
                      <span className="text-amber-700 font-medium">查过 {lookupCount} 次</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {doc.sourceUrl && (
                      <a
                        href={doc.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="外部原网页参考链接"
                        className="text-[11px] text-stone-400 hover:text-stone-700 inline-flex items-center gap-0.5"
                      >
                        来源 <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      onClick={() => onOpenDoc(doc.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800"
                    >
                      <BookOpen className="w-3.5 h-3.5" /> 阅读全文
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl border border-stone-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <h2 className="font-semibold text-base text-stone-900">导入资料 / 新建 AI 总结</h2>
              <button
                onClick={() => setShowImport(false)}
                className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Mode switcher */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <button
                  onClick={() => setImportMode("url")}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-xs font-medium ${
                    importMode === "url"
                      ? "bg-stone-900 text-white border-stone-900"
                      : "bg-stone-50 text-stone-700 border-stone-200"
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" /> 网页链接抓取
                </button>
                <button
                  onClick={() => setImportMode("paste")}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-xs font-medium ${
                    importMode === "paste"
                      ? "bg-stone-900 text-white border-stone-900"
                      : "bg-stone-50 text-stone-700 border-stone-200"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" /> 粘贴英文文章
                </button>
                <button
                  onClick={() => setImportMode("ai_note")}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-xs font-medium ${
                    importMode === "ai_note"
                      ? "bg-stone-900 text-white border-stone-900"
                      : "bg-stone-50 text-stone-700 border-stone-200"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" /> 新建 AI 总结
                </button>
                <label className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-medium cursor-pointer hover:bg-amber-100">
                  <Upload className="w-3.5 h-3.5" /> 上传 .md 文件
                  <input
                    type="file"
                    accept=".md,.markdown,.txt"
                    onChange={handleUploadMarkdownFile}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2 bg-stone-50 border border-stone-200/80 rounded-xl px-3 py-2 text-xs">
                <FolderSync className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                <span className="text-stone-500 shrink-0">同步目录：</span>
                <input
                  value={folderPath}
                  onChange={(e) => setFolderPath(e.target.value)}
                  className="flex-1 bg-transparent text-stone-800 focus:outline-none"
                />
                <button
                  onClick={() => {
                    setShowImport(false);
                    handleSyncLocalFolder();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-stone-900 text-white text-[11px] font-medium shrink-0"
                >
                  一键扫描同步
                </button>
              </div>

              {importMode === "url" && (
                <div className="space-y-2">
                  <label className="text-xs font-medium text-stone-700">
                    粘贴英文文章 URL（自动提取正文段落）
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://openai.com/index/... 或任意英文博客链接"
                      className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
                    />
                    <button
                      onClick={handleFetchUrl}
                      disabled={fetchingUrl || !urlInput.trim()}
                      className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-50 flex items-center gap-1.5"
                    >
                      {fetchingUrl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      提取正文
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-stone-700">标题</label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      importMode === "ai_note"
                        ? "例如：和 Claude 聊 RAG 优化的核心总结"
                        : "文章标题"
                    }
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-stone-700">作者 / 来源 & 标签</label>
                  <input
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="用逗号分隔，如 AI, Agents, 英语"
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-stone-700">
                  正文内容（按换行自动分段，方便划词与原位跳转）
                </label>
                <textarea
                  rows={8}
                  value={contentInput}
                  onChange={(e) => setContentInput(e.target.value)}
                  placeholder={
                    importMode === "ai_note"
                      ? "把你和 GPT / Gemini / Claude 聊完后的总结粘贴到这里..."
                      : "把英文文章全文粘贴到这里..."
                  }
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
                />
              </div>

              {importError && (
                <div className="p-2.5 rounded-xl bg-red-50 text-red-700 text-xs">{importError}</div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-medium text-stone-600 hover:bg-stone-50"
                >
                  取消
                </button>
                <button
                  onClick={handleCreateDoc}
                  className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800"
                >
                  保存并进入沉浸精读
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
